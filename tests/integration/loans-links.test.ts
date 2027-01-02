import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { itemLinks, itemLoans } from "@/server/db/schema/inventory";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/http/errors";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { createTokenKey } from "@/server/services/tokens";
import { createItem, getItem } from "@/server/services/inventory/items";
import { createLoan, listLoans, returnLoan } from "@/server/services/inventory/loans";
import { linkItems, listLinks, unlinkItem, updateItemParent } from "@/server/services/inventory/links";
import { GET as listItemLoansRoute } from "@/app/api/v1/items/[itemId]/loans/route";
import { GET as listItemLinksRoute, POST as createItemLinkRoute, DELETE as unlinkItemRoute } from "@/app/api/v1/items/[itemId]/links/route";
import { GET as listPropertyLoansRoute, POST as createPropertyLoanRoute } from "@/app/api/v1/properties/[propertyId]/loans/route";
import { POST as returnLoanRoute } from "@/app/api/v1/loans/[loanId]/return/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t12-${label}-${randomUUID()}`;
  const email = `${id}@hearth.test`;
  await db.insert(user).values({
    id,
    name: `Test ${label}`,
    email,
    role: isAdmin ? "admin" : "user",
  });
  createdUserIds.push(id);
  return { id, actor: { userId: id, isAdmin }, email };
}

async function cleanup(): Promise<void> {
  if (createdPropertyIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.propertyId, createdPropertyIds));
    await db.delete(propertyMembers).where(inArray(propertyMembers.propertyId, createdPropertyIds));
    await db.delete(properties).where(inArray(properties.id, createdPropertyIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditEvents).where(inArray(auditEvents.actorId, createdUserIds));
    await db
      .update(properties)
      .set({ createdBy: null })
      .where(inArray(properties.createdBy, createdUserIds));
    await db.delete(user).where(inArray(user.id, createdUserIds));
  }
  createdPropertyIds.length = 0;
  createdUserIds.length = 0;
}

let admin: TestUser;
let owner: TestUser;
let editor: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let propertyA: Property;
let propertyB: Property;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  owner = await makeUser("owner");
  editor = await makeUser("editor");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  propertyA = await createProperty(admin.actor, {
    name: `Loans A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Loans B ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id);

  await addMember(admin.actor, propertyA.id, owner.id, "owner");
  await addMember(admin.actor, propertyA.id, editor.id, "editor");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("item loans", () => {
  it("tracks open/returned loans and rejects duplicates", async () => {
    const itemA = await createItem(editor.actor, propertyA.id, {
      name: "Camping tent",
      condition: "good",
      status: "owned",
      quantity: 1,
    });

    const loan = await createLoan(editor.actor, itemA.id, {
      borrowerName: "Sam",
      dueOn: new Date("2031-01-10"),
    });
    expect((await getItem(editor.actor, itemA.id)).status).toBe("loaned");

    await expect(
      createLoan(editor.actor, itemA.id, { borrowerName: "Alex" }),
    ).rejects.toThrow(ConflictError);

    const returned = await returnLoan(editor.actor, loan.id, {});
    expect(returned.returnedOn).not.toBeNull();
    expect((await getItem(editor.actor, itemA.id)).status).toBe("owned");

    await expect(returnLoan(editor.actor, loan.id, {})).rejects.toThrow(ConflictError);

    const loans = await listLoans(editor.actor, itemA.id);
    expect(loans).toHaveLength(1);
    expect(loans[0]?.id).toBe(loan.id);
    expect(loans[0]?.borrowerName).toBe("Sam");

    const audits = await db
      .select({ action: auditEvents.action, entityType: auditEvents.entityType })
      .from(auditEvents)
      .where(eq(auditEvents.propertyId, propertyA.id));
    expect(audits.some((event) => event.action === "item_loan.create")).toBe(true);
    expect(audits.some((event) => event.action === "item_loan.return")).toBe(true);
  });

  it("scopes loans to editors and rejects cross-property items", async () => {
    const itemA = await createItem(editor.actor, propertyA.id, {
      name: "Projector",
      condition: "good",
      status: "owned",
      quantity: 1,
    });
    const itemB = await createItem(admin.actor, propertyB.id, {
      name: "Cabin kayak",
      condition: "good",
      status: "owned",
      quantity: 1,
    });

    await expect(
      createLoan(viewer.actor, itemA.id, { borrowerName: "Nope" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      createLoan(viewer.actor, itemB.id, { borrowerName: "Nope" }),
    ).rejects.toThrow(NotFoundError);
    await expect(
      createLoan(editor.actor, itemB.id, { borrowerName: "Nope" }),
    ).rejects.toThrow(NotFoundError);
    await expect(
      listLoans(outsider.actor, itemA.id),
    ).rejects.toThrow(NotFoundError);

    const loan = await createLoan(editor.actor, itemA.id, { borrowerName: "Sam" });
    await expect(returnLoan(viewer.actor, loan.id, {})).rejects.toThrow(ForbiddenError);
  });
});

describe("typed item links and containers", () => {
  it("rejects self, cross-property, and cyclic links", async () => {
    const itemA = await createItem(editor.actor, propertyA.id, {
      name: "Drill",
      condition: "good",
      status: "owned",
      quantity: 1,
    });
    const itemA2 = await createItem(editor.actor, propertyA.id, {
      name: "Drill bits",
      condition: "good",
      status: "owned",
      quantity: 1,
    });
    const parentA = await createItem(editor.actor, propertyA.id, {
      name: "Toolbox",
      condition: "good",
      status: "owned",
      quantity: 1,
    });
    const childA = await createItem(editor.actor, propertyA.id, {
      name: "Tool tray",
      condition: "good",
      status: "owned",
      quantity: 1,
      parentItemId: parentA.id,
    });
    const otherPropertyItem = await createItem(admin.actor, propertyB.id, {
      name: "Boat",
      condition: "good",
      status: "owned",
      quantity: 1,
    });

    await expect(
      linkItems(editor.actor, itemA.id, {
        relatedItemId: otherPropertyItem.id,
        relation: "related",
      }),
    ).rejects.toThrow(ValidationError);
    await expect(
      linkItems(editor.actor, itemA.id, { relatedItemId: itemA.id, relation: "related" }),
    ).rejects.toThrow(ValidationError);
    await expect(
      updateItemParent(editor.actor, parentA.id, { parentItemId: childA.id }),
    ).rejects.toThrow(/cycle/i);
    await expect(
      updateItemParent(editor.actor, itemA.id, { parentItemId: otherPropertyItem.id }),
    ).rejects.toThrow();

    const link = await linkItems(editor.actor, itemA.id, {
      relatedItemId: itemA2.id,
      relation: "spare_for",
      notes: "Fits the 18V drill",
    });
    await expect(
      linkItems(editor.actor, itemA.id, { relatedItemId: itemA2.id, relation: "spare_for" }),
    ).rejects.toThrow(ConflictError);

    const links = await listLinks(editor.actor, itemA2.id);
    expect(links).toEqual([
      expect.objectContaining({
        id: link.id,
        relation: "spare_for",
        direction: "incoming",
        otherItemId: itemA.id,
        otherItemName: "Drill",
      }),
    ]);

    await expect(unlinkItem(viewer.actor, link.id)).rejects.toThrow(ForbiddenError);
    await unlinkItem(editor.actor, link.id);
    expect(await listLinks(editor.actor, itemA2.id)).toHaveLength(0);

    // Setting a valid container works and links resolve both directions.
    await updateItemParent(editor.actor, itemA2.id, { parentItemId: parentA.id });
    expect((await getItem(editor.actor, itemA2.id)).parentItemId).toBe(parentA.id);
    await updateItemParent(editor.actor, itemA2.id, { parentItemId: null });
    expect((await getItem(editor.actor, itemA2.id)).parentItemId).toBeNull();
  });
});

describe("loan and link HTTP routes", () => {
  it("authenticates loan and link routes and validates input", async () => {
    const itemA = await createItem(editor.actor, propertyA.id, {
      name: "Generator",
      condition: "good",
      status: "owned",
      quantity: 1,
    });
    const itemA2 = await createItem(editor.actor, propertyA.id, {
      name: "Extension cord",
      condition: "good",
      status: "owned",
      quantity: 1,
    });

    const writeKey = await createTokenKey(editor.actor, {
      name: "loans-write",
      scopes: ["read", "write"],
      propertyId: propertyA.id,
    });

    const anonymous = await listItemLoansRoute(
      new Request(`http://localhost/api/v1/items/${itemA.id}/loans`),
      { params: Promise.resolve({ itemId: itemA.id }) },
    );
    expect(anonymous.status).toBe(401);

    const created = await createPropertyLoanRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/loans`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ itemId: itemA.id, borrowerName: "Sam" }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { loan: { id: string } };
    const loanId = createdBody.loan.id;

    const itemLoansList = await listItemLoansRoute(
      new Request(`http://localhost/api/v1/items/${itemA.id}/loans`, {
        headers: { authorization: `Bearer ${writeKey.token}` },
      }),
      { params: Promise.resolve({ itemId: itemA.id }) },
    );
    expect(itemLoansList.status).toBe(200);
    expect(((await itemLoansList.json()) as { loans: unknown[] }).loans).toHaveLength(1);

    const propertyLoansList = await listPropertyLoansRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/loans`, {
        headers: { authorization: `Bearer ${writeKey.token}` },
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(propertyLoansList.status).toBe(200);

    const returned = await returnLoanRoute(
      new Request(`http://localhost/api/v1/loans/${loanId}/return`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ loanId }) },
    );
    expect(returned.status).toBe(200);

    const badLink = await createItemLinkRoute(
      new Request(`http://localhost/api/v1/items/${itemA.id}/links`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ relatedItemId: itemA2.id, relation: "bogus" }),
      }),
      { params: Promise.resolve({ itemId: itemA.id }) },
    );
    expect(badLink.status).toBe(400);

    const linkResponse = await createItemLinkRoute(
      new Request(`http://localhost/api/v1/items/${itemA.id}/links`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ relatedItemId: itemA2.id, relation: "related" }),
      }),
      { params: Promise.resolve({ itemId: itemA.id }) },
    );
    expect(linkResponse.status).toBe(201);
    const linkBody = (await linkResponse.json()) as { link: { id: string } };

    const linksList = await listItemLinksRoute(
      new Request(`http://localhost/api/v1/items/${itemA.id}/links`, {
        headers: { authorization: `Bearer ${writeKey.token}` },
      }),
      { params: Promise.resolve({ itemId: itemA.id }) },
    );
    expect(linksList.status).toBe(200);
    expect(((await linksList.json()) as { links: unknown[] }).links).toHaveLength(1);

    const deleteResponse = await unlinkItemRoute(
      new Request(
        `http://localhost/api/v1/items/${itemA.id}/links?linkId=${linkBody.link.id}`,
        {
          method: "DELETE",
          headers: { authorization: `Bearer ${writeKey.token}` },
        },
      ),
      { params: Promise.resolve({ itemId: itemA.id }) },
    );
    expect(deleteResponse.status).toBe(200);

    const remaining = await db
      .select()
      .from(itemLinks)
      .where(eq(itemLinks.propertyId, propertyA.id));
    expect(remaining.some((link) => link.id === linkBody.link.id)).toBe(false);

    const returnedLoans = await db
      .select()
      .from(itemLoans)
      .where(eq(itemLoans.id, loanId));
    expect(returnedLoans[0]?.returnedOn).not.toBeNull();
  });
});
