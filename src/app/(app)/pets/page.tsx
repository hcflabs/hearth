import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { getSessionActor } from "@/server/auth/actor";
import { PetsList } from "@/components/pets/pets-list";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata = {
  title: `Pets · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <div className="space-y-3">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="mt-8 h-16 w-full rounded-[1rem]" />
      <div className="mt-8 space-y-2">
        {[0, 1, 2, 3, 4].map((item) => (
          <Skeleton key={item} className="h-14 w-full rounded-[0.75rem]" />
        ))}
      </div>
    </div>
  );
}

async function PetsContent() {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");
  return <PetsList />;
}

export default function PetsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <PetsContent />
    </Suspense>
  );
}
