import { CheckCircle2, Clock, DoorOpen } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getPg } from "@/lib/pg";
import { getMyTenant } from "@/lib/tenant";
import { loadSettlement } from "@/lib/settlement-data";
import { formatINR, formatRupees, monthLabel, todayIST } from "@/lib/billing";
import { formatDate } from "@/lib/format";
import { Badge, Card, CardHeader, EmptyState, Notice, PageHeader } from "@/components/ui";
import { SettlementBreakdown } from "@/components/settlement-breakdown";
import { NoticeForm } from "./notice-form";

export default async function MoveOutPage() {
  const session = await requireRole("tenant");
  const [tenant, pg] = await Promise.all([getMyTenant(session.userId), getPg()]);

  if (!tenant) {
    return (
      <>
        <PageHeader title="Move out" />
        <Card>
          <EmptyState icon={<DoorOpen className="size-6" />} title="No tenant record found">
            Please ask the manager to check your account.
          </EmptyState>
        </Card>
      </>
    );
  }

  const view = await loadSettlement(tenant.id, tenant.last_day ? { lastDay: tenant.last_day, noticeDaysRequired: pg.notice_days } : undefined);
  const refundable = Math.max(0, tenant.deposit_amount - tenant.maintenance_fee);

  // ---------------------------------------------------------------- already moved out
  if (tenant.status === "left" && view?.row) {
    const s = view.row;
    const owes = (s.refund_amount ?? view.calc.refund) < 0;
    return (
      <>
        <PageHeader title="Your deposit" description={`You moved out on ${formatDate(tenant.move_out)}.`} />
        <Card className="overflow-hidden">
          <CardHeader
            title="Deposit settlement"
            action={
              s.status === "refunded" ? (
                <Badge tone="success">{owes ? "Settled" : "Refunded"}</Badge>
              ) : s.status === "finalised" ? (
                <Badge tone="primary">{owes ? "Payment due" : "Refund on its way"}</Badge>
              ) : (
                <Badge tone="warning">Being worked out</Badge>
              )
            }
          />
          {s.status === "pending" && (
            <div className="border-b border-border p-4 sm:p-5">
              <Notice tone="warning">
                <span className="flex items-start gap-2">
                  <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {view.finalReadingIn
                    ? "The manager is checking the final figures. You'll see your refund here."
                    : `Waiting for your room's ${view.finalMonth ? monthLabel(view.finalMonth) : "final"} meter reading. Your share of that electricity bill is taken off, then the rest is refunded.`}
                </span>
              </Notice>
            </div>
          )}
          {s.status === "refunded" && (
            <div className="border-b border-border p-4 sm:p-5">
              <Notice tone="success">
                <span className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {owes
                    ? `Settled on ${formatDate(s.refunded_at)}.`
                    : `${formatINR(s.refund_amount)} was refunded on ${formatDate(s.refunded_at)}${s.refund_ref ? ` (reference ${s.refund_ref})` : ""}.`}
                </span>
              </Notice>
            </div>
          )}
          <SettlementBreakdown
            calc={view.calc}
            deposit={s.deposit}
            maintenanceFee={s.maintenance_fee}
            noticeDaysRequired={s.notice_days_required}
            noticeDaysGiven={s.notice_days_given}
            otherDeductions={s.other_deductions}
            electricityPending={s.status === "pending" && !view.finalReadingIn}
            estimate={s.status === "pending"}
          />
        </Card>
      </>
    );
  }

  // ---------------------------------------------------------------- still staying
  return (
    <>
      <PageHeader
        title="Move out"
        description={
          tenant.last_day
            ? `You're moving out on ${formatDate(tenant.last_day)}.`
            : "Tell us when you plan to leave, and see what you'll get back."
        }
      />

      <Card className="mb-6 p-4 sm:p-5">
        <h2 className="text-sm font-semibold">How the deposit works</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
          <li>
            Your deposit is {formatRupees(tenant.deposit_amount)}. {formatRupees(tenant.maintenance_fee)} of it is a maintenance
            charge that is not refunded.
          </li>
          <li>
            Give {pg.notice_days} days&apos; notice and you get back {formatRupees(refundable)}, minus your final electricity bill
            and anything else you owe.
          </li>
          <li>If you give less notice, rent for the missing days is also taken off.</li>
          <li>Your last month&apos;s rent is charged only for the days you stay. The bill is corrected when you check out, and rent you already paid for later days comes back with your deposit.</li>
        </ul>
        {tenant.deposit_status !== "held" && (
          <div className="mt-3">
            <Notice tone="warning">Our records show your deposit hasn&apos;t been paid yet, so there is nothing to refund.</Notice>
          </div>
        )}
      </Card>

      <Card className="overflow-hidden">
        <CardHeader title={tenant.last_day ? "Your notice" : "Give notice"} />
        <NoticeForm
          today={todayIST()}
          monthlyRent={tenant.monthly_rent}
          deposit={tenant.deposit_status === "held" ? tenant.deposit_amount : 0}
          maintenanceFee={tenant.maintenance_fee}
          noticeDays={pg.notice_days}
          noticeGivenOn={tenant.notice_given_on}
          lastDay={tenant.last_day}
          unpaidDues={view?.live.unpaidDues ?? 0}
          unbilledElectricity={view?.live.unbilledElectricity ?? 0}
        />
      </Card>
    </>
  );
}
