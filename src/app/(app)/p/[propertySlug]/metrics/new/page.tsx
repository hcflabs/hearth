import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { PageHeader } from "@/components/empty-state";
import { MetricForm } from "@/components/metrics/metric-form";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionActor } from "@/server/auth/actor";
import { getEffectiveRole } from "@/server/services/authorization";
import { getPropertyBySlug } from "@/server/services/properties";

export const metadata = {
  title: `New metric · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string }>;
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[900px] px-6 py-10 sm:px-8">
      <Skeleton className="h-9 w-56" />
      <Skeleton className="mt-10 h-56 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ params }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const { propertySlug } = await params;
  let property;
  try {
    property = await getPropertyBySlug(actor, propertySlug);
  } catch {
    notFound();
  }

  const role = await getEffectiveRole(actor, property.id);
  const canWrite = role === "admin" || role === "editor" || role === "owner";

  return (
    <div className="mx-auto w-full max-w-[900px] px-6 py-10 sm:px-8">
      <div className="mb-6">
        <Link
          href={`/p/${property.slug}/metrics`}
          className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          ← Back to metrics
        </Link>
      </div>

      <PageHeader
        eyebrow="Metrics"
        title="New metric"
        description="Pick something you'd like to follow over time, like energy use or savings."
      />

      <div className="mt-8">
        {canWrite ? (
          <MetricForm propertyId={property.id} propertySlug={property.slug} currency={property.currency} />
        ) : (
          <p className="rounded-[1rem] bg-card p-5 text-sm text-muted-foreground ring-1 ring-foreground/10">
            You can view metrics here, but adding one needs editor access.
          </p>
        )}
      </div>
    </div>
  );
}

export default function NewMetricPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
