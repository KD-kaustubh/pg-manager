import Link from "next/link";
import { ChevronRight, UserPlus, Users } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPg } from "@/lib/pg";
import { addDays, formatINR, formatRupees, monthLabel, round2, todayIST } from "@/lib/billing";
import { formatDate } from "@/lib/format";
import { DOC_TYPES, roomTypeLabel } from "@/lib/constants";
import { Badge, buttonClass, Card, CardHeader, EmptyState, Notice, PageHeader } from "@/components/ui";
import { DepositReceivedButton, DocLink, NoticeControl, PaymentControl, type OwedBill } from "./tenant-controls";

type RoomQ = { number: string; sharing: number; ac: boolean } | null;
type TenantQ = {
  id: string;
  full_name: string;
  phone: string | null;
  monthly_rent: number;
  deposit_amount: number;
  deposit_status: string;
  move_in: string;
  last_day: string | null;
  beds: { label: string }[] | { label: string } | null;
  rooms: RoomQ;
  tenant_documents: { id: string; doc_type: string }[];
};
type SettlementQ = {
  status: "pending" | "finalised" | "refunded";
  refund_amount: number | null;
  tenants: { id: string; full_name: string; move_out: string | null; rooms: { number: string } | null } | null;
};

const DOC_LABEL: Record<string, string> = { id_proof: "ID", agreement: "Agreement", photo: "Photo" };

export default async function TenantsPage({ searchParams }: { searchParams: Promise<{ added?: string }> }) {
  await requireRole("manager", "owner");
  const { added } = await searchParams;
  const supabase = await createClient();
  const [{ data }, { data: settlementRows }, { data: dueRows }, pg] = await Promise.all([
    supabase
      .from("tenants")
      .select(
        "id, full_name, phone, monthly_rent, deposit_amount, deposit_status, move_in, last_day, beds(label), rooms(number, sharing, ac), tenant_documents(id, doc_type)",
      )
      .eq("status", "active")
      .order("full_name"),
    supabase
      .from("deposit_settlements")
      .select("status, refund_amount, tenants(id, full_name, move_out, rooms(number))")
      .neq("status", "refunded")
      .order("created_at"),
    supabase.from("invoices").select("id, tenant_id, month, total, payments(amount, status)").eq("status", "due").order("month"),
    getPg(),
  ]);
  // what each tenant still owes, bill by bill, after any part payments
  const owedBy = new Map<string, OwedBill[]>();
  for (const i of dueRows ?? []) {
    const paid = ((i.payments ?? []) as { amount: number; status: string }[])
      .filter((p) => p.status === "captured")
      .reduce((s, p) => s + Number(p.amount), 0);
    const owed = round2(Number(i.total) - paid);
    if (owed <= 0) continue;
    owedBy.set(i.tenant_id, [...(owedBy.get(i.tenant_id) ?? []), { id: i.id, label: `${monthLabel(i.month)} · ${formatINR(owed)}`, owed }]);
  }
  const today = todayIST();
  const tenants = ((data ?? []) as unknown as TenantQ[])
    .map((t) => {
      const bed = Array.isArray(t.beds) ? t.beds[0] : t.beds;
      return { ...t, room: t.rooms?.number ?? null, bed: bed?.label ?? null };
    })
    .sort(
      (a, b) =>
        (a.room ?? "").localeCompare(b.room ?? "", undefined, { numeric: true }) || (a.bed ?? "").localeCompare(b.bed ?? ""),
    );
  const settlements = (settlementRows ?? []) as unknown as SettlementQ[];
  const leaving = tenants.filter((t) => t.last_day).length;

  return (
    <>
      <PageHeader
        title="Tenants"
        description={`${tenants.length} people staying right now${leaving ? `, ${leaving} leaving soon` : ""}`}
        action={
          <Link href="/manager/tenants/new" className={buttonClass("primary")}>
            <UserPlus className="size-4" aria-hidden /> Add tenant
          </Link>
        }
      />

      {added && (
        <div className="mb-4">
          <Notice tone="success">
            {added} has been added. Share their email and temporary password with them so they can sign in. To bill them this
            month, create the missing rent bill on the Readings screen.
          </Notice>
        </div>
      )}

      {settlements.length > 0 && (
        <Card className="mb-6">
          <CardHeader title="Deposits to settle" description="People who have moved out and are waiting for their refund." />
          <ul className="divide-y divide-border">
            {settlements.map((s) =>
              s.tenants ? (
                <li key={s.tenants.id}>
                  <Link
                    href={`/manager/tenants/${s.tenants.id}/checkout`}
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-2 sm:px-5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{s.tenants.full_name}</div>
                      <div className="text-xs text-muted">
                        {s.tenants.rooms ? `Room ${s.tenants.rooms.number} · ` : ""}left {formatDate(s.tenants.move_out)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {s.status === "pending" ? (
                        <Badge tone="warning">To finalise</Badge>
                      ) : (s.refund_amount ?? 0) < 0 ? (
                        <Badge tone="danger">Owes {formatINR(-(s.refund_amount ?? 0))}</Badge>
                      ) : (
                        <Badge tone="primary">Refund {formatINR(s.refund_amount)}</Badge>
                      )}
                      <ChevronRight className="size-4 text-muted" aria-hidden />
                    </div>
                  </Link>
                </li>
              ) : null,
            )}
          </ul>
        </Card>
      )}

      <Card>
        {tenants.length === 0 ? (
          <EmptyState icon={<Users className="size-6" />} title="No tenants yet">
            Add your first tenant to give them a bed and a login.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {tenants.map((t) => (
              <li key={t.id} className="flex flex-col gap-3 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-primary">
                    {t.room ?? "–"}
                    <span className="sr-only">room</span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold">{t.full_name}</span>
                      {t.bed && <span className="text-xs text-muted">Bed {t.bed}</span>}
                      {t.last_day && <Badge tone="warning">Leaving {formatDate(t.last_day, { day: "numeric", month: "short" })}</Badge>}
                    </div>
                    <div className="truncate text-xs text-muted">
                      {t.rooms ? `${roomTypeLabel(t.rooms.sharing, t.rooms.ac)} · ` : ""}
                      {t.phone} · since {formatDate(t.move_in)}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {t.tenant_documents.length === 0 ? (
                        <span className="text-xs text-warning">No documents</span>
                      ) : (
                        t.tenant_documents.map((d) => <DocLink key={d.id} id={d.id} label={DOC_LABEL[d.doc_type] ?? d.doc_type} />)
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 lg:justify-end">
                  <div className="lg:text-right">
                    <div className="tabular text-sm font-medium">{formatRupees(t.monthly_rent)}/mo</div>
                    <div className="mt-0.5 text-xs text-muted">
                      Deposit {formatRupees(t.deposit_amount)}{" "}
                      <Badge tone={t.deposit_status === "held" ? "success" : "warning"}>
                        {t.deposit_status === "held" ? "received" : "not paid"}
                      </Badge>
                    </div>
                    {owedBy.has(t.id) && (
                      <div className="tabular mt-0.5 text-xs font-medium text-warning">
                        Owes {formatINR(owedBy.get(t.id)!.reduce((s, b) => s + b.owed, 0))}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {owedBy.has(t.id) && <PaymentControl name={t.full_name} bills={owedBy.get(t.id)!} />}
                    {t.deposit_status !== "held" && <DepositReceivedButton tenantId={t.id} name={t.full_name} />}
                    <NoticeControl
                      tenantId={t.id}
                      name={t.full_name}
                      lastDay={t.last_day}
                      today={today}
                      suggested={addDays(today, pg.notice_days)}
                    />
                    <Link href={`/manager/tenants/${t.id}/checkout`} className={buttonClass("ghost", "sm")}>
                      Check out
                    </Link>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="mt-3 text-xs text-muted">Documents accepted: {DOC_TYPES.map((d) => d.label).join(", ")}.</p>
    </>
  );
}
