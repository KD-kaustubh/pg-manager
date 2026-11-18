"use client";

import { useState } from "react";
import { formatRupees } from "@/lib/billing";

export type ProfitPoint = { label: string; income: number; expenses: number };

const W = 640;
const H = 220;
const PAD = { top: 12, right: 8, bottom: 26, left: 48 };
const BAR = 16;
const GAP = 2; // surface gap between the two bars of a month

/** Round the axis top up to a tidy number (1, 2 or 5 times a power of ten). */
function niceMax(v: number) {
  if (v <= 0) return 1000;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

const compact = (v: number) => (v >= 100000 ? `₹${+(v / 100000).toFixed(1)}L` : v >= 1000 ? `₹${+(v / 1000).toFixed(0)}k` : `₹${v}`);

/** Top-rounded bar anchored to the baseline. */
function bar(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, h, w / 2);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

/** Income and expenses side by side for each month, on one shared rupee axis. */
export function ProfitChart({ data }: { data: ProfitPoint[] }) {
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(...data.flatMap((d) => [d.income, d.expenses])));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const band = plotW / data.length;
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const a = active !== null ? data[active] : null;

  return (
    <div className="viz-root">
      <div className="mb-2 flex items-center gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: "var(--series-1)" }} />
          Income
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: "var(--series-2)" }} />
          Expenses
        </span>
      </div>

      <div className="relative" onMouseLeave={() => setActive(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Income and expenses for each month. The same figures are in the table below.">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={1} />
              <text x={PAD.left - 6} y={y(t) + 3.5} textAnchor="end" fontSize={11} fill="var(--muted)" className="tabular">
                {compact(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = PAD.left + band * i + band / 2;
            return (
              <g key={d.label}>
                {active === i && <rect x={PAD.left + band * i + 2} y={PAD.top} width={band - 4} height={plotH} rx={4} fill="var(--surface-2)" />}
                <path d={bar(cx - BAR - GAP / 2, y(d.income), BAR, y(0) - y(d.income))} fill="var(--series-1)" />
                <path d={bar(cx + GAP / 2, y(d.expenses), BAR, y(0) - y(d.expenses))} fill="var(--series-2)" />
                <text x={cx} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--muted)">
                  {d.label}
                </text>
                {/* hit target wider than the bars; also reachable by keyboard */}
                <rect
                  x={PAD.left + band * i}
                  y={PAD.top}
                  width={band}
                  height={plotH + PAD.bottom}
                  fill="transparent"
                  tabIndex={0}
                  role="button"
                  aria-label={`${d.label}: income ${formatRupees(d.income)}, expenses ${formatRupees(d.expenses)}, profit ${formatRupees(d.income - d.expenses)}`}
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  onClick={() => setActive(i)}
                  style={{ outline: "none" }}
                />
              </g>
            );
          })}
        </svg>

        {a && active !== null && (
          <div
            className="pointer-events-none absolute top-1 z-10 w-44 -translate-x-1/2 rounded-lg border border-border bg-surface p-2.5 text-xs shadow-lg"
            style={{ left: `clamp(5.5rem, ${((PAD.left + band * active + band / 2) / W) * 100}%, calc(100% - 5.5rem))` }}
          >
            <div className="mb-1.5 font-semibold">{a.label}</div>
            <div className="tabular space-y-1">
              <div className="flex justify-between gap-3">
                <span className="flex items-center gap-1.5 text-muted">
                  <span className="size-2 rounded-sm" style={{ background: "var(--series-1)" }} />
                  Income
                </span>
                {formatRupees(a.income)}
              </div>
              <div className="flex justify-between gap-3">
                <span className="flex items-center gap-1.5 text-muted">
                  <span className="size-2 rounded-sm" style={{ background: "var(--series-2)" }} />
                  Expenses
                </span>
                {formatRupees(a.expenses)}
              </div>
              <div className="flex justify-between gap-3 border-t border-border pt-1 font-medium">
                <span>{a.income - a.expenses < 0 ? "Loss" : "Profit"}</span>
                {formatRupees(Math.abs(a.income - a.expenses))}
              </div>
            </div>
          </div>
        )}
      </div>

      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-muted hover:text-text">Show as a table</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="tabular w-full">
            <thead className="text-left text-muted">
              <tr className="border-b border-border">
                <th className="py-1.5 pr-3 font-medium">Month</th>
                <th className="px-3 py-1.5 text-right font-medium">Income</th>
                <th className="px-3 py-1.5 text-right font-medium">Expenses</th>
                <th className="py-1.5 pl-3 text-right font-medium">Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.map((d) => (
                <tr key={d.label}>
                  <td className="py-1.5 pr-3">{d.label}</td>
                  <td className="px-3 py-1.5 text-right">{formatRupees(d.income)}</td>
                  <td className="px-3 py-1.5 text-right">{formatRupees(d.expenses)}</td>
                  <td className="py-1.5 pl-3 text-right font-medium">{formatRupees(d.income - d.expenses)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
