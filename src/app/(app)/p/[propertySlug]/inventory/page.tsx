import { redirect } from "next/navigation";
import { listFilterHref } from "@/lib/place-filter";

interface PageProps {
  params: Promise<{ propertySlug: string }>;
}

/**
 * Legacy property-scoped inventory URL. The unified inventory list lives at
 * `/inventory`, narrowed to this place with `?place=<slug>`.
 */
export default async function InventoryPage({ params }: PageProps) {
  const { propertySlug } = await params;
  redirect(listFilterHref("/inventory", { place: propertySlug }));
}
