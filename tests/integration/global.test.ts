import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { apiTokens, properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { ValidationError } from "@/server/http/errors";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { archiveProject, createProject } from "@/server/services/projects";
import { addReading, archiveMetric, createMetric } from "@/server/services/metrics";
import { createTokenKey } from "@/server/services/tokens";
import { listGlobalAggregation } from "@/server/services/aggregation";
import { GET as globalRoute } from "@/app/api/v1/global/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `global-${label}-${randomUUID()}`;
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
    await db.delete(apiTokens).where(inArray(apiTokens.userId, createdUserIds));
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
let viewer: TestUser;
let outsider: TestUser;
let propertyA: Property;
let propertyB: Property;
let propertyC: Property;
let projectA1Id: string;
let projectA2Id: string;
let projectB1Id: string;
let projectC1Id: string;
let metricA1Id: string;
let metricB1Id: string;
let metricC1Id: string;

beforeAll(async () => {
  await cleanup();
  admin = await makeUser("admin", true);
  owner = await makeUser("owner");
  viewer = await makeUser("viewer");
  outsider = await makeUser("outsider");

  propertyA = await createProperty(admin.actor, {
    name: `Global A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Global B ${randomUUID().slice(0, 6)}`,
    kind: "rental",
  });
  propertyC = await createProperty(admin.actor, {
    name: `Global C ${randomUUID().slice(0, 6)}`,
    kind: "secondary",
  });
  createdPropertyIds.push(propertyA.id, propertyB.id, propertyC.id);

  await addMember(admin.actor, propertyA.id, owner.id, "owner");
  await addMember(admin.actor, propertyB.id, owner.id, "owner");
  await addMember(admin.actor, propertyA.id, viewer.id, "viewer");
  await addMember(admin.actor, propertyC.id, outsider.id, "owner");

  const a1 = await createProject(admin.actor, propertyA.id, { name: "Project A1" });
  const a2 = await createProject(admin.actor, propertyA.id, { name: "Project A2" });
  const b1 = await createProject(admin.actor, propertyB.id, { name: "Project B1" });
  const c1 = await createProject(admin.actor, propertyC.id, { name: "Project C1" });
  projectA1Id = a1.id;
  projectA2Id = a2.id;
  projectB1Id = b1.id;
  projectC1Id = c1.id;

  const archivedA = await createProject(admin.actor, propertyA.id, {
    name: "Archived project A",
  });
  await archiveProject(admin.actor, archivedA.id);

  const ma1 = await createMetric(admin.actor, propertyA.id, {
    name: "Metric A1",
    kind: "count",
    unit: "units",
    aggregation: "last",
    targetValue: 10,
  });
  const mb1 = await createMetric(admin.actor, propertyB.id, {
    name: "Metric B1",
    kind: "currency",
    unit: "USD",
    aggregation: "last",
  });
  const mc1 = await createMetric(admin.actor, propertyC.id, {
    name: "Metric C1",
    kind: "count",
    unit: "units",
    aggregation: "last",
  });
  metricA1Id = ma1.id;
  metricB1Id = mb1.id;
  metricC1Id = mc1.id;

  await addReading(admin.actor, ma1.id, { value: 7, recordedOn: "2026-12-01" });

  const archivedMetric = await createMetric(admin.actor, propertyA.id, {
    name: "Archived metric A",
    kind: "count",
    unit: "units",
    aggregation: "last",
  });
  await archiveMetric(admin.actor, archivedMetric.id);
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("global aggregation service", () => {
  it("returns all accessible properties, projects, and metrics when unfiltered", async () => {
    const result = await listGlobalAggregation(owner.actor);

    expect(result.properties.map((property) => property.id).sort()).toEqual(
      [propertyA.id, propertyB.id].sort(),
    );
    expect(result.projects.map((project) => project.id).sort()).toEqual(
      [projectA1Id, projectA2Id, projectB1Id].sort(),
    );
    expect(result.metrics.map((metric) => metric.id).sort()).toEqual(
      [metricA1Id, metricB1Id].sort(),
    );
    const allowedPropertyIds = [propertyA.id, propertyB.id];
    expect(
      result.projects.every((project) => allowedPropertyIds.includes(project.propertyId)),
    ).toBe(true);
    expect(
      result.metrics.every((metric) => allowedPropertyIds.includes(metric.propertyId)),
    ).toBe(true);
    expect(result.meta).toMatchObject({
      propertyId: null,
      projectTotal: 3,
      metricTotal: 2,
      projectsTruncated: false,
      metricsTruncated: false,
    });
  });

  it("filters every collection to one property when property_id is supplied", async () => {
    const result = await listGlobalAggregation(owner.actor, { propertyId: propertyB.id });

    expect(result.properties.map((property) => property.id)).toEqual([propertyB.id]);
    expect(result.projects.map((project) => project.id)).toEqual([projectB1Id]);
    expect(result.metrics.map((metric) => metric.id)).toEqual([metricB1Id]);
    expect(result.projects[0]?.propertyId).toBe(propertyB.id);
    expect(result.metrics[0]?.propertyId).toBe(propertyB.id);
    expect(result.meta).toMatchObject({
      propertyId: propertyB.id,
      projectTotal: 1,
      metricTotal: 1,
    });
  });

  it("never returns another user's property data for an unauthorized property_id", async () => {
    const result = await listGlobalAggregation(owner.actor, { propertyId: propertyC.id });

    expect(result.properties).toEqual([]);
    expect(result.projects).toEqual([]);
    expect(result.metrics).toEqual([]);
    expect(result.meta).toMatchObject({
      propertyId: propertyC.id,
      projectTotal: 0,
      metricTotal: 0,
    });
  });

  it("scopes unfiltered results to the actor's memberships", async () => {
    const viewerResult = await listGlobalAggregation(viewer.actor);
    expect(viewerResult.properties.map((property) => property.id)).toEqual([propertyA.id]);
    expect(viewerResult.projects.map((project) => project.id).sort()).toEqual(
      [projectA1Id, projectA2Id].sort(),
    );
    expect(viewerResult.metrics.map((metric) => metric.id)).toEqual([metricA1Id]);

    const outsiderResult = await listGlobalAggregation(outsider.actor);
    expect(outsiderResult.properties.map((property) => property.id)).toEqual([propertyC.id]);
    expect(outsiderResult.projects.map((project) => project.id)).toEqual([projectC1Id]);
    expect(outsiderResult.metrics.map((metric) => metric.id)).toEqual([metricC1Id]);
  });

  it("caps projects and metrics with a limit and reports totals", async () => {
    const result = await listGlobalAggregation(owner.actor, { limit: 1 });

    expect(result.properties).toHaveLength(2);
    expect(result.projects).toHaveLength(1);
    expect(result.metrics).toHaveLength(1);
    expect(result.meta).toMatchObject({
      limit: 1,
      projectTotal: 3,
      projectsTruncated: true,
      metricTotal: 2,
      metricsTruncated: true,
    });
  });

  it("rejects invalid property ids and limits", async () => {
    await expect(
      listGlobalAggregation(owner.actor, { propertyId: "not-a-uuid" }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(listGlobalAggregation(owner.actor, { limit: 0 })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(listGlobalAggregation(owner.actor, { limit: 100_000 })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});

describe("GET /api/v1/global", () => {
  it("returns 401 without authentication", async () => {
    const res = await globalRoute(new Request("http://localhost/api/v1/global"));
    expect(res.status).toBe(401);
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });

  it("returns the full accessible set for a read token", async () => {
    const key = await createTokenKey(owner.actor, { name: "Global read", scopes: ["read"] });
    const res = await globalRoute(
      new Request("http://localhost/api/v1/global", {
        headers: { authorization: `Bearer ${key.token}` },
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      properties: Array<{ id: string }>;
      projects: Array<{ id: string; propertyId: string }>;
      metrics: Array<{ id: string; propertyId: string }>;
      meta: { projectTotal: number; metricTotal: number };
    };
    expect(body.properties.map((property) => property.id).sort()).toEqual(
      [propertyA.id, propertyB.id].sort(),
    );
    expect(body.projects).toHaveLength(3);
    expect(body.metrics).toHaveLength(2);
    expect(body.meta).toMatchObject({ projectTotal: 3, metricTotal: 2 });
  });

  it("honors property_id filtering and token property scope", async () => {
    const scopedKey = await createTokenKey(owner.actor, {
      name: "Global scoped read",
      scopes: ["read"],
      propertyId: propertyA.id,
    });
    const scopedRes = await globalRoute(
      new Request("http://localhost/api/v1/global", {
        headers: { authorization: `Bearer ${scopedKey.token}` },
      }),
    );
    expect(scopedRes.status).toBe(200);
    const scopedBody = (await scopedRes.json()) as {
      properties: Array<{ id: string }>;
      projects: Array<{ propertyId: string }>;
      metrics: Array<{ propertyId: string }>;
    };
    expect(scopedBody.properties.map((property) => property.id)).toEqual([propertyA.id]);
    expect(scopedBody.projects.every((project) => project.propertyId === propertyA.id)).toBe(true);
    expect(scopedBody.metrics.every((metric) => metric.propertyId === propertyA.id)).toBe(true);

    const filteredRes = await globalRoute(
      new Request(`http://localhost/api/v1/global?property_id=${propertyB.id}`, {
        headers: { authorization: `Bearer ${scopedKey.token}` },
      }),
    );
    expect(filteredRes.status).toBe(200);
    const filteredBody = (await filteredRes.json()) as {
      properties: unknown[];
      projects: unknown[];
      metrics: unknown[];
    };
    expect(filteredBody.properties).toEqual([]);
    expect(filteredBody.projects).toEqual([]);
    expect(filteredBody.metrics).toEqual([]);
  });

  it("hides another user's property when it is passed as property_id", async () => {
    const outsiderKey = await createTokenKey(outsider.actor, {
      name: "Global outsider read",
      scopes: ["read"],
    });
    const res = await globalRoute(
      new Request(`http://localhost/api/v1/global?property_id=${propertyA.id}`, {
        headers: { authorization: `Bearer ${outsiderKey.token}` },
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      properties: unknown[];
      projects: unknown[];
      metrics: unknown[];
      meta: { propertyId: string; projectTotal: number; metricTotal: number };
    };
    expect(body.properties).toEqual([]);
    expect(body.projects).toEqual([]);
    expect(body.metrics).toEqual([]);
    expect(body.meta).toMatchObject({
      propertyId: propertyA.id,
      projectTotal: 0,
      metricTotal: 0,
    });
  });

  it("restores the full accessible set after a filtered request", async () => {
    const key = await createTokenKey(owner.actor, {
      name: "Global filter restore read",
      scopes: ["read"],
    });
    const filteredRes = await globalRoute(
      new Request(`http://localhost/api/v1/global?property_id=${propertyA.id}`, {
        headers: { authorization: `Bearer ${key.token}` },
      }),
    );
    expect(filteredRes.status).toBe(200);
    const filteredBody = (await filteredRes.json()) as { properties: Array<{ id: string }> };
    expect(filteredBody.properties.map((property) => property.id)).toEqual([propertyA.id]);

    const allRes = await globalRoute(
      new Request("http://localhost/api/v1/global", {
        headers: { authorization: `Bearer ${key.token}` },
      }),
    );
    expect(allRes.status).toBe(200);
    const allBody = (await allRes.json()) as {
      properties: Array<{ id: string }>;
      projects: Array<{ id: string }>;
      metrics: Array<{ id: string }>;
    };
    expect(allBody.properties.map((property) => property.id).sort()).toEqual(
      [propertyA.id, propertyB.id].sort(),
    );
    expect(allBody.projects.map((project) => project.id).sort()).toEqual(
      [projectA1Id, projectA2Id, projectB1Id].sort(),
    );
    expect(allBody.metrics.map((metric) => metric.id).sort()).toEqual(
      [metricA1Id, metricB1Id].sort(),
    );
  });

  it("returns 400 for invalid query parameters", async () => {
    const key = await createTokenKey(owner.actor, { name: "Global query read", scopes: ["read"] });
    const res = await globalRoute(
      new Request("http://localhost/api/v1/global?limit=nope", {
        headers: { authorization: `Bearer ${key.token}` },
      }),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("validation_error");
  });
});
