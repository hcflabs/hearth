import { Suspense } from "react";
import { FolderKanban } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { PropertyEmptyPage } from "@/components/property-empty-page";

export const metadata = {
  title: `Projects · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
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
      title="Projects"
      description="What you're working on around the house, from small fixes to bigger plans."
      icon={<FolderKanban className="size-5" strokeWidth={1.5} aria-hidden />}
      emptyTitle="No projects yet"
      emptyDescription="Start with what's next on your list — a fix, a refresh, or a bigger plan."
      actionLabel="New project"
      actionPath="projects/new"
    />
  );
}

export default function ProjectsPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
