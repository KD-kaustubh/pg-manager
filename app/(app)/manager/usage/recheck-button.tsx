"use client";

import { useState, useTransition } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { recheckUsage } from "./actions";
import { Button } from "@/components/ui";

/** Score every reading again, e.g. after old readings were corrected. */
export function RecheckButton() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await recheckUsage();
            setResult(res.error ?? `Checked. ${res.flagged ? `${res.flagged} unusual month${res.flagged === 1 ? "" : "s"}.` : "Nothing unusual."}`);
          })
        }
      >
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RefreshCw className="size-4" aria-hidden />}
        Check all readings
      </Button>
      {result && (
        <span role="status" className="text-xs text-muted">
          {result}
        </span>
      )}
    </div>
  );
}
