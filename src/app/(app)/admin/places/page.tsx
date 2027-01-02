import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { ArrowRight, Home } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/empty-state";
import { AdminNav } from "@/components/admin/admin-nav";
import { AdminOnlyPanel } from "@/components/admin/admin-only-panel";
import { getSessionActor } from "@/server/auth/actor";
import { listPropertySummaries } from "@/server/services/properties";
import { PropertyForm } from "@/components/properties/property-form";
import {
  formatPropertyAddress,
  propertyKindLabel,
  propertyRoleLabel,
} from "@/lib/properties";

export const metadata = {
  title: `Places · Admin · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

function PlacesSkeleton() {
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

async function PlacesContent() {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");
  if (!actor.isAdmin) return <AdminOnlyPanel />;

  const summaries = await listPropertySummaries(actor);
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
        <PageHeader
          eyebrow="Household admin"
          title="Places"
          description="Every home, rental, and storage space you look after, and the people who share it with you."
        />
        <div className="sm:mt-2">
          <PropertyForm mode="create" />
        </div>
      </div>
      <AdminNav />

      {summaries.length === 0 ? (
        <section className="mt-10 rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Home className="size-5" strokeWidth={1.5} aria-hidden />
          </div>
          <h2 className="mt-4 font-heading text-xl font-semibold">No places yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            Add your first property to start keeping track of a home, rental, or
            storage space.
          </p>
        </section>
      ) : (
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {summaries.map(({ property, role, memberCount, itemCount }) => {
            const address = formatPropertyAddress(property);
            return (
              <article
                key={property.id}
                className="flex flex-col rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10 transition-shadow hover:shadow-[0_18px_44px_-30px_oklch(0.52_0.13_42/0.45)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-heading text-lg font-semibold leading-snug text-foreground">
                    <Link
                      href={`/p/${property.slug}`}
                      className="rounded-sm outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring"
                    >
                      {property.name}
                    </Link>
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

                <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-5">
                  <span className="text-xs text-muted-foreground">
                    {property.currency} · {role === "admin" ? "Admin" : propertyRoleLabel(role)}
                  </span>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/admin/places/${property.id}`}
                      className={buttonVariants({
                        variant: "outline",
                        size: "sm",
                        className: "h-8 gap-1.5 px-3",
                      })}
                    >
                      Settings
                    </Link>
                    <Link
                      href={`/p/${property.slug}`}
                      className={buttonVariants({
                        variant: "outline",
                        size: "sm",
                        className: "h-8 gap-1.5 px-3",
                      })}
                    >
                      Open
                      <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AdminPlacesPage() {
  return (
    <Suspense fallback={<PlacesSkeleton />}>
      <PlacesContent />
    </Suspense>
  );
}