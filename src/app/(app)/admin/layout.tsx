import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { getSessionActor } from "@/server/auth/actor";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  // Non-admins are handled per page: the Places pages render an in-shell 403
  // panel (with a real 403 status from the proxy), and the other admin pages
  // redirect themselves.
  return <>{children}</>;
}
