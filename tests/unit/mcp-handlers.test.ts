import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/server/auth/types";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";
import { readResourcePayload, TOOL_HANDLERS } from "@/server/mcp/handlers";
import { validateToolInput, type ValidatedInput } from "@/server/mcp/validate";

const mocks = vi.hoisted(() => ({
  listAuditEvents: vi.fn(),
  listPropertyAuditEvents: vi.fn(),
  getDataset: vi.fn(),
  listDatasets: vi.fn(),
  listRows: vi.fn(),
  listAttachments: vi.fn(),
  listItems: vi.fn(),
  createItem: vi.fn(),
  updateItem: vi.fn(),
  archiveItem: vi.fn(),
  listPropertyLoans: vi.fn(),
  listPlans: vi.fn(),
  listRecentLogs: vi.fn(),
  getInsuranceReport: vi.fn(),
  getItemDetail: vi.fn(),
  getProjectDetail: vi.fn(),
  getPropertyTaxonomy: vi.fn(),
  getMetric: vi.fn(),
  getMetricSeries: vi.fn(),
  listMetrics: vi.fn(),
  listReadings: vi.fn(),
  getOverview: vi.fn(),
  getPortfolioOverview: vi.fn(),
  listProjects: vi.fn(),
  createProject: vi.fn(),
}));

vi.mock("@/server/services/audit", () => ({
  listAuditEvents: mocks.listAuditEvents,
  listPropertyAuditEvents: mocks.listPropertyAuditEvents,
}));

vi.mock("@/server/services/datasets", () => ({
  getDataset: mocks.getDataset,
  listDatasets: mocks.listDatasets,
  listRows: mocks.listRows,
}));

vi.mock("@/server/services/inventory/attachments", () => ({
  listAttachments: mocks.listAttachments,
}));

vi.mock("@/server/services/inventory/items", () => ({
  listItems: mocks.listItems,
  createItem: mocks.createItem,
  updateItem: mocks.updateItem,
  archiveItem: mocks.archiveItem,
}));

vi.mock("@/server/services/inventory/loans", () => ({
  listPropertyLoans: mocks.listPropertyLoans,
}));

vi.mock("@/server/services/inventory/maintenance", () => ({
  listPlans: mocks.listPlans,
  listRecentLogs: mocks.listRecentLogs,
}));

vi.mock("@/server/services/inventory/reports", () => ({
  getInsuranceReport: mocks.getInsuranceReport,
}));

vi.mock("@/server/services/mcp", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/services/mcp")>();
  return {
    ...actual,
    getItemDetail: mocks.getItemDetail,
    getProjectDetail: mocks.getProjectDetail,
    getPropertyTaxonomy: mocks.getPropertyTaxonomy,
  };
});

vi.mock("@/server/services/metrics", () => ({
  getMetric: mocks.getMetric,
  getMetricSeries: mocks.getMetricSeries,
  listMetrics: mocks.listMetrics,
  listReadings: mocks.listReadings,
}));

vi.mock("@/server/services/overview", () => ({
  getOverview: mocks.getOverview,
  getPortfolioOverview: mocks.getPortfolioOverview,
}));

vi.mock("@/server/services/projects", () => ({
  listProjects: mocks.listProjects,
  createProject: mocks.createProject,
}));

const PROPERTY_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_PROPERTY_ID = "22222222-2222-4222-8222-222222222222";
const ITEM_ID = "33333333-3333-4333-8333-333333333333";
const PROJECT_ID = "44444444-4444-4444-8444-444444444444";
const METRIC_ID = "55555555-5555-4555-8555-555555555555";
const DATASET_ID = "66666666-6666-4666-8666-666666666666";
const LOCATION_ID = "77777777-7777-4777-8777-777777777777";
const CATEGORY_ID = "88888888-8888-4888-8888-888888888888";
const ROW_ID = "99999999-9999-4999-8999-999999999999";
const OTHER_ITEM_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ACTOR_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const adminActor: Actor = { userId: "user-admin", isAdmin: true };
const memberActor: Actor = {
  userId: "user-member",
  isAdmin: false,
  token: { scopes: ["read"], propertyId: null },
};
const boundMemberActor: Actor = {
  userId: "user-bound",
  isAdmin: false,
  token: { scopes: ["read"], propertyId: PROPERTY_ID },
};
const boundAdminActor: Actor = {
  userId: "user-admin",
  isAdmin: true,
  token: { scopes: ["read"], propertyId: PROPERTY_ID },
};

const propertyFixture = { id: PROPERTY_ID, name: "Willow House", slug: "willow-house" };
const overviewFixture = {
  inventoryCount: 3,
  currency: "USD",
  totalValueCents: 45000,
  totalsByCurrency: {},
  activeProjects: 1,
  overdueTasks: 0,
  maintenanceDue: 0,
  warrantiesExpiring: 0,
  expiringItems: 0,
  lowStock: 0,
  openLoans: 0,
  alerts: [],
  recentAudit: [],
};
const emptyOverviewFixture = {
  ...overviewFixture,
  inventoryCount: 0,
  activeProjects: 0,
};
const portfolioFixture = {
  properties: [
    {
      ...propertyFixture,
      role: "owner",
      memberCount: 2,
      itemCount: 3,
      totalValueCents: 45000,
      addressLine1: null,
      addressLine2: null,
      city: null,
      region: null,
      postalCode: null,
      country: null,
      timezone: null,
      notes: null,
    },
  ],
  alerts: [],
  totalsByCurrency: {},
};
const itemSummaryFixture = {
  id: ITEM_ID,
  propertyId: PROPERTY_ID,
  name: "Cordless drill",
  status: "owned",
  condition: "good",
};
const itemDetailFixture = {
  item: itemSummaryFixture,
  links: [{ id: "link-1", relation: "accessory_of" }],
  loans: [{ id: "loan-1", itemId: ITEM_ID, returnedOn: null, isOverdue: true }],
  maintenancePlans: [{ id: "plan-1", name: "Replace filter", dueState: "overdue" }],
  recentMaintenanceLogs: [{ id: "log-1", notes: "Changed filter" }],
};
const emptyItemDetailFixture = {
  item: itemSummaryFixture,
  links: [],
  loans: [],
  maintenancePlans: [],
  recentMaintenanceLogs: [],
};
const planFixtures = [
  { id: "plan-1", name: "Replace filter", dueState: "overdue" },
  { id: "plan-2", name: "Check battery", dueState: "upcoming" },
];
const logFixture = {
  id: "log-1",
  planId: "plan-1",
  planName: "Replace filter",
  itemId: ITEM_ID,
  itemName: "Cordless drill",
  performedOn: "2026-01-01",
  costCents: 0,
  notes: null,
  performedBy: null,
  createdAt: new Date("2026-01-01T12:00:00.000Z"),
};
const loanOverdue = {
  id: "loan-1",
  itemId: ITEM_ID,
  itemName: "Cordless drill",
  returnedOn: null,
  isOverdue: true,
};
const loanOpen = {
  id: "loan-2",
  itemId: ITEM_ID,
  itemName: "Cordless drill",
  returnedOn: null,
  isOverdue: false,
};
const loanReturned = {
  id: "loan-3",
  itemId: ITEM_ID,
  itemName: "Cordless drill",
  returnedOn: new Date("2026-01-02"),
  isOverdue: false,
};
const loanOtherItem = {
  id: "loan-4",
  itemId: OTHER_ITEM_ID,
  itemName: "Circular saw",
  returnedOn: null,
  isOverdue: true,
};
const projectFixture = { id: PROJECT_ID, name: "Deck repair", status: "active" };
const projectDetailFixture = {
  project: projectFixture,
  tasks: [{ id: "task-1", title: "Replace boards" }],
  expenses: [{ id: "expense-1", amountCents: 12000 }],
};
const emptyProjectDetailFixture = { project: projectFixture, tasks: [], expenses: [] };
const metricFixture = { id: METRIC_ID, name: "Electricity", unit: "kWh" };
const seriesPointFixture = { bucketStart: "2026-01-01", value: 12 };
const readingFixture = {
  id: "reading-1",
  metricId: METRIC_ID,
  value: 4,
  recordedOn: "2026-01-01",
};
const datasetFixture = {
  id: DATASET_ID,
  propertyId: PROPERTY_ID,
  name: "Books",
  description: null,
  columns: [{ key: "title", label: "Title", type: "text" }],
  rowCount: 1,
  extraInternalField: "not exposed",
};
const rowFixture = {
  id: ROW_ID,
  datasetId: DATASET_ID,
  propertyId: PROPERTY_ID,
  data: { title: "Dune" },
  externalId: null,
};
const attachmentFixture = {
  id: OTHER_ITEM_ID,
  propertyId: PROPERTY_ID,
  entityType: "item",
  entityId: ITEM_ID,
  kind: "photo",
  filename: "drill.jpg",
  caption: null,
  mimeType: "image/jpeg",
  sizeBytes: 1234,
  isPrimary: true,
  sortOrder: 0,
  uploadedBy: "user-admin",
  createdAt: new Date("2026-01-01T12:00:00.000Z"),
  storageKey: "uploads/secret/drill-src.jpg",
  thumbnailStorageKey: "thumbs/secret/drill-thumb.jpg",
};
const attachmentPublicFixture = {
  id: OTHER_ITEM_ID,
  propertyId: PROPERTY_ID,
  entityType: "item",
  entityId: ITEM_ID,
  kind: "photo",
  filename: "drill.jpg",
  caption: null,
  mimeType: "image/jpeg",
  sizeBytes: 1234,
  isPrimary: true,
  sortOrder: 0,
  uploadedBy: "user-admin",
  createdAt: new Date("2026-01-01T12:00:00.000Z"),
};
const auditPageFixture = {
  events: [{ id: "event-1", action: "item.create", entityId: ITEM_ID }],
  total: 1,
  limit: 10,
  offset: 2,
};
const emptyAuditPageFixture = { events: [], total: 0, limit: 50, offset: 0 };
const insuranceReportFixture = {
  currency: "USD",
  groupBy: "location",
  totalsByCurrency: {},
  groups: [],
  missingPhotoCount: 0,
  missingReceiptCount: 0,
};
const emptyInsuranceReportFixture = {
  ...insuranceReportFixture,
  groupBy: "category",
};
const taxonomyFixture = {
  propertyId: PROPERTY_ID,
  locations: [],
  categories: [],
  fieldDefinitions: [],
};

function validated(toolName: string, args: unknown): ValidatedInput {
  const result = validateToolInput(toolName, args);
  if (!result.ok) {
    throw new Error(
      `Expected ${toolName} arguments to validate: ${JSON.stringify(result.issues)}`,
    );
  }
  return result.value;
}

async function invoke(
  toolName: string,
  actor: Actor,
  args: unknown,
): Promise<unknown> {
  return TOOL_HANDLERS[toolName]!(actor, validated(toolName, args));
}

interface ToolCase {
  name: string;
  actor?: Actor;
  happyArgs: Record<string, unknown>;
  arrangeHappy: () => void;
  expectHappy: (result: unknown) => void;
  emptyArgs: Record<string, unknown>;
  arrangeEmpty: () => void;
  expectEmpty: (result: unknown) => void;
  invalidArgs: unknown;
  invalidField: string;
}

const CASES: ToolCase[] = [
  {
    name: "get_overview",
    happyArgs: { property_id: PROPERTY_ID },
    arrangeHappy: () => {
      mocks.getOverview.mockResolvedValue(overviewFixture);
      mocks.getPortfolioOverview.mockResolvedValue(portfolioFixture);
    },
    expectHappy: (result) => {
      expect(result).toEqual(overviewFixture);
      expect(mocks.getOverview).toHaveBeenCalledWith(adminActor, PROPERTY_ID);
      expect(mocks.getPortfolioOverview).not.toHaveBeenCalled();
    },
    emptyArgs: { property_id: PROPERTY_ID },
    arrangeEmpty: () => {
      mocks.getOverview.mockResolvedValue(emptyOverviewFixture);
    },
    expectEmpty: (result) => {
      expect(result).toEqual(emptyOverviewFixture);
    },
    invalidArgs: { property_id: "not-a-uuid" },
    invalidField: "property_id",
  },
  {
    name: "search_items",
    happyArgs: {
      property_id: PROPERTY_ID,
      q: "drill",
      location_id: LOCATION_ID,
      category_id: CATEGORY_ID,
      status: "owned",
      condition: "good",
      tag: "tools",
      warranty_before: "2026-12-31",
      maintenance_due: true,
      has_attachments: false,
      min_value_cents: 100,
      max_value_cents: 5000,
      page: 2,
      limit: 10,
      sort: "name",
    },
    arrangeHappy: () => {
      mocks.listItems.mockResolvedValue({
        rows: [itemSummaryFixture],
        total: 1,
        page: 2,
        limit: 10,
      });
    },
    expectHappy: (result) => {
      expect(result).toEqual({
        items: [itemSummaryFixture],
        total: 1,
        page: 2,
        limit: 10,
      });
      expect(mocks.listItems).toHaveBeenCalledWith(adminActor, PROPERTY_ID, {
        q: "drill",
        locationId: LOCATION_ID,
        categoryId: CATEGORY_ID,
        status: "owned",
        condition: "good",
        tag: "tools",
        warrantyBefore: "2026-12-31",
        maintenanceDue: true,
        minValueCents: 100,
        maxValueCents: 5000,
        hasAttachments: false,
        page: 2,
        limit: 10,
        sort: "name",
      });
    },
    emptyArgs: { property_id: PROPERTY_ID },
    arrangeEmpty: () => {
      mocks.listItems.mockResolvedValue({ rows: [], total: 0, page: 1, limit: 50 });
    },
    expectEmpty: (result) => {
      expect(result).toEqual({ items: [], total: 0, page: 1, limit: 50 });
      expect(mocks.listItems).toHaveBeenCalledWith(adminActor, PROPERTY_ID, {
        q: undefined,
        locationId: undefined,
        categoryId: undefined,
        status: undefined,
        condition: undefined,
        tag: undefined,
        warrantyBefore: undefined,
        maintenanceDue: undefined,
        minValueCents: undefined,
        maxValueCents: undefined,
        hasAttachments: undefined,
        page: 1,
        limit: 50,
        sort: "-updatedAt",
      });
    },
    invalidArgs: {},
    invalidField: "property_id",
  },
  {
    name: "get_item",
    happyArgs: { item_id: ITEM_ID },
    arrangeHappy: () => {
      mocks.getItemDetail.mockResolvedValue(itemDetailFixture);
    },
    expectHappy: (result) => {
      expect(result).toEqual(itemDetailFixture);
      expect(mocks.getItemDetail).toHaveBeenCalledWith(adminActor, ITEM_ID);
    },
    emptyArgs: { item_id: ITEM_ID },
    arrangeEmpty: () => {
      mocks.getItemDetail.mockResolvedValue(emptyItemDetailFixture);
    },
    expectEmpty: (result) => {
      expect(result).toEqual(emptyItemDetailFixture);
    },
    invalidArgs: {},
    invalidField: "item_id",
  },
  {
    name: "list_maintenance",
    happyArgs: { property_id: PROPERTY_ID, filter: "overdue", item_id: ITEM_ID, limit: 1 },
    arrangeHappy: () => {
      mocks.listPlans.mockResolvedValue(planFixtures);
    },
    expectHappy: (result) => {
      expect(result).toEqual({ plans: [planFixtures[0]], total: 2, limit: 1 });
      expect(mocks.listPlans).toHaveBeenCalledWith(
        adminActor,
        PROPERTY_ID,
        "overdue",
        ITEM_ID,
      );
    },
    emptyArgs: { property_id: PROPERTY_ID },
    arrangeEmpty: () => {
      mocks.listPlans.mockResolvedValue([]);
    },
    expectEmpty: (result) => {
      expect(result).toEqual({ plans: [], total: 0, limit: 100 });
      expect(mocks.listPlans).toHaveBeenCalledWith(
        adminActor,
        PROPERTY_ID,
        "all",
        undefined,
      );
    },
    invalidArgs: { property_id: PROPERTY_ID, filter: "later" },
    invalidField: "filter",
  },
  {
    name: "list_loans",
    happyArgs: { property_id: PROPERTY_ID, status: "overdue", item_id: ITEM_ID },
    arrangeHappy: () => {
      mocks.listPropertyLoans.mockResolvedValue([
        loanOverdue,
        loanOpen,
        loanReturned,
        loanOtherItem,
      ]);
    },
    expectHappy: (result) => {
      expect(result).toEqual({ loans: [loanOverdue] });
      expect(mocks.listPropertyLoans).toHaveBeenCalledWith(adminActor, PROPERTY_ID);
    },
    emptyArgs: { property_id: PROPERTY_ID },
    arrangeEmpty: () => {
      mocks.listPropertyLoans.mockResolvedValue([]);
    },
    expectEmpty: (result) => {
      expect(result).toEqual({ loans: [] });
    },
    invalidArgs: { property_id: PROPERTY_ID, status: "lost" },
    invalidField: "status",
  },
  {
    name: "list_projects",
    happyArgs: {
      property_id: PROPERTY_ID,
      status: "active",
      priority: "high",
      search: "deck",
      include_archived: true,
    },
    arrangeHappy: () => {
      mocks.listProjects.mockResolvedValue([projectFixture]);
    },
    expectHappy: (result) => {
      expect(result).toEqual({ projects: [projectFixture] });
      expect(mocks.listProjects).toHaveBeenCalledWith(adminActor, PROPERTY_ID, {
        status: "active",
        priority: "high",
        search: "deck",
        includeArchived: true,
      });
    },
    emptyArgs: { property_id: PROPERTY_ID },
    arrangeEmpty: () => {
      mocks.listProjects.mockResolvedValue([]);
    },
    expectEmpty: (result) => {
      expect(result).toEqual({ projects: [] });
      expect(mocks.listProjects).toHaveBeenCalledWith(adminActor, PROPERTY_ID, {
        status: undefined,
        priority: undefined,
        search: undefined,
        includeArchived: false,
      });
    },
    invalidArgs: { property_id: PROPERTY_ID, priority: "extreme" },
    invalidField: "priority",
  },
  {
    name: "get_project",
    happyArgs: { project_id: PROJECT_ID },
    arrangeHappy: () => {
      mocks.getProjectDetail.mockResolvedValue(projectDetailFixture);
    },
    expectHappy: (result) => {
      expect(result).toEqual(projectDetailFixture);
      expect(mocks.getProjectDetail).toHaveBeenCalledWith(adminActor, PROJECT_ID);
    },
    emptyArgs: { project_id: PROJECT_ID },
    arrangeEmpty: () => {
      mocks.getProjectDetail.mockResolvedValue(emptyProjectDetailFixture);
    },
    expectEmpty: (result) => {
      expect(result).toEqual(emptyProjectDetailFixture);
    },
    invalidArgs: {},
    invalidField: "project_id",
  },
  {
    name: "list_metrics",
    happyArgs: { property_id: PROPERTY_ID },
    arrangeHappy: () => {
      mocks.listMetrics.mockResolvedValue([metricFixture]);
    },
    expectHappy: (result) => {
      expect(result).toEqual({ metrics: [metricFixture] });
      expect(mocks.listMetrics).toHaveBeenCalledWith(adminActor, PROPERTY_ID);
    },
    emptyArgs: { property_id: PROPERTY_ID },
    arrangeEmpty: () => {
      mocks.listMetrics.mockResolvedValue([]);
    },
    expectEmpty: (result) => {
      expect(result).toEqual({ metrics: [] });
    },
    invalidArgs: {},
    invalidField: "property_id",
  },
  {
    name: "get_metric_data",
    happyArgs: {
      metric_id: METRIC_ID,
      view: "series",
      from: "2026-01-01",
      to: "2026-01-31",
      bucket: "week",
    },
    arrangeHappy: () => {
      mocks.getMetric.mockResolvedValue(metricFixture);
      mocks.getMetricSeries.mockResolvedValue([seriesPointFixture]);
    },
    expectHappy: (result) => {
      expect(result).toEqual({
        metric: metricFixture,
        view: "series",
        series: [seriesPointFixture],
      });
      expect(mocks.getMetric).toHaveBeenCalledWith(adminActor, METRIC_ID);
      expect(mocks.getMetricSeries).toHaveBeenCalledWith(adminActor, METRIC_ID, {
        from: "2026-01-01",
        to: "2026-01-31",
        bucket: "week",
      });
    },
    emptyArgs: {
      metric_id: METRIC_ID,
      view: "series",
      from: "2026-01-01",
      to: "2026-01-31",
    },
    arrangeEmpty: () => {
      mocks.getMetric.mockResolvedValue(metricFixture);
      mocks.getMetricSeries.mockResolvedValue([]);
    },
    expectEmpty: (result) => {
      expect(result).toEqual({ metric: metricFixture, view: "series", series: [] });
      expect(mocks.getMetricSeries).toHaveBeenCalledWith(adminActor, METRIC_ID, {
        from: "2026-01-01",
        to: "2026-01-31",
        bucket: "day",
      });
    },
    invalidArgs: {},
    invalidField: "metric_id",
  },
  {
    name: "list_datasets",
    happyArgs: { property_id: PROPERTY_ID },
    arrangeHappy: () => {
      mocks.listDatasets.mockResolvedValue([datasetFixture]);
    },
    expectHappy: (result) => {
      expect(result).toEqual({ datasets: [datasetFixture] });
      expect(mocks.listDatasets).toHaveBeenCalledWith(adminActor, PROPERTY_ID);
    },
    emptyArgs: { property_id: PROPERTY_ID },
    arrangeEmpty: () => {
      mocks.listDatasets.mockResolvedValue([]);
    },
    expectEmpty: (result) => {
      expect(result).toEqual({ datasets: [] });
    },
    invalidArgs: {},
    invalidField: "property_id",
  },
  {
    name: "query_dataset",
    happyArgs: {
      dataset_id: DATASET_ID,
      search: "Dune",
      limit: 10,
      offset: 5,
    },
    arrangeHappy: () => {
      mocks.getDataset.mockResolvedValue(datasetFixture);
      mocks.listRows.mockResolvedValue({
        rows: [rowFixture],
        total: 1,
        limit: 10,
        offset: 5,
      });
    },
    expectHappy: (result) => {
      expect(result).toEqual({
        dataset: {
          id: DATASET_ID,
          name: "Books",
          description: null,
          columns: datasetFixture.columns,
          rowCount: 1,
        },
        rows: [rowFixture],
        total: 1,
        limit: 10,
        offset: 5,
      });
      expect(mocks.getDataset).toHaveBeenCalledWith(adminActor, DATASET_ID);
      expect(mocks.listRows).toHaveBeenCalledWith(adminActor, DATASET_ID, {
        search: "Dune",
        limit: 10,
        offset: 5,
      });
    },
    emptyArgs: { dataset_id: DATASET_ID },
    arrangeEmpty: () => {
      mocks.getDataset.mockResolvedValue(datasetFixture);
      mocks.listRows.mockResolvedValue({ rows: [], total: 0, limit: 50, offset: 0 });
    },
    expectEmpty: (result) => {
      expect(result).toEqual({
        dataset: {
          id: DATASET_ID,
          name: "Books",
          description: null,
          columns: datasetFixture.columns,
          rowCount: 1,
        },
        rows: [],
        total: 0,
        limit: 50,
        offset: 0,
      });
      expect(mocks.listRows).toHaveBeenCalledWith(adminActor, DATASET_ID, {
        search: undefined,
        limit: 50,
        offset: 0,
      });
    },
    invalidArgs: {},
    invalidField: "dataset_id",
  },
  {
    name: "list_attachments",
    happyArgs: {
      property_id: PROPERTY_ID,
      entity_type: "item",
      entity_id: ITEM_ID,
    },
    arrangeHappy: () => {
      mocks.listAttachments.mockResolvedValue([attachmentFixture]);
    },
    expectHappy: (result) => {
      expect(result).toEqual({ attachments: [attachmentPublicFixture] });
      expect(mocks.listAttachments).toHaveBeenCalledWith(adminActor, {
        propertyId: PROPERTY_ID,
        entityType: "item",
        entityId: ITEM_ID,
      });
    },
    emptyArgs: {
      property_id: PROPERTY_ID,
      entity_type: "project",
      entity_id: PROJECT_ID,
    },
    arrangeEmpty: () => {
      mocks.listAttachments.mockResolvedValue([]);
    },
    expectEmpty: (result) => {
      expect(result).toEqual({ attachments: [] });
    },
    invalidArgs: { property_id: PROPERTY_ID, entity_type: "item" },
    invalidField: "entity_id",
  },
  {
    name: "list_audit_events",
    actor: adminActor,
    happyArgs: {
      property_id: PROPERTY_ID,
      actor_id: ACTOR_ID,
      entity_type: "item",
      action: "create",
      from: "2026-01-01T00:00:00.000Z",
      to: "2026-02-01T00:00:00.000Z",
      limit: 10,
      offset: 2,
    },
    arrangeHappy: () => {
      mocks.listAuditEvents.mockResolvedValue(auditPageFixture);
    },
    expectHappy: (result) => {
      expect(result).toEqual(auditPageFixture);
      expect(mocks.listAuditEvents).toHaveBeenCalledWith(adminActor, {
        actorId: ACTOR_ID,
        entityType: "item",
        action: "create",
        from: "2026-01-01T00:00:00.000Z",
        to: "2026-02-01T00:00:00.000Z",
        limit: 10,
        offset: 2,
        propertyId: PROPERTY_ID,
      });
    },
    emptyArgs: {},
    arrangeEmpty: () => {
      mocks.listAuditEvents.mockResolvedValue(emptyAuditPageFixture);
    },
    expectEmpty: (result) => {
      expect(result).toEqual(emptyAuditPageFixture);
      expect(mocks.listAuditEvents).toHaveBeenCalledWith(adminActor, {
        actorId: undefined,
        entityType: undefined,
        action: undefined,
        from: undefined,
        to: undefined,
        limit: 50,
        offset: 0,
      });
    },
    invalidArgs: { limit: 0 },
    invalidField: "limit",
  },
  {
    name: "get_insurance_report",
    happyArgs: {
      property_id: PROPERTY_ID,
      location_id: LOCATION_ID,
      category_id: CATEGORY_ID,
      status: "owned",
      missing_documents: true,
      group_by: "location",
    },
    arrangeHappy: () => {
      mocks.getInsuranceReport.mockResolvedValue(insuranceReportFixture);
    },
    expectHappy: (result) => {
      expect(result).toEqual(insuranceReportFixture);
      expect(mocks.getInsuranceReport).toHaveBeenCalledWith(adminActor, PROPERTY_ID, {
        locationId: LOCATION_ID,
        categoryId: CATEGORY_ID,
        status: "owned",
        missingDocuments: true,
        groupBy: "location",
      });
    },
    emptyArgs: { property_id: PROPERTY_ID },
    arrangeEmpty: () => {
      mocks.getInsuranceReport.mockResolvedValue(emptyInsuranceReportFixture);
    },
    expectEmpty: (result) => {
      expect(result).toEqual(emptyInsuranceReportFixture);
      expect(mocks.getInsuranceReport).toHaveBeenCalledWith(adminActor, PROPERTY_ID, {
        locationId: undefined,
        categoryId: undefined,
        status: undefined,
        missingDocuments: undefined,
        groupBy: "category",
      });
    },
    invalidArgs: { property_id: PROPERTY_ID, group_by: "owner" },
    invalidField: "group_by",
  },
];

beforeEach(() => {
  vi.resetAllMocks();
});

for (const testCase of CASES) {
  describe(testCase.name, () => {
    it("returns data for valid input", async () => {
      testCase.arrangeHappy();
      const result = await invoke(
        testCase.name,
        testCase.actor ?? adminActor,
        testCase.happyArgs,
      );
      testCase.expectHappy(result);
    });

    it("returns an empty result when no data exists", async () => {
      testCase.arrangeEmpty();
      const result = await invoke(
        testCase.name,
        testCase.actor ?? adminActor,
        testCase.emptyArgs,
      );
      testCase.expectEmpty(result);
    });

    it("rejects invalid or missing input", () => {
      const result = validateToolInput(testCase.name, testCase.invalidArgs);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.issues[testCase.invalidField]).toBeTruthy();
      }
    });
  });
}

describe("MCP handler edge cases", () => {
  it("get_overview uses the portfolio overview when property_id is omitted", async () => {
    mocks.getPortfolioOverview.mockResolvedValue(portfolioFixture);
    const result = await invoke("get_overview", adminActor, {});
    expect(result).toEqual(portfolioFixture);
    expect(result).toMatchObject({
      properties: [{ role: "owner", memberCount: 2, itemCount: 3 }],
    });
    expect(mocks.getPortfolioOverview).toHaveBeenCalledWith(adminActor);
    expect(mocks.getOverview).not.toHaveBeenCalled();
  });

  it("list_maintenance view=logs lists recent logs without querying plans", async () => {
    mocks.listRecentLogs.mockResolvedValue([logFixture]);
    const result = await invoke("list_maintenance", adminActor, {
      property_id: PROPERTY_ID,
      view: "logs",
      item_id: ITEM_ID,
    });
    expect(result).toEqual({ logs: [logFixture] });
    expect(mocks.listRecentLogs).toHaveBeenCalledWith(adminActor, PROPERTY_ID, {
      itemId: ITEM_ID,
      limit: 50,
    });
    expect(mocks.listPlans).not.toHaveBeenCalled();
  });

  it("list_maintenance view=logs honours an explicit limit", async () => {
    mocks.listRecentLogs.mockResolvedValue([]);
    await invoke("list_maintenance", adminActor, {
      property_id: PROPERTY_ID,
      view: "logs",
      limit: 5,
    });
    expect(mocks.listRecentLogs).toHaveBeenCalledWith(adminActor, PROPERTY_ID, {
      itemId: undefined,
      limit: 5,
    });
  });

  it("get_metric_data slices readings and reports truncation", async () => {
    mocks.getMetric.mockResolvedValue(metricFixture);
    mocks.listReadings.mockResolvedValue([readingFixture, { ...readingFixture, id: "r2" }]);
    const result = await invoke("get_metric_data", adminActor, {
      metric_id: METRIC_ID,
      view: "readings",
      limit: 1,
    });
    expect(result).toEqual({
      metric: metricFixture,
      view: "readings",
      readings: [readingFixture],
      total: 2,
      limit: 1,
      truncated: true,
    });
    expect(mocks.listReadings).toHaveBeenCalledWith(adminActor, METRIC_ID, {
      from: undefined,
      to: undefined,
    });
    expect(mocks.getMetricSeries).not.toHaveBeenCalled();
  });

  it("get_metric_data returns empty readings without truncation", async () => {
    mocks.getMetric.mockResolvedValue(metricFixture);
    mocks.listReadings.mockResolvedValue([]);
    const result = await invoke("get_metric_data", adminActor, {
      metric_id: METRIC_ID,
      view: "readings",
    });
    expect(result).toEqual({
      metric: metricFixture,
      view: "readings",
      readings: [],
      total: 0,
      limit: 200,
      truncated: false,
    });
  });

  it("get_metric_data requires from and to for the series view", async () => {
    mocks.getMetric.mockResolvedValue(metricFixture);
    await expect(
      invoke("get_metric_data", adminActor, { metric_id: METRIC_ID }),
    ).rejects.toMatchObject({
      name: "ValidationError",
      issues: {
        from: ["Required when view is series."],
        to: ["Required when view is series."],
      },
    });
    expect(mocks.getMetricSeries).not.toHaveBeenCalled();
  });

  it("list_loans filters by status and item without leaking other loans", async () => {
    mocks.listPropertyLoans.mockResolvedValue([
      loanOverdue,
      loanOpen,
      loanReturned,
      loanOtherItem,
    ]);

    await expect(
      invoke("list_loans", adminActor, { property_id: PROPERTY_ID, status: "open" }),
    ).resolves.toEqual({ loans: [loanOverdue, loanOpen, loanOtherItem] });
    await expect(
      invoke("list_loans", adminActor, { property_id: PROPERTY_ID, status: "returned" }),
    ).resolves.toEqual({ loans: [loanReturned] });
    await expect(
      invoke("list_loans", adminActor, {
        property_id: PROPERTY_ID,
        item_id: ITEM_ID,
      }),
    ).resolves.toEqual({ loans: [loanOverdue, loanOpen, loanReturned] });
  });

  it("get_item propagates a service NotFoundError", async () => {
    mocks.getItemDetail.mockRejectedValue(new NotFoundError("We couldn't find that item."));
    await expect(
      invoke("get_item", adminActor, { item_id: ITEM_ID }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("list_audit_events requires property_id for non-admin callers", async () => {
    await expect(invoke("list_audit_events", memberActor, {})).rejects.toMatchObject({
      name: "ValidationError",
      issues: { property_id: ["Provide a property_id."] },
    });
    expect(mocks.listAuditEvents).not.toHaveBeenCalled();
    expect(mocks.listPropertyAuditEvents).not.toHaveBeenCalled();
  });

  it("list_audit_events routes non-admin callers to property-scoped events", async () => {
    mocks.listPropertyAuditEvents.mockResolvedValue(auditPageFixture);
    const result = await invoke("list_audit_events", memberActor, {
      property_id: PROPERTY_ID,
      limit: 10,
    });
    expect(result).toEqual(auditPageFixture);
    expect(mocks.listPropertyAuditEvents).toHaveBeenCalledWith(
      memberActor,
      PROPERTY_ID,
      {
        actorId: undefined,
        entityType: undefined,
        action: undefined,
        from: undefined,
        to: undefined,
        limit: 10,
        offset: 0,
      },
    );
    expect(mocks.listAuditEvents).not.toHaveBeenCalled();
  });

  it("list_audit_events forces a property-bound token to its property", async () => {
    mocks.listAuditEvents.mockResolvedValue(auditPageFixture);
    await invoke("list_audit_events", boundAdminActor, {});
    expect(mocks.listAuditEvents).toHaveBeenCalledWith(boundAdminActor, {
      actorId: undefined,
      entityType: undefined,
      action: undefined,
      from: undefined,
      to: undefined,
      limit: 50,
      offset: 0,
      propertyId: PROPERTY_ID,
    });
  });

  it("list_audit_events rejects a conflicting property for a bound token", async () => {
    await expect(
      invoke("list_audit_events", boundMemberActor, {
        property_id: OTHER_PROPERTY_ID,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(mocks.listPropertyAuditEvents).not.toHaveBeenCalled();
  });

  it("list_audit_events rejects invalid date-time filters", () => {
    const result = validateToolInput("list_audit_events", { from: "not-a-date" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.from).toBeTruthy();
  });
});

describe("MCP write tool handlers", () => {
  it("create_item maps snake_case fields to the inventory service", async () => {
    mocks.createItem.mockResolvedValue({ id: ITEM_ID, name: "Drill", propertyId: PROPERTY_ID });
    const result = await invoke("create_item", adminActor, {
      property_id: PROPERTY_ID,
      name: "Drill",
      condition: "good",
      category_id: CATEGORY_ID,
      location_id: LOCATION_ID,
      current_value_cents: 2500,
      purchase_date: "2026-01-15",
      tags: ["tools"],
      custom_fields: { battery: "18V" },
    });
    expect(result).toEqual({
      item: { id: ITEM_ID, name: "Drill", propertyId: PROPERTY_ID },
    });
    expect(mocks.createItem).toHaveBeenCalledWith(adminActor, PROPERTY_ID, {
      name: "Drill",
      description: undefined,
      categoryId: CATEGORY_ID,
      locationId: LOCATION_ID,
      parentItemId: undefined,
      status: undefined,
      condition: "good",
      quantity: undefined,
      unit: undefined,
      notes: undefined,
      serialNumber: undefined,
      sku: undefined,
      barcode: undefined,
      assetTag: undefined,
      model: undefined,
      manufacturer: undefined,
      brand: undefined,
      purchaseDate: "2026-01-15",
      purchaseCostCents: undefined,
      currentValueCents: 2500,
      warrantyExpiresOn: undefined,
      expiresOn: undefined,
      tags: ["tools"],
      customFields: { battery: "18V" },
      externalId: undefined,
    });
  });

  it("create_item requires a valid property and name", () => {
    const invalid = validateToolInput("create_item", { property_id: "bad", name: "" });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.issues.property_id).toBeTruthy();
      expect(invalid.issues.name).toBeTruthy();
    }
  });

  it("update_item maps fields and rejects an update with no changes", async () => {
    mocks.updateItem.mockResolvedValue({
      id: ITEM_ID,
      name: "Drill",
      notes: "Updated",
      propertyId: PROPERTY_ID,
    });
    const result = await invoke("update_item", adminActor, {
      item_id: ITEM_ID,
      notes: "Updated",
    });
    expect(result).toMatchObject({ item: { id: ITEM_ID, notes: "Updated" } });
    expect(mocks.updateItem).toHaveBeenCalledWith(adminActor, ITEM_ID, {
      name: undefined,
      description: undefined,
      categoryId: undefined,
      locationId: undefined,
      parentItemId: undefined,
      status: undefined,
      condition: undefined,
      quantity: undefined,
      unit: undefined,
      notes: "Updated",
      serialNumber: undefined,
      sku: undefined,
      barcode: undefined,
      assetTag: undefined,
      model: undefined,
      manufacturer: undefined,
      brand: undefined,
      purchaseDate: undefined,
      purchaseCostCents: undefined,
      currentValueCents: undefined,
      warrantyExpiresOn: undefined,
      expiresOn: undefined,
      tags: undefined,
      customFields: undefined,
      externalId: undefined,
    });

    await expect(invoke("update_item", adminActor, { item_id: ITEM_ID })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it("archive_item archives the item and returns ok", async () => {
    mocks.archiveItem.mockResolvedValue(undefined);
    await expect(invoke("archive_item", adminActor, { item_id: ITEM_ID })).resolves.toEqual({
      ok: true,
    });
    expect(mocks.archiveItem).toHaveBeenCalledWith(adminActor, ITEM_ID);
  });

  it("create_project maps snake_case fields to the projects service", async () => {
    mocks.createProject.mockResolvedValue({
      id: PROJECT_ID,
      name: "Deck repair",
      status: "planned",
      propertyId: PROPERTY_ID,
    });
    const result = await invoke("create_project", adminActor, {
      property_id: PROPERTY_ID,
      name: "Deck repair",
      budget_cents: 50000,
      start_date: "2026-02-01",
      tags: ["outdoor"],
    });
    expect(result).toMatchObject({ project: { id: PROJECT_ID, name: "Deck repair" } });
    expect(mocks.createProject).toHaveBeenCalledWith(adminActor, PROPERTY_ID, {
      name: "Deck repair",
      description: undefined,
      status: undefined,
      priority: undefined,
      budgetCents: 50000,
      startDate: "2026-02-01",
      targetDate: undefined,
      tags: ["outdoor"],
      externalId: undefined,
    });
  });

  it("rejects invalid write payloads before the handler runs", () => {
    const badStatus = validateToolInput("create_project", {
      property_id: PROPERTY_ID,
      name: "Deck",
      status: "unknown",
    });
    expect(badStatus.ok).toBe(false);
    if (!badStatus.ok) expect(badStatus.issues.status).toBeTruthy();

    const badMoney = validateToolInput("create_project", {
      property_id: PROPERTY_ID,
      name: "Deck",
      budget_cents: -1,
    });
    expect(badMoney.ok).toBe(false);
    if (!badMoney.ok) expect(badMoney.issues.budget_cents).toBeTruthy();
  });
});

describe("MCP resources", () => {
  it("returns property taxonomy for a valid UUID resource URI", async () => {
    mocks.getPropertyTaxonomy.mockResolvedValue(taxonomyFixture);
    await expect(
      readResourcePayload(memberActor, `hearth://properties/${PROPERTY_ID}/taxonomy`),
    ).resolves.toEqual({
      mimeType: "application/json",
      payload: taxonomyFixture,
    });
    expect(mocks.getPropertyTaxonomy).toHaveBeenCalledWith(memberActor, PROPERTY_ID);
  });

  it("rejects taxonomy URIs with a non-UUID property id", async () => {
    await expect(
      readResourcePayload(memberActor, "hearth://properties/not-a-uuid/taxonomy"),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(mocks.getPropertyTaxonomy).not.toHaveBeenCalled();
  });

  it("returns not found for unknown resource URIs", async () => {
    await expect(
      readResourcePayload(adminActor, "hearth://unknown/thing"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
