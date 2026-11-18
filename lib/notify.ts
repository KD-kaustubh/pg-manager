import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { createAdminClient } from "@/lib/supabase/admin";

export type Message = {
  /** Short tag used for the icon and for grouping, e.g. "rent", "notice", "complaint". */
  kind: string;
  title: string;
  body: string;
  /** Path inside the app to open, e.g. "/tenant/rent". */
  link?: string;
};

type Recipient = { profileId: string; name: string; email: string | null; phone: string | null };

/**
 * A way of reaching someone outside the app. Email is the only one today;
 * to add WhatsApp, write another Channel and add it to `channels` below.
 */
interface Channel {
  name: string;
  enabled(): boolean;
  send(to: Recipient, msg: Message): Promise<void>;
}

function appUrl(path = "") {
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return `${base}${path}`;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

let transporter: Transporter | null = null;
const emailChannel: Channel = {
  name: "email",
  enabled: () => Boolean(process.env.SMTP_HOST),
  async send(to, msg) {
    if (!to.email) return;
    transporter ??= nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      // reuse a couple of connections and stay under typical provider send limits
      pool: true,
      maxConnections: 2,
      rateLimit: 5,
    });
    const url = appUrl(msg.link ?? "/");
    await transporter.sendMail({
      from: process.env.SMTP_FROM ?? "PG Manager <no-reply@pg-manager.local>",
      to: to.email,
      subject: msg.title,
      text: `Hi ${to.name},\n\n${msg.body}\n\nOpen: ${url}\n`,
      html: `<p>Hi ${escapeHtml(to.name)},</p><p>${escapeHtml(msg.body).replace(/\n/g, "<br>")}</p><p><a href="${escapeHtml(url)}">Open in PG Manager</a></p>`,
    });
  },
};

const channels: Channel[] = [emailChannel];

/**
 * Tell people about something: saves an in-app notification for each person and
 * sends it through every enabled channel. Never throws: a failed email must not
 * break the action that triggered it.
 */
export async function notify(pgId: string, profileIds: string[], msg: Message): Promise<number> {
  const ids = [...new Set(profileIds)].filter(Boolean);
  if (ids.length === 0) return 0;
  try {
    const admin = createAdminClient();
    const { data: people } = await admin.from("profiles").select("id, full_name, email, phone").in("id", ids).eq("pg_id", pgId);
    const recipients: Recipient[] = (people ?? []).map((p) => ({ profileId: p.id, name: p.full_name, email: p.email, phone: p.phone }));
    if (recipients.length === 0) return 0;

    const { error } = await admin.from("notifications").insert(
      recipients.map((r) => ({
        pg_id: pgId,
        profile_id: r.profileId,
        kind: msg.kind,
        title: msg.title.slice(0, 200),
        body: msg.body.slice(0, 1000),
        link: msg.link ?? null,
      })),
    );
    if (error) console.error("notify: could not save notifications:", error.message);

    const active = channels.filter((c) => c.enabled());
    const results = await Promise.allSettled(recipients.flatMap((r) => active.map((c) => c.send(r, msg))));
    for (const r of results) if (r.status === "rejected") console.error("notify: send failed:", String(r.reason));
    return recipients.length;
  } catch (e) {
    console.error("notify failed:", e);
    return 0;
  }
}

/** Owner and managers of a PG. */
export async function notifyStaff(pgId: string, msg: Message) {
  const { data } = await createAdminClient().from("profiles").select("id").eq("pg_id", pgId).in("role", ["owner", "manager"]);
  return notify(pgId, (data ?? []).map((p) => p.id), msg);
}

/** The owner only (money matters). */
export async function notifyOwner(pgId: string, msg: Message) {
  const { data } = await createAdminClient().from("profiles").select("id").eq("pg_id", pgId).eq("role", "owner");
  return notify(pgId, (data ?? []).map((p) => p.id), msg);
}

/** Everyone currently staying in the PG. */
export async function notifyTenants(pgId: string, msg: Message) {
  const { data } = await createAdminClient()
    .from("tenants")
    .select("profile_id")
    .eq("pg_id", pgId)
    .eq("status", "active")
    .not("profile_id", "is", null);
  return notify(pgId, (data ?? []).map((t) => t.profile_id as string), msg);
}

/** One tenant, by their tenant id. */
export async function notifyTenant(tenantId: string, msg: Message) {
  const { data } = await createAdminClient().from("tenants").select("pg_id, profile_id").eq("id", tenantId).maybeSingle();
  if (!data?.profile_id) return 0;
  return notify(data.pg_id, [data.profile_id], msg);
}
