import { Suspense } from "react";
import { FolderKanban } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { PropertyEmptyPage } from "@/components/property-empty-page";

export const metadata = {
  title: `New project · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string }>;
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <Skeleton className="h-9 w-56" />
      <Skeleton className="mt-10 h-56 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ params }: PageProps) {
  const { propertySlug } = await params;
  return (
    <PropertyEmptyPage
      propertySlug={propertySlug}
      title="New project"
      description="Plan a fix, a refresh, or a bigger change — one step at a time."
      icon={<FolderKanban className="size-5" strokeWidth={1.5} aria-hidden />}
      emptyTitle="The project form is on its way"
      emptyDescription="Soon you'll be able to give the project a name, a budget, and a few tasks to get started."
    />
  );
}

export default function NewProjectPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
