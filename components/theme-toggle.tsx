"use client";

import { useEffect, useState } from "react";
import { Moon, Sun, SunMoon } from "lucide-react";
import { cn } from "@/components/ui";

type Theme = "light" | "dark";

/** Runs in <head> before the first paint: the saved choice, else the device setting. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}`;

/** Switches between the light and dark theme and remembers the choice on this device. */
export function ThemeToggle({ withLabel = false, tone = "panel" }: { withLabel?: boolean; tone?: "panel" | "page" }) {
  // unknown until mounted, because the server cannot see the saved choice
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light"), []);

  const next: Theme = theme === "dark" ? "light" : "dark";
  const Icon = theme === null ? SunMoon : theme === "dark" ? Sun : Moon;
  const label = `Switch to ${next} theme`;

  return (
    <button
      type="button"
      onClick={() => {
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem("theme", next);
        } catch {}
        setTheme(next);
      }}
      aria-label={withLabel ? undefined : label}
      title={label}
      className={cn(
        withLabel ? "flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2 text-sm" : "grid size-11 shrink-0 place-items-center rounded-xl",
        tone === "panel" ? "text-panel-muted hover:bg-white/10 hover:text-panel-text" : "border border-border text-muted hover:bg-surface-2 hover:text-text",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
      )}
    >
      <Icon className="size-4" aria-hidden />
      {withLabel && <span>{theme === "dark" ? "Light theme" : "Dark theme"}</span>}
    </button>
  );
}
