import { describe, expect, it } from "vitest";
import { z } from "zod";
import { answerQuestion, type ChatModel, type ModelTurn, type ToolDef, type ToolResult } from "../lib/assistant-core";

/** A fake model that plays back scripted turns and records the tool results it was given. */
function fakeModel(name: string, turns: (ModelTurn | Error)[], seen: ToolResult[][] = []): ChatModel {
  return {
    name,
    available: () => true,
    start: () => {
      let i = 0;
      return {
        async next(results) {
          if (results) seen.push(results);
          const t = turns[Math.min(i++, turns.length - 1)];
          if (t instanceof Error) throw t;
          return t;
        },
      };
    },
  };
}

const tools: ToolDef[] = [
  {
    name: "unpaid_bills",
    description: "Bills not yet paid",
    schema: z.strictObject({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }),
    run: async () => [{ tenant: "Rohan", owed: 9580.5 }],
  },
  { name: "broken", description: "Always fails", schema: z.strictObject({}), run: async () => Promise.reject(new Error("database down")) },
];

const call = (name: string, input: unknown = {}, id = name) => ({ text: "", toolCalls: [{ id, name, input }] });
const done = (text: string): ModelTurn => ({ text, toolCalls: [] });

describe("data assistant loop", () => {
  it("runs the tools the model asks for and returns its answer with the tools used", async () => {
    const seen: ToolResult[][] = [];
    const a = await answerQuestion("Who hasn't paid?", [], tools, [fakeModel("m", [call("unpaid_bills"), done("Rohan owes ₹9,580.50.")], seen)]);
    expect(a).toEqual({ text: "Rohan owes ₹9,580.50.", used: ["unpaid_bills"], model: "m" });
    expect(JSON.parse(seen[0][0].content)).toEqual([{ tenant: "Rohan", owed: 9580.5 }]);
  });

  it("refuses unknown tools and bad input instead of running anything", async () => {
    const seen: ToolResult[][] = [];
    await answerQuestion("q", [], tools, [
      fakeModel("m", [call("drop_table"), call("unpaid_bills", { month: "last month" }), done("ok")], seen),
    ]);
    expect(seen[0][0]).toMatchObject({ isError: true, content: expect.stringContaining("Unknown tool") });
    expect(seen[1][0]).toMatchObject({ isError: true, content: expect.stringContaining("Invalid input") });
  });

  it("reports a failing tool back to the model as an error", async () => {
    const seen: ToolResult[][] = [];
    await answerQuestion("q", [], tools, [fakeModel("m", [call("broken"), done("Sorry.")], seen)]);
    expect(seen[0][0]).toEqual({ id: "broken", content: "Error: database down", isError: true });
  });

  it("stops after a fixed number of tool rounds", async () => {
    const a = await answerQuestion("q", [], tools, [fakeModel("m", [call("unpaid_bills")])], 3);
    expect(a.text).toMatch(/couldn't finish/i);
    expect(a.used).toEqual(["unpaid_bills"]);
  });

  it("falls back to the next model when one fails", async () => {
    const a = await answerQuestion("q", [], tools, [fakeModel("first", [new Error("rate limited")]), fakeModel("second", [done("Answer.")])]);
    expect(a.model).toBe("second");
  });

  it("says the assistant is unavailable when every model fails", async () => {
    await expect(answerQuestion("q", [], tools, [fakeModel("only", [new Error("down")])])).rejects.toThrow(/unavailable/i);
  });
});
