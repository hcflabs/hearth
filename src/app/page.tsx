import { ArrowRight, Flame } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export default function Home() {
  const appName = process.env.NEXT_PUBLIC_APP_NAME || "Hearth";

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-6 py-16">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_0%,oklch(0.92_0.06_85/0.75),transparent_70%)]"
      />
      <section className="relative w-full max-w-md rounded-3xl border border-border bg-card p-8 text-center shadow-[0_24px_60px_-32px_oklch(0.52_0.13_42/0.45)]">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <Flame className="size-6" strokeWidth={1.5} aria-hidden />
        </div>
        <p className="mt-4 text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
          {appName}
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Welcome home.
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Everything your household owns, cares for, and works on — in one calm
          place.
        </p>
        <a
          href="/login"
          className={buttonVariants({ size: "lg", className: "mt-6 gap-2" })}
        >
          Sign in
          <ArrowRight className="size-4" strokeWidth={1.5} aria-hidden />
        </a>
      </section>
    </main>
  );
}
