import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Home, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, PageHeader } from "@/components/empty-state";
import { getSessionActor } from "@/server/auth/actor";
import { listPropertySummaries } from "@/server/services/properties";
import {
  formatPropertyAddress,
  propertyKindLabel,
} from "@/lib/properties";

export const metadata = {
  title: `Overview · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

function OverviewSkeleton() {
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
            <Skeleton className="h-10 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

async function OverviewContent() {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const summaries = await listPropertySummaries(actor);
  if (summaries.length === 1) {
    redirect(`/p/${summaries[0].property.slug}`);
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Your places"
        title="Your home at a glance"
        description="Everything you look after across every property — money, things, and what needs a little attention."
        action={
          actor.isAdmin ? (
            <Link
              href="/properties"
              className={buttonVariants({ size: "lg", className: "gap-1.5" })}
            >
              <Plus className="size-4" strokeWidth={1.5} aria-hidden />
              Add a property
            </Link>
          ) : null
        }
      />

      {summaries.length === 0 ? (
        <EmptyState
          icon={<Home className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No places yet"
          description={
            actor.isAdmin
              ? "Add your first property to start keeping track of a home, rental, or storage space."
              : "When someone shares a property with you, it will appear here."
          }
          actionLabel={actor.isAdmin ? "Add a property" : undefined}
          actionHref={actor.isAdmin ? "/properties" : undefined}
        />
      ) : (
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {summaries.map(({ property, role, itemCount }) => {
            const address = formatPropertyAddress(property);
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
                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="text-sm text-muted-foreground">
                    {itemCount} {itemCount === 1 ? "thing" : "things"} ·{" "}
                    {role === "admin" ? "Admin" : role}
                  </span>
                  <Link
                    href={`/p/${property.slug}`}
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                      className: "h-8 gap-1.5 px-3",
                    })}
                  >
                    Open
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function OverviewPage() {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <OverviewContent />
    </Suspense>
  );
}
