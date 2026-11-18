"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button, Field, Input, Notice } from "@/components/ui";
import { ShimmerButton } from "@/components/magicui/shimmer-button";

const DEMO = [
  { label: "Owner", email: "owner@pg.test" },
  { label: "Manager", email: "manager@pg.test" },
  { label: "Tenant", email: "tenant2@pg.test" },
];

export function LoginForm({ showDemo }: { showDemo: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const { error } = await createClient().auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setError(error.message === "Invalid login credentials" ? "Wrong email or password." : error.message);
      setLoading(false);
      return;
    }
    router.replace("/");
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <form onSubmit={signIn} className="space-y-4">
        <Field label="Email">
          <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <Input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        {error && <Notice tone="danger">{error}</Notice>}
        <ShimmerButton type="submit" className="h-12 w-full text-base" disabled={loading}>
          {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
          Sign in
        </ShimmerButton>
      </form>

      {showDemo && (
        <div className="rounded-xl border border-dashed border-border p-3.5">
          <p className="mb-2 text-xs text-muted">
            Demo accounts (password <code className="font-mono">password123</code>):
          </p>
          <div className="flex flex-wrap gap-2">
            {DEMO.map((d) => (
              <Button
                key={d.email}
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setEmail(d.email);
                  setPassword("password123");
                }}
              >
                {d.label}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
