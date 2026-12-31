import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { PageHeader, EmptyState } from "@/components/empty-state";
import { getSessionActor } from "@/server/auth/actor";
import { getPropertyBySlug } from "@/server/services/properties";

interface PropertyEmptyPageProps {
  propertySlug: string;
  title: string;
  description: string;
  icon: ReactNode;
  emptyTitle: string;
  emptyDescription: string;
  actionLabel?: string;
  actionPath?: string;
}

/** Placeholder screen for a property module until its task replaces it. */
export async function PropertyEmptyPage({
  propertySlug,
  title,
  description,
  icon,
  emptyTitle,
  emptyDescription,
  actionLabel,
  actionPath,
}: PropertyEmptyPageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  let property;
  try {
    property = await getPropertyBySlug(actor, propertySlug);
  } catch {
    notFound();
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader title={title} description={description} />
      <EmptyState
        icon={icon}
        title={emptyTitle}
        description={emptyDescription}
        actionLabel={actionLabel}
        actionHref={actionPath ? `/p/${property.slug}/${actionPath}` : undefined}
      />
    </div>
  );
}
