import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

/**
 * Calm in-shell panel shown when a signed-in non-admin opens an admin-only
 * Places page. The proxy answers the same document with a real 403 status.
 */
export function AdminOnlyPanel() {
  return (
    <div className="mx-auto w-full max-w-lg px-6 py-16">
      <section className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <LockKeyhole className="size-5" strokeWidth={1.5} aria-hidden />
        </div>
        <h1 className="mt-4 font-heading text-2xl font-semibold tracking-tight">
          Only admins can manage places
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          You can still use every place you belong to day to day. Ask an admin
          if you need a place&apos;s settings changed.
        </p>
        <Link
          href="/"
          className={buttonVariants({ variant: "outline", className: "mt-6 h-9 px-4" })}
        >
          Back to Overview
        </Link>
      </section>
    </div>
  );
}