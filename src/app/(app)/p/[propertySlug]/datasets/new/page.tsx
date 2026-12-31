import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "@/server/connection";
import { PageHeader } from "@/components/empty-state";
import { DatasetForm } from "@/components/datasets/dataset-form";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionActor } from "@/server/auth/actor";
import { getEffectiveRole } from "@/server/services/authorization";
import { getPropertyBySlug } from "@/server/services/properties";

export const metadata = {
  title: `New dataset · ${process.env.NEXT_PUBLIC_APP_NAME || "Hearth"}`,
};

interface PageProps {
  params: Promise<{ propertySlug: string }>;
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-[900px] px-6 py-10 sm:px-8">
      <Skeleton className="h-9 w-56" />
      <Skeleton className="mt-10 h-56 w-full rounded-[1rem]" />
    </div>
  );
}

async function Content({ params }: PageProps) {
  await connection();
  const actor = await getSessionActor();
  if (!actor) redirect("/login");

  const { propertySlug } = await params;
  let property;
  try {
    property = await getPropertyBySlug(actor, propertySlug);
  } catch {
    notFound();
  }

  const role = await getEffectiveRole(actor, property.id);
  const canWrite = role === "admin" || role === "editor" || role === "owner";

  return (
    <div className="mx-auto w-full max-w-[900px] px-6 py-10 sm:px-8">
      <div className="mb-6">
        <Link
          href={`/p/${property.slug}/datasets`}
          className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          ← Back to datasets
        </Link>
      </div>

      <PageHeader
        eyebrow="Datasets"
        title="New dataset"
        description="Make a simple table for the things that don't fit anywhere else."
      />

      <div className="mt-8">
        {canWrite ? (
          <DatasetForm
            mode="create"
            propertyId={property.id}
            propertySlug={property.slug}
          />
        ) : (
          <section className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
            <h2 className="font-heading text-xl font-semibold text-foreground">
              You can view this property, but not create datasets
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
              Ask an owner or editor to start one, or have them change your role for this
              property.
            </p>
            <Link
              href={`/p/${property.slug}/datasets`}
              className={buttonVariants({ variant: "outline", className: "mt-6 h-9 px-4" })}
            >
              Back to datasets
            </Link>
          </section>
        )}
      </div>
    </div>
  );
}

export default function NewDatasetPage({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
