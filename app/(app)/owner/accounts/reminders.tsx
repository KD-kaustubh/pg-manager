"use client";

import { useState, useTransition } from "react";
import { BellRing, Loader2 } from "lucide-react";
import { sendReminders } from "./actions";
import { Button } from "@/components/ui";

export function SendReminders({ unpaid }: { unpaid: number }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<string | null>(null);
  if (unpaid === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await sendReminders();
            setResult(
              res.error
                ? res.error
                : res.sent
                  ? `Reminder sent to ${res.sent} tenant${res.sent === 1 ? "" : "s"}.`
                  : "Everyone with an unpaid bill was already reminded today.",
            );
          })
        }
      >
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <BellRing className="size-4" aria-hidden />}
        Remind {unpaid} unpaid
      </Button>
      {result && <span className="text-xs text-muted">{result}</span>}
    </div>
  );
}
