import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { and, asc, eq, isNull } from "drizzle-orm";
import { Skeleton } from "@/components/ui/skeleton";
import { RoomDesignBoard } from "@/components/rooms/room-design-board";
import { connection } from "@/server/connection";
import { getSessionActor } from "@/server/auth/actor";
import { db } from "@/server/db";
import { projects } from "@/server/db/schema/projects";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";
import { getEffectiveRole } from "@/server/services/authorization";
import { listAttachments } from "@/server/services/inventory/attachments";
import { getPropertyBySlug } from "@/server/services/properties";
import {
  getRoom,
  listRoomChanges,
  listRoomItems,
  listRoomProjects,
} from "@/server/services/rooms";
import type { AttachmentView } from "@/lib/attachments";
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
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="mt-6 h-36 w-full rounded-[1rem]" />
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
  } catch {
    notFound();
  }

  let room;
  try {
    room = await getRoom(actor, roomId);
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) notFound();
    throw error;
  }
  if (room.propertyId !== property.id) notFound();

  const role = await getEffectiveRole(actor, property.id);
  const canWrite = role === "admin" || role === "editor" || role === "owner";

  const [attachmentRows, linkedProjects, changeRows, itemRows, projectOptionRows] =
    await Promise.all([
      listAttachments(actor, {
        propertyId: property.id,
        entityType: "room",
        entityId: room.id,
      }),
      listRoomProjects(actor, room.id),
      listRoomChanges(actor, room.id),
      listRoomItems(actor, room.id),
      db
        .select({ id: projects.id, name: projects.name })
        .from(projects)
        .where(and(eq(projects.propertyId, property.id), isNull(projects.archivedAt)))
        .orderBy(asc(projects.name)),
    ]);

  const attachmentViews: AttachmentView[] = attachmentRows.map((attachment) => ({
    id: attachment.id,
    propertyId: attachment.propertyId,
    entityType: attachment.entityType,
    entityId: attachment.entityId,
    kind: attachment.kind,
    filename: attachment.filename,
    caption: attachment.caption,
    mimeType: attachment.mimeType,
    sizeBytes: attachment.sizeBytes,
    thumbnailStorageKey: attachment.thumbnailStorageKey,
    hasThumbnail: Boolean(attachment.thumbnailStorageKey),
    isPrimary: attachment.isPrimary,
    sortOrder: attachment.sortOrder,
    uploadedBy: attachment.uploadedBy,
    createdAt: attachment.createdAt.toISOString(),
  }));

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <RoomDesignBoard
        propertyId={property.id}
        propertySlug={property.slug}
        room={{
          id: room.id,
          propertyId: room.propertyId,
          name: room.name,
          roomType: room.roomType,
          notes: room.notes,
          paintColor: room.paintColor,
          paintColorHex: room.paintColorHex,
          paintBrand: room.paintBrand,
          paintFinish: room.paintFinish,
          paintCode: room.paintCode,
        }}
        attachments={attachmentViews}
        linkedProjects={linkedProjects.map((project) => ({
          linkId: project.linkId,
          projectId: project.projectId,
          projectName: project.projectName,
          projectStatus: project.projectStatus,
          projectPriority: project.projectPriority,
          targetDate: project.targetDate,
        }))}
        projectOptions={projectOptionRows}
        changes={changeRows.map((change) => ({
          id: change.id,
          title: change.title,
          description: change.description,
          status: change.status,
          projectId: change.projectId,
          projectName: change.projectName,
        }))}
        items={itemRows.map((item) => ({
          id: item.id,
          name: item.name,
          assetTag: item.assetTag,
          status: item.status,
          condition: item.condition,
        }))}
        canWrite={canWrite}
      />
    </div>
  );
}

export default function RoomDetailPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
