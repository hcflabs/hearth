"use client";

import { useState } from "react";
import { Archive, FolderInput, Tag, Tags } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface BulkLocationOption {
  id: string;
  name: string;
}

export interface BulkCategoryOption {
  id: string;
  name: string;
}

interface BulkActionBarProps {
  propertyId: string;
  selectedIds: string[];
  locations: BulkLocationOption[];
  categories: BulkCategoryOption[];
  onClear: () => void;
  onDone: () => void;
}

type BulkAction = "move" | "tag" | "categorize" | "archive";

const ACTION_OPTIONS: { value: BulkAction; label: string }[] = [
  { value: "move", label: "Move to location" },
  { value: "tag", label: "Add tag" },
  { value: "categorize", label: "Set category" },
  { value: "archive", label: "Archive items" },
];

interface ApiErrorBody {
  error?: { message?: string };
}

export function BulkActionBar({
  propertyId,
  selectedIds,
  locations,
  categories,
  onClear,
  onDone,
}: BulkActionBarProps) {
  const [action, setAction] = useState<BulkAction>("move");
  const [locationId, setLocationId] = useState("");
  const [tag, setTag] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  if (selectedIds.length === 0) return null;

  const countLabel = selectedIds.length === 1 ? "1 item selected" : `${selectedIds.length} items selected`;

  async function apply() {
    setPending(true);
    setError("");
    try {
      const payload: Record<string, unknown> = { ids: selectedIds, action };
      if (action === "move") payload.locationId = locationId || undefined;
      if (action === "tag") payload.tag = tag.trim() || undefined;
      if (action === "categorize") payload.categoryId = categoryId || undefined;

      const response = await fetch(`/api/v1/properties/${propertyId}/items/bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(body.error?.message ?? "That didn't save. Try again.");
        return;
      }
      setTag("");
      setError("");
      onDone();
      onClear();
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="sticky bottom-4 z-20 mt-4 rounded-[1rem] bg-card p-4 shadow-lg ring-1 ring-foreground/10">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <p className="font-heading text-base font-semibold text-foreground">{countLabel}</p>
          <p className="text-xs leading-5 text-muted-foreground">
            Choose one change to apply to every selected item.
          </p>
        </div>
        <div className="flex flex-1 flex-wrap items-end justify-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="bulk-action" className="text-xs text-muted-foreground">
              Action
            </Label>
            <Select
              items={ACTION_OPTIONS}
              value={action}
              onValueChange={(value) => {
                if (typeof value === "string") setAction(value as BulkAction);
              }}
            >
              <SelectTrigger id="bulk-action" className="h-9 w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ACTION_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {action === "move" ? (
            <div className="space-y-1.5">
              <Label htmlFor="bulk-location" className="text-xs text-muted-foreground">
                Location
              </Label>
              <Select
                items={locations.map((location) => ({
                  value: location.id,
                  label: location.name,
                }))}
                value={locationId}
                onValueChange={(value) => {
                  if (typeof value === "string") setLocationId(value);
                }}
              >
                <SelectTrigger id="bulk-location" className="h-9 w-44">
                  <SelectValue placeholder="Choose a location" />
                </SelectTrigger>
                <SelectContent>
                  {locations.map((location) => (
                    <SelectItem key={location.id} value={location.id}>
                      {location.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {action === "tag" ? (
            <div className="space-y-1.5">
              <Label htmlFor="bulk-tag" className="text-xs text-muted-foreground">
                Tag
              </Label>
              <Input
                id="bulk-tag"
                value={tag}
                maxLength={64}
                placeholder="needs-repair"
                className="h-9 w-44"
                onChange={(event) => setTag(event.target.value)}
              />
            </div>
          ) : null}

          {action === "categorize" ? (
            <div className="space-y-1.5">
              <Label htmlFor="bulk-category" className="text-xs text-muted-foreground">
                Category
              </Label>
              <Select
                items={categories.map((category) => ({
                  value: category.id,
                  label: category.name,
                }))}
                value={categoryId}
                onValueChange={(value) => {
                  if (typeof value === "string") setCategoryId(value);
                }}
              >
                <SelectTrigger id="bulk-category" className="h-9 w-44">
                  <SelectValue placeholder="Choose a category" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((category) => (
                    <SelectItem key={category.id} value={category.id}>
                      {category.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <Button type="button" className="h-9 gap-1.5 px-4" disabled={pending} onClick={apply}>
            {action === "move" ? <FolderInput className="size-4" aria-hidden /> : null}
            {action === "tag" ? <Tag className="size-4" aria-hidden /> : null}
            {action === "categorize" ? <Tags className="size-4" aria-hidden /> : null}
            {action === "archive" ? <Archive className="size-4" aria-hidden /> : null}
            {pending ? "Applying..." : "Apply"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="h-9 px-3 text-muted-foreground"
            disabled={pending}
            onClick={onClear}
          >
            Clear
          </Button>
        </div>
      </div>
      {error ? (
        <p role="alert" className="mt-3 rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
