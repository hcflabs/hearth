import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { Home, Sparkles } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionActor } from "@/server/auth/actor";
import { listSelectableRooms } from "@/server/services/rooms";
import { roomTypeLabel } from "@/lib/rooms-ui/format";

export const metadata = {
  title: `Rooms · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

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

async function Content() {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const selectable = await listSelectableRooms(actor);
  const rooms = selectable.houses.flatMap((house) =>
    house.rooms.map((room) => ({
      ...room,
      propertyName: house.propertyName,
      propertySlug: house.propertySlug,
    })),
  );

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Rooms"
        title="Every room you're shaping"
        description="Design ideas, paint plans, and changes across your places, in one list."
      />

      {rooms.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="size-5" strokeWidth={1.5} aria-hidden />}
          title="No rooms yet"
          description="When you add rooms to a place, they'll show up here."
        />
      ) : (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rooms.map((room) => (
            <article
              key={room.id}
              className="flex flex-col rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10 transition-colors hover:ring-foreground/20"
            >
              <div className="flex items-start justify-between gap-3">
                <Link
                  href={`/p/${room.propertySlug}/rooms/${room.id}`}
                  className="font-heading text-lg font-semibold leading-snug text-foreground hover:text-primary"
                >
                  {room.name}
                </Link>
                <Badge variant="secondary" className="shrink-0 gap-1">
                  <Home className="size-3" strokeWidth={1.5} aria-hidden />
                  {room.propertyName}
                </Badge>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                {roomTypeLabel(room.roomType)}
              </p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export default function RoomsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Content />
    </Suspense>
  );
}
