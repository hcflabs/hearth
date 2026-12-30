import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Settings } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, PageHeader } from "@/components/empty-state";
import { getSessionActor } from "@/server/auth/actor";

export const metadata = {
  title: `Settings · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <Skeleton className="h-9 w-56" />
      <Skeleton className="mt-10 h-48 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content() {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Your account"
        title="Settings"
        description="Your profile, active sessions, and API token keys."
      />
      <EmptyState
        icon={<Settings className="size-5" strokeWidth={1.5} aria-hidden />}
        title="Account settings are on their way"
        description="Profile details, active sessions, and token keys will live here."
      />
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Content />
    </Suspense>
  );
}
