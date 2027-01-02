import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { db } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { apiTokens, properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { addMember, createProperty, type Property } from "@/server/services/properties";

export interface TestAccount {
  id: string;
  actor: Actor;
  email: string;
}

export interface TestHousehold {
  label: string;
  admin: TestAccount;
  owner: TestAccount;
  editor: TestAccount;
  viewer: TestAccount;
  outsider: TestAccount;
  propertyA: Property;
  propertyB: Property;
  /** Creates and tracks another property owned by admin. */
  createProperty(name: string, kind?: "primary_residence" | "other"): Promise<Property>;
  /** Creates and tracks another non-admin account. */
  createAccount(label: string, isAdmin?: boolean): Promise<TestAccount>;
  /** Deletes every tracked row in FK-safe order. */
  cleanup(): Promise<void>;
}

/**
 * Shared integration-test household: five accounts (admin plus owner/editor/
 * viewer/outsider), two active properties with role memberships, and tracked
 * cleanup in foreign-key-safe order.
 */
export async function createTestHousehold(label: string): Promise<TestHousehold> {
  const createdUserIds: string[] = [];
  const createdPropertyIds: string[] = [];

  const createAccount = async (accountLabel: string, isAdmin = false): Promise<TestAccount> => {
    const id = `${label}-${accountLabel}-${randomUUID()}`;
    const email = `${id}@hearth.test`;
    await db.insert(user).values({
      id,
      name: `Test ${accountLabel}`,
      email,
      role: isAdmin ? "admin" : "user",
    });
    createdUserIds.push(id);
    return { id, actor: { userId: id, isAdmin }, email };
  };

  const createTrackedProperty = async (
    name: string,
    kind: "primary_residence" | "other" = "other",
  ): Promise<Property> => {
    const property = await createProperty(admin.actor, {
      name: `${name} ${randomUUID().slice(0, 6)}`,
      kind,
    });
    createdPropertyIds.push(property.id);
    return property;
  };

  const admin = await createAccount("admin", true);
  const owner = await createAccount("owner");
  const editor = await createAccount("editor");
  const viewer = await createAccount("viewer");
  const outsider = await createAccount("outsider");

  const propertyA = await createTrackedProperty(`${label} A`, "primary_residence");
  const propertyB = await createTrackedProperty(`${label} B`, "other");

  await addMember(admin.actor, propertyA.id, owner.id, "owner");
  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");
  // Owner also belongs to B so a key bound to B is genuinely a foreign binding
  // rather than a missing-membership lookup.
  await addMember(admin.actor, propertyB.id, owner.id, "owner");

  const cleanup = async (): Promise<void> => {
    if (createdPropertyIds.length > 0) {
      await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
      await db.delete(apiTokens).where(inArray(apiTokens.propertyId, createdPropertyIds));
      await db
        .delete(propertyMembers)
        .where(inArray(propertyMembers.propertyId, createdPropertyIds));
      await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
      await db.delete(apiTokens).where(inArray(apiTokens.userId, createdUserIds));
      await db
        .delete(propertyMembers)
        .where(inArray(propertyMembers.userId, createdUserIds));
      await db
        .update(properties)
        .set({ createdBy: null })
        .where(inArray(properties.createdBy, createdUserIds));
      await db.delete(user).where(inArray(user.id, createdUserIds));
    }
    createdPropertyIds.length = 0;
    createdUserIds.length = 0;
  };

  return {
    label,
    admin,
    owner,
    editor,
    viewer,
    outsider,
    propertyA,
    propertyB,
    createProperty: createTrackedProperty,
    createAccount,
    cleanup,
  };
}
