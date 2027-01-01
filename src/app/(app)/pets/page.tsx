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
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <Skeleton key={item} className="aspect-[4/3] w-full rounded-[1rem]" />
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
