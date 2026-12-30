import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { itemCategories, items } from "@/server/db/schema/inventory";
import type { Actor } from "@/server/auth/types";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";
import { writeAudit } from "../audit";
import { requirePropertyAccess } from "../authorization";

export type ItemCategory = typeof itemCategories.$inferSelect;

/** Default categories seeded for every new property. */
export const DEFAULT_CATEGORY_NAMES = [
  "electronics",
  "furniture",
  "appliances",
  "tools",
  "documents",
  "valuables",
  "other",
] as const;

export interface CategoryView extends ItemCategory {
  itemCount: number;
}

export interface CreateCategoryInput {
  name: string;
  description?: string | null;
  color?: string | null;
}

export type UpdateCategoryInput = Partial<CreateCategoryInput>;

function trimName(value: string): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) {
    throw new ValidationError("Give this category a name.", {
      name: ["A category name is required."],
    });
  }
  if (name.length > 80) {
    throw new ValidationError("That name is a little too long.", {
      name: ["Keep the name under 80 characters."],
    });
  }
  return name;
}

function cleanOptional(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function cleanColor(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const color = value.trim();
  if (!color) return null;
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
    throw new ValidationError("Use a six-digit hex colour like #B45F3B.", {
      color: ["Use a six-digit hex colour such as #B45F3B."],
    });
  }
  return color;
}

async function getCategory(categoryId: string): Promise<ItemCategory> {
  if (!categoryId || typeof categoryId !== "string") {
    throw new NotFoundError("We couldn't find that category.");
  }
  const rows = await db
    .select()
    .from(itemCategories)
    .where(eq(itemCategories.id, categoryId))
    .limit(1);
  const category = rows[0];
  if (!category) throw new NotFoundError("We couldn't find that category.");
  return category;
}

async function assertNameAvailable(
  propertyId: string,
  name: string,
  excludeId?: string,
): Promise<void> {
  const conditions = [
    eq(itemCategories.propertyId, propertyId),
    sql`lower(${itemCategories.name}) = ${name.toLowerCase()}`,
  ];
  if (excludeId) conditions.push(ne(itemCategories.id, excludeId));
  const rows = await db
    .select({ id: itemCategories.id })
    .from(itemCategories)
    .where(and(...conditions))
    .limit(1);
  if (rows[0]) {
    throw new ConflictError("There's already a category with that name.");
  }
}

/** Inserts the standard category set for a newly created property. */
export async function seedDefaultCategories(propertyId: string): Promise<void> {
  await db
    .insert(itemCategories)
    .values(
      DEFAULT_CATEGORY_NAMES.map((name, index) => ({
        propertyId,
        name,
        sortOrder: index,
      })),
    )
    .onConflictDoNothing();
}

export async function listCategories(actor: Actor, propertyId: string): Promise<CategoryView[]> {
  await requirePropertyAccess(actor, propertyId, "viewer", "read");

  const rows = await db
    .select({
      id: itemCategories.id,
      propertyId: itemCategories.propertyId,
      name: itemCategories.name,
      description: itemCategories.description,
      color: itemCategories.color,
      sortOrder: itemCategories.sortOrder,
      createdAt: itemCategories.createdAt,
      updatedAt: itemCategories.updatedAt,
      itemCount: sql<number>`count(${items.id})::int`,
    })
    .from(itemCategories)
    .leftJoin(items, and(eq(items.categoryId, itemCategories.id), isNull(items.archivedAt)))
    .where(eq(itemCategories.propertyId, propertyId))
    .groupBy(itemCategories.id)
    .orderBy(asc(itemCategories.sortOrder), asc(itemCategories.name));

  return rows.map((row) => ({ ...row, itemCount: row.itemCount ?? 0 }));
}

export async function createCategory(
  actor: Actor,
  propertyId: string,
  input: CreateCategoryInput,
): Promise<ItemCategory> {
  await requirePropertyAccess(actor, propertyId, "editor", "write");
  const name = trimName(input.name);
  await assertNameAvailable(propertyId, name);

  const inserted = await db
    .insert(itemCategories)
    .values({
      propertyId,
      name,
      description: cleanOptional(input.description),
      color: cleanColor(input.color),
    })
    .returning();
  const category = inserted[0];
  if (!category) throw new Error("Category insert returned no row");

  await writeAudit(actor, {
    propertyId,
    action: "category.create",
    entityType: "item_category",
    entityId: category.id,
    diff: { name: category.name },
  });

  return category;
}

export async function updateCategory(
  actor: Actor,
  categoryId: string,
  input: UpdateCategoryInput,
): Promise<ItemCategory> {
  const existing = await getCategory(categoryId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  const updates: Partial<typeof itemCategories.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  if (input.name !== undefined) {
    const name = trimName(input.name);
    if (name.toLowerCase() !== existing.name.toLowerCase()) {
      await assertNameAvailable(existing.propertyId, name, categoryId);
    }
    if (name !== existing.name) {
      updates.name = name;
      diff.name = { from: existing.name, to: name };
    }
  }
  if (input.description !== undefined) {
    const description = cleanOptional(input.description);
    if (description !== existing.description) {
      updates.description = description;
      diff.description = { from: existing.description, to: description };
    }
  }
  if (input.color !== undefined) {
    const color = cleanColor(input.color);
    if (color !== existing.color) {
      updates.color = color;
      diff.color = { from: existing.color, to: color };
    }
  }

  if (Object.keys(updates).length === 0) return existing;

  updates.updatedAt = new Date();

  const updatedRows = await db
    .update(itemCategories)
    .set(updates)
    .where(eq(itemCategories.id, categoryId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that category.");

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "category.update",
    entityType: "item_category",
    entityId: categoryId,
    diff,
  });

  return updated;
}

export async function archiveCategory(actor: Actor, categoryId: string): Promise<void> {
  const existing = await getCategory(categoryId);
  await requirePropertyAccess(actor, existing.propertyId, "editor", "write");

  await db.delete(itemCategories).where(eq(itemCategories.id, categoryId));

  await writeAudit(actor, {
    propertyId: existing.propertyId,
    action: "category.archive",
    entityType: "item_category",
    entityId: categoryId,
    diff: { name: existing.name, archived: true },
  });
}
