import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Package } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { LocationTree, type LocationRow } from "@/components/inventory/location-tree";
import { CategoryManager, type CategoryRow } from "@/components/inventory/category-manager";
import {
  FieldDefinitionManager,
  type FieldDefinitionRow,
} from "@/components/inventory/field-definition-manager";
import { getSessionActor } from "@/server/auth/actor";
import { getPropertyBySlug } from "@/server/services/properties";
import { getEffectiveRole } from "@/server/services/authorization";
import { listLocations } from "@/server/services/inventory/locations";
import { listCategories } from "@/server/services/inventory/categories";
import { listFieldDefinitions } from "@/server/services/inventory/fieldDefinitions";

export const metadata = {
  title: `Inventory · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string }>;
}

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

  const [locations, categories, definitions] = await Promise.all([
    listLocations(actor, property.id),
    listCategories(actor, property.id),
    listFieldDefinitions(actor, property.id),
  ]);

  const locationRows: LocationRow[] = locations.map((location) => ({
    id: location.id,
    parentId: location.parentId,
    name: location.name,
    kind: location.kind ?? "other",
    notes: location.notes,
    sortOrder: location.sortOrder,
    itemCount: location.itemCount,
  }));
  const categoryRows: CategoryRow[] = categories.map((category) => ({
    id: category.id,
    name: category.name,
    description: category.description,
    color: category.color,
    sortOrder: category.sortOrder,
    itemCount: category.itemCount,
  }));
  const definitionRows: FieldDefinitionRow[] = definitions.map((definition) => ({
    id: definition.id,
    key: definition.key,
    label: definition.label,
    type: definition.type,
    options: definition.options,
    required: definition.required,
    sortOrder: definition.sortOrder,
  }));

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Inventory"
        title="Everything you own"
        description="Keep track of what you have, where it lives, and how it's doing."
      />

      <Tabs defaultValue="items" className="mt-8 gap-6">
        <TabsList variant="line" className="justify-start gap-6 border-b border-border p-0">
          <TabsTrigger value="items">Items</TabsTrigger>
          <TabsTrigger value="locations">Locations</TabsTrigger>
          <TabsTrigger value="categories">Categories</TabsTrigger>
          <TabsTrigger value="fields">Custom fields</TabsTrigger>
        </TabsList>

        <TabsContent value="items">
          <EmptyState
            icon={<Package className="size-5" strokeWidth={1.5} aria-hidden />}
            title="Nothing here yet"
            description="Nothing here yet — add your first item and we'll keep track of it."
            actionLabel="New item"
            actionHref={`/p/${property.slug}/inventory/items/new`}
          />
        </TabsContent>

        <TabsContent value="locations">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b border-border/70 px-6 py-5">
              <CardTitle>Locations</CardTitle>
              <CardDescription>
                The buildings, rooms, and containers at {property.name}.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-6 py-6">
              <LocationTree
                propertyId={property.id}
                locations={locationRows}
                canManage={canManage}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="categories">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b border-border/70 px-6 py-5">
              <CardTitle>Categories</CardTitle>
              <CardDescription>
                Shared buckets for grouping items at {property.name}.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-6 py-6">
              <CategoryManager
                propertyId={property.id}
                categories={categoryRows}
                canManage={canManage}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="fields">
          <Card className="gap-0 py-0">
            <CardHeader className="border-b border-border/70 px-6 py-5">
              <CardTitle>Custom fields</CardTitle>
              <CardDescription>
                Extra item details that matter at {property.name}.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-6 py-6">
              <FieldDefinitionManager
                propertyId={property.id}
                definitions={definitionRows}
                canManage={canManage}
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function InventoryPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
