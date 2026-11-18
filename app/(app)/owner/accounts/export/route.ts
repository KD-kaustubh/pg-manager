import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getLedger } from "@/lib/accounts";
import { monthStart } from "@/lib/billing";

function csvCell(v: string | number | null) {
  const s = v === null ? "" : String(v);
  // quote everything, and stop spreadsheet formula injection from tenant names
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function GET(request: Request) {
  const session = await getSession();
  if (!session || session.role !== "owner") return NextResponse.json({ error: "Owners only" }, { status: 403 });

  const m = new URL(request.url).searchParams.get("month") ?? "";
  const month = monthStart(/^\d{4}-\d{2}$/.test(m) ? m : new Date());
  const { rows } = await getLedger(month);

  const header = ["Tenant", "Room", "Rent", "Electricity", "Total", "Status", "Due date", "Paid at", "Razorpay payment ID"];
  const lines = [
    header.map(csvCell).join(","),
    ...rows.map((r) =>
      [r.tenantName, r.room, r.rent, r.electricity, r.total, r.state, r.dueDate, r.paidAt, r.paymentId].map(csvCell).join(","),
    ),
  ];

  return new NextResponse("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="rent-${month.slice(0, 7)}.csv"`,
    },
  });
}
