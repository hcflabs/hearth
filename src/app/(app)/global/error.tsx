"use client";

import Link from "next/link";
import { AlertCircle } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";

export default function GlobalViewError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <section
        role="alert"
        className="mt-10 rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10"
      >
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <AlertCircle className="size-5" strokeWidth={1.5} aria-hidden />
        </div>
        <h1 className="mt-4 font-heading text-xl font-semibold text-foreground">
          We couldn&apos;t load everything just now
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
          Your properties are still safe — this view just had trouble gathering them. Give it
          another try in a moment.
        </p>
        {process.env.NODE_ENV !== "production" ? (
          <p className="mx-auto mt-3 max-w-md break-words text-xs text-muted-foreground">
            {error.message}
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <Button size="lg" onClick={() => reset()}>
            Try again
          </Button>
          <Link
            href="/"
            className={buttonVariants({ variant: "outline", size: "lg" })}
          >
            Back to overview
          </Link>
        </div>
      </section>
    </div>
  );
}
