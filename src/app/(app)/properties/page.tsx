import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ArrowRight, Flame, Home } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionActor } from "@/server/auth/actor";
import { listPropertySummaries } from "@/server/services/properties";
import { PropertyForm } from "@/components/properties/property-form";
import {
  formatPropertyAddress,
  propertyKindLabel,
  propertyRoleLabel,
} from "@/lib/properties";

export const metadata = {
  title: `Properties · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "Hearth";

function PropertiesHeader() {
  return (
    <header className="border-b border-border/70 bg-background/80">
      <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between px-6 sm:px-8">
        <Link href="/properties" className="inline-flex items-center gap-2 text-foreground">
          <span className="flex size-8 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Flame className="size-4" strokeWidth={1.5} aria-hidden />
          </span>
          <span className="font-heading text-lg font-semibold tracking-tight">{APP_NAME}</span>
        </Link>
        <span aria-current="page" className="text-sm font-medium text-foreground">
          Properties
        </span>
      </div>
    </header>
  );
}

function PropertiesSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <div
            key={item}
            className="space-y-4 rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10"
          >
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-8 w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}

async function PropertiesContent() {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const summaries = await listPropertySummaries(actor);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-2xl">
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
            Your places
          </p>
          <h1 className="mt-2 font-heading text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Places you keep
          </h1>
          <p className="mt-3 text-pretty text-sm leading-6 text-muted-foreground">
            Every home, rental, and storage space you look after, and the people
            who share it with you.
          </p>
        </div>
        <div className="sm:mt-2">
          {actor.isAdmin ? <PropertyForm mode="create" /> : null}
        </div>
      </div>

      {summaries.length === 0 ? (
        <section className="mt-10 rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Home className="size-5" strokeWidth={1.5} aria-hidden />
          </div>
          <h2 className="mt-4 font-heading text-xl font-semibold">No places yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            {actor.isAdmin
              ? "Add your first property to start keeping track of a home, rental, or storage space."
              : "When someone shares a property with you, it will appear here."}
          </p>
        </section>
      ) : (
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {summaries.map(({ property, role, memberCount, itemCount }) => {
            const address = formatPropertyAddress(property);
            const canOpenSettings = role === "owner" || role === "admin";
            return (
              <article
                key={property.id}
                className="flex flex-col rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10 transition-shadow hover:shadow-[0_18px_44px_-30px_oklch(0.52_0.13_42/0.45)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-heading text-lg font-semibold leading-snug text-foreground">
                    {property.name}
                  </h2>
                  <Badge variant="secondary">{propertyKindLabel(property.kind)}</Badge>
                </div>
                <p className="mt-2 min-h-5 text-sm text-muted-foreground">
                  {address || "No address added"}
                </p>

                <dl className="mt-4 grid grid-cols-2 gap-3 rounded-[0.75rem] bg-muted/60 px-3 py-3 text-sm ring-1 ring-border/60">
                  <div>
                    <dt className="text-xs text-muted-foreground">Items</dt>
                    <dd className="mt-0.5 font-medium text-foreground">{itemCount}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">People</dt>
                    <dd className="mt-0.5 font-medium text-foreground">{memberCount}</dd>
                  </div>
                </dl>

                <div className="mt-auto flex items-center justify-between gap-3 pt-5">
                  <span className="text-xs text-muted-foreground">
                    {property.currency} · {role === "admin" ? "Admin" : propertyRoleLabel(role)}
                  </span>
                  {canOpenSettings ? (
                    <Link
                      href={`/properties/${property.id}/settings`}
                      className={buttonVariants({
                        variant: "outline",
                        size: "sm",
                        className: "h-8 gap-1.5 px-3",
                      })}
                    >
                      Settings
                      <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function PropertiesPage() {
  return (
    <main className="min-h-screen bg-background">
      <PropertiesHeader />
      <Suspense fallback={<PropertiesSkeleton />}>
        <PropertiesContent />
      </Suspense>
    </main>
  );
}
