import { monthLabel } from "@/lib/billing";

export type UsagePoint = { month: string; units: number; flagged: boolean };

const W = 280;
const H = 96;
const PAD = { top: 6, bottom: 18 };

/** One room's units per month as bars; months flagged as unusual are drawn in the warning colour. */
export function UsageChart({ room, data }: { room: string; data: UsagePoint[] }) {
  const max = Math.max(1, ...data.map((d) => d.units));
  const band = W / Math.max(1, data.length);
  const bar = Math.min(22, band * 0.62);
  const plotH = H - PAD.top - PAD.bottom;
  const summary = data.map((d) => `${monthLabel(d.month)}: ${Math.round(d.units)} units${d.flagged ? " (unusual)" : ""}`).join("; ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Room ${room} electricity use. ${summary}`}>
      <line x1="0" x2={W} y1={H - PAD.bottom} y2={H - PAD.bottom} stroke="var(--border)" />
      {data.map((d, i) => {
        const h = Math.max(2, (d.units / max) * plotH);
        const x = i * band + (band - bar) / 2;
        return (
          <g key={d.month}>
            <rect
              x={x}
              y={H - PAD.bottom - h}
              width={bar}
              height={h}
              rx="3"
              fill={d.flagged ? "var(--warning)" : "var(--primary)"}
              opacity={d.flagged ? 1 : 0.55}
            />
            <text x={x + bar / 2} y={H - 4} textAnchor="middle" fontSize="10" fill="var(--muted)">
              {monthLabel(d.month).slice(0, 3)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
