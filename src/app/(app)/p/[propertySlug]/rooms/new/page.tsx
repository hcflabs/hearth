import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { PageHeader } from "@/components/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { buttonVariants } from "@/components/ui/button";
import { RoomForm } from "@/components/rooms/room-form";
import { getSessionActor } from "@/server/auth/actor";
import { getEffectiveRole } from "@/server/services/authorization";
import { getPropertyBySlug } from "@/server/services/properties";

export const metadata = {
  title: `New room · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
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

  return (
    <div className="mx-auto w-full max-w-[900px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Rooms"
        title="Add a room"
        description="Give this space a name and start collecting the paint, ideas, and changes that belong to it."
      />

      {!canWrite ? (
        <section className="mt-8 rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
          <h2 className="font-heading text-xl font-semibold text-foreground">
            You can view this property, but not add rooms
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            Ask an owner or editor to add rooms, or have them change your role for this property.
          </p>
          <Link
            href={`/p/${property.slug}/rooms`}
            className={buttonVariants({ variant: "outline", className: "mt-6 h-9 px-4" })}
          >
            Back to rooms
          </Link>
        </section>
      ) : (
        <div className="mt-8 rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
          <RoomForm mode="create" propertyId={property.id} propertySlug={property.slug} />
        </div>
      )}
    </div>
  );
}

export default function NewRoomPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
