"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArrowLeft, PawPrint, Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatUtcDateTime } from "@/lib/date-format";
import { archivePet, describePetsError, getPet, PetsApiError } from "@/lib/pets-ui/api";
import {
  formatGrams,
  formatPetAge,
  formatPetDate,
  formatWeight,
  petPhotoSrc,
  petSexLabel,
  prettyToken,
} from "@/lib/pets-ui/format";
import type { Pet } from "@/lib/pets-ui/types";
import { EmergencyVetsSection } from "./emergency-vets-section";
import { FilesSection } from "./files-section";
import { HandlingInstructionsSection } from "./handling-instructions-section";
import { HealthRecordsSection } from "./health-records-section";
import { InsuranceSection } from "./insurance-section";
import { PetEditDialog } from "./pet-form";
import { ConfirmDialog, PetSectionCard, SectionError } from "./ui";
import { VaccinationsSection } from "./vaccinations-section";
import { WeightSection } from "./weight-section";

export type PetDetailTab =
  | "overview"
  | "weights"
  | "health"
  | "vaccinations"
  | "insurance"
  | "emergency-vets"
  | "handling"
  | "files";

export const PET_DETAIL_TABS: ReadonlyArray<{ value: PetDetailTab; label: string }> = [
  { value: "overview", label: "Overview" },
  { value: "weights", label: "Weight history" },
  { value: "health", label: "Health records" },
  { value: "vaccinations", label: "Vaccinations" },
  { value: "insurance", label: "Insurance" },
  { value: "emergency-vets", label: "Emergency vets" },
  { value: "handling", label: "Handling instructions" },
  { value: "files", label: "Files" },
];

function DetailValue({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="rounded-[0.75rem] bg-muted/20 px-4 py-3 ring-1 ring-foreground/10">
      <dt className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1.5 text-sm leading-6 text-foreground">{children}</dd>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function PetOverview({
  pet,
  onSelectTab,
}: {
  pet: Pet;
  onSelectTab: (tab: PetDetailTab) => void;
}) {
  const countCards: Array<{ tab: PetDetailTab; label: string; value: number }> = [
    { tab: "weights", label: "Weight entries", value: pet.counts.weightEntries },
    { tab: "health", label: "Health records", value: pet.counts.healthRecords },
    { tab: "vaccinations", label: "Vaccinations", value: pet.counts.vaccinations },
    { tab: "insurance", label: "Insurance policies", value: pet.counts.insurancePolicies },
    { tab: "emergency-vets", label: "Emergency vets", value: pet.counts.emergencyVets },
    { tab: "files", label: "Files", value: pet.counts.files },
  ];

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {countCards.map((card) => (
          <button
            key={card.tab}
            type="button"
            onClick={() => onSelectTab(card.tab)}
            className="rounded-[0.9rem] bg-card px-4 py-3 text-left ring-1 ring-foreground/10 transition-colors hover:ring-foreground/25 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring"
          >
            <span className="block font-heading text-2xl font-semibold text-foreground">
              {card.value}
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{card.label}</span>
          </button>
        ))}
      </div>

      <PetSectionCard
        title="Core details"
        description="Identity, markings, and current weight. Private details stay inside your household."
      >
        <dl className="grid gap-3 sm:grid-cols-2">
          <DetailValue label="Species">{prettyToken(pet.species)}</DetailValue>
          <DetailValue label="Breed">{pet.breed ?? <span className="text-muted-foreground">Not provided</span>}</DetailValue>
          <DetailValue label="Sex">{petSexLabel(pet.sex)}</DetailValue>
          <DetailValue label="Age">
            {formatPetAge(pet.age, pet.birthDateIsEstimated)}
            {pet.birthDate ? (
              <span className="block text-xs text-muted-foreground">
                Born {formatPetDate(pet.birthDate)}
                {pet.birthDateIsEstimated ? " (estimated)" : ""}
              </span>
            ) : null}
          </DetailValue>
          <DetailValue label="Microchip number" hint="Private — household members only.">
            {pet.microchipNumber ?? <span className="text-muted-foreground">Not provided</span>}
          </DetailValue>
          <DetailValue label="Color and markings">
            {pet.colorMarkings ?? <span className="text-muted-foreground">Not provided</span>}
          </DetailValue>
          <DetailValue label="Current weight" hint="From the latest non-archived weigh-in.">
            {pet.currentWeight ? (
              <>
                {formatWeight(pet.currentWeight.value, pet.currentWeight.unit)}
                <span className="block text-xs text-muted-foreground">
                  {formatGrams(pet.currentWeight.normalizedGrams)} ·{" "}
                  {formatPetDate(pet.currentWeight.measuredOn)}
                </span>
              </>
            ) : (
              <span className="text-muted-foreground">No weight recorded</span>
            )}
          </DetailValue>
          <DetailValue label="Archived">
            {pet.archivedAt ? formatUtcDateTime(pet.archivedAt) : "No"}
          </DetailValue>
          <DetailValue label="Added">{formatUtcDateTime(pet.createdAt)}</DetailValue>
          <DetailValue label="Last updated">{formatUtcDateTime(pet.updatedAt)}</DetailValue>
        </dl>
      </PetSectionCard>
    </div>
  );
}

function DetailLoading() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-8 sm:px-8" role="status" aria-label="Loading pet">
      <Skeleton className="h-4 w-24" />
      <div className="mt-6 flex items-start gap-4 rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
        <Skeleton className="size-20 rounded-[1rem]" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-3 w-12" />
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-5 w-40" />
        </div>
      </div>
      <Skeleton className="mt-6 h-9 w-full rounded-[0.75rem]" />
      <Skeleton className="mt-6 h-72 w-full rounded-[1rem]" />
    </div>
  );
}

function PetNotFound() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-8 sm:px-8">
      <Link
        href="/pets"
        className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
      >
        ← Back to pets
      </Link>
      <section
        role="alert"
        className="mt-6 rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10"
      >
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <PawPrint className="size-5" strokeWidth={1.5} aria-hidden />
        </div>
        <h1 className="mt-4 font-heading text-xl font-semibold text-foreground">
          We couldn&apos;t find that pet
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
          It may have been removed, or the link might be out of date. Head back to your pets to pick
          another one.
        </p>
        <Link href="/pets" className={buttonVariants({ className: "mt-5 gap-1.5" })}>
          <ArrowLeft className="size-4" strokeWidth={1.5} aria-hidden />
          Back to pets
        </Link>
      </section>
    </div>
  );
}

export function PetDetail({ petId }: { petId: string }) {
  const router = useRouter();
  const [pet, setPet] = useState<Pet | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [tab, setTab] = useState<PetDetailTab>("overview");
  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState("");
  const requestId = useRef(0);

  useEffect(() => {
    const current = ++requestId.current;
    async function load() {
      setLoading(true);
      setError("");
      setNotFound(false);
      try {
        const result = await getPet(petId);
        if (requestId.current !== current) return;
        setPet(result);
      } catch (caught) {
        if (requestId.current !== current) return;
        if (caught instanceof PetsApiError && caught.status === 404) {
          setNotFound(true);
          setPet(null);
        } else {
          setError(describePetsError(caught));
        }
      } finally {
        if (requestId.current === current) setLoading(false);
      }
    }
    void load();
  }, [petId, reloadToken]);

  function refreshPet() {
    getPet(petId)
      .then((result) => setPet(result))
      .catch(() => {
        // Keep the last good view; sections surface their own errors.
      });
  }

  async function confirmArchive() {
    if (!pet) return;
    setArchiving(true);
    setArchiveError("");
    try {
      await archivePet(pet.id);
      setArchiveOpen(false);
      router.push("/pets");
      router.refresh();
    } catch (caught) {
      setArchiveError(describePetsError(caught));
    } finally {
      setArchiving(false);
    }
  }

  if (loading && !pet) return <DetailLoading />;
  if (notFound) return <PetNotFound />;
  if (error && !pet) {
    return (
      <div className="mx-auto w-full max-w-[1200px] px-6 py-8 sm:px-8">
        <Link
          href="/pets"
          className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          ← Back to pets
        </Link>
        <div className="mt-6">
          <SectionError
            title="We couldn't load this pet just now"
            message={error}
            onRetry={() => setReloadToken((token) => token + 1)}
          />
        </div>
      </div>
    );
  }
  if (!pet) return <DetailLoading />;

  const photo = petPhotoSrc(pet.primaryPhoto);
  const readOnly = Boolean(pet.archivedAt);
  const canWrite = !readOnly;

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-8 sm:px-8">
      <div className="mb-4">
        <Link
          href="/pets"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" strokeWidth={1.5} aria-hidden />
          Back to pets
        </Link>
      </div>

      {readOnly ? (
        <div
          role="status"
          className="mb-4 rounded-[0.75rem] bg-muted/40 px-4 py-3 text-sm text-muted-foreground ring-1 ring-foreground/10"
        >
          This pet is archived — details are read-only until it is restored.
        </div>
      ) : null}

      <header className="flex flex-col gap-4 rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-[1rem] bg-gradient-to-br from-accent/70 via-muted/60 to-secondary/60">
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- authenticated pet file bytes cannot use next/image optimizer
              <img src={photo} alt="" className="h-full w-full object-cover" />
            ) : (
              <PawPrint className="size-8 text-muted-foreground/60" strokeWidth={1.5} aria-hidden />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">Pet</p>
            <h1 className="mt-1 font-heading text-3xl font-semibold tracking-tight text-foreground">
              {pet.name}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{prettyToken(pet.species)}</Badge>
              {pet.breed ? <Badge variant="outline">{pet.breed}</Badge> : null}
              <Badge variant="outline">{petSexLabel(pet.sex)}</Badge>
              <span className="text-sm text-muted-foreground">
                {formatPetAge(pet.age, pet.birthDateIsEstimated)}
              </span>
              {pet.archivedAt ? <Badge variant="secondary">Archived</Badge> : null}
            </div>
          </div>
        </div>

        {canWrite ? (
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <Button
              type="button"
              className="h-9 gap-1.5 px-3.5"
              onClick={() => setEditOpen(true)}
            >
              <Pencil className="size-4" strokeWidth={1.5} aria-hidden />
              Edit pet
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-9 gap-1.5 px-3 text-destructive hover:text-destructive"
              onClick={() => {
                setArchiveError("");
                setArchiveOpen(true);
              }}
            >
              <Archive className="size-4" strokeWidth={1.5} aria-hidden />
              Archive
            </Button>
          </div>
        ) : null}
      </header>

      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (typeof value === "string") setTab(value as PetDetailTab);
        }}
        className="mt-6 gap-6"
      >
        <TabsList
          variant="line"
          className="justify-start gap-5 overflow-x-auto border-b border-border p-0"
        >
          {PET_DETAIL_TABS.map((item) => (
            <TabsTrigger key={item.value} value={item.value}>
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="overview" className="mt-2">
          <PetOverview pet={pet} onSelectTab={setTab} />
        </TabsContent>
        <TabsContent value="weights" className="mt-2">
          <WeightSection petId={pet.id} canWrite={canWrite} onPetChanged={refreshPet} />
        </TabsContent>
        <TabsContent value="health" className="mt-2">
          <HealthRecordsSection petId={pet.id} canWrite={canWrite} onPetChanged={refreshPet} />
        </TabsContent>
        <TabsContent value="vaccinations" className="mt-2">
          <VaccinationsSection petId={pet.id} canWrite={canWrite} onPetChanged={refreshPet} />
        </TabsContent>
        <TabsContent value="insurance" className="mt-2">
          <InsuranceSection petId={pet.id} canWrite={canWrite} onPetChanged={refreshPet} />
        </TabsContent>
        <TabsContent value="emergency-vets" className="mt-2">
          <EmergencyVetsSection petId={pet.id} canWrite={canWrite} onPetChanged={refreshPet} />
        </TabsContent>
        <TabsContent value="handling" className="mt-2">
          <HandlingInstructionsSection petId={pet.id} canWrite={canWrite} onPetChanged={refreshPet} />
        </TabsContent>
        <TabsContent value="files" className="mt-2">
          <FilesSection petId={pet.id} canWrite={canWrite} onPetChanged={refreshPet} />
        </TabsContent>
      </Tabs>

      {canWrite ? (
        <PetEditDialog
          pet={pet}
          open={editOpen}
          onOpenChange={setEditOpen}
          onSaved={(saved) => setPet(saved)}
        />
      ) : null}

      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title={`Archive ${pet.name}?`}
        description="This pet will disappear from the main list. Their records stay available if you include archived pets later."
        confirmLabel="Archive pet"
        pending={archiving}
        error={archiveError}
        onConfirm={() => void confirmArchive()}
      />
    </div>
  );
}
