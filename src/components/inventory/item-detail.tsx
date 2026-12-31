"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  Check,
  Copy,
  ImageIcon,
  Pencil,
  QrCode,
  Repeat,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ItemForm, type ItemFormDefinition, type ItemFormExisting, type ItemFormOption } from "./item-form";
import { AttachmentGallery } from "@/components/attachments/attachment-gallery";
import {
  MaintenanceSection,
  type MaintenanceLogRow,
  type MaintenancePlanRow,
} from "@/components/maintenance/maintenance-section";
import { LoanSection, type LoanRow } from "@/components/inventory/loan-section";
import { QrLabelDialog } from "@/components/inventory/qr-label-dialog";
import {
  RelatedItems,
  type RelatedItemLinkRow,
  type RelatedItemOption,
} from "@/components/inventory/related-items";
import type { AttachmentView } from "@/lib/attachments";
import {
  dateToneVariant,
  formatDate,
  formatMoney,
  formatQuantity,
  itemConditionBadgeVariant,
  itemConditionLabel,
  itemStatusBadgeVariant,
  itemStatusLabel,
  warrantyState,
} from "@/lib/items";
import { hasValue, shouldShowQuantity, visibleItemTabs } from "@/lib/detail-display";

export interface ItemDetailAuditEvent {
  id: string;
  action: string;
  actorName: string | null;
  createdAt: string;
}

export interface ItemDetailData extends ItemFormExisting {
  categoryName: string | null;
  locationLabel: string | null;
  roomName: string | null;
  parentItemName: string | null;
  parentItemAssetTag: string | null;
  attachmentCount: number;
  createdAt: string;
  updatedAt: string;
}

interface ItemDetailProps {
  propertyId: string;
  propertySlug: string;
  currency: string;
  item: ItemDetailData;
  locations: ItemFormOption[];
  rooms: ItemFormOption[];
  categories: ItemFormOption[];
  definitions: ItemFormDefinition[];
  parentOptions: ItemFormOption[];
  history: ItemDetailAuditEvent[];
  canWrite: boolean;
  attachments: AttachmentView[];
  maintenancePlans: MaintenancePlanRow[];
  maintenanceLogs: MaintenanceLogRow[];
  loans: LoanRow[];
  links: RelatedItemLinkRow[];
  childItems: RelatedItemOption[];
}

const ACTION_LABELS: Record<string, string> = {
  "item.create": "Item added",
  "item.update": "Item updated",
  "item.archive": "Item archived",
  "item.purge": "Item permanently deleted",
  "item.bulk_move": "Moved in bulk",
  "item.bulk_tag": "Tagged in bulk",
  "item.bulk_categorize": "Categorized in bulk",
  "item.bulk_archive": "Archived in bulk",
  "item_loan.create": "Loan recorded",
  "item_loan.return": "Item returned",
  "item_link.create": "Link added",
  "item_link.delete": "Link removed",
  "item.label.generate": "QR label generated",
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action.replace(/[._]/g, " ");
}

function customValueLabel(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return value || "—";
  return String(value);
}

export function ItemDetail({
  propertyId,
  propertySlug,
  currency,
  item,
  locations,
  rooms,
  categories,
  definitions,
  parentOptions,
  history,
  canWrite,
  attachments,
  maintenancePlans,
  maintenanceLogs,
  loans,
  links,
  childItems,
}: ItemDetailProps) {
  const router = useRouter();
  const [tab, setTab] = useState("overview");
  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState("");
  const [lendOpen, setLendOpen] = useState(false);
  const [labelOpen, setLabelOpen] = useState(false);
  const maintenanceItemOptions = useMemo(
    () => [{ id: item.id, name: item.name }],
    [item.id, item.name],
  );

  const warranty = warrantyState(item.warrantyExpiresOn);
  const expiry = warrantyState(item.expiresOn);

  const showQuantity = shouldShowQuantity(item.quantity, item.unit);
  const filledDefinitions = definitions.filter((definition) =>
    hasValue(item.customFields?.[definition.key]),
  );
  const hasIdentity =
    hasValue(item.description) ||
    hasValue(item.categoryName) ||
    showQuantity ||
    item.tags.length > 0;
  const hasIdentifiers =
    hasValue(item.serialNumber) ||
    hasValue(item.sku) ||
    hasValue(item.barcode) ||
    hasValue(item.brand) ||
    hasValue(item.manufacturer) ||
    hasValue(item.model) ||
    (item.modelYear !== null && item.modelYear !== undefined) ||
    hasValue(item.externalId);
  const hasContainer = Boolean(item.parentItemId && item.parentItemName);
  const hasLocation = hasValue(item.locationLabel) || hasValue(item.roomName) || hasContainer;
  const hasMoney =
    hasValue(item.purchaseDate) ||
    hasValue(item.purchaseCostCents) ||
    hasValue(item.purchaseVendor) ||
    hasValue(item.receiptNumber) ||
    hasValue(item.currentValueCents) ||
    hasValue(item.valuationDate) ||
    hasValue(item.replacementCostCents) ||
    hasValue(item.insuredValueCents);
  const hasWarranty =
    hasValue(item.warrantyExpiresOn) ||
    hasValue(item.warrantyProvider) ||
    hasValue(item.warrantyNotes) ||
    hasValue(item.expiresOn);
  const hasStock = item.reorderPoint !== null && item.reorderPoint !== undefined;
  const hasNotes = hasValue(item.notes);
  const tabs = visibleItemTabs({
    attachments: attachments.length,
    maintenancePlans: maintenancePlans.length,
    maintenanceLogs: maintenanceLogs.length,
    loans: loans.length,
    links: links.length,
    childItems: childItems.length,
    hasContainer,
    history: history.length,
    canWrite,
    activeTab: tab,
  });

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setNotice(`${label} copied`);
      window.setTimeout(() => setCopied(""), 2000);
    } catch {
      setNotice(`We couldn't copy the ${label.toLowerCase()} automatically. Select it and copy it by hand.`);
    }
  }

  async function confirmArchive() {
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/items/${item.id}`, { method: "DELETE" });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setError(body.error?.message ?? "That didn't archive. Try again.");
        return;
      }
      setArchiveOpen(false);
      router.push(`/p/${propertySlug}/inventory`);
      router.refresh();
    } catch {
      setError("That didn't archive. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-8 sm:px-8">
      <div className="mb-4">
        <Link
          href={`/p/${propertySlug}/inventory`}
          className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          ← Back to inventory
        </Link>
      </div>

      <header className="flex flex-col gap-4 rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div className="flex size-20 shrink-0 items-center justify-center rounded-[1rem] bg-gradient-to-br from-accent/70 via-muted/60 to-secondary/60">
            <ImageIcon className="size-8 text-muted-foreground/60" strokeWidth={1.4} aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
              Item
            </p>
            <h1 className="mt-1 font-heading text-3xl font-semibold tracking-tight text-foreground">
              {item.name}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge variant={itemStatusBadgeVariant(item.status)}>
                {itemStatusLabel(item.status)}
              </Badge>
              <Badge variant={itemConditionBadgeVariant(item.condition)}>
                {itemConditionLabel(item.condition)}
              </Badge>
              {item.assetTag ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
                  onClick={() => void copy("Asset tag", item.assetTag ?? "")}
                >
                  {item.assetTag}
                  {copied === "Asset tag" ? (
                    <Check className="size-3" aria-hidden />
                  ) : (
                    <Copy className="size-3" aria-hidden />
                  )}
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {canWrite ? (
            <Button type="button" className="h-9 gap-1.5 px-3.5" onClick={() => setEditOpen(true)}>
              <Pencil className="size-4" aria-hidden />
              Edit
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="h-9 gap-1.5 px-3"
            onClick={() => {
              setNotice("");
              setLabelOpen(true);
            }}
          >
            <QrCode className="size-4" aria-hidden />
            QR label
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-9 gap-1.5 px-3"
            onClick={() => {
              setNotice("");
              setTab("loans");
              setLendOpen(!loans.some((loan) => !loan.returnedOn));
            }}
          >
            <Repeat className="size-4" aria-hidden />
            Loan
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-9 gap-1.5 px-3"
            onClick={() => {
              setNotice("");
              setTab("maintenance");
            }}
          >
            <Wrench className="size-4" aria-hidden />
            Add maintenance
          </Button>
          {canWrite ? (
            <Button
              type="button"
              variant="outline"
              className="h-9 gap-1.5 px-3 text-destructive hover:text-destructive"
              onClick={() => {
                setError("");
                setArchiveOpen(true);
              }}
            >
              <Archive className="size-4" aria-hidden />
              Archive
            </Button>
          ) : null}
        </div>
      </header>

      {error ? (
        <p role="alert" className="mt-4 rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mt-4 rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success">
          {notice}
        </p>
      ) : null}

      <Tabs value={tab} onValueChange={setTab} className="mt-6 gap-5">
        <TabsList variant="line" className="justify-start gap-5 overflow-x-auto border-b border-border p-0">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          {tabs.includes("files") ? (
            <TabsTrigger value="files">Photos &amp; files</TabsTrigger>
          ) : null}
          {tabs.includes("maintenance") ? (
            <TabsTrigger value="maintenance">Maintenance</TabsTrigger>
          ) : null}
          {tabs.includes("loans") ? <TabsTrigger value="loans">Loans</TabsTrigger> : null}
          {tabs.includes("related") ? (
            <TabsTrigger value="related">Related items</TabsTrigger>
          ) : null}
          {tabs.includes("history") ? <TabsTrigger value="history">History</TabsTrigger> : null}
        </TabsList>

        <TabsContent value="overview">
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {hasIdentity ? (
              <DetailGroup title="Identity">
                {hasValue(item.description) ? (
                  <DetailField label="Description" value={item.description} wide />
                ) : null}
                {hasValue(item.categoryName) ? (
                  <DetailField label="Category" value={item.categoryName} />
                ) : null}
                {showQuantity ? (
                  <DetailField
                    label="Quantity"
                    value={`${formatQuantity(item.quantity)}${item.unit ? ` ${item.unit}` : ""}`}
                  />
                ) : null}
                {item.tags.length > 0 ? (
                  <DetailField label="Tags" value={item.tags.join(", ")} wide />
                ) : null}
              </DetailGroup>
            ) : null}

            {hasIdentifiers ? (
              <DetailGroup title="Identifiers">
                {hasValue(item.serialNumber) ? (
                  <DetailField
                    label="Serial number"
                    value={item.serialNumber}
                    copyLabel="Serial number"
                    onCopy={copy}
                  />
                ) : null}
                {hasValue(item.sku) ? (
                  <DetailField
                    label="SKU"
                    value={item.sku}
                    copyLabel="SKU"
                    onCopy={copy}
                  />
                ) : null}
                {hasValue(item.barcode) ? (
                  <DetailField label="Barcode" value={item.barcode} />
                ) : null}
                {hasValue(item.brand) ? <DetailField label="Brand" value={item.brand} /> : null}
                {hasValue(item.manufacturer) ? (
                  <DetailField label="Manufacturer" value={item.manufacturer} />
                ) : null}
                {hasValue(item.model) ? <DetailField label="Model" value={item.model} /> : null}
                {item.modelYear !== null && item.modelYear !== undefined ? (
                  <DetailField label="Model year" value={String(item.modelYear)} />
                ) : null}
                {hasValue(item.externalId) ? (
                  <DetailField label="External ID" value={item.externalId} />
                ) : null}
              </DetailGroup>
            ) : null}

            {hasLocation ? (
              <DetailGroup title="Location and containment">
                {hasValue(item.locationLabel) ? (
                  <DetailField label="Location" value={item.locationLabel} />
                ) : null}
                {hasValue(item.roomName) && item.roomId ? (
                  <DetailField
                    label="Room"
                    value={
                      <Link
                        href={`/p/${propertySlug}/rooms/${item.roomId}`}
                        className="text-primary underline underline-offset-4 hover:text-primary/80"
                      >
                        {item.roomName}
                      </Link>
                    }
                  />
                ) : null}
                {hasContainer && item.parentItemId ? (
                  <DetailField
                    label="Inside"
                    value={
                      <Link
                        href={`/p/${propertySlug}/inventory/items/${item.parentItemId}`}
                        className="text-primary underline underline-offset-4 hover:text-primary/80"
                      >
                        {item.parentItemName}
                      </Link>
                    }
                  />
                ) : null}
              </DetailGroup>
            ) : null}

            {hasMoney ? (
              <DetailGroup title="Money">
                {hasValue(item.purchaseDate) ? (
                  <DetailField label="Purchase date" value={formatDate(item.purchaseDate)} />
                ) : null}
                {hasValue(item.purchaseCostCents) ? (
                  <DetailField
                    label="Purchase cost"
                    value={formatMoney(item.purchaseCostCents, currency)}
                  />
                ) : null}
                {hasValue(item.purchaseVendor) ? (
                  <DetailField label="Bought from" value={item.purchaseVendor} />
                ) : null}
                {hasValue(item.receiptNumber) ? (
                  <DetailField label="Receipt number" value={item.receiptNumber} />
                ) : null}
                {hasValue(item.currentValueCents) ? (
                  <DetailField
                    label="Current value"
                    value={formatMoney(item.currentValueCents, currency)}
                  />
                ) : null}
                {hasValue(item.valuationDate) ? (
                  <DetailField label="Value dated" value={formatDate(item.valuationDate)} />
                ) : null}
                {hasValue(item.replacementCostCents) ? (
                  <DetailField
                    label="Replacement cost"
                    value={formatMoney(item.replacementCostCents, currency)}
                  />
                ) : null}
                {hasValue(item.insuredValueCents) ? (
                  <DetailField
                    label="Insured value"
                    value={formatMoney(item.insuredValueCents, currency)}
                  />
                ) : null}
              </DetailGroup>
            ) : null}

            {hasWarranty ? (
              <DetailGroup title="Warranty and expiry">
                {hasValue(item.warrantyExpiresOn) ? (
                  <DetailField
                    label="Warranty expires"
                    value={
                      <span className="inline-flex items-center gap-2">
                        {formatDate(item.warrantyExpiresOn)}
                        {warranty.tone !== "none" ? (
                          <Badge variant={dateToneVariant(warranty.tone)}>{warranty.label}</Badge>
                        ) : null}
                      </span>
                    }
                  />
                ) : null}
                {hasValue(item.warrantyProvider) ? (
                  <DetailField label="Warranty provider" value={item.warrantyProvider} />
                ) : null}
                {hasValue(item.warrantyNotes) ? (
                  <DetailField label="Warranty notes" value={item.warrantyNotes} wide />
                ) : null}
                {hasValue(item.expiresOn) ? (
                  <DetailField
                    label="Expires on"
                    value={
                      <span className="inline-flex items-center gap-2">
                        {formatDate(item.expiresOn)}
                        {expiry.tone !== "none" ? (
                          <Badge variant={dateToneVariant(expiry.tone)}>
                            {expiry.tone === "overdue" ? "Expired" : expiry.label}
                          </Badge>
                        ) : null}
                      </span>
                    }
                  />
                ) : null}
              </DetailGroup>
            ) : null}

            {hasStock ? (
              <DetailGroup title="Stock">
                <DetailField label="Reorder point" value={formatQuantity(item.reorderPoint)} />
              </DetailGroup>
            ) : null}

            {filledDefinitions.length > 0 ? (
              <DetailGroup title="Custom fields" className="lg:col-span-2">
                {filledDefinitions.map((definition) => (
                  <DetailField
                    key={definition.id}
                    label={definition.label}
                    value={customValueLabel(item.customFields?.[definition.key])}
                  />
                ))}
              </DetailGroup>
            ) : null}

            {hasNotes ? (
              <DetailGroup title="Notes" className="lg:col-span-2">
                <DetailField label="Notes" value={item.notes} wide />
              </DetailGroup>
            ) : null}
          </div>
        </TabsContent>

        <TabsContent value="files">
          <AttachmentGallery
            propertyId={propertyId}
            entityType="item"
            entityId={item.id}
            initialAttachments={attachments}
            canWrite={canWrite}
          />
        </TabsContent>

        <TabsContent value="maintenance">
          <MaintenanceSection
            propertyId={propertyId}
            propertySlug={propertySlug}
            currency={currency}
            plans={maintenancePlans}
            items={maintenanceItemOptions}
            logs={maintenanceLogs}
            canWrite={canWrite}
            showSummary={false}
            fixedItemId={item.id}
            hideItemColumn
          />
        </TabsContent>

        <TabsContent value="loans">
          <LoanSection
            itemId={item.id}
            itemName={item.name}
            loans={loans}
            canWrite={canWrite}
            lendOpen={lendOpen}
            onLendOpenChange={setLendOpen}
          />
        </TabsContent>

        <TabsContent value="related">
          <RelatedItems
            propertySlug={propertySlug}
            itemId={item.id}
            itemName={item.name}
            container={
              item.parentItemId && item.parentItemName
                ? {
                    id: item.parentItemId,
                    name: item.parentItemName,
                    assetTag: item.parentItemAssetTag,
                  }
                : null
            }
            childItems={childItems}
            links={links}
            itemOptions={parentOptions}
            canWrite={canWrite}
          />
        </TabsContent>

        <TabsContent value="history">
          {history.length === 0 ? (
            <PlaceholderTab
              title="No history yet"
              description="Changes to this item will be recorded here as you make them."
              icon={<Archive className="size-5" strokeWidth={1.5} aria-hidden />}
            />
          ) : (
            <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
              <h2 className="font-heading text-lg font-semibold text-foreground">History</h2>
              <ul className="mt-4 divide-y divide-border/70">
                {history.map((event) => (
                  <li key={event.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-sm text-foreground">{actionLabel(event.action)}</span>
                    <span className="text-xs text-muted-foreground">
                      {event.actorName ?? "Someone"} · {formatDate(event.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Edit {item.name}</DialogTitle>
            <DialogDescription>
              Update what you know about this item. Changes are recorded in its history.
            </DialogDescription>
          </DialogHeader>
          <ItemForm
            mode="edit"
            propertyId={propertyId}
            propertySlug={propertySlug}
            currency={currency}
            locations={locations}
            rooms={rooms}
            categories={categories}
            definitions={definitions}
            parentOptions={parentOptions}
            item={item}
            onSaved={() => {
              setEditOpen(false);
              setNotice("Changes saved");
              router.refresh();
            }}
            onCancel={() => setEditOpen(false)}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive {item.name}?</DialogTitle>
            <DialogDescription>
              It leaves your inventory list but stays saved. You can bring it back later if you
              change your mind.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-9 px-3" onClick={() => setArchiveOpen(false)}>
              Keep item
            </Button>
            <Button
              type="button"
              className="h-9 px-4"
              disabled={pending}
              onClick={() => void confirmArchive()}
            >
              {pending ? "Archiving..." : "Archive item"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <QrLabelDialog
        itemId={item.id}
        itemName={item.name}
        open={labelOpen}
        onOpenChange={setLabelOpen}
      />
    </div>
  );
}

function DetailGroup({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-[1rem] bg-card p-4 ring-1 ring-foreground/10${className ? ` ${className}` : ""}`}>
      <h2 className="font-heading text-base font-semibold text-foreground">{title}</h2>
      <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">{children}</dl>
    </section>
  );
}

function DetailField({
  label,
  value,
  wide = false,
  copyLabel,
  onCopy,
}: {
  label: string;
  value: React.ReactNode;
  wide?: boolean;
  copyLabel?: string;
  onCopy?: (label: string, value: string) => void | Promise<void>;
}) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 flex items-start gap-2 text-sm leading-6 break-words text-foreground">
        <span>{value}</span>
        {copyLabel && onCopy && typeof value === "string" && value !== "—" ? (
          <button
            type="button"
            aria-label={`Copy ${copyLabel}`}
            className="mt-1 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            onClick={() => void onCopy(copyLabel, value)}
          >
            <Copy className="size-3.5" aria-hidden />
          </button>
        ) : null}
      </dd>
    </div>
  );
}

function PlaceholderTab({
  title,
  description,
  icon,
}: {
  title: string;
  description: string;
  icon: React.ReactNode;
}) {
  return (
    <section className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
      <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
        {icon}
      </div>
      <h2 className="mt-4 font-heading text-lg font-semibold text-foreground">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">{description}</p>
    </section>
  );
}
