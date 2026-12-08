// The provider-neutral part of the data assistant: the tool-calling loop. Pure, so it is unit-tested
// with a fake model. Providers (Claude, then OpenAI through AI Pipe) live in lib/assistant.ts.
import { z } from "zod";

export type ChatTurn = { role: "user" | "assistant"; text: string };
export type ToolCall = { id: string; name: string; input: unknown };
export type ToolResult = { id: string; content: string; isError?: boolean };
export type ModelTurn = { text: string; toolCalls: ToolCall[] };
/** One conversation with one provider; each call sends the previous turn's tool results, if any. */
export type ModelSession = { next(results?: ToolResult[]): Promise<ModelTurn> };
export type ToolDef = {
  name: string;
  description: string;
  schema: z.ZodType;
  run(input: unknown): Promise<unknown>;
};
export type ChatModel = {
  name: string;
  available(): boolean;
  start(input: { system: string; history: ChatTurn[]; question: string; tools: ToolDef[] }): ModelSession;
};
export type Answer = { text: string; used: string[]; model: string };

export const SYSTEM = `You answer questions from the owner or manager of a paying-guest hostel (PG) in India, using only the tools provided.
- Every fact, name and number in your answer must come from a tool result. If the tools cannot answer, say "I can't tell from the data." Never guess.
- Money is in rupees: write it as ₹9,580.50.
- Keep answers short and plain: a sentence or two, or a short list with "- " items. No tables, no markdown headings.
- You can only read data. If asked to change something (mark paid, send a message), say which screen in the app does it.`;

async function runTool(tools: ToolDef[], call: ToolCall): Promise<ToolResult> {
  const tool = tools.find((t) => t.name === call.name);
  if (!tool) return { id: call.id, content: `Unknown tool: ${call.name}`, isError: true };
  const input = tool.schema.safeParse(call.input ?? {});
  if (!input.success) return { id: call.id, content: `Invalid input: ${input.error.issues[0]?.message ?? "bad arguments"}`, isError: true };
  try {
    return { id: call.id, content: JSON.stringify(await tool.run(input.data)) };
  } catch (e) {
    return { id: call.id, content: `Error: ${e instanceof Error ? e.message : String(e)}`, isError: true };
  }
}

/**
 * Asks each available model in turn until one finishes. A model may call tools for up to
 * maxRounds rounds; after that the loop stops instead of running on (and spending) forever.
 */
export async function answerQuestion(
  question: string,
  history: ChatTurn[],
  tools: ToolDef[],
  models: ChatModel[],
  maxRounds = 5,
): Promise<Answer> {
  const failures: string[] = [];
  for (const model of models.filter((m) => m.available())) {
    const used: string[] = [];
    try {
      const session = model.start({ system: SYSTEM, history, question, tools });
      let turn = await session.next();
      for (let round = 0; turn.toolCalls.length; round++) {
        if (round >= maxRounds) {
          return { text: "I couldn't finish that within the limit. Try a narrower question.", used, model: model.name };
        }
        for (const c of turn.toolCalls) if (!used.includes(c.name)) used.push(c.name);
        // independent reads, so they run together; all results go back in one turn
        turn = await session.next(await Promise.all(turn.toolCalls.map((c) => runTool(tools, c))));
      }
      return { text: turn.text.trim() || "I can't tell from the data.", used, model: model.name };
    } catch (e) {
      failures.push(`${model.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (failures.length) console.warn(`assistant: every model failed: ${failures.join("; ")}`);
  throw new Error("The assistant is unavailable right now. Try again in a minute.");
}
