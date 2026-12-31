import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { connection } from "@/server/connection";
import { readSearchParams } from "@/server/search-params";
import { PageHeader } from "@/components/empty-state";
import { GlobalView } from "@/components/global/global-view";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionActor } from "@/server/auth/actor";
import { ValidationError } from "@/server/http/errors";
import { listGlobalAggregation } from "@/server/services/aggregation";

export const metadata = {
  title: `All properties · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function GlobalViewSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="mt-10 grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <Skeleton key={item} className="h-24 w-full rounded-[1rem]" />
        ))}
      </div>
      <Skeleton className="mt-10 h-56 w-full rounded-[1rem]" />
      <Skeleton className="mt-6 h-56 w-full rounded-[1rem]" />
    </div>
  );
}

function FilterErrorState({ message }: { message: string }) {
  return (
    <section
      role="alert"
      className="mt-10 rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10"
    >
      <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
        <AlertCircle className="size-5" strokeWidth={1.5} aria-hidden />
      </div>
      <h2 className="mt-4 font-heading text-xl font-semibold text-foreground">
        We couldn&apos;t narrow by that property
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">{message}</p>
      <Link
        href="/global"
        className={buttonVariants({ size: "lg", className: "mt-6 gap-1.5" })}
      >
        Show all properties
      </Link>
    </section>
  );
}

async function GlobalViewContent({ searchParams }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const rawParams = await readSearchParams(searchParams);
  const rawPropertyId = rawParams.property_id;
  const first = Array.isArray(rawPropertyId) ? rawPropertyId[0] : rawPropertyId;
  const propertyId = typeof first === "string" && first.trim() !== "" ? first.trim() : null;

  let aggregation;
  try {
    aggregation = await listGlobalAggregation(actor, { propertyId });
  } catch (error) {
    if (error instanceof ValidationError) {
      return (
        <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
          <GlobalHeader />
          <FilterErrorState message={error.message} />
        </div>
      );
    }
    throw error;
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <GlobalHeader filteredPropertyId={aggregation.meta.propertyId} />
      <GlobalView aggregation={aggregation} isAdmin={actor.isAdmin} />
    </div>
  );
}

function GlobalHeader({ filteredPropertyId }: { filteredPropertyId?: string | null }) {
  return (
    <PageHeader
      eyebrow={filteredPropertyId ? "One property" : "All properties"}
      title="Everything at a glance"
      description={
        filteredPropertyId
          ? "Projects and metrics for the property you picked."
          : "Every property you look after, with all of its projects and metrics in one calm view."
      }
      action={
        filteredPropertyId ? (
          <Link
            href="/global"
            className={buttonVariants({
              variant: "outline",
              className: "h-9 px-3.5 sm:mt-2",
            })}
          >
            Show all properties
          </Link>
        ) : undefined
      }
    />
  );
}

export default function GlobalPage({ searchParams }: PageProps) {
  return (
    <Suspense fallback={<GlobalViewSkeleton />}>
      <GlobalViewContent searchParams={searchParams} />
    </Suspense>
  );
}
