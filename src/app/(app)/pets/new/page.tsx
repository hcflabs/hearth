import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { connection } from "@/server/connection";
import { getSessionActor } from "@/server/auth/actor";
import { PageHeader } from "@/components/empty-state";
import { PetForm } from "@/components/pets/pet-form";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata = {
  title: `Add a pet · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[860px] px-6 py-10 sm:px-8">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-4 h-9 w-64" />
      <Skeleton className="mt-8 h-96 w-full rounded-[1rem]" />
    </div>
  );
}

async function NewPetContent() {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  return (
    <div className="mx-auto w-full max-w-[860px] px-6 py-10 sm:px-8">
      <div className="mb-4">
        <Link
          href="/pets"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" strokeWidth={1.5} aria-hidden />
          Back to pets
        </Link>
      </div>
      <PageHeader
        eyebrow="Pets"
        title="Add a pet"
        description="Start with the basics. You can add weight, health records, vaccinations, and sitter notes on the pet's page."
      />
      <div className="mt-8 rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
        <PetForm mode="create" />
      </div>
    </div>
  );
}

export default function NewPetPage() {
  return (
    <Suspense fallback={<Loading />}>
      <NewPetContent />
    </Suspense>
  );
}
