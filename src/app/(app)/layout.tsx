import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { getSessionActor } from "@/server/auth/actor";
import { getOwnProfile } from "@/server/services/account";
import { listAccessibleProperties } from "@/server/services/properties";
import { AppShell } from "@/components/app-shell";

export const instant = false;

export default async function AppLayout({ children }: { children: ReactNode }) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const me = await getOwnProfile(actor);
  if (!me) redirect("/login");

  const properties = await listAccessibleProperties(actor);

  return (
    <AppShell
      actor={{ name: me.name, email: me.email, isAdmin: actor.isAdmin }}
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
