import { invoiceState } from "@/lib/billing";
import { Badge } from "@/components/ui";

export function InvoiceBadge({ invoice }: { invoice: { status: string; due_date: string } }) {
  const state = invoiceState(invoice);
  if (state === "paid") return <Badge tone="success">Paid</Badge>;
  if (state === "overdue") return <Badge tone="danger">Overdue</Badge>;
  return <Badge tone="warning">Due</Badge>;
}
