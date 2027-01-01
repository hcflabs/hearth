import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { getSessionActor } from "@/server/auth/actor";
import { PetDetail } from "@/components/pets/pet-detail";
import { Skeleton } from "@/components/ui/skeleton";
import { DEMO_PET_IDS } from "@/demo/constants";

export const metadata = {
  title: `Pet · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ petId: string }>;
}

function demoPetParams() {
  return DEMO_PET_IDS.map((petId) => ({ petId }));
}

export const generateStaticParams =
  process.env.STATIC_EXPORT === "1" ? demoPetParams : undefined;

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-8 sm:px-8">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-6 h-36 w-full rounded-[1rem]" />
      <Skeleton className="mt-6 h-9 w-full rounded-[0.75rem]" />
      <Skeleton className="mt-6 h-72 w-full rounded-[1rem]" />
    </div>
  );
}

async function PetDetailContent({ params }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");
  const { petId } = await params;
  return <PetDetail petId={petId} />;
}

export default function PetDetailPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <PetDetailContent params={params} />
    </Suspense>
  );
}
