"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PawPrint, Plus, Search } from "lucide-react";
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

export function PetsListGrid({ pets }: { pets: PetSummary[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {pets.map((pet) => {
        const photo = petPhotoSrc(pet.primaryPhoto);
        return (
          <li key={pet.id}>
            <Link
              href={`/pets/${pet.id}`}
              className="group block overflow-hidden rounded-[1rem] bg-card ring-1 ring-foreground/10 transition-colors hover:ring-foreground/25 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring"
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-gradient-to-br from-accent/60 via-muted/50 to-secondary/50">
                {photo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- authenticated pet file bytes cannot use next/image optimizer
                  <img
                    src={photo}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-[1.02]"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <PawPrint className="size-10 text-muted-foreground/50" strokeWidth={1.5} aria-hidden />
                  </div>
                )}
                {pet.archivedAt ? (
                  <Badge variant="secondary" className="absolute top-3 left-3 border-foreground/20 bg-card/95">
                    Archived
                  </Badge>
                ) : null}
              </div>
              <div className="space-y-1.5 p-4">
                <h2 className="font-heading text-lg font-semibold text-foreground">{pet.name}</h2>
                <p className="text-sm text-muted-foreground">
                  {prettyToken(pet.species)}
                  {pet.breed ? ` · ${pet.breed}` : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatPetAge(pet.age, pet.birthDateIsEstimated)} · {petSexLabel(pet.sex)}
                </p>
                {pet.birthDate ? (
                  <p className="text-xs text-muted-foreground/80">
                    Born {formatPetDate(pet.birthDate)}
                    {pet.birthDateIsEstimated ? " (estimated)" : ""}
                  </p>
                ) : null}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function PetsLoadingGrid() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label="Loading pets">
      {[0, 1, 2, 3, 4, 5].map((item) => (
        <div key={item} className="overflow-hidden rounded-[1rem] bg-card ring-1 ring-foreground/10">
          <Skeleton className="aspect-[4/3] w-full rounded-none" />
          <div className="space-y-2 p-4">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-24" />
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
          <Link href="/pets/new" className={buttonVariants({ size: "lg", className: "gap-1.5" })}>
            <Plus className="size-4" strokeWidth={1.5} aria-hidden />
            Add a pet
          </Link>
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
          <PetsLoadingGrid />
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
            <PetsListGrid pets={pets} />
          </>
        )}
      </div>
    </div>
  );
}
