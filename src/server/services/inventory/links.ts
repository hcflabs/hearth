import { isUuid } from "@/server/validation/uuid";
import { and, desc, eq, or } from "drizzle-orm";
import { db } from "@/server/db";
import { itemLinks, items, type ItemRelation } from "@/server/db/schema/inventory";
import type { Actor } from "@/server/auth/types";
import { ConflictError, InsufficientScopeError, NotFoundError, ValidationError } from "@/server/http/errors";
import { hasApiTokenScope, scopeDeniedMessage } from "@/server/auth/scopes";
import { writeAudit } from "../audit";
import { loadRecordForActor } from "../recordAccess";
import { updateItem } from "./items";

export type ItemLink = typeof itemLinks.$inferSelect;

export interface LinkItemsInput {
  relatedItemId: string;
  relation: ItemRelation | string;
  notes?: string | null;
}

export interface ItemLinkView {
  id: string;
  itemId: string;
  relatedItemId: string;
  relation: ItemRelation;
  notes: string | null;
  createdAt: Date;
  direction: "outgoing" | "incoming";
  otherItemId: string;
  otherItemName: string;
  otherItemAssetTag: string | null;
}


export const ITEM_RELATIONS: readonly ItemRelation[] = [
  "accessory_of",
  "component_of",
  "spare_for",
  "related",
];


function parseRelation(value: unknown): ItemRelation {
  if (typeof value === "string" && (ITEM_RELATIONS as readonly string[]).includes(value)) {
    return value as ItemRelation;
  }
  throw new ValidationError("Choose how these items are related.", {
    relation: ["Choose accessory of, component of, spare for, or related."],
  });
}

function cleanOptional(value: unknown, max: number): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  if (trimmed.length > max) {
    throw new ValidationError("That note is a little too long.", {
      notes: [`Keep it under ${max} characters.`],
    });
  }
  return trimmed ? trimmed : null;
}

interface ItemIdentity {
  id: string;
  propertyId: string;
  name: string;
  assetTag: string | null;
  archivedAt: Date | null;
}

async function getItemRecord(itemId: string): Promise<ItemIdentity> {
  if (!itemId || !isUuid(itemId)) {
    throw new NotFoundError("We couldn't find that item.");
  }
  const rows = await db
    .select({
      id: items.id,
      propertyId: items.propertyId,
      name: items.name,
      assetTag: items.assetTag,
      archivedAt: items.archivedAt,
    })
    .from(items)
    .where(eq(items.id, itemId))
    .limit(1);
  const item = rows[0];
  if (!item || item.archivedAt) {
    throw new NotFoundError("We couldn't find that item.");
  }
  return item;
}

function isUniqueViolation(error: unknown): boolean {
  const candidate = error as { code?: string; cause?: { code?: string } } | null;
  return candidate?.code === "23505" || candidate?.cause?.code === "23505";
}

/**
 * Creates a typed relationship between two items in the same property.
 * Rejects self-links, cross-property links, and duplicates of the same relation.
 */
export async function linkItems(
  actor: Actor,
  itemId: string,
  input: LinkItemsInput,
): Promise<ItemLink> {
  const item = await loadRecordForActor(actor, "item", itemId, "write", {
    requiredScopes: ["write:item_link"],
  });
  if (item.archivedAt) throw new NotFoundError("We couldn't find that item.");

  const relation = parseRelation(input.relation);
  const notes = cleanOptional(input.notes, 5000);
  const relatedItemId = input.relatedItemId;
  if (!relatedItemId || !isUuid(relatedItemId)) {
    throw new ValidationError("Choose an item to link.", {
      relatedItemId: ["Choose an existing item."],
    });
  }
  if (relatedItemId === itemId) {
    throw new ValidationError("An item can't be linked to itself.", {
      relatedItemId: ["Choose a different item."],
    });
  }

  const related = await getItemRecord(relatedItemId);
  if (related.propertyId !== item.propertyId) {
    throw new ValidationError("Linked items must belong to the same property.", {
      relatedItemId: ["Choose an item from this property."],
    });
  }

  const existing = await db
    .select({ id: itemLinks.id })
    .from(itemLinks)
    .where(
      and(
        eq(itemLinks.itemId, itemId),
        eq(itemLinks.relatedItemId, relatedItemId),
        eq(itemLinks.relation, relation),
      ),
    )
    .limit(1);
  if (existing[0]) {
    throw new ConflictError("Those items are already linked this way.");
  }

  let link: ItemLink;
  try {
    const inserted = await db
      .insert(itemLinks)
      .values({
        propertyId: item.propertyId,
        itemId,
        relatedItemId,
        relation,
        notes,
      })
      .returning();
    const row = inserted[0];
    if (!row) throw new Error("Item link insert returned no row");
    link = row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError("Those items are already linked this way.");
    }
    throw error;
  }

  await writeAudit(actor, {
    propertyId: item.propertyId,
    action: "item_link.create",
    entityType: "item_link",
    entityId: link.id,
    diff: { itemId, relatedItemId, relation },
  });

  return link;
}

export async function unlinkItem(actor: Actor, linkId: string): Promise<void> {
  const link = await loadRecordForActor(actor, "item_link", linkId, "write");

  await db.delete(itemLinks).where(eq(itemLinks.id, linkId));

  await writeAudit(actor, {
    propertyId: link.propertyId,
    action: "item_link.delete",
    entityType: "item_link",
    entityId: linkId,
    diff: { itemId: link.itemId, relatedItemId: link.relatedItemId, relation: link.relation },
  });
}

export async function listLinks(actor: Actor, itemId: string): Promise<ItemLinkView[]> {
  let requiredScopes: readonly ["read:item_link"] | readonly ["read:item"] = ["read:item"];
  if (actor.token) {
    if (hasApiTokenScope(actor.token.scopes, "read:item_link")) {
      requiredScopes = ["read:item_link"];
    } else if (!hasApiTokenScope(actor.token.scopes, "read:item")) {
      throw new InsufficientScopeError(
        scopeDeniedMessage(["read:item_link"]),
        ["read:item_link"],
        ["read:item_link"],
      );
    }
  }
  const item = await loadRecordForActor(actor, "item", itemId, "read", { requiredScopes });
  if (item.archivedAt) throw new NotFoundError("We couldn't find that item.");

  const rows = await db
    .select()
    .from(itemLinks)
    .where(or(eq(itemLinks.itemId, itemId), eq(itemLinks.relatedItemId, itemId)))
    .orderBy(desc(itemLinks.createdAt));

  const otherIds = [
    ...new Set(
      rows.map((row) => (row.itemId === itemId ? row.relatedItemId : row.itemId)),
    ),
  ];
  const otherItems =
    otherIds.length > 0
      ? await db
          .select({ id: items.id, name: items.name, assetTag: items.assetTag })
          .from(items)
          .where(or(...otherIds.map((id) => eq(items.id, id))))
      : [];
  const otherById = new Map(otherItems.map((other) => [other.id, other]));

  return rows.map((row) => {
    const outgoing = row.itemId === itemId;
    const otherItemId = outgoing ? row.relatedItemId : row.itemId;
    const other = otherById.get(otherItemId);
    return {
      id: row.id,
      itemId: row.itemId,
      relatedItemId: row.relatedItemId,
      relation: row.relation,
      notes: row.notes,
      createdAt: row.createdAt,
      direction: outgoing ? "outgoing" : "incoming",
      otherItemId,
      otherItemName: other?.name ?? "Unknown item",
      otherItemAssetTag: other?.assetTag ?? null,
    } satisfies ItemLinkView;
  });
}

/**
 * Sets or clears an item's container. Reuses updateItem so the same-property,
 * existence, and ancestor-cycle checks stay in one place.
 */
export async function updateItemParent(
  actor: Actor,
  itemId: string,
  input: { parentItemId: string | null },
) {
  const parentItemId = input.parentItemId ?? null;
  if (parentItemId !== null && !isUuid(parentItemId)) {
    throw new ValidationError("Choose a valid container item.", {
      parentItemId: ["Choose an existing item."],
    });
  }
  return updateItem(actor, itemId, { parentItemId });
}
