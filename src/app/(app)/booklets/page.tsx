import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { PageHeader } from "@/components/empty-state";
import { BookletBuilder } from "@/components/booklets/booklet-builder";
import { BookletImport } from "@/components/booklets/booklet-import";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionActor } from "@/server/auth/actor";
import { listAccessibleProperties } from "@/server/services/properties";

export const metadata = {
  title: `Share booklets · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

function BookletsSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="mt-10 h-40 w-full rounded-[1rem]" />
    </div>
  );
}

async function BookletsContent() {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const properties = await listAccessibleProperties(actor);
  const options = properties
    .filter((property) => !property.archivedAt)
    .map((property) => ({ id: property.id, name: property.name }));

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Moving"
        title="Share booklets"
        description="Make a calm handover booklet for the next owners. Choose only the rooms, room-design details, metrics, and notes you want to share."
      />
      <BookletBuilder properties={options} />
      <BookletImport canImport={actor.isAdmin} />
    </div>
  );
}

export default function BookletsPage() {
  return (
    <Suspense fallback={<BookletsSkeleton />}>
      <BookletsContent />
    </Suspense>
  );
}
