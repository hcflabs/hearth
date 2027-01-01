"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Archive, Palette, Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  archiveRoom,
  describeRoomsError,
  getRoom,
} from "@/lib/rooms-ui/api";
import { paintSummary, roomTypeLabel } from "@/lib/rooms-ui/format";
import type { RoomDetail as RoomDetailData } from "@/lib/rooms-ui/types";
import { RoomEntriesSection } from "./room-entries-section";
import { RoomForm } from "./room-form";
import { RoomLinksSection } from "./room-links-section";
import { RoomPhotosSection } from "./room-photos-section";
import {
  ConfirmDialog,
  FormAlert,
  RoomFormDialog,
  RoomSectionCard,
  SectionEmpty,
  SectionError,
} from "./ui";

function DetailValue({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div className="rounded-[0.75rem] bg-muted/20 px-4 py-3 ring-1 ring-foreground/10">
      <dt className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1.5 text-sm leading-6 break-words text-foreground">{children}</dd>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function DetailLoading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-8 sm:px-8" role="status" aria-label="Loading room">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-6 h-32 w-full rounded-[1rem]" />
      <Skeleton className="mt-6 h-56 w-full rounded-[1rem]" />
      <Skeleton className="mt-6 h-40 w-full rounded-[1rem]" />
    </div>
  );
}

export function RoomPaintAndNotes({ room }: { room: RoomDetailData }) {
  const hasPaint = Boolean(
    room.paintColor ||
      room.paintColorHex ||
      room.paintBrand ||
      room.paintFinish ||
      room.paintCode,
  );
  const hasAnything = hasPaint || Boolean(room.notes);
  const hex = /^#[0-9a-fA-F]{6}$/.test(room.paintColorHex ?? "") ? room.paintColorHex : null;

  return (
    <RoomSectionCard
      id="paint"
      title="Paint, finishes & notes"
      description="What's on the walls now or what you're planning, kept with the story of the room."
    >
      {!hasAnything ? (
        <SectionEmpty
          icon={<Palette className="size-5" strokeWidth={1.5} aria-hidden />}
          title="Nothing recorded yet"
          description="Add the paint colour, brand, finish, and any notes you want to remember about this room."
        />
      ) : (
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <DetailValue label="Paint colour">
            {room.paintColor ? (
              <span className="flex items-center gap-2">
                {hex ? (
                  <span
                    aria-hidden
                    className="size-4 shrink-0 rounded-full ring-1 ring-foreground/15"
                    style={{ backgroundColor: hex }}
                  />
                ) : null}
                {room.paintColor}
              </span>
            ) : (
              <span className="text-muted-foreground">Not recorded</span>
            )}
          </DetailValue>
          <DetailValue label="Colour hex">
            {room.paintColorHex ? (
              <span className="flex items-center gap-2 font-mono text-xs">
                {hex ? (
                  <span
                    aria-hidden
                    className="size-4 shrink-0 rounded-[0.25rem] ring-1 ring-foreground/15"
                    style={{ backgroundColor: hex }}
                  />
                ) : null}
                {room.paintColorHex}
              </span>
            ) : (
              <span className="text-muted-foreground">Not recorded</span>
            )}
          </DetailValue>
          <DetailValue label="Brand">
            {room.paintBrand ?? <span className="text-muted-foreground">Not recorded</span>}
          </DetailValue>
          <DetailValue label="Finish">
            {room.paintFinish ?? <span className="text-muted-foreground">Not recorded</span>}
          </DetailValue>
          <DetailValue label="Paint code">
            {room.paintCode ? (
              <span className="font-mono text-xs">{room.paintCode}</span>
            ) : (
              <span className="text-muted-foreground">Not recorded</span>
            )}
          </DetailValue>
          <div className="rounded-[0.75rem] bg-muted/20 px-4 py-3 ring-1 ring-foreground/10 sm:col-span-2 lg:col-span-3">
            <dt className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
              Notes
            </dt>
            <dd className="mt-1.5 text-sm leading-6 whitespace-pre-line text-foreground">
              {room.notes ?? <span className="text-muted-foreground">No notes yet.</span>}
            </dd>
          </div>
        </dl>
      )}
    </RoomSectionCard>
  );
}

export function RoomDetail({
  roomId,
  propertyId,
  propertySlug,
  propertyName,
  canWrite,
  maxUploadMb,
}: {
  roomId: string;
  propertyId: string;
  propertySlug: string;
  propertyName: string;
  canWrite: boolean;
  maxUploadMb: number;
}) {
  const router = useRouter();
  const [room, setRoom] = useState<RoomDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archivePending, setArchivePending] = useState(false);
  const [archiveError, setArchiveError] = useState("");
  const requestId = useRef(0);

  useEffect(() => {
    const current = ++requestId.current;
    async function load() {
      setError("");
      try {
        const data = await getRoom(roomId);
        if (requestId.current !== current) return;
        setRoom(data);
      } catch (caught) {
        if (requestId.current !== current) return;
        setError(describeRoomsError(caught));
      } finally {
        if (requestId.current === current) setLoading(false);
      }
    }
    void load();
  }, [roomId, reloadToken]);

  function refresh() {
    setReloadToken((token) => token + 1);
  }

  async function confirmArchive() {
    if (!room) return;
    setArchivePending(true);
    setArchiveError("");
    try {
      await archiveRoom(room.id);
      setArchiveOpen(false);
      router.push(`/p/${propertySlug}/rooms`);
      router.refresh();
    } catch (caught) {
      setArchiveError(describeRoomsError(caught));
    } finally {
      setArchivePending(false);
    }
  }

  if (loading && !room) return <DetailLoading />;

  if (!room) {
    return (
      <div className="mx-auto w-full max-w-[1200px] px-6 py-8 sm:px-8">
        <Link
          href={`/p/${propertySlug}/rooms`}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          All rooms
        </Link>
        <div className="mt-6">
          <SectionError
            title="We couldn't load this room"
            message={error || "The room may have been removed, or it's no longer available."}
            onRetry={refresh}
          />
        </div>
      </div>
    );
  }

  const paint = paintSummary(room);
  const hex = /^#[0-9a-fA-F]{6}$/.test(room.paintColorHex ?? "") ? room.paintColorHex : null;

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-8 sm:px-8">
      <Link
        href={`/p/${propertySlug}/rooms`}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        All rooms
      </Link>

      {error ? (
        <div className="mt-4">
          <FormAlert message={`We couldn't refresh this room just now. ${error}`} />
        </div>
      ) : null}

      <header className="mt-5 flex flex-col gap-4 border-b border-border/70 pb-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
            {propertyName} · Room
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="font-heading text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              {room.name}
            </h1>
            <Badge variant="outline">{roomTypeLabel(room.roomType)}</Badge>
          </div>
          <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {hex ? (
              <span
                aria-hidden
                className="size-4 shrink-0 rounded-full ring-1 ring-foreground/15"
                style={{ backgroundColor: hex }}
              />
            ) : null}
            {paint ? paint : "No paint recorded yet"}
          </p>
        </div>
        {canWrite ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-9 gap-1.5 px-3.5"
              onClick={() => setEditOpen(true)}
            >
              <Pencil className="size-4" aria-hidden />
              Edit room
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-9 gap-1.5 px-3.5 text-destructive hover:text-destructive"
              onClick={() => setArchiveOpen(true)}
            >
              <Archive className="size-4" aria-hidden />
              Archive
            </Button>
          </div>
        ) : null}
      </header>

      <div className="mt-6 space-y-6">
        <RoomPaintAndNotes room={room} />

        <RoomEntriesSection
          roomId={room.id}
          entries={room.designEntries}
          canWrite={canWrite}
          onChanged={refresh}
        />

        <RoomPhotosSection
          roomId={room.id}
          category="inspiration"
          photos={room.inspirationPhotos}
          canWrite={canWrite}
          maxUploadMb={maxUploadMb}
          onChanged={refresh}
        />

        <RoomPhotosSection
          roomId={room.id}
          category="other"
          photos={room.otherPhotos}
          canWrite={canWrite}
          maxUploadMb={maxUploadMb}
          onChanged={refresh}
        />

        <RoomLinksSection
          roomId={room.id}
          propertyId={propertyId}
          propertySlug={propertySlug}
          links={room.projectLinks}
          canWrite={canWrite}
          onChanged={refresh}
        />
      </div>

      {canWrite ? (
        <>
          {editOpen ? (
            <RoomFormDialog
              open={editOpen}
              onOpenChange={setEditOpen}
              title="Edit room details"
              description="Update the room name, paint and finishes, or notes."
            >
              <RoomForm
                mode="edit"
                propertyId={propertyId}
                room={room}
                onCancel={() => setEditOpen(false)}
                onSaved={(updated) => {
                  setRoom((current) => (current ? { ...current, ...updated } : current));
                  setEditOpen(false);
                }}
              />
            </RoomFormDialog>
          ) : null}
          <ConfirmDialog
            open={archiveOpen}
            onOpenChange={(open) => {
              if (!open) {
                setArchiveOpen(false);
                setArchiveError("");
              }
            }}
            title="Archive this room?"
            description={
              room
                ? `"${room.name}" will be tucked away from the catalog. Its photos and notes stay in place.`
                : ""
            }
            confirmLabel="Archive room"
            pending={archivePending}
            error={archiveError}
            onConfirm={confirmArchive}
          />
        </>
      ) : null}
    </div>
  );
}
