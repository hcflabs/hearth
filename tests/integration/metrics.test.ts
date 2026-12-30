import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditEvents } from "@/server/db/schema/audit";
import { user } from "@/server/db/schema/auth";
import { metricReadings, metrics } from "@/server/db/schema/metrics";
import { properties, propertyMembers } from "@/server/db/schema/properties";
import type { Actor } from "@/server/auth/types";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/http/errors";
import { addMember, createProperty, type Property } from "@/server/services/properties";
import { createTokenKey } from "@/server/services/tokens";
import {
  addReading,
  archiveMetric,
  createMetric,
  getMetric,
  getMetricSeries,
  listMetrics,
  listReadings,
  updateMetric,
} from "@/server/services/metrics";
import {
  GET as listMetricsRoute,
  POST as createMetricRoute,
} from "@/app/api/v1/properties/[propertyId]/metrics/route";
import {
  DELETE as archiveMetricRoute,
  GET as getMetricRoute,
  PATCH as updateMetricRoute,
} from "@/app/api/v1/metrics/[metricId]/route";
import {
  GET as readingsRoute,
  POST as addReadingRoute,
} from "@/app/api/v1/metrics/[metricId]/readings/route";

interface TestUser {
  id: string;
  actor: Actor;
  email: string;
}

const createdUserIds: string[] = [];
const createdPropertyIds: string[] = [];

async function makeUser(label: string, isAdmin = false): Promise<TestUser> {
  const id = `t16-${label}-${randomUUID()}`;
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
    name: `Metrics A ${randomUUID().slice(0, 6)}`,
    kind: "primary_residence",
  });
  propertyB = await createProperty(admin.actor, {
    name: `Metrics B ${randomUUID().slice(0, 6)}`,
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

describe("currency rounding and targets", () => {
  it("rounds currency readings and applies target", async () => {
    const m = await createMetric(editor.actor, propertyA.id, {
      name: "Electric bill",
      kind: "currency",
      unit: "USD",
      aggregation: "sum",
      targetValue: 180,
    });
    const r = await addReading(editor.actor, m.id, {
      value: 123.456,
      recordedOn: new Date("2026-03-01"),
    });
    expect(r.value).toBe(123.46);

    const series = await getMetricSeries(editor.actor, m.id, {
      from: new Date("2026-03-01"),
      to: new Date("2026-03-31"),
      bucket: "month",
    });
    expect(series[0]?.value).toBe(123.46);

    const detail = await getMetric(editor.actor, m.id);
    expect(detail.targetValue).toBe(180);
    expect(detail.latestValue).toBe(123.46);
    expect(detail.latestRecordedOn).toBe("2026-03-01");
    expect(detail.targetDelta).toBe(-56.54);

    const cards = await listMetrics(editor.actor, propertyA.id);
    const card = cards.find((metric) => metric.id === m.id);
    expect(card?.latestValue).toBe(123.46);
    expect(card?.targetDelta).toBe(-56.54);
  });

  it("rounds currency aggregates after summing", async () => {
    const m = await createMetric(editor.actor, propertyA.id, {
      name: "Water bill",
      kind: "currency",
      unit: "USD",
      aggregation: "sum",
    });
    await addReading(editor.actor, m.id, {
      value: 10.1,
      recordedOn: new Date("2026-03-02"),
    });
    await addReading(editor.actor, m.id, {
      value: 20.2,
      recordedOn: new Date("2026-03-03"),
    });
    const series = await getMetricSeries(editor.actor, m.id, {
      from: new Date("2026-03-01"),
      to: new Date("2026-03-31"),
      bucket: "month",
    });
    expect(series[0]?.value).toBe(30.3);
  });
});

describe("series aggregation and bucketing", () => {
  it("applies every supported aggregation mode", async () => {
    const expected: Record<string, number> = {
      sum: 6,
      avg: 2,
      max: 3,
      min: 1,
      last: 3,
    };
    for (const [aggregation, value] of Object.entries(expected)) {
      const m = await createMetric(editor.actor, propertyA.id, {
        name: `Aggregation ${aggregation}`,
        kind: "measurement",
        unit: "kWh",
        aggregation,
      });
      await addReading(editor.actor, m.id, {
        value: 1,
        recordedOn: new Date("2026-04-02"),
      });
      await addReading(editor.actor, m.id, {
        value: 2,
        recordedOn: new Date("2026-04-01"),
      });
      await addReading(editor.actor, m.id, {
        value: 3,
        recordedOn: new Date("2026-04-03"),
      });
      const series = await getMetricSeries(editor.actor, m.id, {
        from: new Date("2026-04-01"),
        to: new Date("2026-04-30"),
        bucket: "month",
      });
      expect(series).toHaveLength(1);
      expect(series[0]?.value).toBe(value);
    }
  });

  it("uses the reading with the latest recorded date for last", async () => {
    const m = await createMetric(editor.actor, propertyA.id, {
      name: "Thermostat",
      kind: "measurement",
      unit: "C",
      aggregation: "last",
    });
    await addReading(editor.actor, m.id, {
      value: 21,
      recordedOn: new Date("2026-05-01"),
    });
    await addReading(editor.actor, m.id, {
      value: 25,
      recordedOn: new Date("2026-05-20"),
    });
    await addReading(editor.actor, m.id, {
      value: 23,
      recordedOn: new Date("2026-05-10"),
    });
    const series = await getMetricSeries(editor.actor, m.id, {
      from: new Date("2026-05-01"),
      to: new Date("2026-05-31"),
      bucket: "month",
    });
    expect(series[0]?.value).toBe(25);
  });

  it("buckets by day, week, and month with empty buckets as null", async () => {
    const m = await createMetric(editor.actor, propertyA.id, {
      name: "Solar output",
      kind: "measurement",
      unit: "kWh",
      aggregation: "sum",
    });
    await addReading(editor.actor, m.id, {
      value: 2,
      recordedOn: new Date("2026-03-01"),
    });
    await addReading(editor.actor, m.id, {
      value: 4,
      recordedOn: new Date("2026-03-03"),
    });
    await addReading(editor.actor, m.id, {
      value: 7,
      recordedOn: new Date("2026-04-10"),
    });

    const days = await getMetricSeries(editor.actor, m.id, {
      from: new Date("2026-03-01"),
      to: new Date("2026-03-03"),
      bucket: "day",
    });
    expect(days).toEqual([
      { bucketStart: "2026-03-01", value: 2 },
      { bucketStart: "2026-03-02", value: null },
      { bucketStart: "2026-03-03", value: 4 },
    ]);

    const weeks = await getMetricSeries(editor.actor, m.id, {
      from: new Date("2026-03-01"),
      to: new Date("2026-03-08"),
      bucket: "week",
    });
    expect(weeks).toEqual([
      { bucketStart: "2026-02-23", value: 2 },
      { bucketStart: "2026-03-02", value: 4 },
    ]);

    const months = await getMetricSeries(editor.actor, m.id, {
      from: new Date("2026-03-15"),
      to: new Date("2026-05-02"),
      bucket: "month",
    });
    expect(months).toEqual([
      { bucketStart: "2026-03-01", value: null },
      { bucketStart: "2026-04-01", value: 7 },
      { bucketStart: "2026-05-01", value: null },
    ]);
  });
});

describe("metric authorization and isolation", () => {
  it("enforces roles, property scoping, and token scopes", async () => {
    await expect(
      createMetric(viewer.actor, propertyA.id, {
        name: "Viewer metric",
        kind: "count",
        unit: "items",
        aggregation: "sum",
      }),
    ).rejects.toThrow(ForbiddenError);

    const metric = await createMetric(editor.actor, propertyA.id, {
      name: "Rainfall",
      kind: "measurement",
      unit: "mm",
      aggregation: "sum",
    });
    await addReading(editor.actor, metric.id, {
      value: 5,
      recordedOn: new Date("2026-06-01"),
    });

    await expect(getMetric(outsider.actor, metric.id)).rejects.toThrow(ForbiddenError);
    await expect(getMetricSeries(outsider.actor, metric.id, {
      from: new Date("2026-06-01"),
      to: new Date("2026-06-30"),
      bucket: "month",
    })).rejects.toThrow(ForbiddenError);
    await expect(
      updateMetric(viewer.actor, metric.id, { name: "Nope" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(archiveMetric(viewer.actor, metric.id)).rejects.toThrow(ForbiddenError);
    await expect(
      addReading(viewer.actor, metric.id, {
        value: 9,
        recordedOn: new Date("2026-06-02"),
      }),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      getMetricSeries(viewer.actor, metric.id, {
        from: new Date("2026-06-01"),
        to: new Date("2026-06-30"),
        bucket: "month",
      }),
    ).resolves.toEqual([{ bucketStart: "2026-06-01", value: 5 }]);

    await addMember(admin.actor, propertyB.id, editor.id, "editor");
    const otherMetric = await createMetric(editor.actor, propertyB.id, {
      name: "Other home metric",
      kind: "measurement",
      unit: "mm",
      aggregation: "sum",
    });
    await expect(
      getMetricSeries(viewer.actor, otherMetric.id, {
        from: new Date("2026-06-01"),
        to: new Date("2026-06-30"),
        bucket: "month",
      }),
    ).rejects.toThrow(ForbiddenError);

    const propertyATokenActor: Actor = {
      userId: editor.id,
      isAdmin: false,
      token: { scopes: ["read"], propertyId: propertyA.id },
    };
    await expect(getMetric(propertyATokenActor, otherMetric.id)).rejects.toThrow(
      ForbiddenError,
    );
    await expect(getMetric(propertyATokenActor, metric.id)).resolves.toMatchObject({
      id: metric.id,
    });
  });

  it("validates enums, dates, and ranges", async () => {
    await expect(
      createMetric(editor.actor, propertyA.id, {
        name: "Bad kind",
        kind: "bogus",
        unit: "x",
        aggregation: "sum",
      }),
    ).rejects.toThrow(ValidationError);
    await expect(
      createMetric(editor.actor, propertyA.id, {
        name: "Bad aggregation",
        kind: "measurement",
        unit: "x",
        aggregation: "median",
      }),
    ).rejects.toThrow(ValidationError);

    const metric = await createMetric(editor.actor, propertyA.id, {
      name: "Gas use",
      kind: "measurement",
      unit: "m3",
      aggregation: "sum",
    });
    await expect(
      addReading(editor.actor, metric.id, {
        value: Number.NaN,
        recordedOn: new Date("2026-07-01"),
      }),
    ).rejects.toThrow(ValidationError);
    await expect(
      addReading(editor.actor, metric.id, {
        value: 5,
        recordedOn: "2026-02-30",
      }),
    ).rejects.toThrow(ValidationError);
    await expect(
      getMetricSeries(editor.actor, metric.id, {
        from: new Date("2026-07-31"),
        to: new Date("2026-07-01"),
        bucket: "month",
      }),
    ).rejects.toThrow(ValidationError);
  });
});

describe("metric audits and archive lifecycle", () => {
  it("audits mutations and hides archived metrics", async () => {
    const metric = await createMetric(editor.actor, propertyA.id, {
      name: "Audit metric",
      kind: "count",
      unit: "items",
      aggregation: "max",
    });
    const updated = await updateMetric(editor.actor, metric.id, {
      name: "Audit metric renamed",
      targetValue: 10,
      isActive: false,
    });
    expect(updated.name).toBe("Audit metric renamed");
    expect(updated.targetValue).toBe(10);
    expect(updated.isActive).toBe(false);

    await addReading(editor.actor, metric.id, {
      value: 4,
      recordedOn: new Date("2026-08-01"),
    });
    const readings = await listReadings(editor.actor, metric.id, {
      from: "2026-08-01",
      to: "2026-08-31",
    });
    expect(readings).toHaveLength(1);
    expect(readings[0]?.value).toBe(4);

    const audits = await db
      .select({ action: auditEvents.action, entityType: auditEvents.entityType })
      .from(auditEvents)
      .where(eq(auditEvents.entityId, metric.id));
    const actions = audits.map((audit) => `${audit.entityType}:${audit.action}`);
    expect(actions).toContain("metric:metric.create");
    expect(actions).toContain("metric:metric.update");
    expect(actions).toContain("metric:metric_reading.create");

    const archived = await archiveMetric(editor.actor, metric.id);
    expect(archived.archivedAt).not.toBeNull();
    await expect(getMetric(editor.actor, metric.id)).rejects.toThrow(NotFoundError);

    const cards = await listMetrics(editor.actor, propertyA.id);
    expect(cards.some((card) => card.id === metric.id)).toBe(false);

    const stored = await db
      .select({ id: metricReadings.id })
      .from(metricReadings)
      .where(eq(metricReadings.metricId, metric.id));
    expect(stored).toHaveLength(1);
    const row = await db
      .select({ archivedAt: metrics.archivedAt })
      .from(metrics)
      .where(eq(metrics.id, metric.id));
    expect(row[0]?.archivedAt).not.toBeNull();
  });
});

describe("metric HTTP routes", () => {
  it("authenticates routes and handles metric lifecycle", async () => {
    const writeKey = await createTokenKey(editor.actor, {
      name: "metrics-write",
      scopes: ["read", "write"],
      propertyId: propertyA.id,
    });
    const readKey = await createTokenKey(viewer.actor, {
      name: "metrics-read",
      scopes: ["read"],
      propertyId: propertyA.id,
    });

    const anonymous = await listMetricsRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/metrics`),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(anonymous.status).toBe(401);

    const createResponse = await createMetricRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/metrics`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "Route electric bill",
          kind: "currency",
          unit: "USD",
          aggregation: "sum",
          targetValue: 100,
        }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(createResponse.status).toBe(201);
    const createBody = (await createResponse.json()) as { metric: { id: string } };
    const metricId = createBody.metric.id;

    const forbiddenCreate = await createMetricRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/metrics`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${readKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "No write",
          kind: "count",
          unit: "items",
          aggregation: "sum",
        }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(forbiddenCreate.status).toBe(403);

    const badEnum = await createMetricRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/metrics`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "Bad",
          kind: "nope",
          unit: "items",
          aggregation: "sum",
        }),
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(badEnum.status).toBe(400);

    const listResponse = await listMetricsRoute(
      new Request(`http://localhost/api/v1/properties/${propertyA.id}/metrics`, {
        headers: { authorization: `Bearer ${readKey.token}` },
      }),
      { params: Promise.resolve({ propertyId: propertyA.id }) },
    );
    expect(listResponse.status).toBe(200);
    const listBody = (await listResponse.json()) as { metrics: { id: string }[] };
    expect(listBody.metrics.some((metric) => metric.id === metricId)).toBe(true);

    const readingResponse = await addReadingRoute(
      new Request(`http://localhost/api/v1/metrics/${metricId}/readings`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ value: 42.424, recordedOn: "2026-03-01" }),
      }),
      { params: Promise.resolve({ metricId }) },
    );
    expect(readingResponse.status).toBe(201);
    const readingBody = (await readingResponse.json()) as {
      reading: { id: string; value: number };
    };
    expect(readingBody.reading.value).toBe(42.42);

    const readingsResponse = await readingsRoute(
      new Request(
        `http://localhost/api/v1/metrics/${metricId}/readings?from=2026-03-01&to=2026-03-31`,
        { headers: { authorization: `Bearer ${readKey.token}` } },
      ),
      { params: Promise.resolve({ metricId }) },
    );
    expect(readingsResponse.status).toBe(200);
    const readingsBody = (await readingsResponse.json()) as {
      readings: { id: string }[];
    };
    expect(readingsBody.readings.some((r) => r.id === readingBody.reading.id)).toBe(true);

    const seriesResponse = await readingsRoute(
      new Request(
        `http://localhost/api/v1/metrics/${metricId}/readings?from=2026-03-01&to=2026-03-31&bucket=month`,
        { headers: { authorization: `Bearer ${readKey.token}` } },
      ),
      { params: Promise.resolve({ metricId }) },
    );
    expect(seriesResponse.status).toBe(200);
    const seriesBody = (await seriesResponse.json()) as {
      series: { bucketStart: string; value: number | null }[];
    };
    expect(seriesBody.series).toEqual([{ bucketStart: "2026-03-01", value: 42.42 }]);

    const missingRange = await readingsRoute(
      new Request(`http://localhost/api/v1/metrics/${metricId}/readings?bucket=month`, {
        headers: { authorization: `Bearer ${readKey.token}` },
      }),
      { params: Promise.resolve({ metricId }) },
    );
    expect(missingRange.status).toBe(400);

    const detailResponse = await getMetricRoute(
      new Request(`http://localhost/api/v1/metrics/${metricId}`, {
        headers: { authorization: `Bearer ${readKey.token}` },
      }),
      { params: Promise.resolve({ metricId }) },
    );
    expect(detailResponse.status).toBe(200);
    const detailBody = (await detailResponse.json()) as {
      metric: { latestValue: number; targetDelta: number };
    };
    expect(detailBody.metric.latestValue).toBe(42.42);
    expect(detailBody.metric.targetDelta).toBe(-57.58);

    const patchResponse = await updateMetricRoute(
      new Request(`http://localhost/api/v1/metrics/${metricId}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${writeKey.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ targetValue: 50 }),
      }),
      { params: Promise.resolve({ metricId }) },
    );
    expect(patchResponse.status).toBe(200);
    const patchBody = (await patchResponse.json()) as { metric: { targetValue: number } };
    expect(patchBody.metric.targetValue).toBe(50);

    const deleteResponse = await archiveMetricRoute(
      new Request(`http://localhost/api/v1/metrics/${metricId}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${writeKey.token}` },
      }),
      { params: Promise.resolve({ metricId }) },
    );
    expect(deleteResponse.status).toBe(200);

    const afterDelete = await getMetricRoute(
      new Request(`http://localhost/api/v1/metrics/${metricId}`, {
        headers: { authorization: `Bearer ${readKey.token}` },
      }),
      { params: Promise.resolve({ metricId }) },
    );
    expect(afterDelete.status).toBe(404);
  });
});
