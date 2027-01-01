import { redirect } from "next/navigation";
import { listFilterHref } from "@/lib/place-filter";

interface PageProps {
  params: Promise<{ propertySlug: string }>;
}

/**
 * Legacy property-scoped projects URL. The unified projects list lives at
 * `/projects`, narrowed to this place with `?place=<slug>`.
 */
export default async function ProjectsPage({ params }: PageProps) {
  const { propertySlug } = await params;
  redirect(listFilterHref("/projects", { place: propertySlug }));
}
