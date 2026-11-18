import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getPg } from "@/lib/pg";
import { loadSettlement } from "@/lib/settlement-data";
import { formatINR, formatRupees, todayIST } from "@/lib/billing";
import { formatDate } from "@/lib/format";
import { Badge, Card, CardHeader, Notice, PageHeader } from "@/components/ui";
import { SettlementBreakdown } from "@/components/settlement-breakdown";
import { CheckOutForm, FinaliseForm, RefundForm } from "./checkout-forms";

export default async function CheckoutPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("manager", "owner");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const pg = await getPg();
  const today = todayIST();
  const view = await loadSettlement(id, { lastDay: today, noticeDaysRequired: pg.notice_days });
  if (!view) notFound();
  const { tenant, row } = view;

  const back = (
    <Link href="/manager/tenants" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-text">
      <ArrowLeft className="size-4" aria-hidden /> Tenants
    </Link>
  );
  const subtitle = `${tenant.roomNumber ? `Room ${tenant.roomNumber} · ` : ""}${formatRupees(tenant.monthly_rent)} a month · joined ${formatDate(tenant.move_in)}`;

  // ---------------------------------------------------------------- step 1: still staying
  if (tenant.status === "active" || !row) {
    return (
      <>
        {back}
        <PageHeader title={`Check out ${tenant.full_name}`} description={subtitle} />
        <Card className="overflow-hidden">
          <CardHeader title="Check out" description="Frees their bed and opens the deposit settlement." />
          <CheckOutForm
            base={{
              tenantId: tenant.id,
              name: tenant.full_name,
              deposit: tenant.deposit_status === "held" ? tenant.deposit_amount : 0,
              maintenanceFee: tenant.maintenance_fee,
              monthlyRent: tenant.monthly_rent,
              noticeDaysRequired: pg.notice_days,
              unpaidDues: view.live.unpaidDues,
              unbilledElectricity: view.live.unbilledElectricity,
              rentCredit: view.live.rentCredit,
            }}
            today={today}
            moveIn={tenant.move_in}
            noticeGivenOn={tenant.notice_given_on}
            plannedLastDay={tenant.last_day}
          />
        </Card>
      </>
    );
  }

  const base = {
    tenantId: tenant.id,
    name: tenant.full_name,
    deposit: row.deposit,
    maintenanceFee: row.maintenance_fee,
    monthlyRent: row.monthly_rent,
    noticeDaysRequired: row.notice_days_required,
    unpaidDues: view.live.unpaidDues,
    unbilledElectricity: view.live.unbilledElectricity,
    rentCredit: view.live.rentCredit,
  };
  const refund = row.refund_amount ?? view.calc.refund;
  const owes = refund < 0;

  return (
    <>
      {back}
      <PageHeader
        title={`${tenant.full_name}'s deposit`}
        description={`${subtitle} · left ${formatDate(tenant.move_out)}`}
        action={
          row.status === "refunded" ? (
            <Badge tone="success">{owes ? "Settled" : "Refunded"}</Badge>
          ) : row.status === "finalised" ? (
            <Badge tone="primary">{owes ? "Payment due" : "Refund due"}</Badge>
          ) : (
            <Badge tone="warning">To finalise</Badge>
          )
        }
      />

      <Card className="overflow-hidden">
        {row.status === "pending" ? (
          <>
            <CardHeader title="Deposit settlement" description="Check the figures, add any deductions, then lock it in." />
            <FinaliseForm base={base} noticeDaysGiven={row.notice_days_given} finalMonth={view.finalMonth} finalReadingIn={view.finalReadingIn} />
          </>
        ) : (
          <>
            <CardHeader title="Deposit settlement" description={`Finalised on ${formatDate(row.finalised_at)}`} />
            {row.status === "refunded" && (
              <div className="border-b border-border p-4 sm:p-5">
                <Notice tone="success">
                  <span className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {owes
                      ? `${formatINR(-refund)} received on ${formatDate(row.refunded_at)}`
                      : `${formatINR(refund)} refunded on ${formatDate(row.refunded_at)}`}
                    {row.refund_ref ? ` (reference ${row.refund_ref})` : ""}.
                  </span>
                </Notice>
              </div>
            )}
            <SettlementBreakdown
              calc={view.calc}
              deposit={row.deposit}
              maintenanceFee={row.maintenance_fee}
              noticeDaysRequired={row.notice_days_required}
              noticeDaysGiven={row.notice_days_given}
              otherDeductions={row.other_deductions}
            />
            {row.status === "finalised" && <RefundForm tenantId={tenant.id} owes={owes} amount={Math.abs(refund)} />}
          </>
        )}
      </Card>
      {tenant.phone && (
        <p className="mt-3 text-xs text-muted">
          {tenant.full_name}&apos;s phone:{" "}
          <a className="text-primary hover:underline" href={`tel:${tenant.phone}`}>
            {tenant.phone}
          </a>
        </p>
      )}
    </>
  );
}
