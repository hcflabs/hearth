import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { getSessionActor } from "@/server/auth/actor";
import { SittingInstructionsManager } from "@/components/pets/sitting-instructions-manager";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata = {
  title: `Sitting instructions · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="mt-8 h-48 w-full rounded-[1rem]" />
      <Skeleton className="mt-5 h-48 w-full rounded-[1rem]" />
    </div>
  );
}

async function SittingInstructionsContent() {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");
  return <SittingInstructionsManager />;
}

export default function SittingInstructionsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <SittingInstructionsContent />
    </Suspense>
  );
}
