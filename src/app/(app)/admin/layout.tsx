import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getSessionActor } from "@/server/auth/actor";

export const instant = false;

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");
  if (!actor.isAdmin) redirect("/");

  return <>{children}</>;
}
