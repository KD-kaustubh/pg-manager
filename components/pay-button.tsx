"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button, Notice } from "@/components/ui";
import { openCheckout } from "@/lib/razorpay-client";

export function PayButton({ invoiceId, label }: { invoiceId: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "danger" | "success"; text: string } | null>(null);

  async function pay() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/payments/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId }),
      });
      const order = await res.json();
      if (!res.ok) throw new Error(order.error ?? "Could not start the payment");

      const paid = await openCheckout(order, label);
      if (!paid) return; // they closed the payment window

      const v = await fetch("/api/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(paid),
      });
      const body = await v.json();
      if (!v.ok) throw new Error(body.error ?? "Payment could not be confirmed");
      setMessage({ tone: "success", text: "Payment received. Thank you!" });
      router.refresh();
    } catch (e) {
      setMessage({ tone: "danger", text: e instanceof Error ? e.message : "Something went wrong" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <Button size="lg" className="w-full sm:w-auto" onClick={pay} disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ShieldCheck className="size-4" aria-hidden />}
        Pay now
      </Button>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </div>
  );
}
