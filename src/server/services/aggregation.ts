import type { Actor } from "@/server/auth/types";
import { hasAnyReadScope } from "@/server/auth/scopes";
import { ForbiddenError, ValidationError } from "@/server/http/errors";
import { listAccessibleProperties, type Property } from "./properties";
import {
  listProjectsForProperties,
  type ProjectView,
} from "./projects";
import { listMetricsForProperties, type MetricView } from "./metrics";

/** Default cap for projects and metrics returned by a global aggregation call. */
export const GLOBAL_DEFAULT_LIMIT = 200;
/** Hard cap so a single global request cannot return an unbounded result set. */
export const GLOBAL_MAX_LIMIT = 500;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface GlobalAggregationQuery {
  /** Optional property filter. Only properties the actor can access are returned. */
  propertyId?: string | null;
  /** Maximum number of projects and metrics to return (1..GLOBAL_MAX_LIMIT). */
  limit?: number | string | null;
}

export interface GlobalAggregationMeta {
  /** Echoes the requested property filter, or null when unfiltered. */
  propertyId: string | null;
  /** Applied per-collection cap for projects and metrics. */
  limit: number;
  /** Number of accessible properties returned. */
  propertyCount: number;
  /** Total projects accessible under the filter, before applying limit. */
  projectTotal: number;
  /** True when more projects exist than were returned. */
  projectsTruncated: boolean;
  /** Total metrics accessible under the filter, before applying limit. */
  metricTotal: number;
  /** True when more metrics exist than were returned. */
  metricsTruncated: boolean;
}

/**
 * Response shape for GET /api/v1/global.
 *
 * `properties` are full property rows. `projects` and `metrics` each carry
 * `propertyId` so the client can group and filter by property. Results only
 * ever include properties the authenticated actor can access.
 */
export interface GlobalAggregation {
  properties: Property[];
  projects: ProjectView[];
  metrics: MetricView[];
  meta: GlobalAggregationMeta;
}

function parsePropertyId(value: GlobalAggregationQuery["propertyId"]): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (!UUID_PATTERN.test(trimmed)) {
    throw new ValidationError("That property id isn't valid.", {
      propertyId: ["Use the UUID of a property you have access to."],
    });
  }
  return trimmed;
}

function parseLimit(value: GlobalAggregationQuery["limit"]): number {
  if (value === undefined || value === null || value === "") return GLOBAL_DEFAULT_LIMIT;
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > GLOBAL_MAX_LIMIT) {
    throw new ValidationError("Choose a valid limit.", {
      limit: [`Use a whole number between 1 and ${GLOBAL_MAX_LIMIT}.`],
    });
  }
  return numeric;
}

function assertTokenCanRead(actor: Actor): void {
  if (!actor.token) return;
  if (!hasAnyReadScope(actor.token.scopes)) {
    throw new ForbiddenError("This API key can't read the global view.");
  }
}

/**
 * Cross-property aggregation for the unified view.
 *
 * Security model: every property is first resolved through
 * listAccessibleProperties (memberships, or all active properties for app
 * admins), then optionally narrowed by a token's property scope and the
 * requested property_id. Projects and metrics are queried only for those
 * already-authorized property IDs, so an unauthorized property_id naturally
 * yields empty collections rather than another user's data.
 */
export async function listGlobalAggregation(
  actor: Actor,
  query: GlobalAggregationQuery = {},
): Promise<GlobalAggregation> {
  assertTokenCanRead(actor);
  const propertyId = parsePropertyId(query.propertyId);
  const limit = parseLimit(query.limit);

  let accessible = await listAccessibleProperties(actor);
  if (actor.token && actor.token.propertyId !== null) {
    accessible = accessible.filter((property) => property.id === actor.token?.propertyId);
  }

  const scoped = propertyId
    ? accessible.filter((property) => property.id === propertyId)
    : accessible;

  if (scoped.length === 0) {
    return {
      properties: [],
      projects: [],
      metrics: [],
      meta: {
        propertyId,
        limit,
        propertyCount: 0,
        projectTotal: 0,
        projectsTruncated: false,
        metricTotal: 0,
        metricsTruncated: false,
      },
    };
  }

  const propertyIds = scoped.map((property) => property.id);
  const [projectResult, metricResult] = await Promise.all([
    listProjectsForProperties(propertyIds, {}, limit),
    listMetricsForProperties(propertyIds, limit),
  ]);

  return {
    properties: scoped,
    projects: projectResult.projects,
    metrics: metricResult.metrics,
    meta: {
      propertyId,
      limit,
      propertyCount: scoped.length,
      projectTotal: projectResult.total,
      projectsTruncated: projectResult.total > projectResult.projects.length,
      metricTotal: metricResult.total,
      metricsTruncated: metricResult.total > metricResult.metrics.length,
    },
  };
}
