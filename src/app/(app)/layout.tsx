import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { user } from "@/server/db/schema/auth";
import { getSessionActor } from "@/server/auth/actor";
import { listAccessibleProperties } from "@/server/services/properties";
import { getNavLayout } from "@/server/services/navLayout";
import { AppShell } from "@/components/app-shell";

export const instant = false;

export default async function AppLayout({ children }: { children: ReactNode }) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const rows = await db
    .select({ name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, actor.userId))
    .limit(1);
  const me = rows[0];
  if (!me) redirect("/login");

  const properties = await listAccessibleProperties(actor);
  const navLayout = await getNavLayout(actor);

  return (
    <AppShell
      actor={{ name: me.name, email: me.email, isAdmin: actor.isAdmin }}
      navLayout={navLayout}
      properties={properties.map((property) => ({
        id: property.id,
        slug: property.slug,
        name: property.name,
      }))}
    >
      {children}
    </AppShell>
  );
}
