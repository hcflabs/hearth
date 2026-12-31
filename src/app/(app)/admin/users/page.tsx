import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { readSearchParams } from "@/server/search-params";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/empty-state";
import { AdminNav } from "@/components/admin/admin-nav";
import { UserTable, type AdminUserRow } from "@/components/admin/user-table";
import { getSessionActor } from "@/server/auth/actor";
import { adminListUsers } from "@/server/services/users";

export const metadata = {
  title: `People · Admin · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  searchParams: Promise<{ q?: string | string[] }>;
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <Skeleton className="h-9 w-56" />
      <Skeleton className="mt-10 h-48 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ searchParams }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");
  if (!actor.isAdmin) redirect("/");

  const params = await readSearchParams(searchParams);
  const search = typeof params.q === "string" ? params.q : "";

  const users = await adminListUsers(actor, { search });
  const rows: AdminUserRow[] = users.map((user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    banned: user.banned,
    banReason: user.banReason,
    createdAt: user.createdAt.toISOString(),
    lastSeenAt: user.lastSeenAt ? user.lastSeenAt.toISOString() : null,
    isSelf: user.id === actor.userId,
  }));

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Household admin"
        title="People"
        description="Everyone who can sign in to Hearth, with the tools to add, promote, or pause an account."
      />
      <AdminNav />
      <div className="mt-6">
        <UserTable users={rows} search={search} />
      </div>
    </div>
  );
}

export default function AdminUsersPage({ searchParams }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
