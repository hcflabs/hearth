"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PROPERTY_KIND_OPTIONS } from "@/lib/properties";

export interface EditableProperty {
  id: string;
  name: string;
  slug: string;
  kind: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  timezone: string | null;
  currency: string;
  notes: string | null;
}

interface PropertyFormProps {
  mode: "create" | "edit";
  property?: EditableProperty;
}

interface ApiErrorBody {
  error?: { message?: string };
}

const KIND_ITEMS = PROPERTY_KIND_OPTIONS.map((option) => ({
  value: option.value,
  label: option.label,
}));

function Field({
  id,
  label,
  hint,
  required = false,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        {label}
        {required ? (
          <>
            <span className="ml-0.5 text-destructive" aria-hidden>
              *
            </span>
            <span className="sr-only"> (required)</span>
          </>
        ) : null}
      </Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function PropertyForm({ mode, property }: PropertyFormProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [name, setName] = useState(property?.name ?? "");
  const [slug, setSlug] = useState(property?.slug ?? "");
  const [kind, setKind] = useState<string>(property?.kind ?? "primary_residence");
  const [addressLine1, setAddressLine1] = useState(property?.addressLine1 ?? "");
  const [addressLine2, setAddressLine2] = useState(property?.addressLine2 ?? "");
  const [city, setCity] = useState(property?.city ?? "");
  const [region, setRegion] = useState(property?.region ?? "");
  const [postalCode, setPostalCode] = useState(property?.postalCode ?? "");
  const [country, setCountry] = useState(property?.country ?? "");
  const [timezone, setTimezone] = useState(property?.timezone ?? "");
  const [currency, setCurrency] = useState(property?.currency ?? "");
  const [notes, setNotes] = useState(property?.notes ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const isEdit = mode === "edit";

  function clearMessages() {
    setError("");
    setNotice("");
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    clearMessages();

    const payload: Record<string, unknown> = {
      name: name.trim(),
      kind,
      addressLine1: addressLine1.trim() || null,
      addressLine2: addressLine2.trim() || null,
      city: city.trim() || null,
      region: region.trim() || null,
      postalCode: postalCode.trim() || null,
      country: country.trim() || null,
      timezone: timezone.trim() || null,
      notes: notes.trim() || null,
    };
    if (slug.trim()) payload.slug = slug.trim();
    if (currency.trim()) payload.currency = currency.trim().toUpperCase();

    try {
      const response = await fetch(
        isEdit ? `/api/v1/properties/${property?.id}` : "/api/v1/properties",
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );

      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(
          body.error?.message ?? "That didn't save. Try again.",
        );
        return;
      }

      if (isEdit) {
        setNotice("Saved");
        router.refresh();
      } else {
        setOpen(false);
        setName("");
        setSlug("");
        setNotes("");
        setAddressLine1("");
        setAddressLine2("");
        setCity("");
        setRegion("");
        setPostalCode("");
        setCountry("");
        setTimezone("");
        router.refresh();
      }
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function handleArchive() {
    if (!property) return;
    setPending(true);
    clearMessages();
    try {
      const response = await fetch(`/api/v1/properties/${property.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(body.error?.message ?? "That didn't archive. Try again.");
        return;
      }
      setArchiveOpen(false);
      router.push("/admin/places");
      router.refresh();
    } catch {
      setError("That didn't archive. Try again.");
    } finally {
      setPending(false);
    }
  }

  const fields = (
    <div className="space-y-5">
      {error ? (
        <p
          role="alert"
          className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success"
        >
          {notice}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="property-name" label="Name" required>
          <Input
            id="property-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Oak Street House"
            required
            maxLength={160}
            className="h-10"
          />
        </Field>
        <Field id="property-kind" label="Type" required>
          <Select
            items={KIND_ITEMS}
            value={kind}
            onValueChange={(value) => {
              if (typeof value === "string") setKind(value);
            }}
          >
            <SelectTrigger
              id="property-kind"
              aria-required="true"
              className="h-10 w-full"
            >
              <SelectValue placeholder="Choose a type" />
            </SelectTrigger>
            <SelectContent>
              {KIND_ITEMS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <Field
        id="property-slug"
        label="Web address"
        hint="Lowercase letters, numbers, and hyphens. Leave blank and we'll create one from the name."
      >
        <Input
          id="property-slug"
          value={slug}
          onChange={(event) => setSlug(event.target.value)}
          placeholder="oak-street-house"
          maxLength={80}
          className="h-10"
        />
      </Field>

      <div className="space-y-4 rounded-[0.875rem] bg-muted/60 p-4 ring-1 ring-border/60">
        <div>
          <h3 className="font-heading text-base font-medium">Where it is</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Optional — a city or postcode is plenty.
          </p>
        </div>
        <Field id="property-address1" label="Address line 1">
          <Input
            id="property-address1"
            value={addressLine1}
            onChange={(event) => setAddressLine1(event.target.value)}
            className="h-10"
          />
        </Field>
        <Field id="property-address2" label="Address line 2">
          <Input
            id="property-address2"
            value={addressLine2}
            onChange={(event) => setAddressLine2(event.target.value)}
            className="h-10"
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="property-city" label="City">
            <Input
              id="property-city"
              value={city}
              onChange={(event) => setCity(event.target.value)}
              className="h-10"
            />
          </Field>
          <Field id="property-region" label="Region or state">
            <Input
              id="property-region"
              value={region}
              onChange={(event) => setRegion(event.target.value)}
              className="h-10"
            />
          </Field>
          <Field id="property-postal" label="Postal code">
            <Input
              id="property-postal"
              value={postalCode}
              onChange={(event) => setPostalCode(event.target.value)}
              className="h-10"
            />
          </Field>
          <Field id="property-country" label="Country">
            <Input
              id="property-country"
              value={country}
              onChange={(event) => setCountry(event.target.value)}
              className="h-10"
            />
          </Field>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="property-timezone"
          label="Time zone"
          hint="Used for maintenance dates and alerts."
        >
          <Input
            id="property-timezone"
            value={timezone}
            onChange={(event) => setTimezone(event.target.value)}
            placeholder="Europe/London"
            className="h-10"
          />
        </Field>
        <Field
          id="property-currency"
          label="Currency"
          hint="Three-letter code, like USD or GBP."
        >
          <Input
            id="property-currency"
            value={currency}
            onChange={(event) => setCurrency(event.target.value.toUpperCase())}
            placeholder="USD"
            maxLength={3}
            className="h-10 uppercase"
          />
        </Field>
      </div>

      <Field id="property-notes" label="Notes">
        <Textarea
          id="property-notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={3}
          placeholder="Anything worth remembering about this place."
        />
      </Field>
    </div>
  );

  if (!isEdit) {
    return (
      <>
        <Button
          type="button"
          size="lg"
          className="h-10 gap-2 px-4"
          onClick={() => {
            setError("");
            setOpen(true);
          }}
        >
          <Plus className="size-4" aria-hidden />
          Add property
        </Button>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Add a property</DialogTitle>
              <DialogDescription>
                Start with the basics. You can fill in the rest whenever you like.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-5">
              {fields}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 px-3"
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" className="h-9 px-4" disabled={pending}>
                  {pending ? "Adding..." : "Add property"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="space-y-5">
        {fields}
        <div className="flex items-center justify-end border-t border-border pt-5">
          <Button type="submit" className="h-9 px-4" disabled={pending}>
            {pending ? "Saving..." : "Save changes"}
          </Button>
        </div>
      </form>

      <section className="flex flex-col gap-4 rounded-[0.875rem] bg-muted/40 p-5 ring-1 ring-border/70 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-md">
          <h3 className="font-heading text-base font-medium">Archive this property</h3>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            It will leave your property list. Its records stay safe and can be
            restored later.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-9 shrink-0 px-4"
          onClick={() => {
            setError("");
            setArchiveOpen(true);
          }}
        >
          <Archive className="size-4" aria-hidden />
          Archive property
        </Button>
      </section>

      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive {property?.name}?</DialogTitle>
            <DialogDescription>
              It will leave your property list. Its records stay safe and can be
              restored later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3"
              onClick={() => setArchiveOpen(false)}
            >
              Keep it
            </Button>
            <Button
              type="button"
              className="h-9 px-4"
              disabled={pending}
              onClick={handleArchive}
            >
              {pending ? "Archiving..." : "Archive property"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
