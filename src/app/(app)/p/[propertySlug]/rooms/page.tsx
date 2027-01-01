import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { getSessionActor } from "@/server/auth/actor";
import { getEffectiveRole } from "@/server/services/authorization";
import { getPropertyBySlug, listAccessibleProperties } from "@/server/services/properties";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";
import { RoomCatalog } from "@/components/rooms/room-catalog";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata = {
  title: `Rooms · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string }>;
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1400px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="mt-8 h-20 w-full rounded-[1rem]" />
      <div className="mt-8 columns-1 gap-4 sm:columns-2 lg:columns-3 xl:columns-4">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((item) => (
          <Skeleton key={item} className="mb-4 h-64 w-full break-inside-avoid rounded-[1rem]" />
        ))}
      </div>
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
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) notFound();
    throw error;
  }

  const role = await getEffectiveRole(actor, property.id);
  const canWrite = role === "admin" || role === "editor" || role === "owner";

  const accessible = await listAccessibleProperties(actor);
  const houses = accessible.map((item) => ({ id: item.id, slug: item.slug, name: item.name }));

  return (
    <RoomCatalog
      propertyId={property.id}
      propertySlug={property.slug}
      propertyName={property.name}
      canWrite={canWrite}
      houses={houses}
    />
  );
}

export default function RoomsPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
