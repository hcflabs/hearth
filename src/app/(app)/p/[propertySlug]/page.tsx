import { Suspense } from "react";
import { Home } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { PropertyEmptyPage } from "@/components/property-empty-page";

export const metadata = {
  title: `Overview · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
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
      title="Your home at a glance"
      description="What's here, what's been happening, and what needs a little attention."
      icon={<Home className="size-5" strokeWidth={1.5} aria-hidden />}
      emptyTitle="Nothing to show just yet"
      emptyDescription="Nothing here yet — add your first item and we'll start keeping track of it here."
      actionLabel="Add an item"
      actionPath="inventory/items/new"
    />
  );
}

export default function PropertyOverviewPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
