"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BookOpenCheck, PawPrint, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/empty-state";
import { describePetsError, listPets } from "@/lib/pets-ui/api";
import {
  formatPetAge,
  formatPetDate,
  petSexLabel,
  petPhotoSrc,
  prettyToken,
  SPECIES_SUGGESTIONS,
} from "@/lib/pets-ui/format";
import type { PetSummary } from "@/lib/pets-ui/types";
import { SectionEmpty, SectionError } from "./ui";

const ALL_SPECIES = "__all__";

export function PetsDenseList({ pets }: { pets: PetSummary[] }) {
  return (
    <ul
      aria-label="Pets"
      className="divide-y divide-foreground/10 overflow-hidden rounded-[0.75rem] bg-card ring-1 ring-foreground/10"
    >
      {pets.map((pet) => {
        const photo = petPhotoSrc(pet.primaryPhoto);
        const speciesLine = `${prettyToken(pet.species)}${pet.breed ? ` · ${pet.breed}` : ""}`;
        const ageSexLine = `${formatPetAge(pet.age, pet.birthDateIsEstimated)} · ${petSexLabel(pet.sex)}`;
        const bornLine = pet.birthDate
          ? `Born ${formatPetDate(pet.birthDate)}${pet.birthDateIsEstimated ? " (estimated)" : ""}`
          : null;
        return (
          <li key={pet.id}>
            <Link
              href={`/pets/${pet.id}`}
              className="group flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4"
            >
              <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[0.5rem] bg-muted/50">
                {photo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- authenticated pet file bytes cannot use next/image optimizer
                  <img src={photo} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <PawPrint className="size-4 text-muted-foreground/60" strokeWidth={1.5} aria-hidden />
                )}
              </span>

              {/* Narrow viewports: compact two-line row */}
              <span className="min-w-0 flex-1 md:hidden">
                <span className="flex items-center gap-2">
                  <span className="truncate font-heading text-base font-semibold text-foreground">
                    {pet.name}
                  </span>
                  {pet.archivedAt ? (
                    <Badge variant="secondary" className="shrink-0">
                      Archived
                    </Badge>
                  ) : null}
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {speciesLine} · {ageSexLine}
                  {bornLine ? ` · ${bornLine}` : ""}
                </span>
              </span>

              {/* Wider viewports: dense scannable columns */}
              <span className="hidden min-w-0 flex-1 items-center gap-4 md:grid md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1fr)]">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-heading text-base font-semibold text-foreground">
                    {pet.name}
                  </span>
                  {pet.archivedAt ? (
                    <Badge variant="secondary" className="shrink-0">
                      Archived
                    </Badge>
                  ) : null}
                </span>
                <span className="truncate text-sm text-muted-foreground">{speciesLine}</span>
                <span className="truncate text-sm text-muted-foreground">{ageSexLine}</span>
                <span className="truncate text-sm text-muted-foreground">
                  {bornLine ?? "Birth date not provided"}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function PetsLoadingRows() {
  return (
    <div
      className="divide-y divide-foreground/10 overflow-hidden rounded-[0.75rem] bg-card ring-1 ring-foreground/10"
      role="status"
      aria-label="Loading pets"
    >
      {[0, 1, 2, 3, 4, 5, 6].map((item) => (
        <div key={item} className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
          <Skeleton className="size-9 shrink-0 rounded-[0.5rem]" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-48 max-w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function PetsList() {
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [species, setSpecies] = useState(ALL_SPECIES);
  const [page, setPage] = useState(1);
  const [pets, setPets] = useState<PetSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(24);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const requestId = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(queryInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [queryInput]);

  useEffect(() => {
    const current = ++requestId.current;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await listPets({
          q: query || undefined,
          species: species === ALL_SPECIES ? undefined : species,
          page,
          limit: 24,
          sort: "name",
        });
        if (requestId.current !== current) return;
        setPets(response.pets);
        setTotal(response.total);
        setLimit(response.limit);
      } catch (caught) {
        if (requestId.current !== current) return;
        setPets([]);
        setTotal(0);
        setError(describePetsError(caught));
      } finally {
        if (requestId.current === current) setLoading(false);
      }
    }
    void load();
  }, [query, species, page, reloadToken]);

  const hasFilters = query.trim() !== "" || species !== ALL_SPECIES;
  const pageCount = Math.max(1, Math.ceil(total / Math.max(limit, 1)));

  const speciesOptions = [
    { value: ALL_SPECIES, label: "All species" },
    ...SPECIES_SUGGESTIONS.map((item) => ({ value: item, label: prettyToken(item) })),
  ];

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 sm:px-8">
      <PageHeader
        eyebrow="Pets"
        title="Your animal family"
        description="Health records, weight, vaccinations, and sitter notes for the animals in your care — kept together and always yours."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/sitting-instructions"
              className={buttonVariants({
                variant: "outline",
                size: "lg",
                className: "gap-1.5",
              })}
            >
              <BookOpenCheck className="size-4" strokeWidth={1.5} aria-hidden />
              Sitting instructions
            </Link>
            <Link href="/pets/new" className={buttonVariants({ size: "lg", className: "gap-1.5" })}>
              <Plus className="size-4" strokeWidth={1.5} aria-hidden />
              Add a pet
            </Link>
          </div>
        }
      />

      <div className="mt-8 flex flex-col gap-3 rounded-[1rem] bg-card p-4 ring-1 ring-foreground/10 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            strokeWidth={1.5}
            aria-hidden
          />
          <Input
            value={queryInput}
            onChange={(event) => setQueryInput(event.target.value)}
            placeholder="Search by name, breed, species, or microchip"
            aria-label="Search pets"
            maxLength={200}
            className="h-9 pl-8"
          />
        </div>
        <Select
          items={speciesOptions}
          value={species}
          onValueChange={(value) => {
            if (typeof value === "string") {
              setSpecies(value);
              setPage(1);
            }
          }}
        >
          <SelectTrigger aria-label="Filter by species" className="h-9 w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {speciesOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="mt-8">
        {loading ? (
          <PetsLoadingRows />
        ) : error ? (
          <SectionError
            title="We couldn't load your pets just now"
            message={error}
            onRetry={() => setReloadToken((token) => token + 1)}
          />
        ) : pets.length === 0 ? (
          hasFilters ? (
            <SectionEmpty
              icon={<Search className="size-5" strokeWidth={1.5} aria-hidden />}
              title="No pets match those filters"
              description="Try a different name or species, or clear the filters to see everyone again."
              action={
                <Button
                  type="button"
                  variant="outline"
                  className="h-8 px-3"
                  onClick={() => {
                    setQueryInput("");
                    setQuery("");
                    setSpecies(ALL_SPECIES);
                    setPage(1);
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <SectionEmpty
              icon={<PawPrint className="size-5" strokeWidth={1.5} aria-hidden />}
              title="No pets yet"
              description="Add your first pet and we'll keep their records, weight history, and care notes in one calm place."
              action={
                <Link href="/pets/new" className={buttonVariants({ className: "gap-1.5" })}>
                  <Plus className="size-4" strokeWidth={1.5} aria-hidden />
                  Add your first pet
                </Link>
              }
            />
          )
        ) : (
          <>
            <div className="mb-4 flex items-center justify-between gap-3 text-sm text-muted-foreground">
              <p>
                {total} {total === 1 ? "pet" : "pets"}
              </p>
              {pageCount > 1 ? (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                  >
                    Previous
                  </Button>
                  <span>
                    Page {page} of {pageCount}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page >= pageCount}
                    onClick={() => setPage((current) => current + 1)}
                  >
                    Next
                  </Button>
                </div>
              ) : null}
            </div>
            <PetsDenseList pets={pets} />
          </>
        )}
      </div>
    </div>
  );
}
