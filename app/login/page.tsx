import { BedDouble, IndianRupee, Zap } from "lucide-react";
import { Kolam, KolamMark } from "@/components/kolam";
import { LoginForm } from "./login-form";
import { ThemeToggle } from "@/components/theme-toggle";

const POINTS = [
  { icon: IndianRupee, text: "Tenants pay rent online, and you see who has paid." },
  { icon: Zap, text: "One meter reading per room, split fairly between roommates." },
  { icon: BedDouble, text: "Every empty bed in view, and a page that fills it." },
];

export default function LoginPage() {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      {/* brand panel: the kolam is the one showpiece moment */}
      <section className="relative hidden overflow-hidden bg-panel p-12 text-panel-text lg:flex lg:flex-col">
        <div aria-hidden className="kolam-dots absolute inset-0 text-white/[0.05]" />
        <div className="relative flex items-center gap-2.5">
          <span className="grid size-10 place-items-center rounded-xl bg-accent text-accent-fg">
            <KolamMark className="size-7" />
          </span>
          <span className="font-display text-lg font-bold">PG Manager</span>
        </div>

        {/* the kolam sits large in the corner, partly off the panel, behind the words */}
        <Kolam n={5} className="absolute -right-36 -bottom-36 size-[26rem] text-panel-muted" duration={2.8} />

        <div className="relative my-auto">
          <div className="max-w-lg">
            <h1 className="text-5xl leading-[1.02] font-extrabold tracking-tight xl:text-6xl">Run your PG without the registers.</h1>
            <ul className="mt-8 max-w-xs space-y-4">
              {POINTS.map(({ icon: Icon, text }) => (
                <li key={text} className="flex gap-3 text-[15px] text-panel-muted">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/10 text-accent">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="pt-1">{text}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <p className="relative max-w-[15rem] text-sm text-panel-muted">
          The kolam at a Tamil doorstep says welcome home. One login for tenants, managers and owners.
        </p>
      </section>

      <section className="relative flex items-center justify-center px-5 py-10">
        <div className="absolute top-4 right-4">
          <ThemeToggle tone="page" />
        </div>
        <div className="w-full max-w-sm">
          <div className="mb-10 flex items-center gap-2.5 lg:hidden">
            <span className="grid size-10 place-items-center rounded-xl bg-panel text-accent">
              <KolamMark className="size-7" />
            </span>
            <span className="font-display text-lg font-bold">PG Manager</span>
          </div>
          <h2 className="text-3xl font-bold">Sign in</h2>
          <p className="mt-1.5 mb-7 text-sm text-muted">Tenants, managers and owners all sign in here.</p>
          <LoginForm showDemo={process.env.NODE_ENV !== "production" || process.env.SHOW_DEMO_LOGINS === "true"} />
        </div>
      </section>
    </div>
  );
}
