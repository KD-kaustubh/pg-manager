"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2, Send } from "lucide-react";
import { ask } from "./actions";
import { Button, Card, cn } from "@/components/ui";

type Message = { role: "user" | "assistant"; text: string; used?: string[]; error?: boolean };

const TOOL_LABEL: Record<string, string> = {
  unpaid_bills: "unpaid bills",
  occupancy: "beds",
  electricity_usage: "electricity readings",
  usage_alerts: "usage alerts",
  open_complaints: "complaints",
  month_summary: "accounts",
};

const SUGGESTIONS = ["Who hasn't paid this month?", "Which beds are free?", "Any unusual electricity use?", "How did we do last month?"];

export function AssistantChat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [left, setLeft] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);

  // braces matter: newer browsers return a Promise from scrollIntoView, which React must not get back
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages, pending]);

  function send(question: string) {
    const q = question.trim();
    if (!q || pending) return;
    // only real answers go back as context, not errors
    const history = messages.filter((m) => !m.error).slice(-10).map(({ role, text }) => ({ role, text }));
    setMessages((m) => [...m, { role: "user", text: q }]);
    setDraft("");
    start(async () => {
      const res = await ask({ question: q, history });
      setMessages((m) => [...m, res.error ? { role: "assistant", text: res.error, error: true } : { role: "assistant", text: res.text ?? "", used: res.used }]);
      if (typeof res.remaining === "number") setLeft(res.remaining);
    });
  }

  return (
    <Card className="flex min-h-[60vh] flex-col">
      <div className="flex-1 space-y-4 p-4 sm:p-5" aria-live="polite">
        {messages.length === 0 && (
          <div>
            <p className="text-sm text-muted">Ask about rent, beds, electricity, complaints or money. Answers come only from your PG&apos;s data.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <Button key={s} variant="secondary" size="sm" onClick={() => send(s)}>
                  {s}
                </Button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={cn("max-w-[42rem]", m.role === "user" && "ml-auto")}>
            <div
              className={cn(
                "rounded-xl px-4 py-3 text-sm whitespace-pre-wrap",
                m.role === "user" ? "bg-primary text-primary-fg" : m.error ? "bg-danger-soft text-danger" : "bg-surface-2",
              )}
            >
              {m.text}
            </div>
            {m.used && m.used.length > 0 && (
              <p className="mt-1 text-xs text-muted">Checked: {m.used.map((u) => TOOL_LABEL[u] ?? u).join(", ")}</p>
            )}
          </div>
        ))}
        {pending && (
          <p className="flex items-center gap-2 text-sm text-muted">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Checking the data…
          </p>
        )}
        <div ref={end} />
      </div>
      <form
        className="flex gap-2 border-t border-border p-3 sm:p-4"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <label htmlFor="question" className="sr-only">
          Your question
        </label>
        <input
          id="question"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={500}
          placeholder="e.g. Who is leaving this month?"
          className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-surface px-3.5 text-sm placeholder:text-muted focus:border-primary focus:outline-hidden focus:ring-4 focus:ring-[var(--ring)]"
        />
        <Button type="submit" disabled={pending || draft.trim().length < 3} aria-label="Ask">
          <Send className="size-4" aria-hidden />
          <span className="hidden sm:inline">Ask</span>
        </Button>
      </form>
      {left !== null && <p className="px-4 pb-3 text-xs text-muted sm:px-5">{left} questions left today.</p>}
    </Card>
  );
}
