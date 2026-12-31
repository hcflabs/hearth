"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  ITEM_CONDITION_OPTIONS,
  ITEM_STATUS_OPTIONS,
  itemConditionLabel,
  itemStatusLabel,
} from "@/lib/items";

export interface ItemFormOption {
  id: string;
  name: string;
}

export interface ItemFormDefinition {
  id: string;
  key: string;
  label: string;
  type: string;
  options: string[] | null;
  required: boolean;
}

export interface ItemFormExisting {
  id: string;
  name: string;
  description: string | null;
  notes: string | null;
  quantity: string;
  unit: string | null;
  condition: string;
  status: string;
  serialNumber: string | null;
  sku: string | null;
  barcode: string | null;
  assetTag: string | null;
  model: string | null;
  modelYear: number | null;
  manufacturer: string | null;
  brand: string | null;
  purchaseDate: string | null;
  purchaseCostCents: number | null;
  purchaseVendor: string | null;
  receiptNumber: string | null;
  currentValueCents: number | null;
  valuationDate: string | null;
  replacementCostCents: number | null;
  insuredValueCents: number | null;
  warrantyExpiresOn: string | null;
  warrantyProvider: string | null;
  warrantyNotes: string | null;
  expiresOn: string | null;
  reorderPoint: string | null;
  tags: string[];
  customFields: Record<string, unknown> | null;
  externalId: string | null;
  locationId: string | null;
  roomId: string | null;
  parentItemId: string | null;
  categoryId: string | null;
}

interface ItemFormProps {
  mode: "create" | "edit";
  propertyId: string;
  propertySlug: string;
  currency: string;
  locations: ItemFormOption[];
  rooms?: ItemFormOption[];
  categories: ItemFormOption[];
  definitions: ItemFormDefinition[];
  parentOptions?: ItemFormOption[];
  item?: ItemFormExisting;
  onSaved?: () => void;
  onCancel?: () => void;
}

interface FormState {
  name: string;
  description: string;
  notes: string;
  quantity: string;
  unit: string;
  condition: string;
  status: string;
  serialNumber: string;
  sku: string;
  barcode: string;
  assetTag: string;
  model: string;
  modelYear: string;
  manufacturer: string;
  brand: string;
  purchaseDate: string;
  purchaseCost: string;
  purchaseVendor: string;
  receiptNumber: string;
  currentValue: string;
  valuationDate: string;
  replacementCost: string;
  insuredValue: string;
  warrantyExpiresOn: string;
  warrantyProvider: string;
  warrantyNotes: string;
  expiresOn: string;
  reorderPoint: string;
  tags: string;
  externalId: string;
  locationId: string;
  roomId: string;
  parentItemId: string;
  categoryId: string;
  customFields: Record<string, string | boolean>;
}

const NONE_VALUE = "__none__";

function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  return String(cents / 100);
}

function inputToCents(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric) || numeric < 0) return null;
  return Math.round(numeric * 100);
}

function valueToString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

function initialState(item: ItemFormExisting | undefined, definitions: ItemFormDefinition[]): FormState {
  const customFields: Record<string, string | boolean> = {};
  for (const definition of definitions) {
    const raw = item?.customFields?.[definition.key];
    if (definition.type === "boolean") {
      customFields[definition.key] = Boolean(raw);
    } else {
      customFields[definition.key] = valueToString(raw);
    }
  }
  if (!item) {
    return {
      name: "",
      description: "",
      notes: "",
      quantity: "1",
      unit: "",
      condition: "unknown",
      status: "owned",
      serialNumber: "",
      sku: "",
      barcode: "",
      assetTag: "",
      model: "",
      modelYear: "",
      manufacturer: "",
      brand: "",
      purchaseDate: "",
      purchaseCost: "",
      purchaseVendor: "",
      receiptNumber: "",
      currentValue: "",
      valuationDate: "",
      replacementCost: "",
      insuredValue: "",
      warrantyExpiresOn: "",
      warrantyProvider: "",
      warrantyNotes: "",
      expiresOn: "",
      reorderPoint: "",
      tags: "",
      externalId: "",
      locationId: NONE_VALUE,
      roomId: NONE_VALUE,
      parentItemId: NONE_VALUE,
      categoryId: NONE_VALUE,
      customFields,
    };
  }
  return {
    name: item.name,
    description: item.description ?? "",
    notes: item.notes ?? "",
    quantity: item.quantity,
    unit: item.unit ?? "",
    condition: item.condition,
    status: item.status,
    serialNumber: item.serialNumber ?? "",
    sku: item.sku ?? "",
    barcode: item.barcode ?? "",
    assetTag: item.assetTag ?? "",
    model: item.model ?? "",
    modelYear: item.modelYear === null ? "" : String(item.modelYear),
    manufacturer: item.manufacturer ?? "",
    brand: item.brand ?? "",
    purchaseDate: item.purchaseDate ?? "",
    purchaseCost: centsToInput(item.purchaseCostCents),
    purchaseVendor: item.purchaseVendor ?? "",
    receiptNumber: item.receiptNumber ?? "",
    currentValue: centsToInput(item.currentValueCents),
    valuationDate: item.valuationDate ?? "",
    replacementCost: centsToInput(item.replacementCostCents),
    insuredValue: centsToInput(item.insuredValueCents),
    warrantyExpiresOn: item.warrantyExpiresOn ?? "",
    warrantyProvider: item.warrantyProvider ?? "",
    warrantyNotes: item.warrantyNotes ?? "",
    expiresOn: item.expiresOn ?? "",
    reorderPoint: item.reorderPoint ?? "",
    tags: item.tags.join(", "),
    externalId: item.externalId ?? "",
    locationId: item.locationId ?? NONE_VALUE,
    roomId: item.roomId ?? NONE_VALUE,
    parentItemId: item.parentItemId ?? NONE_VALUE,
    categoryId: item.categoryId ?? NONE_VALUE,
    customFields,
  };
}

interface ApiErrorBody {
  error?: { message?: string; issues?: Record<string, string[]> };
}

function formatApiError(body: ApiErrorBody): string {
  const message = body.error?.message ?? "That didn't save. Try again.";
  const issue = body.error?.issues
    ? Object.values(body.error.issues).flat().find(Boolean)
    : undefined;
  return issue && issue !== message ? `${message} ${issue}` : message;
}

export function ItemForm({
  mode,
  propertyId,
  propertySlug,
  currency,
  locations,
  rooms = [],
  categories,
  definitions,
  parentOptions = [],
  item,
  onSaved,
  onCancel,
}: ItemFormProps) {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(() => initialState(item, definitions));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const locationItems = useMemo(
    () => [{ value: NONE_VALUE, label: "No location yet" }, ...locations.map((location) => ({ value: location.id, label: location.name }))],
    [locations],
  );
  const roomItems = useMemo(
    () => [
      { value: NONE_VALUE, label: "No room yet" },
      ...rooms.map((room) => ({ value: room.id, label: room.name })),
    ],
    [rooms],
  );
  const categoryItems = useMemo(
    () => [
      { value: NONE_VALUE, label: "No category yet" },
      ...categories.map((category) => ({ value: category.id, label: category.name })),
    ],
    [categories],
  );
  const parentItems = useMemo(
    () => [
      { value: NONE_VALUE, label: "Not inside another item" },
      ...parentOptions.map((option) => ({ value: option.id, label: option.name })),
    ],
    [parentOptions],
  );

  const statusItems = useMemo(
    () => ITEM_STATUS_OPTIONS.map((option) => ({ value: option.value, label: option.label })),
    [],
  );
  const conditionItems = useMemo(
    () => ITEM_CONDITION_OPTIONS.map((option) => ({ value: option.value, label: option.label })),
    [],
  );

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function buildPayload(): Record<string, unknown> {
    const customFields: Record<string, unknown> = {};
    for (const definition of definitions) {
      const raw = form.customFields[definition.key];
      if (definition.type === "boolean") {
        if (typeof raw === "boolean" && (raw || item)) customFields[definition.key] = raw;
        continue;
      }
      const text = typeof raw === "string" ? raw.trim() : "";
      if (!text) continue;
      if (definition.type === "number") {
        const numeric = Number(text);
        if (Number.isFinite(numeric)) customFields[definition.key] = numeric;
      } else {
        customFields[definition.key] = text;
      }
    }

    const payload: Record<string, unknown> = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      notes: form.notes.trim() || null,
      unit: form.unit.trim() || null,
      condition: form.condition,
      status: form.status,
      serialNumber: form.serialNumber.trim() || null,
      sku: form.sku.trim() || null,
      barcode: form.barcode.trim() || null,
      model: form.model.trim() || null,
      manufacturer: form.manufacturer.trim() || null,
      brand: form.brand.trim() || null,
      purchaseDate: form.purchaseDate || null,
      purchaseCostCents: inputToCents(form.purchaseCost),
      purchaseVendor: form.purchaseVendor.trim() || null,
      receiptNumber: form.receiptNumber.trim() || null,
      currentValueCents: inputToCents(form.currentValue),
      valuationDate: form.valuationDate || null,
      replacementCostCents: inputToCents(form.replacementCost),
      insuredValueCents: inputToCents(form.insuredValue),
      warrantyExpiresOn: form.warrantyExpiresOn || null,
      warrantyProvider: form.warrantyProvider.trim() || null,
      warrantyNotes: form.warrantyNotes.trim() || null,
      expiresOn: form.expiresOn || null,
      tags: form.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      customFields,
      externalId: form.externalId.trim() || null,
      locationId: form.locationId === NONE_VALUE ? null : form.locationId,
      roomId: form.roomId === NONE_VALUE ? null : form.roomId,
      parentItemId: form.parentItemId === NONE_VALUE ? null : form.parentItemId,
      categoryId: form.categoryId === NONE_VALUE ? null : form.categoryId,
    };

    const quantity = Number(form.quantity);
    if (form.quantity.trim() !== "" && Number.isFinite(quantity)) payload.quantity = quantity;

    if (form.reorderPoint.trim() !== "") {
      const reorderPoint = Number(form.reorderPoint);
      if (Number.isFinite(reorderPoint)) payload.reorderPoint = reorderPoint;
    } else if (mode === "edit") {
      payload.reorderPoint = null;
    }

    if (form.modelYear.trim() !== "") {
      const year = Number(form.modelYear);
      if (Number.isFinite(year)) payload.modelYear = Math.trunc(year);
    } else if (mode === "edit") {
      payload.modelYear = null;
    }

    if (form.assetTag.trim() !== "") {
      payload.assetTag = form.assetTag.trim();
    } else if (mode === "edit") {
      payload.assetTag = item?.assetTag ?? undefined;
    }

    return payload;
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setNotice("");
    try {
      const payload = buildPayload();
      const response = await fetch(
        mode === "create"
          ? `/api/v1/properties/${propertyId}/items`
          : `/api/v1/items/${item?.id}`,
        {
          method: mode === "create" ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
        setError(formatApiError(body));
        return;
      }
      const body = (await response.json()) as { item?: { id: string } };
      if (mode === "create" && body.item) {
        setNotice("Item added");
        router.push(`/p/${propertySlug}/inventory/items/${body.item.id}`);
        router.refresh();
        return;
      }
      setNotice("Changes saved");
      onSaved?.();
      router.refresh();
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  const isEditing = mode === "edit";

  return (
    <form className="space-y-6" onSubmit={submit}>
      {error ? (
        <p role="alert" className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success">
          {notice}
        </p>
      ) : null}

      <FormSection title="The basics" description="What is it, and how would you describe it to someone standing next to you?">
        <div className="sm:col-span-2">
          <Label htmlFor="item-name">Name</Label>
          <Input
            id="item-name"
            value={form.name}
            maxLength={200}
            placeholder="Cordless drill"
            className="mt-1.5 h-9"
            onChange={(event) => update("name", event.target.value)}
            required
          />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="item-description">Short description</Label>
          <Textarea
            id="item-description"
            value={form.description}
            rows={2}
            placeholder="Optional — a sentence that helps you recognize it later."
            className="mt-1.5"
            onChange={(event) => update("description", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-status">Status</Label>
          <Select
            items={statusItems}
            value={form.status}
            onValueChange={(value) => {
              if (typeof value === "string") update("status", value);
            }}
          >
            <SelectTrigger id="item-status" className="mt-1.5 h-9 w-full">
              <SelectValue>{itemStatusLabel(form.status)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {statusItems.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="item-condition">Condition</Label>
          <Select
            items={conditionItems}
            value={form.condition}
            onValueChange={(value) => {
              if (typeof value === "string") update("condition", value);
            }}
          >
            <SelectTrigger id="item-condition" className="mt-1.5 h-9 w-full">
              <SelectValue>{itemConditionLabel(form.condition)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {conditionItems.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="item-quantity">Quantity</Label>
          <Input
            id="item-quantity"
            type="number"
            min="0"
            step="any"
            value={form.quantity}
            className="mt-1.5 h-9"
            onChange={(event) => update("quantity", event.target.value)}
            required
          />
        </div>
        <div>
          <Label htmlFor="item-unit">Unit</Label>
          <Input
            id="item-unit"
            value={form.unit}
            placeholder="box, pair, set"
            className="mt-1.5 h-9"
            onChange={(event) => update("unit", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-tags">Tags</Label>
          <Input
            id="item-tags"
            value={form.tags}
            placeholder="shop, heavy, inherited"
            className="mt-1.5 h-9"
            onChange={(event) => update("tags", event.target.value)}
          />
          <p className="mt-1 text-xs text-muted-foreground">Separate tags with commas.</p>
        </div>
      </FormSection>

      <FormSection title="Where it lives" description="Pick a place and category so you can find it again.">
        <div>
          <Label htmlFor="item-location">Location</Label>
          <Select
            items={locationItems}
            value={form.locationId}
            onValueChange={(value) => {
              if (typeof value === "string") update("locationId", value);
            }}
          >
            <SelectTrigger id="item-location" className="mt-1.5 h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {locationItems.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="item-category">Category</Label>
          <Select
            items={categoryItems}
            value={form.categoryId}
            onValueChange={(value) => {
              if (typeof value === "string") update("categoryId", value);
            }}
          >
            <SelectTrigger id="item-category" className="mt-1.5 h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {categoryItems.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="item-room">Room</Label>
          <Select
            items={roomItems}
            value={form.roomId}
            onValueChange={(value) => {
              if (typeof value === "string") update("roomId", value);
            }}
          >
            <SelectTrigger id="item-room" className="mt-1.5 h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {roomItems.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="mt-1 text-xs text-muted-foreground">
            Tie this item to a room from your design catalog.
          </p>
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="item-parent">Inside another item</Label>
          <Select
            items={parentItems}
            value={form.parentItemId}
            onValueChange={(value) => {
              if (typeof value === "string") update("parentItemId", value);
            }}
          >
            <SelectTrigger id="item-parent" className="mt-1.5 h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {parentItems.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="mt-1 text-xs text-muted-foreground">
            Use this when the item is stored inside a case, box, or larger thing you track.
          </p>
        </div>
      </FormSection>

      <FormSection title="Identifiers" description="Numbers and names that make the item uniquely yours.">
        <div>
          <Label htmlFor="item-asset-tag">Asset tag</Label>
          <Input
            id="item-asset-tag"
            value={form.assetTag}
            placeholder="Leave blank to generate"
            maxLength={64}
            className="mt-1.5 h-9"
            onChange={(event) => update("assetTag", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-serial">Serial number</Label>
          <Input
            id="item-serial"
            value={form.serialNumber}
            className="mt-1.5 h-9"
            onChange={(event) => update("serialNumber", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-sku">SKU</Label>
          <Input
            id="item-sku"
            value={form.sku}
            className="mt-1.5 h-9"
            onChange={(event) => update("sku", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-barcode">Barcode</Label>
          <Input
            id="item-barcode"
            value={form.barcode}
            className="mt-1.5 h-9"
            onChange={(event) => update("barcode", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-brand">Brand</Label>
          <Input
            id="item-brand"
            value={form.brand}
            className="mt-1.5 h-9"
            onChange={(event) => update("brand", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-manufacturer">Manufacturer</Label>
          <Input
            id="item-manufacturer"
            value={form.manufacturer}
            className="mt-1.5 h-9"
            onChange={(event) => update("manufacturer", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-model">Model</Label>
          <Input
            id="item-model"
            value={form.model}
            className="mt-1.5 h-9"
            onChange={(event) => update("model", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-model-year">Model year</Label>
          <Input
            id="item-model-year"
            type="number"
            min="1000"
            max="9999"
            value={form.modelYear}
            placeholder="2021"
            className="mt-1.5 h-9"
            onChange={(event) => update("modelYear", event.target.value)}
          />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="item-external-id">External ID</Label>
          <Input
            id="item-external-id"
            value={form.externalId}
            placeholder="Optional — for imports and syncing"
            className="mt-1.5 h-9"
            onChange={(event) => update("externalId", event.target.value)}
          />
        </div>
      </FormSection>

      <FormSection title="Money" description="What it cost, what it's worth now, and what cover it has.">
        <div>
          <Label htmlFor="item-purchase-date">Purchase date</Label>
          <Input
            id="item-purchase-date"
            type="date"
            value={form.purchaseDate}
            className="mt-1.5 h-9"
            onChange={(event) => update("purchaseDate", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-purchase-cost">Purchase cost ({currency})</Label>
          <Input
            id="item-purchase-cost"
            type="number"
            min="0"
            step="0.01"
            value={form.purchaseCost}
            placeholder="0.00"
            className="mt-1.5 h-9"
            onChange={(event) => update("purchaseCost", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-purchase-vendor">Bought from</Label>
          <Input
            id="item-purchase-vendor"
            value={form.purchaseVendor}
            className="mt-1.5 h-9"
            onChange={(event) => update("purchaseVendor", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-receipt-number">Receipt number</Label>
          <Input
            id="item-receipt-number"
            value={form.receiptNumber}
            className="mt-1.5 h-9"
            onChange={(event) => update("receiptNumber", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-current-value">Current value ({currency})</Label>
          <Input
            id="item-current-value"
            type="number"
            min="0"
            step="0.01"
            value={form.currentValue}
            placeholder="0.00"
            className="mt-1.5 h-9"
            onChange={(event) => update("currentValue", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-valuation-date">Value dated</Label>
          <Input
            id="item-valuation-date"
            type="date"
            value={form.valuationDate}
            className="mt-1.5 h-9"
            onChange={(event) => update("valuationDate", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-replacement-cost">Replacement cost ({currency})</Label>
          <Input
            id="item-replacement-cost"
            type="number"
            min="0"
            step="0.01"
            value={form.replacementCost}
            placeholder="0.00"
            className="mt-1.5 h-9"
            onChange={(event) => update("replacementCost", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-insured-value">Insured value ({currency})</Label>
          <Input
            id="item-insured-value"
            type="number"
            min="0"
            step="0.01"
            value={form.insuredValue}
            placeholder="0.00"
            className="mt-1.5 h-9"
            onChange={(event) => update("insuredValue", event.target.value)}
          />
        </div>
      </FormSection>

      <FormSection title="Warranty and dates" description="Keep track of when things run out or need attention.">
        <div>
          <Label htmlFor="item-warranty-expires">Warranty expires</Label>
          <Input
            id="item-warranty-expires"
            type="date"
            value={form.warrantyExpiresOn}
            className="mt-1.5 h-9"
            onChange={(event) => update("warrantyExpiresOn", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-warranty-provider">Warranty provider</Label>
          <Input
            id="item-warranty-provider"
            value={form.warrantyProvider}
            className="mt-1.5 h-9"
            onChange={(event) => update("warrantyProvider", event.target.value)}
          />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="item-warranty-notes">Warranty notes</Label>
          <Textarea
            id="item-warranty-notes"
            value={form.warrantyNotes}
            rows={2}
            className="mt-1.5"
            onChange={(event) => update("warrantyNotes", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="item-expires-on">Item expires</Label>
          <Input
            id="item-expires-on"
            type="date"
            value={form.expiresOn}
            className="mt-1.5 h-9"
            onChange={(event) => update("expiresOn", event.target.value)}
          />
        </div>
      </FormSection>

      <FormSection title="Stock" description="Useful for supplies you go through and want a nudge before running out.">
        <div>
          <Label htmlFor="item-reorder-point">Reorder at</Label>
          <Input
            id="item-reorder-point"
            type="number"
            min="0"
            step="any"
            value={form.reorderPoint}
            placeholder="Leave blank if not tracked"
            className="mt-1.5 h-9"
            onChange={(event) => update("reorderPoint", event.target.value)}
          />
        </div>
      </FormSection>

      {definitions.length > 0 ? (
        <FormSection
          title="Custom fields"
          description="Extra details your household tracks for items like this."
        >
          {definitions.map((definition) => {
            const id = `custom-${definition.key}`;
            const value = form.customFields[definition.key];
            if (definition.type === "boolean") {
              return (
                <label key={definition.id} className="flex items-center gap-2 text-sm text-foreground sm:col-span-2">
                  <Checkbox
                    checked={Boolean(value)}
                    onCheckedChange={(checked) =>
                      update("customFields", {
                        ...form.customFields,
                        [definition.key]: Boolean(checked),
                      })
                    }
                  />
                  {definition.label}
                  {definition.required ? <span className="text-destructive">*</span> : null}
                </label>
              );
            }
            if (definition.type === "select") {
              const options = (definition.options ?? []).map((option) => ({
                value: option,
                label: option,
              }));
              return (
                <div key={definition.id}>
                  <Label htmlFor={id}>
                    {definition.label}
                    {definition.required ? <span className="text-destructive"> *</span> : null}
                  </Label>
                  <Select
                    items={options}
                    value={typeof value === "string" ? value : ""}
                    onValueChange={(next) => {
                      if (typeof next === "string") {
                        update("customFields", { ...form.customFields, [definition.key]: next });
                      }
                    }}
                  >
                    <SelectTrigger id={id} className="mt-1.5 h-9 w-full">
                      <SelectValue placeholder="Choose one" />
                    </SelectTrigger>
                    <SelectContent>
                      {options.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              );
            }
            return (
              <div key={definition.id}>
                <Label htmlFor={id}>
                  {definition.label}
                  {definition.required ? <span className="text-destructive"> *</span> : null}
                </Label>
                <Input
                  id={id}
                  type={
                    definition.type === "number"
                      ? "number"
                      : definition.type === "date"
                        ? "date"
                        : "text"
                  }
                  step={definition.type === "number" ? "any" : undefined}
                  value={typeof value === "string" ? value : ""}
                  className="mt-1.5 h-9"
                  onChange={(event) =>
                    update("customFields", {
                      ...form.customFields,
                      [definition.key]: event.target.value,
                    })
                  }
                />
              </div>
            );
          })}
        </FormSection>
      ) : null}

      <FormSection title="Notes" description="Anything else you want to remember about this item.">
        <div className="sm:col-span-2">
          <Label htmlFor="item-notes">Private notes</Label>
          <Textarea
            id="item-notes"
            value={form.notes}
            rows={4}
            placeholder="Where you got it, quirks, repairs to remember."
            className="mt-1.5"
            onChange={(event) => update("notes", event.target.value)}
          />
        </div>
      </FormSection>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-4">
        {onCancel ? (
          <Button type="button" variant="outline" className="h-9 px-3" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" className="h-9 px-4" disabled={pending}>
          {pending ? "Saving..." : isEditing ? "Save changes" : "Add item"}
        </Button>
      </div>
    </form>
  );
}

function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
      <div className="mb-4">
        <h2 className="font-heading text-lg font-semibold text-foreground">{title}</h2>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">{description}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}
