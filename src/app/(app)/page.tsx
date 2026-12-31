import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { Home, Plus } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/empty-state";
import { AlertQueue } from "@/components/overview/alert-queue";
import { PortfolioCards } from "@/components/overview/portfolio-cards";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionActor } from "@/server/auth/actor";
import { getPortfolioOverview } from "@/server/services/overview";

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

  const portfolio = await getPortfolioOverview(actor);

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

      {portfolio.properties.length === 0 ? (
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
        <div className="mt-8 space-y-8">
          <PortfolioCards portfolio={portfolio} />
          <AlertQueue alerts={portfolio.alerts} />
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
