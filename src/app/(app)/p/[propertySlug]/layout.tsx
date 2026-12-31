import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { getSessionActor } from "@/server/auth/actor";
import { getPropertyBySlug } from "@/server/services/properties";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";
import { DEMO_PROPERTY_SLUGS } from "@/demo/constants";

interface PropertyLayoutProps {
  children: ReactNode;
  params: Promise<{ propertySlug: string }>;
}

export const instant = false;

/** Static demo builds emit every demo property's page tree. */
function demoPropertyParams() {
  return DEMO_PROPERTY_SLUGS.map((propertySlug) => ({ propertySlug }));
}

// Only expose a static-param generator for static exports; Cache Components
// (normal builds) rejects a generator that returns an empty list.
export const generateStaticParams =
  process.env.STATIC_EXPORT === "1" ? demoPropertyParams : undefined;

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
