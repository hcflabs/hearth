import { Suspense } from "react";
import { Package } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { PropertyEmptyPage } from "@/components/property-empty-page";

export const metadata = {
  title: `New item · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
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
      title="New item"
      description="Add something you look after, along with where it lives and how it's doing."
      icon={<Package className="size-5" strokeWidth={1.5} aria-hidden />}
      emptyTitle="The item form is on its way"
      emptyDescription="Soon you'll be able to name the item, pick a location and category, and keep receipts or photos with it."
    />
  );
}

export default function NewItemPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
