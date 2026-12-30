import Link from "next/link";
import type { ReactNode } from "react";
import { Flame } from "lucide-react";

interface AuthShellProps {
  children: ReactNode;
  title?: string;
  description: string;
}

/**
 * Centered warm card on the cream canvas used by /login and /signup.
 * No app navigation and no marketing imagery.
 */
export function AuthShell({
  children,
  title = "Welcome home.",
  description,
}: AuthShellProps) {
  const appName = process.env.NEXT_PUBLIC_APP_NAME || "Hearth";

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-6 py-16">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,oklch(0.92_0.06_85/0.45),transparent_60%)]"
      />
      <section className="relative w-full max-w-sm rounded-[1rem] border border-border bg-card p-8 shadow-[0_24px_60px_-32px_oklch(0.52_0.13_42/0.35)]">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-foreground"
        >
          <span className="flex size-8 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Flame className="size-4" strokeWidth={1.5} aria-hidden />
          </span>
          <span className="font-heading text-lg font-semibold tracking-tight">
            {appName}
          </span>
        </Link>
        <h1 className="mt-6 font-heading text-3xl font-semibold tracking-tight">
          {title}
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {description}
        </p>
        <div className="mt-6">{children}</div>
      </section>
    </main>
  );
}
