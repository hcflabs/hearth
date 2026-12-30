import { eq } from "drizzle-orm";
import { toDataURL } from "qrcode";
import { db } from "@/server/db";
import { items } from "@/server/db/schema/inventory";
import { properties } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { config } from "@/server/config";
import { NotFoundError } from "@/server/http/errors";
import { writeAudit } from "../audit";
import { requirePropertyAccess } from "../authorization";

export interface ItemLabel {
  itemId: string;
  assetTag: string;
  url: string;
  qrDataUrl: string;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TAG_ATTEMPTS = 5;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function isUniqueViolation(error: unknown): boolean {
  const candidates = [
    error,
    (error as { cause?: unknown } | null)?.cause,
  ];
  return candidates.some(
    (candidate) =>
      typeof candidate === "object" &&
      candidate !== null &&
      (candidate as { code?: string }).code === "23505",
  );
}

function formatAssetTag(sequence: number): string {
  return `H-${String(sequence).padStart(6, "0")}`;
}

async function nextSequenceInTransaction(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  propertyId: string,
): Promise<number> {
  const rows = await tx
    .select({ assetTag: items.assetTag })
    .from(items)
    .where(eq(items.propertyId, propertyId));

  let highest = 0;
  for (const row of rows) {
    const match = /^H-(\d+)$/.exec(row.assetTag ?? "");
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return highest + 1;
}

/**
 * Returns the item's asset tag, assigning the next sequential `H-000001`
 * tag for the property when it is missing. Allocation runs in a transaction
 * that locks the property row, and retries on unique violations so two
 * concurrent callers never end up with the same tag.
 */
export async function ensureAssetTag(propertyId: string, itemId: string): Promise<string> {
  if (!propertyId || !isUuid(propertyId) || !itemId || !isUuid(itemId)) {
    throw new NotFoundError("We couldn't find that item.");
  }

  const initialRows = await db
    .select({ propertyId: items.propertyId, assetTag: items.assetTag, archivedAt: items.archivedAt })
    .from(items)
    .where(eq(items.id, itemId))
    .limit(1);
  const initial = initialRows[0];
  if (!initial || initial.archivedAt || initial.propertyId !== propertyId) {
    throw new NotFoundError("We couldn't find that item at this property.");
  }
  if (initial.assetTag) return initial.assetTag;

  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_TAG_ATTEMPTS; attempt += 1) {
    try {
      return await db.transaction(async (tx) => {
        await tx
          .select({ id: properties.id })
          .from(properties)
          .where(eq(properties.id, propertyId))
          .for("update");

        const locked = await tx
          .select({ assetTag: items.assetTag, archivedAt: items.archivedAt })
          .from(items)
          .where(eq(items.id, itemId))
          .limit(1)
          .for("update");
        const current = locked[0];
        if (!current || current.archivedAt) {
          throw new NotFoundError("We couldn't find that item at this property.");
        }
        if (current.assetTag) return current.assetTag;

        const sequence = await nextSequenceInTransaction(tx, propertyId);
        const assetTag = formatAssetTag(sequence);
        await tx
          .update(items)
          .set({ assetTag, updatedAt: new Date() })
          .where(eq(items.id, itemId));
        return assetTag;
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      lastError = error;
    }
  }
  throw lastError ?? new Error("Could not allocate an asset tag");
}

function itemDeepLink(appUrl: string, slug: string, itemId: string): string {
  const base = appUrl.replace(/\/+$/g, "");
  return `${base}/p/${slug}/inventory/items/${itemId}`;
}

/**
 * Builds the printable label payload for an item: its asset tag, a deep link
 * to the item page, and a QR code rendering of that link.
 */
export async function getItemLabel(actor: Actor, itemId: string): Promise<ItemLabel> {
  if (!itemId || !isUuid(itemId)) {
    throw new NotFoundError("We couldn't find that item.");
  }
  const itemRows = await db
    .select({ id: items.id, propertyId: items.propertyId, archivedAt: items.archivedAt })
    .from(items)
    .where(eq(items.id, itemId))
    .limit(1);
  const item = itemRows[0];
  if (!item || item.archivedAt) {
    throw new NotFoundError("We couldn't find that item.");
  }

  await requirePropertyAccess(actor, item.propertyId, "viewer", "read");

  const propertyRows = await db
    .select({ slug: properties.slug })
    .from(properties)
    .where(eq(properties.id, item.propertyId))
    .limit(1);
  const property = propertyRows[0];
  if (!property) throw new NotFoundError("We couldn't find that property.");

  const assetTag = await ensureAssetTag(item.propertyId, itemId);
  const url = itemDeepLink(config.APP_URL, property.slug, itemId);
  const qrDataUrl = await toDataURL(url, {
    errorCorrectionLevel: "M",
    margin: 1,
    width: 320,
  });

  await writeAudit(actor, {
    propertyId: item.propertyId,
    action: "item.label.generate",
    entityType: "item",
    entityId: itemId,
    diff: { assetTag, url },
  });

  return { itemId, assetTag, url, qrDataUrl };
}
