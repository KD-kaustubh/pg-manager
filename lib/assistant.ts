import "server-only";
import { z } from "zod";
import { answerQuestion, type ChatModel, type ChatTurn, type ToolDef } from "@/lib/assistant-core";
import { getLedger } from "@/lib/accounts";
import { addDays, monthStart, round2, todayIST } from "@/lib/billing";
import { getProfit } from "@/lib/profit";
import { createClient } from "@/lib/supabase/server";

// The "Ask your PG" assistant: read-only tools over the PG's own data, answered by OpenAI models
// through AI Pipe (a second model is the backup). Every tool runs through the signed-in user's Supabase
// client, so row level security limits it to their own PG; the model never writes SQL.

const MAX_ROWS = 200;
const TIMEOUT_MS = 60_000;
const Month = z.string().regex(/^\d{4}-\d{2}$/, "month must look like 2026-11");

/** JSON Schema for a tool's input, as both providers expect it. */
function inputSchema(schema: z.ZodType) {
  const json = z.toJSONSchema(schema) as Record<string, unknown>;
  delete json.$schema; // the APIs want the schema object only
  return json as { type: "object"; [key: string]: unknown };
}

type Q = Awaited<ReturnType<typeof createClient>>;

/** Queries fetch one row more than they show, so the model can be told a list is not complete. */
function capped<T>(rows: T[]) {
  return rows.length > MAX_ROWS ? { rows: rows.slice(0, MAX_ROWS), more: true, note: `Only the first ${MAX_ROWS} are shown.` } : rows;
}
const one = <T,>(v: T | T[] | null | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

function tools(supabase: Q): ToolDef[] {
  return [
    {
      name: "unpaid_bills",
      description: "Rent bills not fully paid yet: tenant, room, month, total, amount still owed, due date and whether it is overdue. Optionally for one month.",
      schema: z.strictObject({ month: Month.optional().describe("YYYY-MM; omit for every month") }),
      async run(input) {
        const { month } = input as { month?: string };
        let q = supabase
          .from("invoices")
          .select("month, total, due_date, tenants(full_name, rooms(number)), payments(amount, status)")
          .eq("status", "due")
          .order("due_date")
          .limit(MAX_ROWS + 1);
        if (month) q = q.eq("month", `${month}-01`);
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        const today = todayIST();
        return capped((data ?? []).map((i) => {
          const t = one(i.tenants as unknown as { full_name: string; rooms: { number: string } | null });
          const paid = ((i.payments ?? []) as { amount: number; status: string }[])
            .filter((p) => p.status === "captured")
            .reduce((s, p) => s + Number(p.amount), 0);
          return { tenant: t?.full_name, room: t?.rooms?.number, month: i.month, total: Number(i.total), owed: round2(Number(i.total) - paid), due_date: i.due_date, overdue: i.due_date < today };
        }));
      },
    },
    {
      name: "occupancy",
      description: "Beds in the PG: how many are filled, which are vacant (room, bed, type), and who is leaving soon with their last day.",
      schema: z.strictObject({}),
      async run() {
        const { data, error } = await supabase.from("rooms").select("number, sharing, ac, beds(label, tenants(full_name, last_day))").order("number");
        if (error) throw new Error(error.message);
        const beds = (data ?? []).flatMap((r) =>
          ((r.beds ?? []) as { label: string; tenants: unknown }[]).map((b) => ({ room: r.number, bed: b.label, ac: r.ac, sharing: r.sharing, tenant: one(b.tenants as { full_name: string; last_day: string | null } | null) })),
        );
        return {
          beds: beds.length,
          occupied: beds.filter((b) => b.tenant).length,
          vacant: beds.filter((b) => !b.tenant).map((b) => ({ room: b.room, bed: b.bed, type: `${b.sharing}-sharing ${b.ac ? "AC" : "non-AC"}` })),
          leaving: beds.filter((b) => b.tenant?.last_day).map((b) => ({ room: b.room, tenant: b.tenant!.full_name, last_day: b.tenant!.last_day })),
        };
      },
    },
    {
      name: "electricity_usage",
      description: "Electricity units used per room per month, with the days people stayed (to compare use per person). Optionally one room; up to the last 12 months.",
      schema: z.strictObject({
        room: z.string().max(10).optional().describe("room number, e.g. 103"),
        months: z.number().int().min(1).max(12).optional().describe("how many recent months, default 6"),
      }),
      async run(input) {
        const { room, months = 6 } = input as { room?: string; months?: number };
        const since = monthStart(addDays(todayIST(), -31 * months));
        const { data: rooms } = await supabase.from("rooms").select("id, number");
        const number = new Map((rooms ?? []).map((r) => [r.id, r.number as string]));
        let q = supabase.from("room_usage").select("room_id, month, units, occupant_days").gte("month", since).order("month", { ascending: false }).limit(MAX_ROWS + 1);
        if (room) {
          const id = (rooms ?? []).find((r) => r.number === room)?.id;
          if (!id) return { error: `There is no room ${room}.` };
          q = q.eq("room_id", id);
        }
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        return capped((data ?? []).map((u) => ({ room: number.get(u.room_id), month: u.month, units: Number(u.units), occupant_days: u.occupant_days })));
      },
    },
    {
      name: "usage_alerts",
      description: "Months where a room used far more electricity than its own history, with expected units, the anomaly score and the owner's verdict (open, real, expected).",
      schema: z.strictObject({ status: z.enum(["open", "real", "expected"]).optional() }),
      async run(input) {
        const { status } = input as { status?: string };
        let q = supabase.from("usage_alerts").select("month, units, expected_units, score, status, rooms(number)").order("month", { ascending: false }).limit(MAX_ROWS + 1);
        if (status) q = q.eq("status", status);
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        return capped((data ?? []).map((a) => ({ room: one(a.rooms as unknown as { number: string })?.number, month: a.month, units: Number(a.units), expected_units: Number(a.expected_units), score: Number(a.score), status: a.status })));
      },
    },
    {
      name: "open_complaints",
      description: "Complaints not resolved yet: room, tenant, category, status, when raised and what it says.",
      schema: z.strictObject({}),
      async run() {
        const { data, error } = await supabase
          .from("complaints")
          .select("category, description, status, created_at, tenants(full_name), rooms(number)")
          .neq("status", "resolved")
          .order("created_at", { ascending: false })
          .limit(MAX_ROWS + 1);
        if (error) throw new Error(error.message);
        return capped((data ?? []).map((c) => ({
          room: one(c.rooms as unknown as { number: string })?.number,
          tenant: one(c.tenants as unknown as { full_name: string })?.full_name,
          category: c.category,
          status: c.status,
          raised: c.created_at,
          text: String(c.description ?? "").slice(0, 200),
        })));
      },
    },
    {
      name: "month_summary",
      description: "Money for one month: rent and electricity billed, collected and still to collect, overdue, deposits held, and income, expenses and profit.",
      schema: z.strictObject({ month: Month.optional().describe("YYYY-MM; omit for the current month") }),
      async run(input) {
        const { month } = input as { month?: string };
        const m = month ? `${month}-01` : monthStart(todayIST());
        const [{ totals }, [profit]] = await Promise.all([getLedger(m), getProfit(m, 1)]);
        return { month: m, ...totals, income: profit?.income, expenses: profit?.expenses, profit: profit?.profit };
      },
    },
  ];
}

// ---------------------------------------------------------------- OpenAI through AI Pipe
const aiPipeToken = () => (process.env.AI_PIPE || process.env.AIPIPE_TOKEN || "").trim();
type OpenAiMessage = { role: string; content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[]; tool_call_id?: string };

/** An OpenAI chat model reached through AI Pipe, with function calling for the tools. */
function openaiViaAiPipe(model: string): ChatModel {
  return {
    name: `${model} (AI Pipe)`,
    available: () => Boolean(aiPipeToken()),
    start({ system, history, question, tools }) {
      const defs = tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: inputSchema(t.schema) } }));
      const messages: OpenAiMessage[] = [{ role: "system", content: system }, ...history.map((h) => ({ role: h.role, content: h.text })), { role: "user", content: question }];
      return {
        async next(results) {
          for (const r of results ?? []) messages.push({ role: "tool", tool_call_id: r.id, content: r.content });
          const res = await fetch("https://aipipe.org/openai/v1/chat/completions", {
            method: "POST",
            headers: { Authorization: `Bearer ${aiPipeToken()}`, "Content-Type": "application/json" },
            signal: AbortSignal.timeout(TIMEOUT_MS),
            body: JSON.stringify({ model, messages, tools: defs }),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const msg = ((await res.json())?.choices?.[0]?.message ?? null) as OpenAiMessage | null;
          if (!msg) throw new Error("empty reply");
          messages.push(msg);
          return {
            text: msg.content ?? "",
            // unparseable arguments are passed on as text, so input validation reports them to the model
            toolCalls: (msg.tool_calls ?? []).map((c) => ({ id: c.id, name: c.function.name, input: parseArgs(c.function.arguments) })),
          };
        },
      };
    },
  };
}

/** Tried in this order; the second takes over if the first fails. */
const MODELS = [openaiViaAiPipe("gpt-5-mini"), openaiViaAiPipe("gpt-4.1-mini")];

function parseArgs(raw: string): unknown {
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return raw;
  }
}

export function assistantConfigured() {
  return MODELS.some((m) => m.available());
}

/** Answer one question about the caller's PG. The caller must already be signed in as staff. */
export async function askAssistant(question: string, history: ChatTurn[]) {
  const supabase = await createClient();
  return answerQuestion(question, history, tools(supabase), MODELS);
}
