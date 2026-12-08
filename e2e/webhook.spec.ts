import crypto from "node:crypto";
import { expect, test } from "@playwright/test";
import { login, sql } from "./helpers";

// Signed Razorpay webhooks: part payments, replays, bad signatures and bed holds.
// The test server runs with RAZORPAY_WEBHOOK_SECRET=e2e-webhook-secret (see playwright.config.ts).
test.describe.configure({ mode: "serial" });

const SECRET = "e2e-webhook-secret";

async function hook(request: import("@playwright/test").APIRequestContext, orderId: string, paymentId: string, amountPaise: number, secret = SECRET) {
  const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: paymentId, order_id: orderId, amount: amountPaise } } } });
  const sig = crypto.createHmac("sha256", secret).update(body).digest("hex");
  const res = await request.post("/api/webhooks/razorpay", { data: body, headers: { "content-type": "application/json", "x-razorpay-signature": sig } });
  return res.status();
}

test.beforeAll(() => {
  // a ₹1,000 online order against Rohan's November bill (part of it)
  sql(`insert into payments (invoice_id, razorpay_order_id, amount, status)
       select i.id, 'order_e2e_part', 1000, 'created' from invoices i join tenants t on t.id = i.tenant_id
        where t.email = 'tenant2@pg.test' and i.month = '2026-11-01';`);
  // a token booking that asks for a particular free bed in room 201
  sql(`insert into bookings (id, pg_id, sharing, ac, name, phone, move_in_date, token_amount, bed_id)
       select 'bbbbbbbb-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 4, false, 'Webhook Tester', '9000000009',
              current_date + 3, 1000, b.id
         from beds b join rooms r on r.id = b.room_id where r.number = '201' and b.tenant_id is null order by b.label limit 1;
       insert into payments (booking_id, razorpay_order_id, amount, status)
       values ('bbbbbbbb-0000-0000-0000-000000000001', 'order_e2e_tok', 1000, 'created');`);
});

test("only correctly signed webhooks with the right amount count", async ({ request }) => {
  expect(await hook(request, "order_e2e_part", "pay_bad", 100000, "wrong")).toBe(400);
  expect(await hook(request, "order_e2e_part", "pay_x", 999)).toBe(200);
  expect(sql("select status from payments where razorpay_order_id = 'order_e2e_part'")).toBe("created");
});

test("a part payment is captured once, leaves the bill due and tells the owner what is still owed", async ({ request }) => {
  expect(await hook(request, "order_e2e_part", "pay_e2e_part", 100000)).toBe(200);
  expect(await hook(request, "order_e2e_part", "pay_e2e_part", 100000)).toBe(200); // a replay is harmless
  expect(sql("select count(*) from payments where razorpay_order_id = 'order_e2e_part' and status = 'captured'")).toBe("1");
  expect(sql(`select i.status from invoices i join tenants t on t.id = i.tenant_id where t.email = 'tenant2@pg.test' and i.month = '2026-11-01'`)).toBe("due");
  expect(sql(`select count(*) from notifications n join profiles p on p.id = n.profile_id
               where p.role = 'owner' and n.body like '%Payment ID pay_e2e_part%still owed%'`)).toBe("1");
});

test("the tenant sees the online part payment", async ({ browser }) => {
  const page = await login(browser, "tenant2@pg.test");
  await expect(page.locator("main")).toContainText("₹1,000.00 received so far");
});

test("a paid token holds a bed, and vacancies shows it as held", async ({ browser, request }) => {
  expect(await hook(request, "order_e2e_tok", "pay_e2e_tok", 100000)).toBe(200);
  expect(sql("select status || '|' || (bed_id is not null) from bookings where id = 'bbbbbbbb-0000-0000-0000-000000000001'")).toBe("token_paid|true");
  const page = await login(browser, "owner@pg.test");
  await page.goto("/owner/vacancies");
  await expect(page.locator("main")).toContainText("Held for Webhook Tester");
});
