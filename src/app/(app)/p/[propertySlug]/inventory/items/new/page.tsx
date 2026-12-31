import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { and, asc, eq, isNull } from "drizzle-orm";
import { PageHeader } from "@/components/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { buttonVariants } from "@/components/ui/button";
import { ItemForm } from "@/components/inventory/item-form";
import { getSessionActor } from "@/server/auth/actor";
import { db } from "@/server/db";
import { items } from "@/server/db/schema/inventory";
import { getPropertyBySlug } from "@/server/services/properties";
import { getEffectiveRole } from "@/server/services/authorization";
import { listLocations } from "@/server/services/inventory/locations";
import { listCategories } from "@/server/services/inventory/categories";
import { listFieldDefinitions } from "@/server/services/inventory/fieldDefinitions";
import { listRooms } from "@/server/services/rooms";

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
  const canManage = role === "admin" || role === "editor" || role === "owner";

  const [locations, categories, definitions, parentItems, rooms] = await Promise.all([
    listLocations(actor, property.id),
    listCategories(actor, property.id),
    listFieldDefinitions(actor, property.id),
    db
      .select({ id: items.id, name: items.name })
      .from(items)
      .where(and(eq(items.propertyId, property.id), isNull(items.archivedAt)))
      .orderBy(asc(items.name))
      .limit(200),
    listRooms(actor, property.id),
  ]);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Inventory"
        title="New item"
        description="Add something you look after, along with where it lives and how it's doing."
      />

      {!canManage ? (
        <section className="mt-8 rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
          <h2 className="font-heading text-xl font-semibold text-foreground">
            You can view this property, but not add items
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            Ask an owner or editor to add things, or have them change your role for this
            property.
          </p>
          <Link
            href={`/p/${property.slug}/inventory`}
            className={buttonVariants({ variant: "outline", className: "mt-6 h-9 px-4" })}
          >
            Back to inventory
          </Link>
        </section>
      ) : (
        <div className="mt-8">
          <ItemForm
            mode="create"
            propertyId={property.id}
            propertySlug={property.slug}
            currency={property.currency}
            locations={locations.map((location) => ({ id: location.id, name: location.name }))}
            rooms={rooms.map((room) => ({ id: room.id, name: room.name }))}
            categories={categories.map((category) => ({ id: category.id, name: category.name }))}
            definitions={definitions.map((definition) => ({
              id: definition.id,
              key: definition.key,
              label: definition.label,
              type: definition.type,
              options: definition.options,
              required: definition.required,
            }))}
            parentOptions={parentItems}
          />
        </div>
      )}
    </div>
  );
}

export default function NewItemPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
