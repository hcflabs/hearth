import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { getSessionActor } from "@/server/auth/actor";
import { getPropertyBySlug } from "@/server/services/properties";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";

interface PropertyLayoutProps {
  children: ReactNode;
  params: Promise<{ propertySlug: string }>;
}

export const instant = false;

export default async function PropertyLayout({
  children,
  params,
}: PropertyLayoutProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const { propertySlug } = await params;
  try {
    await getPropertyBySlug(actor, propertySlug);
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) {
      notFound();
    }
    throw error;
  }

  return children;
}
