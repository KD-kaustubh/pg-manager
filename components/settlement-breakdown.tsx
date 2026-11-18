import { formatINR } from "@/lib/billing";
import type { Deduction, Settlement } from "@/lib/settlement";
import { cn } from "@/components/ui";

type Props = {
  calc: Settlement;
  deposit: number;
  maintenanceFee: number;
  noticeDaysRequired: number;
  noticeDaysGiven: number;
  otherDeductions?: Deduction[];
  /** Shown instead of an amount while the final electricity bill is not known yet. */
  electricityPending?: boolean;
  /** "Refund" once the numbers are final, "Estimated refund" before that. */
  estimate?: boolean;
};

function Row({ label, hint, amount, sign }: { label: string; hint?: string; amount: string; sign?: "minus" | "plus" }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-2.5 sm:px-5">
      <div className="min-w-0">
        <div className="text-sm">{label}</div>
        {hint && <div className="text-xs text-muted">{hint}</div>}
      </div>
      <div className={cn("tabular shrink-0 text-sm", sign === "plus" && "text-success")}>
        {sign === "minus" ? "− " : sign === "plus" ? "+ " : ""}
        {amount}
      </div>
    </div>
  );
}

/** The deposit refund worked out line by line, the same for tenants and staff. */
export function SettlementBreakdown({
  calc,
  deposit,
  maintenanceFee,
  noticeDaysRequired,
  noticeDaysGiven,
  otherDeductions = [],
  electricityPending,
  estimate,
}: Props) {
  const owes = calc.refund < 0;
  return (
    <div className="divide-y divide-border">
      <Row label="Deposit paid" hint={deposit === 0 ? "The deposit was never received" : undefined} amount={formatINR(deposit)} />
      <Row label="Maintenance charge" hint="Never refunded" amount={formatINR(maintenanceFee)} sign="minus" />
      {calc.shortNoticeDays > 0 ? (
        <Row
          label={`Short notice: ${calc.shortNoticeDays} day${calc.shortNoticeDays === 1 ? "" : "s"}`}
          hint={
            calc.shortNoticeWaived
              ? `${noticeDaysGiven} of ${noticeDaysRequired} days' notice given. Charge waived.`
              : `${noticeDaysGiven} of ${noticeDaysRequired} days' notice given. Rent is charged for the missing days.`
          }
          amount={formatINR(calc.shortNoticeAmount)}
          sign="minus"
        />
      ) : (
        <Row label="Short notice" hint={`Full ${noticeDaysRequired} days' notice given`} amount={formatINR(0)} />
      )}
      {calc.unpaidDues > 0 && <Row label="Unpaid bills" amount={formatINR(calc.unpaidDues)} sign="minus" />}
      {electricityPending && calc.unbilledElectricity === 0 ? (
        <Row label="Final electricity bill" hint="Waiting for the room's meter reading" amount="Not known yet" />
      ) : (
        calc.unbilledElectricity > 0 && (
          <Row label="Final electricity bill" hint="Their share for the days they stayed" amount={formatINR(calc.unbilledElectricity)} sign="minus" />
        )
      )}
      {otherDeductions.map((d, i) => (
        <Row key={i} label={d.label} amount={formatINR(d.amount)} sign="minus" />
      ))}
      {calc.rentCredit > 0 && (
        <Row label="Rent paid for days not stayed" hint="Given back" amount={formatINR(calc.rentCredit)} sign="plus" />
      )}
      <div className="flex items-center justify-between gap-4 bg-surface-2/60 px-4 py-3 sm:px-5">
        <div className="text-sm font-semibold">
          {owes ? "Tenant owes" : estimate ? "Estimated refund" : "Refund"}
          {estimate && electricityPending && !owes && <span className="font-normal text-muted"> (before electricity)</span>}
        </div>
        <div className={cn("tabular text-lg font-semibold", owes ? "text-danger" : "text-success")}>
          {formatINR(owes ? calc.tenantOwes : calc.refund)}
        </div>
      </div>
    </div>
  );
}
