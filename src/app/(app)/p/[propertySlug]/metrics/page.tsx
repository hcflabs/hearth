import { Suspense } from "react";
import { Ruler } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { PropertyEmptyPage } from "@/components/property-empty-page";

export const metadata = {
  title: `Metrics · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string }>;
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="mt-10 h-56 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ params }: PageProps) {
  const { propertySlug } = await params;
  return (
    <PropertyEmptyPage
      propertySlug={propertySlug}
      title="Metrics"
      description="Readings over time, like energy use or savings, kept in one calm place."
      icon={<Ruler className="size-5" strokeWidth={1.5} aria-hidden />}
      emptyTitle="No metrics yet"
      emptyDescription="Add the first thing you'd like to follow and we'll keep the story over time."
      actionLabel="New metric"
      actionPath="metrics/new"
    />
  );
}

export default function MetricsPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
