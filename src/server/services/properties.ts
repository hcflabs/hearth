import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { ulid } from "ulid";
import { db } from "@/server/db";
import { properties, propertyMembers, type PropertyKind } from "@/server/db/schema/properties";
import { items } from "@/server/db/schema/inventory";
import { user } from "@/server/db/schema/auth";
import type { Actor } from "@/server/auth/types";
import { assertScopes, hasApiTokenScope } from "@/server/auth/scopes";
import { config } from "@/server/config";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";
import { writeAudit } from "./audit";
import { seedDefaultCategories } from "./inventory/categories";
import {
  getEffectiveRole,
  isPropertyRole,
  parsePropertyRole,
  requireAppAdmin,
  type PropertyRole,
} from "./authorization";
import { loadRecordForActor } from "./recordAccess";

export type Property = typeof properties.$inferSelect;
export type PropertyMember = typeof propertyMembers.$inferSelect;

export interface MemberView {
  id: string;
  userId: string;
  role: PropertyRole;
  name: string;
  email: string;
  createdAt: Date;
}

export interface CreatePropertyInput {
  slug?: string;
  name: string;
  kind: PropertyKind;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
  currency?: string;
  timezone?: string | null;
  notes?: string | null;
}

export type UpdatePropertyInput = Partial<Omit<CreatePropertyInput, "kind">> & {
  kind?: PropertyKind;
};

const PROPERTY_KINDS: readonly PropertyKind[] = [
  "primary_residence",
  "rental",
  "secondary",
  "land",
  "storage",
  "vehicle",
  "other",
];

export const PROPERTY_KIND_LABELS: Record<PropertyKind, string> = {
  primary_residence: "Primary residence",
  rental: "Rental",
  secondary: "Secondary home",
  land: "Land",
  storage: "Storage",
  vehicle: "Vehicle",
  other: "Other",
};

function parsePropertyKind(value: unknown): PropertyKind {
  if (typeof value === "string" && (PROPERTY_KINDS as readonly string[]).includes(value)) {
    return value as PropertyKind;
  }
  throw new ValidationError("Choose a property type.", {
    kind: ["Choose one of the supported property types."],
  });
}

function assertCurrency(value: string): string {
  const currency = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new ValidationError("Currency must be a 3-letter code like USD.", {
      currency: ["Use a 3-letter currency code such as USD."],
    });
  }
  return currency;
}

function assertTimezone(value: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    throw new ValidationError("That time zone isn't recognised.", {
      timezone: ["Use an IANA time zone such as Europe/London."],
    });
  }
}

function trimName(value: string): string {
  const name = value.trim();
  if (!name) {
    throw new ValidationError("Give the property a name.", { name: ["A name is required."] });
  }
  if (name.length > 160) {
    throw new ValidationError("That name is a little too long.", {
      name: ["Keep the name under 160 characters."],
    });
  }
  return name;
}

function cleanOptional(value: string | null | undefined): string | null {
  if (value === undefined) return null;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function slugifyPropertyName(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return base || "property";
}

function assertSlug(value: string): string {
  const slug = value.trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 80) {
    throw new ValidationError("Slugs can use lowercase letters, numbers, and hyphens.", {
      slug: ["Use lowercase letters, numbers, and hyphens only."],
    });
  }
  return slug;
}

async function slugExists(slug: string): Promise<boolean> {
  const rows = await db
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.slug, slug))
    .limit(1);
  return rows.length > 0;
}

async function uniqueSlug(name: string, requested?: string): Promise<string> {
  if (requested) {
    const slug = assertSlug(requested);
    if (await slugExists(slug)) {
      throw new ConflictError("That slug is already in use. Try a different one.");
    }
    return slug;
  }

  const base = slugifyPropertyName(name);
  if (!(await slugExists(base))) return base;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `${base}-${ulid().toLowerCase().slice(-10)}`;
    if (!(await slugExists(candidate))) return candidate;
  }
  throw new ConflictError("We couldn't find a unique slug for that name. Add a slug manually.");
}

export interface PropertySummary {
  property: Property;
  role: PropertyRole | "admin";
  memberCount: number;
  itemCount: number;
  /** Total current value of active inventory, in the property's currency. */
  totalValueCents: number;
}

/**
 * Accessible property cards for the /admin/places page: property, the caller's
 * effective role (to decide whether settings show), member count, and active
 * item count. Counts are aggregated only for accessible property IDs.
 */
export async function listPropertySummaries(actor: Actor): Promise<PropertySummary[]> {
  assertScopes(actor, ["read:property", "read:property_member", "read:item"]);
  const accessible = await listAccessibleProperties(actor);
  if (accessible.length === 0) return [];
  const ids = accessible.map((property) => property.id);

  const memberCounts = await db
    .select({ propertyId: propertyMembers.propertyId, n: sql<number>`count(*)::int` })
    .from(propertyMembers)
    .where(inArray(propertyMembers.propertyId, ids))
    .groupBy(propertyMembers.propertyId);

  const itemTotals = await db
    .select({
      propertyId: items.propertyId,
      n: sql<number>`count(*)::int`,
      totalValueCents: sql<string>`coalesce(sum(${items.currentValueCents}), 0)::bigint`,
    })
    .from(items)
    .where(and(inArray(items.propertyId, ids), isNull(items.archivedAt)))
    .groupBy(items.propertyId);

  const memberMap = new Map(memberCounts.map((row) => [row.propertyId, row.n]));
  const itemCountMap = new Map(itemTotals.map((row) => [row.propertyId, row.n]));
  const itemValueMap = new Map(
    itemTotals.map((row) => {
      const numeric = Number(row.totalValueCents);
      return [row.propertyId, Number.isFinite(numeric) ? numeric : 0];
    }),
  );

  const summaries: PropertySummary[] = [];
  for (const property of accessible) {
    const role = await getEffectiveRole(actor, property.id);
    if (!role) continue;
    summaries.push({
      property,
      role,
      memberCount: memberMap.get(property.id) ?? 0,
      itemCount: itemCountMap.get(property.id) ?? 0,
      totalValueCents: itemValueMap.get(property.id) ?? 0,
    });
  }
  return summaries;
}

/** Admin sees every non-archived property; everyone else sees their memberships. */
export async function listAccessibleProperties(actor: Actor): Promise<Property[]> {
  if (actor.isAdmin) {
    return db
      .select()
      .from(properties)
      .where(isNull(properties.archivedAt))
      .orderBy(asc(properties.name));
  }

  const rows = await db
    .select({ property: properties })
    .from(propertyMembers)
    .innerJoin(properties, eq(propertyMembers.propertyId, properties.id))
    .where(and(eq(propertyMembers.userId, actor.userId), isNull(properties.archivedAt)))
    .orderBy(asc(properties.name));

  return rows.map((row) => row.property);
}

/** API-facing property list: enforces the property read scope before lookup. */
export async function listPropertiesForActor(actor: Actor): Promise<Property[]> {
  assertScopes(actor, ["read:property"]);
  const accessible = await listAccessibleProperties(actor);
  if (actor.token?.propertyId) {
    return accessible.filter((property) => property.id === actor.token?.propertyId);
  }
  return accessible;
}

/**
 * Properties an actor may read for unified list pages: active accessible
 * properties, narrowed to a scoped API token's property when present. API
 * tokens must hold at least one read scope.
 */
export async function resolveReadableProperties(actor: Actor): Promise<Property[]> {
  const accessible = await listAccessibleProperties(actor);
  if (actor.token?.propertyId) {
    return accessible.filter((property) => property.id === actor.token?.propertyId);
  }
  return accessible;
}

/** App-admin only. Creator becomes the property's first owner. */
export async function createProperty(
  actor: Actor,
  input: CreatePropertyInput,
): Promise<Property> {
  assertScopes(actor, ["write:property"]);
  if (!actor.isAdmin) {
    throw new ForbiddenError("Only app admins can add a property.");
  }

  const name = trimName(input.name);
  const kind = parsePropertyKind(input.kind);
  const currency = assertCurrency(input.currency ?? config.DEFAULT_CURRENCY);
  const timezone = input.timezone ? assertTimezone(input.timezone.trim()) : null;
  const slug = await uniqueSlug(name, input.slug);

  const inserted = await db
    .insert(properties)
    .values({
      slug,
      name,
      kind,
      addressLine1: cleanOptional(input.addressLine1),
      addressLine2: cleanOptional(input.addressLine2),
      city: cleanOptional(input.city),
      region: cleanOptional(input.region),
      postalCode: cleanOptional(input.postalCode),
      country: cleanOptional(input.country),
      timezone,
      currency,
      notes: cleanOptional(input.notes),
      createdBy: actor.userId,
    })
    .returning();

  const property = inserted[0];
  if (!property) throw new Error("Property insert returned no row");

  await db.insert(propertyMembers).values({
    propertyId: property.id,
    userId: actor.userId,
    role: "owner",
    createdBy: actor.userId,
  });

  await seedDefaultCategories(property.id);

  // Property creation is a global audit event (property_id = null).
  await writeAudit(actor, {
    propertyId: null,
    action: "property.create",
    entityType: "property",
    entityId: property.id,
    diff: { slug: property.slug, name: property.name, kind: property.kind },
  });

  return property;
}

export async function getProperty(actor: Actor, propertyId: string): Promise<Property> {
  return loadRecordForActor(actor, "property", propertyId, "read");
}

export async function getPropertyBySlug(actor: Actor, slug: string): Promise<Property> {
  assertScopes(actor, ["read:property"]);
  const rows = await db
    .select()
    .from(properties)
    .where(and(eq(properties.slug, slug), isNull(properties.archivedAt)))
    .limit(1);
  const property = rows[0];
  if (!property) throw new NotFoundError("We couldn't find that property.");
  return loadRecordForActor(actor, "property", property.id, "read");
}

export async function updateProperty(
  actor: Actor,
  propertyId: string,
  input: UpdatePropertyInput,
): Promise<Property> {
  assertScopes(actor, ["write:property"]);
  requireAppAdmin(actor);
  const existing = await loadRecordForActor(actor, "property", propertyId, "write", {
    minRole: "owner",
  });

  const updates: Partial<typeof properties.$inferInsert> = {};
  const diff: Record<string, { from: unknown; to: unknown }> = {};

  if (input.name !== undefined) {
    const name = trimName(input.name);
    updates.name = name;
    if (name !== existing.name) diff.name = { from: existing.name, to: name };
  }
  if (input.kind !== undefined) {
    const kind = parsePropertyKind(input.kind);
    updates.kind = kind;
    if (kind !== existing.kind) diff.kind = { from: existing.kind, to: kind };
  }
  if (input.slug !== undefined) {
    const slug = assertSlug(input.slug);
    const rows = await db
      .select({ id: properties.id })
      .from(properties)
      .where(eq(properties.slug, slug))
      .limit(1);
    if (rows[0] && rows[0].id !== propertyId) {
      throw new ConflictError("That slug is already in use. Try a different one.");
    }
    updates.slug = slug;
    if (slug !== existing.slug) diff.slug = { from: existing.slug, to: slug };
  }
  if (input.currency !== undefined) {
    const currency = assertCurrency(input.currency);
    updates.currency = currency;
    if (currency !== existing.currency) diff.currency = { from: existing.currency, to: currency };
  }
  if (input.timezone !== undefined) {
    const timezone = input.timezone ? assertTimezone(input.timezone.trim()) : null;
    updates.timezone = timezone;
    if (timezone !== existing.timezone) {
      diff.timezone = { from: existing.timezone, to: timezone };
    }
  }

  const optionalFields = [
    "addressLine1",
    "addressLine2",
    "city",
    "region",
    "postalCode",
    "country",
    "notes",
  ] as const;

  for (const field of optionalFields) {
    if (input[field] !== undefined) {
      const value = cleanOptional(input[field]);
      if (value !== existing[field]) {
        updates[field] = value;
        diff[field] = { from: existing[field], to: value };
      }
    }
  }

  if (Object.keys(updates).length === 0) return existing;

  updates.updatedAt = new Date();

  const updatedRows = await db
    .update(properties)
    .set(updates)
    .where(eq(properties.id, propertyId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that property.");

  await writeAudit(actor, {
    propertyId,
    action: "property.update",
    entityType: "property",
    entityId: propertyId,
    diff,
  });

  return updated;
}

async function countOwners(propertyId: string): Promise<number> {
  const rows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(propertyMembers)
    .where(and(eq(propertyMembers.propertyId, propertyId), eq(propertyMembers.role, "owner")));
  return rows[0]?.n ?? 0;
}

export async function archiveProperty(actor: Actor, propertyId: string): Promise<Property> {
  assertScopes(actor, ["write:property"]);
  requireAppAdmin(actor);
  await loadRecordForActor(actor, "property", propertyId, "write", { minRole: "owner" });

  const updatedRows = await db
    .update(properties)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(eq(properties.id, propertyId))
    .returning();
  const updated = updatedRows[0];
  if (!updated) throw new NotFoundError("We couldn't find that property.");

  await writeAudit(actor, {
    propertyId,
    action: "property.archive",
    entityType: "property",
    entityId: propertyId,
    diff: { archived: true },
  });

  return updated;
}

export async function listMembers(actor: Actor, propertyId: string): Promise<MemberView[]> {
  assertScopes(actor, ["read:property_member"]);
  requireAppAdmin(actor);
  await loadRecordForActor(actor, "property", propertyId, "read", {
    minRole: "owner",
    requiredScopes: ["read:property_member"],
  });

  const rows = await db
    .select({
      id: propertyMembers.id,
      userId: propertyMembers.userId,
      role: propertyMembers.role,
      createdAt: propertyMembers.createdAt,
      name: user.name,
      email: user.email,
    })
    .from(propertyMembers)
    .innerJoin(user, eq(propertyMembers.userId, user.id))
    .where(eq(propertyMembers.propertyId, propertyId))
    .orderBy(asc(propertyMembers.createdAt));

  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    role: isPropertyRole(row.role) ? row.role : "viewer",
    createdAt: row.createdAt,
    name: row.name,
    email: row.email,
  }));
}

export async function addMember(
  actor: Actor,
  propertyId: string,
  userId: string,
  roleInput: PropertyRole | string,
): Promise<MemberView> {
  assertScopes(actor, ["write:property_member"]);
  requireAppAdmin(actor);
  await loadRecordForActor(actor, "property", propertyId, "write", {
    minRole: "owner",
    requiredScopes: ["write:property_member"],
  });
  const actorRole = "admin";
  const role = parsePropertyRole(roleInput);

  if (typeof userId !== "string" || !userId.trim()) {
    throw new ValidationError("Choose a user to add.", { userId: ["A user is required."] });
  }
  const targetUserId = userId.trim();

  const userRows = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, targetUserId))
    .limit(1);
  const targetUser = userRows[0];
  if (!targetUser) throw new NotFoundError("We couldn't find that user.");

  const existingRows = await db
    .select()
    .from(propertyMembers)
    .where(
      and(eq(propertyMembers.propertyId, propertyId), eq(propertyMembers.userId, targetUserId)),
    )
    .limit(1);
  const existing = existingRows[0];

  if (existing) {
    if (existing.role === role) {
      return {
        id: existing.id,
        userId: existing.userId,
        role,
        name: targetUser.name,
        email: targetUser.email,
        createdAt: existing.createdAt,
      };
    }
    if (existing.role === "owner" && role !== "owner") {
      await ensureNotLastOwner(propertyId, targetUserId);
    }
    const updatedRows = await db
      .update(propertyMembers)
      .set({ role })
      .where(eq(propertyMembers.id, existing.id))
      .returning();
    const updated = updatedRows[0];
    if (!updated) throw new NotFoundError("We couldn't find that membership.");

    await writeAudit(actor, {
      propertyId,
      action: "member.update",
      entityType: "property",
      entityId: propertyId,
      diff: {
        userId: targetUserId,
        from: existing.role,
        to: role,
        effectiveRole: actorRole,
      },
    });

    return {
      id: updated.id,
      userId: updated.userId,
      role,
      name: targetUser.name,
      email: targetUser.email,
      createdAt: updated.createdAt,
    };
  }

  const inserted = await db
    .insert(propertyMembers)
    .values({
      propertyId,
      userId: targetUserId,
      role,
      createdBy: actor.userId,
    })
    .returning();
  const created = inserted[0];
  if (!created) throw new Error("Membership insert returned no row");

  await writeAudit(actor, {
    propertyId,
    action: "member.add",
    entityType: "property",
    entityId: propertyId,
    diff: { userId: targetUserId, role, effectiveRole: actorRole },
  });

  return {
    id: created.id,
    userId: created.userId,
    role,
    name: targetUser.name,
    email: targetUser.email,
    createdAt: created.createdAt,
  };
}

async function ensureNotLastOwner(propertyId: string, userId: string): Promise<void> {
  const membershipRows = await db
    .select()
    .from(propertyMembers)
    .where(
      and(eq(propertyMembers.propertyId, propertyId), eq(propertyMembers.userId, userId)),
    )
    .limit(1);
  if (membershipRows[0]?.role !== "owner") return;

  const owners = await countOwners(propertyId);
  if (owners <= 1) {
    throw new ConflictError(
      "A property needs at least one owner. Make someone else an owner first.",
    );
  }
}

export async function removeMember(
  actor: Actor,
  propertyId: string,
  userId: string,
): Promise<void> {
  assertScopes(actor, ["write:property_member"]);
  requireAppAdmin(actor);
  await loadRecordForActor(actor, "property", propertyId, "write", {
    minRole: "owner",
    requiredScopes: ["write:property_member"],
  });
  const actorRole = "admin";

  const targetUserId = userId?.trim();
  if (!targetUserId) {
    throw new ValidationError("Choose a member to remove.", { userId: ["A user is required."] });
  }

  const membershipRows = await db
    .select()
    .from(propertyMembers)
    .where(
      and(eq(propertyMembers.propertyId, propertyId), eq(propertyMembers.userId, targetUserId)),
    )
    .limit(1);
  const membership = membershipRows[0];
  if (!membership) throw new NotFoundError("We couldn't find that member.");

  await ensureNotLastOwner(propertyId, targetUserId);

  await db.delete(propertyMembers).where(eq(propertyMembers.id, membership.id));

  await writeAudit(actor, {
    propertyId,
    action: "member.remove",
    entityType: "property",
    entityId: propertyId,
    diff: { userId: targetUserId, role: membership.role, effectiveRole: actorRole },
  });
}

/** Convenience for UI: whether the actor may manage members/settings (app admins only). */
export async function canManageProperty(actor: Actor, propertyId: string): Promise<boolean> {
  if (!actor.isAdmin) return false;
  const role = await getEffectiveRole(actor, propertyId);
  if (!role) return false;
  if (actor.token && !hasApiTokenScope(actor.token.scopes, "write:property")) return false;
  return role === "admin";
}
