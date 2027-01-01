import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { getSessionActor } from "@/server/auth/actor";
import { config } from "@/server/config";
import { getEffectiveRole } from "@/server/services/authorization";
import { getPropertyBySlug } from "@/server/services/properties";
import { getRoomDesign } from "@/server/services/rooms";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";
import { RoomDetail } from "@/components/rooms/room-detail";
import { Skeleton } from "@/components/ui/skeleton";
import { DEMO_ROOM_IDS } from "@/demo/constants";

export const metadata = {
  title: `Room · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string; roomId: string }>;
}

function demoRoomParams({ params }: { params: { propertySlug: string } }) {
  return (DEMO_ROOM_IDS[params.propertySlug] ?? []).map((roomId) => ({ roomId }));
}

export const generateStaticParams =
  process.env.STATIC_EXPORT === "1" ? demoRoomParams : undefined;

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-8 sm:px-8">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-6 h-32 w-full rounded-[1rem]" />
      <Skeleton className="mt-6 h-72 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ params }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const { propertySlug, roomId } = await params;
  let property;
  try {
    property = await getPropertyBySlug(actor, propertySlug);
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) notFound();
    throw error;
  }

  let room;
  try {
    room = await getRoomDesign(actor, roomId);
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) notFound();
    throw error;
  }
  if (room.propertyId !== property.id) notFound();

  const role = await getEffectiveRole(actor, property.id);
  const canWrite = role === "admin" || role === "editor" || role === "owner";

  return (
    <RoomDetail
      roomId={room.id}
      propertyId={property.id}
      propertySlug={property.slug}
      propertyName={property.name}
      canWrite={canWrite}
      maxUploadMb={config.MAX_UPLOAD_MB}
    />
  );
}

export default function RoomDetailPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
