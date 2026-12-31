import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Armchair, Plus } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { connection } from "@/server/connection";
import { readSearchParams } from "@/server/search-params";
import { getSessionActor } from "@/server/auth/actor";
import { getEffectiveRole } from "@/server/services/authorization";
import { getPropertyBySlug } from "@/server/services/properties";
import { listRooms, type RoomView } from "@/server/services/rooms";
import { attachmentThumbnailUrl } from "@/lib/attachments";
import { isHexColor, roomTypeLabel } from "@/lib/rooms";

export const metadata = {
  title: `Rooms · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="mt-10 h-72 w-full rounded-[1rem]" />
    </div>
  );
}

function RoomCard({ room, propertySlug }: { room: RoomView; propertySlug: string }) {
  const swatch = isHexColor(room.paintColorHex) ? room.paintColorHex : null;
  return (
    <Link
      href={`/p/${propertySlug}/rooms/${room.id}`}
      className="group mb-4 block break-inside-avoid overflow-hidden rounded-[1rem] bg-card ring-1 ring-foreground/10 transition-colors hover:ring-primary/40"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-secondary/60">
        {room.coverAttachmentId ? (
          // eslint-disable-next-line @next/next/no-img-element -- authenticated thumbnail bytes cannot use next/image optimizer
          <img
            src={attachmentThumbnailUrl(room.coverAttachmentId)}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
          />
        ) : (
          <div
            className="flex h-full w-full items-center justify-center bg-gradient-to-br from-accent/70 via-secondary/60 to-muted/50"
            style={swatch ? { backgroundColor: swatch } : undefined}
          >
            <Armchair className="size-10 text-foreground/30" strokeWidth={1.3} aria-hidden />
          </div>
        )}
        <span className="pointer-events-none absolute top-3 left-3">
          <Badge variant="secondary" className="border-foreground/20 bg-card/95 shadow-sm">
            {roomTypeLabel(room.roomType)}
          </Badge>
        </span>
      </div>
      <div className="space-y-2 p-4">
        <h2 className="font-heading text-lg font-semibold leading-tight text-foreground group-hover:text-primary">
          {room.name}
        </h2>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span
            aria-hidden
            className="size-4 shrink-0 rounded-[0.25rem] border border-border bg-muted"
            style={swatch ? { backgroundColor: swatch } : undefined}
          />
          <span className="truncate">
            {room.paintColor || (swatch ? swatch : "No paint recorded")}
            {room.paintBrand ? ` · ${room.paintBrand}` : ""}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/70 pt-2 text-xs text-muted-foreground">
          <span>{room.inspirationCount} inspiration</span>
          {room.projectCount > 0 ? (
            <span>
              {room.projectCount} {room.projectCount === 1 ? "project" : "projects"}
            </span>
          ) : null}
          {room.changeCount > 0 ? (
            <span>
              {room.changeCount} {room.changeCount === 1 ? "idea" : "ideas"}
            </span>
          ) : null}
          {room.itemCount > 0 ? (
            <span>
              {room.itemCount} {room.itemCount === 1 ? "item" : "items"}
            </span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}

async function Content({ params, searchParams }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const { propertySlug } = await params;
  let property;
  try {
    property = await getPropertyBySlug(actor, propertySlug);
  } catch {
    notFound();
  }

  const role = await getEffectiveRole(actor, property.id);
  const canWrite = role === "admin" || role === "editor" || role === "owner";

  const [rooms, rawParams] = await Promise.all([
    listRooms(actor, property.id),
    readSearchParams(searchParams),
  ]);
  const requestedType = typeof rawParams.type === "string" ? rawParams.type : "";
  const typeCounts = new Map<string, number>();
  for (const room of rooms) {
    typeCounts.set(room.roomType, (typeCounts.get(room.roomType) ?? 0) + 1);
  }
  const activeType = requestedType && typeCounts.has(requestedType) ? requestedType : "";
  const visibleRooms = activeType
    ? rooms.filter((room) => room.roomType === activeType)
    : rooms;

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Rooms"
        title="Rooms & inspiration"
        description="A catalog of spaces at this home — collect paint and finishes, pin inspiration, and keep the changes you're dreaming about close at hand."
        action={
          canWrite ? (
            <Link
              href={`/p/${property.slug}/rooms/new`}
              className={buttonVariants({ className: "h-9 gap-1.5 px-3.5" })}
            >
              <Plus className="size-4" aria-hidden />
              Add a room
            </Link>
          ) : null
        }
      />

      {rooms.length === 0 ? (
        <EmptyState
          icon={<Armchair className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No rooms in your catalog yet"
          description="Add a room to collect its paint, inspiration, and the changes you want to make."
          actionLabel={canWrite ? "Add a room" : undefined}
          actionHref={canWrite ? `/p/${property.slug}/rooms/new` : undefined}
        />
      ) : (
        <>
          {typeCounts.size > 1 ? (
            <nav aria-label="Filter rooms by type" className="mt-8 flex flex-wrap items-center gap-2">
              <Link
                href={`/p/${property.slug}/rooms`}
                className={buttonVariants({
                  variant: activeType ? "outline" : "default",
                  size: "sm",
                  className: "h-8 rounded-full px-3",
                })}
              >
                All {rooms.length}
              </Link>
              {[...typeCounts.entries()].map(([type, count]) => (
                <Link
                  key={type}
                  href={`/p/${property.slug}/rooms?type=${encodeURIComponent(type)}`}
                  className={buttonVariants({
                    variant: activeType === type ? "default" : "outline",
                    size: "sm",
                    className: "h-8 rounded-full px-3",
                  })}
                >
                  {roomTypeLabel(type)} {count}
                </Link>
              ))}
            </nav>
          ) : null}

          {visibleRooms.length === 0 ? (
            <p className="mt-8 rounded-[1rem] bg-card px-6 py-8 text-center text-sm text-muted-foreground ring-1 ring-foreground/10">
              No rooms match that type yet.
            </p>
          ) : (
            <div className="mt-8 columns-1 gap-4 sm:columns-2 xl:columns-3">
              {visibleRooms.map((room) => (
                <RoomCard key={room.id} room={room} propertySlug={property.slug} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function RoomsPage({ params, searchParams }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}
