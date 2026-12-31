import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { type PgliteDatabase } from "drizzle-orm/pglite";
import type { PGlite } from "@electric-sql/pglite";
import * as schema from "@/server/db/schema";
import { attachments } from "@/server/db/schema/attachments";
import { auditEvents } from "@/server/db/schema/audit";
import { session, user } from "@/server/db/schema/auth";
import { datasets, datasetRows, type DatasetColumn } from "@/server/db/schema/datasets";
import {
  itemCategories,
  itemFieldDefinitions,
  itemLinks,
  itemLoans,
  items,
  locations,
  maintenanceLogs,
  maintenancePlans,
} from "@/server/db/schema/inventory";
import { metricReadings, metrics } from "@/server/db/schema/metrics";
import {
  invitations,
  apiTokens,
  properties,
  propertyMembers,
} from "@/server/db/schema/properties";
import { projectExpenses, projects, tasks } from "@/server/db/schema/projects";
import { roomChanges, roomProjects, rooms } from "@/server/db/schema/rooms";
import {
  DEMO_ADMIN,
  DEMO_DATASET_IDS,
  DEMO_ITEM_IDS,
  DEMO_MEMBER,
  DEMO_METRIC_IDS,
  DEMO_PROJECT_IDS,
  DEMO_PROPERTIES,
  DEMO_ROOM_IDS,
  DEMO_SESSION_ID,
} from "@/demo/constants";

const DRILL_ID = DEMO_ITEM_IDS["willow-creek"]![0]!;
const SKILLET_ID = DEMO_ITEM_IDS["willow-creek"]![1]!;
const SHOVELS_ID = DEMO_ITEM_IDS["willow-creek"]![2]!;
const TENT_ID = DEMO_ITEM_IDS["willow-creek"]![3]!;
const MIXER_ID = DEMO_ITEM_IDS["willow-creek"]![4]!;
const DETECTOR_ID = DEMO_ITEM_IDS["willow-creek"]![5]!;
const CABIN_STOVE_ID = DEMO_ITEM_IDS["blue-pine"]![0]!;
const CABIN_AXE_ID = DEMO_ITEM_IDS["blue-pine"]![1]!;

const P1 = DEMO_PROPERTIES[0].id;
const P2 = DEMO_PROPERTIES[1].id;

const GUEST_ROOM_ID = DEMO_ROOM_IDS["willow-creek"]![0]!;
const KITCHEN_ROOM_ID = DEMO_ROOM_IDS["willow-creek"]![1]!;
const CABIN_ROOM_ID = DEMO_ROOM_IDS["blue-pine"]![0]!;

function dateOnly(offsetDays: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function ago(ms: number): Date {
  return new Date(Date.now() - ms);
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export async function applyDemoMigrations(client: PGlite): Promise<void> {
  const dir = path.join(process.cwd(), "drizzle");
  const files = readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  for (const file of files) {
    const sqlText = readFileSync(path.join(dir, file), "utf8");
    for (const statement of sqlText.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (trimmed) await client.exec(trimmed);
    }
  }
}

export async function seedDemoData(db: PgliteDatabase<typeof schema>): Promise<void> {
  // --- People ----------------------------------------------------------------
  await db.insert(user).values([
    {
      id: DEMO_ADMIN.id,
      name: DEMO_ADMIN.name,
      email: DEMO_ADMIN.email,
      emailVerified: true,
      role: "admin",
      createdAt: ago(120 * DAY),
    },
    {
      id: DEMO_MEMBER.id,
      name: DEMO_MEMBER.name,
      email: DEMO_MEMBER.email,
      emailVerified: true,
      role: "user",
      createdAt: ago(60 * DAY),
    },
  ]);

  await db.insert(session).values([
    {
      id: DEMO_SESSION_ID,
      expiresAt: ago(-30 * DAY),
      token: "demo-session-token-maya",
      createdAt: ago(2 * DAY),
      updatedAt: ago(1 * HOUR),
      ipAddress: "203.0.113.10",
      userAgent: "Hearth demo browser",
      userId: DEMO_ADMIN.id,
    },
    {
      id: "demo-session-maya-old",
      expiresAt: ago(2 * DAY),
      token: "demo-session-token-maya-old",
      createdAt: ago(20 * DAY),
      updatedAt: ago(10 * DAY),
      ipAddress: "203.0.113.10",
      userAgent: "Hearth demo tablet",
      userId: DEMO_ADMIN.id,
    },
  ]);

  // --- Properties ------------------------------------------------------------
  await db.insert(properties).values([
    {
      id: P1,
      slug: DEMO_PROPERTIES[0].slug,
      name: DEMO_PROPERTIES[0].name,
      kind: "primary_residence",
      addressLine1: "418 Alder Lane",
      city: "Bend",
      region: "OR",
      postalCode: "97701",
      country: "US",
      timezone: "America/Los_Angeles",
      currency: "USD",
      notes: "Demo household data — nothing here is real.",
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(120 * DAY),
    },
    {
      id: P2,
      slug: DEMO_PROPERTIES[1].slug,
      name: DEMO_PROPERTIES[1].name,
      kind: "secondary",
      addressLine1: "27 Pine Hollow Road",
      city: "Sisters",
      region: "OR",
      postalCode: "97759",
      country: "US",
      timezone: "America/Los_Angeles",
      currency: "USD",
      notes: "Weekend cabin.",
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(90 * DAY),
    },
  ]);

  await db.insert(propertyMembers).values([
    { id: "20000000-0000-4000-8000-000000000001", propertyId: P1, userId: DEMO_ADMIN.id, role: "owner", createdBy: DEMO_ADMIN.id },
    { id: "20000000-0000-4000-8000-000000000002", propertyId: P2, userId: DEMO_ADMIN.id, role: "owner", createdBy: DEMO_ADMIN.id },
    { id: "20000000-0000-4000-8000-000000000003", propertyId: P1, userId: DEMO_MEMBER.id, role: "editor", createdBy: DEMO_ADMIN.id },
  ]);

  // --- Inventory taxonomy ----------------------------------------------------
  await db.insert(itemCategories).values([
    { id: "40000000-0000-4000-8000-000000000001", propertyId: P1, name: "tools", description: "Workshop and repairs", color: "#B45F3B", sortOrder: 0 },
    { id: "40000000-0000-4000-8000-000000000002", propertyId: P1, name: "kitchen", description: "Cooking and dining", color: "#C2785C", sortOrder: 1 },
    { id: "40000000-0000-4000-8000-000000000003", propertyId: P1, name: "outdoor", description: "Garden and camping", color: "#6F8A63", sortOrder: 2 },
    { id: "40000000-0000-4000-8000-000000000004", propertyId: P1, name: "safety", description: "Alarms and safety gear", color: "#8C6A4F", sortOrder: 3 },
    { id: "40000000-0000-4000-8000-000000000005", propertyId: P2, name: "heating", description: "Stove and firewood", color: "#B45F3B", sortOrder: 0 },
    { id: "40000000-0000-4000-8000-000000000006", propertyId: P2, name: "tools", description: "Cabin tools", color: "#6F8A63", sortOrder: 1 },
  ]);

  await db.insert(locations).values([
    { id: "21000000-0000-4000-8000-000000000001", propertyId: P1, name: "Garage", kind: "building", sortOrder: 0 },
    { id: "21000000-0000-4000-8000-000000000002", propertyId: P1, parentId: "21000000-0000-4000-8000-000000000001", name: "Tool shelf", kind: "storage", sortOrder: 1 },
    { id: "21000000-0000-4000-8000-000000000003", propertyId: P1, name: "Kitchen", kind: "room", sortOrder: 2 },
    { id: "21000000-0000-4000-8000-000000000004", propertyId: P1, name: "Loft", kind: "storage", sortOrder: 3 },
    { id: "21000000-0000-4000-8000-000000000005", propertyId: P2, name: "Main room", kind: "room", sortOrder: 0 },
    { id: "21000000-0000-4000-8000-000000000006", propertyId: P2, name: "Wood shed", kind: "storage", sortOrder: 1 },
  ]);

  // --- Room design catalog ---------------------------------------------------
  await db.insert(rooms).values([
    {
      id: GUEST_ROOM_ID,
      propertyId: P1,
      name: "Guest room",
      roomType: "bedroom",
      notes: "A calm spare room for visitors. We are dreaming about a built-in window seat.",
      paintColor: "Sage Smoke",
      paintColorHex: "#A7B39A",
      paintBrand: "Benjamin Moore",
      paintFinish: "Eggshell",
      paintCode: "OC-14",
      sortOrder: 0,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(40 * DAY),
    },
    {
      id: KITCHEN_ROOM_ID,
      propertyId: P1,
      name: "Kitchen",
      roomType: "kitchen",
      notes: "Sunny gathering place. Eventually want more storage and softer lighting.",
      paintColor: "Warm Cream",
      paintColorHex: "#EFE2CE",
      paintBrand: "Sherwin-Williams",
      paintFinish: "Satin",
      paintCode: "SW 6386",
      sortOrder: 1,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(35 * DAY),
    },
    {
      id: CABIN_ROOM_ID,
      propertyId: P2,
      name: "Main room",
      roomType: "living_room",
      notes: "Keep the cabin feeling warm and layered.",
      paintColor: "Cabin Pine",
      paintColorHex: "#8C6A4F",
      paintBrand: "Benjamin Moore",
      paintFinish: "Matte",
      paintCode: "2145-30",
      sortOrder: 0,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(30 * DAY),
    },
  ]);

  await db.insert(itemFieldDefinitions).values([
    {
      id: "22000000-0000-4000-8000-000000000001",
      propertyId: P1,
      key: "power_source",
      label: "Power source",
      type: "select",
      options: ["Battery", "Corded", "Manual"],
      required: false,
      sortOrder: 0,
    },
  ]);

  // --- Items -----------------------------------------------------------------
  await db.insert(items).values([
    {
      id: DRILL_ID,
      propertyId: P1,
      locationId: "21000000-0000-4000-8000-000000000002",
      categoryId: "40000000-0000-4000-8000-000000000001",
      name: "Cordless hammer drill",
      description: "18V brushless drill used for the basement framing.",
      quantity: "1",
      unit: "each",
      condition: "good",
      status: "owned",
      serialNumber: "DW-8842-19",
      assetTag: "WC-0001",
      model: "DCD800",
      manufacturer: "DeWalt",
      brand: "DeWalt",
      purchaseDate: dateOnly(-400),
      purchaseCostCents: 24900,
      purchaseVendor: "Bend Tool & Supply",
      currentValueCents: 16500,
      warrantyExpiresOn: dateOnly(20),
      warrantyProvider: "ToolCover",
      tags: ["power tools", "renovation"],
      customFields: { power_source: "Battery" },
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(100 * DAY),
    },
    {
      id: SKILLET_ID,
      propertyId: P1,
      roomId: KITCHEN_ROOM_ID,
      locationId: "21000000-0000-4000-8000-000000000003",
      categoryId: "40000000-0000-4000-8000-000000000002",
      name: "Cast iron skillet",
      description: "12-inch seasoned skillet.",
      quantity: "1",
      unit: "each",
      condition: "good",
      status: "owned",
      model: "Lodge 12-inch",
      manufacturer: "Lodge",
      purchaseDate: dateOnly(-700),
      purchaseCostCents: 8900,
      currentValueCents: 6500,
      tags: ["kitchen"],
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(80 * DAY),
    },
    {
      id: SHOVELS_ID,
      propertyId: P1,
      locationId: "21000000-0000-4000-8000-000000000001",
      categoryId: "40000000-0000-4000-8000-000000000003",
      name: "Snow shovel",
      description: "Plastic pusher shovel for the driveway.",
      quantity: "2",
      unit: "each",
      condition: "fair",
      status: "owned",
      reorderPoint: "4",
      purchaseDate: dateOnly(-500),
      purchaseCostCents: 3400,
      currentValueCents: 1500,
      tags: ["winter"],
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(70 * DAY),
    },
    {
      id: TENT_ID,
      propertyId: P1,
      locationId: "21000000-0000-4000-8000-000000000004",
      categoryId: "40000000-0000-4000-8000-000000000003",
      name: "Camping tent",
      description: "Four-person three-season tent.",
      quantity: "1",
      unit: "each",
      condition: "good",
      status: "loaned",
      model: "Copper Spur",
      manufacturer: "Big Agnes",
      purchaseDate: dateOnly(-300),
      purchaseCostCents: 32000,
      currentValueCents: 18000,
      warrantyExpiresOn: dateOnly(45),
      tags: ["camping"],
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(60 * DAY),
    },
    {
      id: MIXER_ID,
      propertyId: P1,
      roomId: KITCHEN_ROOM_ID,
      locationId: "21000000-0000-4000-8000-000000000003",
      categoryId: "40000000-0000-4000-8000-000000000002",
      name: "Stand mixer",
      description: "Bowl-lift stand mixer with dough hook.",
      quantity: "1",
      unit: "each",
      condition: "good",
      status: "owned",
      model: "Artisan 5QT",
      manufacturer: "KitchenAid",
      purchaseDate: dateOnly(-900),
      purchaseCostCents: 39900,
      currentValueCents: 22000,
      warrantyExpiresOn: dateOnly(-15),
      tags: ["appliance"],
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(55 * DAY),
    },
    {
      id: DETECTOR_ID,
      propertyId: P1,
      roomId: GUEST_ROOM_ID,
      locationId: "21000000-0000-4000-8000-000000000004",
      categoryId: "40000000-0000-4000-8000-000000000004",
      name: "Smoke detector",
      description: "Interconnected ceiling smoke alarm.",
      quantity: "3",
      unit: "each",
      condition: "good",
      status: "owned",
      model: "Z-Wave Plus",
      manufacturer: "First Alert",
      purchaseDate: dateOnly(-540),
      purchaseCostCents: 4200,
      currentValueCents: 3000,
      tags: ["safety"],
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(50 * DAY),
    },
    {
      id: CABIN_STOVE_ID,
      propertyId: P2,
      roomId: CABIN_ROOM_ID,
      locationId: "21000000-0000-4000-8000-000000000005",
      categoryId: "40000000-0000-4000-8000-000000000005",
      name: "Wood stove",
      description: "Cast-iron freestanding stove for the cabin.",
      quantity: "1",
      unit: "each",
      condition: "good",
      status: "owned",
      manufacturer: "Blaze King",
      purchaseCostCents: 285000,
      currentValueCents: 120000,
      tags: ["heating"],
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(45 * DAY),
    },
    {
      id: CABIN_AXE_ID,
      propertyId: P2,
      locationId: "21000000-0000-4000-8000-000000000006",
      categoryId: "40000000-0000-4000-8000-000000000006",
      name: "Splitting axe",
      quantity: "1",
      unit: "each",
      condition: "good",
      status: "owned",
      purchaseCostCents: 6800,
      currentValueCents: 3500,
      tags: ["wood"],
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(40 * DAY),
    },
  ]);

  // --- Maintenance, loans, links --------------------------------------------
  const FURNACE_PLAN_ID = "80000000-0000-4000-8000-000000000001";
  await db.insert(maintenancePlans).values([
    {
      id: FURNACE_PLAN_ID,
      propertyId: P1,
      itemId: DETECTOR_ID,
      name: "Test smoke detectors & replace batteries",
      instructions: "Press the test button on each unit and swap the backup batteries.",
      partsNeeded: ["9V batteries"],
      provider: "Cascade Home Safety",
      intervalValue: 6,
      intervalUnit: "months",
      lastPerformedOn: dateOnly(-175),
      nextDueOn: dateOnly(5),
      estimatedCostCents: 3500,
      isActive: true,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(90 * DAY),
    },
  ]);

  await db.insert(maintenanceLogs).values([
    {
      id: "81000000-0000-4000-8000-000000000001",
      planId: FURNACE_PLAN_ID,
      propertyId: P1,
      itemId: DETECTOR_ID,
      performedOn: dateOnly(-175),
      performedBy: DEMO_ADMIN.id,
      costCents: 2800,
      notes: "Replaced batteries and tested all three alarms.",
      createdAt: ago(175 * DAY),
    },
  ]);

  await db.insert(itemLoans).values([
    {
      id: "82000000-0000-4000-8000-000000000001",
      propertyId: P1,
      itemId: TENT_ID,
      borrowerName: "Alex Morgan",
      borrowerContact: "alex@example.demo",
      loanedOn: dateOnly(-10),
      dueOn: dateOnly(-3),
      notes: "Taken for the coast trip.",
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(10 * DAY),
    },
  ]);

  await db.insert(itemLinks).values([
    {
      id: "82500000-0000-4000-8000-000000000001",
      propertyId: P1,
      itemId: DETECTOR_ID,
      relatedItemId: DRILL_ID,
      relation: "related",
      notes: "Both used during the basement safety pass.",
      createdAt: ago(20 * DAY),
    },
  ]);

  // --- Projects --------------------------------------------------------------
  const BASEMENT_ID = DEMO_PROJECT_IDS["willow-creek"][0]!;
  const WINTERIZE_ID = DEMO_PROJECT_IDS["blue-pine"][0]!;
  const TASK_WALL = "51000000-0000-4000-8000-000000000001";
  await db.insert(projects).values([
    {
      id: BASEMENT_ID,
      propertyId: P1,
      name: "Basement refinish",
      description: "Turn the unfinished basement into a guest room and storage area.",
      status: "active",
      priority: "high",
      budgetCents: 2500000,
      startDate: dateOnly(-20),
      targetDate: dateOnly(40),
      tags: ["renovation"],
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(25 * DAY),
    },
    {
      id: WINTERIZE_ID,
      propertyId: P2,
      name: "Winterize the cabin",
      description: "Seal gaps and restock firewood before the first snow.",
      status: "planned",
      priority: "medium",
      budgetCents: 80000,
      startDate: dateOnly(5),
      targetDate: dateOnly(20),
      tags: ["seasonal"],
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(8 * DAY),
    },
  ]);

  await db.insert(tasks).values([
    { id: TASK_WALL, projectId: BASEMENT_ID, propertyId: P1, title: "Frame the side wall", status: "done", sortOrder: 0, dueDate: dateOnly(-12), completedAt: ago(10 * DAY), createdBy: DEMO_ADMIN.id },
    { id: "51000000-0000-4000-8000-000000000002", projectId: BASEMENT_ID, propertyId: P1, title: "Electrical rough-in", status: "in_progress", assigneeId: DEMO_ADMIN.id, sortOrder: 1, dueDate: dateOnly(7), estimatedCostCents: 85000, createdBy: DEMO_ADMIN.id },
    { id: "51000000-0000-4000-8000-000000000003", projectId: BASEMENT_ID, propertyId: P1, title: "Order drywall sheets", status: "todo", sortOrder: 2, dueDate: dateOnly(-2), estimatedCostCents: 64000, createdBy: DEMO_ADMIN.id },
    { id: "51000000-0000-4000-8000-000000000004", projectId: BASEMENT_ID, propertyId: P1, title: "Paint and trim", status: "todo", sortOrder: 3, dueDate: dateOnly(30), createdBy: DEMO_ADMIN.id },
    { id: "51000000-0000-4000-8000-000000000010", projectId: WINTERIZE_ID, propertyId: P2, title: "Weatherstrip doors", status: "todo", sortOrder: 0, dueDate: dateOnly(10), createdBy: DEMO_ADMIN.id },
  ]);

  await db.insert(projectExpenses).values([
    {
      id: "52000000-0000-4000-8000-000000000001",
      projectId: BASEMENT_ID,
      propertyId: P1,
      taskId: TASK_WALL,
      description: "Lumber and fasteners",
      amountCents: 128000,
      incurredOn: dateOnly(-8),
      category: "materials",
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(8 * DAY),
    },
    {
      id: "52000000-0000-4000-8000-000000000002",
      projectId: BASEMENT_ID,
      propertyId: P1,
      description: "Electrical permit",
      amountCents: 21500,
      incurredOn: dateOnly(-15),
      category: "permits",
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(15 * DAY),
    },
  ]);

  // --- Room projects and dreamed changes ------------------------------------
  await db.insert(roomProjects).values([
    {
      id: "91000000-0000-4000-8000-000000000001",
      propertyId: P1,
      roomId: GUEST_ROOM_ID,
      projectId: BASEMENT_ID,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(12 * DAY),
    },
    {
      id: "91000000-0000-4000-8000-000000000002",
      propertyId: P2,
      roomId: CABIN_ROOM_ID,
      projectId: WINTERIZE_ID,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(9 * DAY),
    },
  ]);

  await db.insert(roomChanges).values([
    {
      id: "92000000-0000-4000-8000-000000000001",
      propertyId: P1,
      roomId: GUEST_ROOM_ID,
      title: "Built-in window seat",
      description: "Cedar trim, storage underneath, linen cushion.",
      status: "dreaming",
      projectId: BASEMENT_ID,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(20 * DAY),
    },
    {
      id: "92000000-0000-4000-8000-000000000002",
      propertyId: P1,
      roomId: GUEST_ROOM_ID,
      title: "Fresh coat of Sage Smoke",
      description: "Repaint the north wall once the trim is patched.",
      status: "planned",
      projectId: null,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(15 * DAY),
    },
    {
      id: "92000000-0000-4000-8000-000000000003",
      propertyId: P1,
      roomId: GUEST_ROOM_ID,
      title: "Replace the ceiling light",
      description: "Warm dimmable fixture with a linen shade.",
      status: "done",
      projectId: null,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(28 * DAY),
    },
    {
      id: "92000000-0000-4000-8000-000000000004",
      propertyId: P1,
      roomId: KITCHEN_ROOM_ID,
      title: "Open shelving on the north wall",
      description: "Simple oak shelves for everyday dishes.",
      status: "planned",
      projectId: null,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(18 * DAY),
    },
    {
      id: "92000000-0000-4000-8000-000000000005",
      propertyId: P1,
      roomId: KITCHEN_ROOM_ID,
      title: "Pendant lights over the island",
      description: "Two warm pendants on a dimmer.",
      status: "dreaming",
      projectId: null,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(11 * DAY),
    },
    {
      id: "92000000-0000-4000-8000-000000000101",
      propertyId: P2,
      roomId: CABIN_ROOM_ID,
      title: "Insulate the window wall",
      description: "Keep the main room cosy through deep winter.",
      status: "in_progress",
      projectId: WINTERIZE_ID,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(8 * DAY),
    },
  ]);

  // --- Metrics ---------------------------------------------------------------
  const ELECTRICITY_ID = DEMO_METRIC_IDS["willow-creek"][0]!;
  const GAS_ID = DEMO_METRIC_IDS["willow-creek"][1]!;
  const RAIN_ID = DEMO_METRIC_IDS["willow-creek"][2]!;
  const FIREWOOD_ID = DEMO_METRIC_IDS["blue-pine"][0]!;
  await db.insert(metrics).values([
    {
      id: ELECTRICITY_ID,
      propertyId: P1,
      name: "Electricity use",
      description: "Daily meter reading from the utility dashboard.",
      kind: "measurement",
      unit: "kWh",
      category: "Utilities",
      aggregation: "sum",
      targetValue: "12",
      isActive: true,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(40 * DAY),
    },
    {
      id: GAS_ID,
      propertyId: P1,
      name: "Gas bill",
      description: "Monthly natural gas statement.",
      kind: "currency",
      unit: "USD",
      category: "Utilities",
      aggregation: "sum",
      targetValue: "140",
      isActive: true,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(40 * DAY),
    },
    {
      id: RAIN_ID,
      propertyId: P1,
      name: "Rainfall",
      description: "Rain gauge by the garden beds.",
      kind: "measurement",
      unit: "mm",
      category: "Weather",
      aggregation: "sum",
      targetValue: "15",
      isActive: true,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(30 * DAY),
    },
    {
      id: FIREWOOD_ID,
      propertyId: P2,
      name: "Firewood stacked",
      description: "Cords split and stacked in the shed.",
      kind: "measurement",
      unit: "cord",
      category: "Wood",
      aggregation: "last",
      targetValue: "3",
      isActive: true,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(20 * DAY),
    },
  ]);

  const readingRows: Array<typeof metricReadings.$inferInsert> = [];
  for (let day = 29; day >= 0; day -= 1) {
    const recordedOn = dateOnly(-day);
    const electricity = (10.5 + ((day * 7) % 5) * 0.6 + (day % 3 === 0 ? 1.2 : 0)).toFixed(2);
    const rain = ((day * 13) % 9 === 0 ? 4.2 : (day * 3) % 7 === 0 ? 1.5 : 0).toFixed(2);
    readingRows.push({
      id: `61000000-0000-4000-8000-${String(day).padStart(12, "0")}`,
      metricId: ELECTRICITY_ID,
      propertyId: P1,
      value: electricity,
      recordedOn,
      createdBy: DEMO_ADMIN.id,
    });
    readingRows.push({
      id: `62000000-0000-4000-8000-${String(day).padStart(12, "0")}`,
      metricId: RAIN_ID,
      propertyId: P1,
      value: rain,
      recordedOn,
      createdBy: DEMO_ADMIN.id,
    });
  }
  for (let month = 5; month >= 0; month -= 1) {
    readingRows.push({
      id: `63000000-0000-4000-8000-${String(month).padStart(12, "0")}`,
      metricId: GAS_ID,
      propertyId: P1,
      value: (128 - month * 5 + (month % 2) * 12).toFixed(2),
      recordedOn: dateOnly(-(month * 15)),
      createdBy: DEMO_ADMIN.id,
    });
  }
  for (let week = 8; week >= 0; week -= 1) {
    readingRows.push({
      id: `64000000-0000-4000-8000-${String(week).padStart(12, "0")}`,
      metricId: FIREWOOD_ID,
      propertyId: P2,
      value: (1.5 + (8 - week) * 0.25).toFixed(2),
      recordedOn: dateOnly(-(week * 7)),
      createdBy: DEMO_ADMIN.id,
    });
  }
  await db.insert(metricReadings).values(readingRows);

  // --- Datasets --------------------------------------------------------------
  const BOOK_COLUMNS: DatasetColumn[] = [
    { key: "title", label: "Title", type: "text", required: true },
    { key: "author", label: "Author", type: "text" },
    { key: "format", label: "Format", type: "select", options: ["Hardcover", "Paperback", "eBook"] },
    { key: "borrowed", label: "Borrowed out", type: "boolean" },
  ];
  const SEED_COLUMNS: DatasetColumn[] = [
    { key: "plant", label: "Plant", type: "text", required: true },
    { key: "planted_on", label: "Planted on", type: "date" },
    { key: "sprouted", label: "Sprouted", type: "boolean" },
    { key: "notes", label: "Notes", type: "text" },
  ];
  const CABIN_COLUMNS: DatasetColumn[] = [
    { key: "area", label: "Area", type: "text", required: true },
    { key: "checked_on", label: "Checked on", type: "date" },
    { key: "ok", label: "All clear", type: "boolean" },
  ];
  await db.insert(datasets).values([
    {
      id: DEMO_DATASET_IDS["willow-creek"][0]!,
      propertyId: P1,
      name: "Bookshelf catalog",
      description: "A shelf-by-shelf list of the books worth tracking.",
      columns: BOOK_COLUMNS,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(30 * DAY),
    },
    {
      id: DEMO_DATASET_IDS["willow-creek"][1]!,
      propertyId: P1,
      name: "Garden seed log",
      description: "What we started indoors and when it sprouted.",
      columns: SEED_COLUMNS,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(22 * DAY),
    },
    {
      id: DEMO_DATASET_IDS["blue-pine"][0]!,
      propertyId: P2,
      name: "Cabin opening checklist",
      description: "What to check each time we open the cabin for a weekend.",
      columns: CABIN_COLUMNS,
      createdBy: DEMO_ADMIN.id,
      createdAt: ago(14 * DAY),
    },
  ]);
  await db.insert(datasetRows).values([
    {
      id: "71000000-0000-4000-8000-000000000001",
      datasetId: DEMO_DATASET_IDS["willow-creek"][0]!,
      propertyId: P1,
      data: { title: "The Overstory", author: "Richard Powers", format: "Paperback", borrowed: false },
      createdBy: DEMO_ADMIN.id,
    },
    {
      id: "71000000-0000-4000-8000-000000000002",
      datasetId: DEMO_DATASET_IDS["willow-creek"][0]!,
      propertyId: P1,
      data: { title: "Braiding Sweetgrass", author: "Robin Wall Kimmerer", format: "Hardcover", borrowed: true },
      createdBy: DEMO_ADMIN.id,
    },
    {
      id: "71000000-0000-4000-8000-000000000003",
      datasetId: DEMO_DATASET_IDS["willow-creek"][0]!,
      propertyId: P1,
      data: { title: "Shop Class as Soulcraft", author: "Matthew Crawford", format: "eBook", borrowed: false },
      createdBy: DEMO_ADMIN.id,
    },
    {
      id: "72000000-0000-4000-8000-000000000001",
      datasetId: DEMO_DATASET_IDS["willow-creek"][1]!,
      propertyId: P1,
      data: { plant: "Tomato (Sungold)", planted_on: dateOnly(-28), sprouted: true, notes: "Moved to the grow light." },
      createdBy: DEMO_ADMIN.id,
    },
    {
      id: "72000000-0000-4000-8000-000000000002",
      datasetId: DEMO_DATASET_IDS["willow-creek"][1]!,
      propertyId: P1,
      data: { plant: "Basil", planted_on: dateOnly(-18), sprouted: false, notes: "Soil stayed too wet." },
      createdBy: DEMO_ADMIN.id,
    },
    {
      id: "73000000-0000-4000-8000-000000000001",
      datasetId: DEMO_DATASET_IDS["blue-pine"][0]!,
      propertyId: P2,
      data: { area: "Water shut-off valve", checked_on: dateOnly(-7), ok: true },
      createdBy: DEMO_ADMIN.id,
    },
    {
      id: "73000000-0000-4000-8000-000000000002",
      datasetId: DEMO_DATASET_IDS["blue-pine"][0]!,
      propertyId: P2,
      data: { area: "Chimney screen", checked_on: dateOnly(-7), ok: false },
      createdBy: DEMO_ADMIN.id,
    },
  ]);

  // --- Invitations, tokens, attachments -------------------------------------
  await db.insert(invitations).values([
    {
      id: "83000000-0000-4000-8000-000000000001",
      email: "jordan@hearth.demo",
      propertyId: P1,
      role: "editor",
      tokenHash: "3aa030fe3ebc63be729f46fc6282b1cf4e85abe555eb1acda2a9b895a2fb70e8",
      invitedBy: DEMO_ADMIN.id,
      expiresAt: ago(-5 * DAY),
      createdAt: ago(2 * DAY),
    },
    {
      id: "83000000-0000-4000-8000-000000000002",
      email: "casey@hearth.demo",
      propertyId: P2,
      role: "viewer",
      tokenHash: "9f2c1b7d4e6a8c0b1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c",
      invitedBy: DEMO_ADMIN.id,
      expiresAt: ago(-4 * DAY),
      acceptedAt: ago(3 * DAY),
      createdAt: ago(10 * DAY),
    },
  ]);

  await db.insert(apiTokens).values([
    {
      id: "85000000-0000-4000-8000-000000000001",
      userId: DEMO_ADMIN.id,
      name: "Home Assistant sync",
      tokenPrefix: "hrth_read_demo1",
      tokenHash: "a1".repeat(32),
      scopes: ["read"],
      lastUsedAt: ago(2 * HOUR),
      createdAt: ago(30 * DAY),
    },
    {
      id: "85000000-0000-4000-8000-000000000002",
      userId: DEMO_ADMIN.id,
      name: "Import script",
      tokenPrefix: "hrth_write_demo2",
      tokenHash: "b2".repeat(32),
      scopes: ["write"],
      propertyId: P1,
      lastUsedAt: ago(5 * DAY),
      revokedAt: ago(1 * DAY),
      createdAt: ago(45 * DAY),
    },
  ]);

  await db.insert(attachments).values([
    {
      id: "84000000-0000-4000-8000-000000000001",
      propertyId: P1,
      entityType: "item",
      entityId: DRILL_ID,
      kind: "photo",
      filename: "drill-photo.svg",
      caption: "On the tool shelf",
      mimeType: "image/svg+xml",
      sizeBytes: 4200,
      storageKey: "demo/attachments/drill.svg",
      thumbnailStorageKey: "demo/attachments/drill-thumb.svg",
      isPrimary: true,
      sortOrder: 0,
      uploadedBy: DEMO_ADMIN.id,
      createdAt: ago(30 * DAY),
    },
    {
      id: "84000000-0000-4000-8000-000000000002",
      propertyId: P1,
      entityType: "item",
      entityId: TENT_ID,
      kind: "receipt",
      filename: "tent-receipt.pdf",
      caption: "Purchase receipt",
      mimeType: "application/pdf",
      sizeBytes: 18500,
      storageKey: "demo/attachments/tent-receipt.pdf",
      isPrimary: false,
      sortOrder: 1,
      uploadedBy: DEMO_ADMIN.id,
      createdAt: ago(60 * DAY),
    },
    {
      id: "84000000-0000-4000-8000-000000000101",
      propertyId: P1,
      entityType: "room",
      entityId: GUEST_ROOM_ID,
      kind: "inspiration",
      filename: "window-seat-mood.svg",
      caption: "Window seat with linen cushions and cedar trim",
      mimeType: "image/svg+xml",
      sizeBytes: 5100,
      storageKey: "demo/attachments/room-guest-inspiration.svg",
      thumbnailStorageKey: "demo/attachments/room-guest-inspiration.svg",
      isPrimary: false,
      sortOrder: 0,
      uploadedBy: DEMO_ADMIN.id,
      createdAt: ago(18 * DAY),
    },
    {
      id: "84000000-0000-4000-8000-000000000102",
      propertyId: P1,
      entityType: "room",
      entityId: GUEST_ROOM_ID,
      kind: "photo",
      filename: "guest-room-corner.svg",
      caption: "The corner by the window today",
      mimeType: "image/svg+xml",
      sizeBytes: 4400,
      storageKey: "demo/attachments/room-guest-photo.svg",
      thumbnailStorageKey: "demo/attachments/room-guest-photo.svg",
      isPrimary: false,
      sortOrder: 1,
      uploadedBy: DEMO_ADMIN.id,
      createdAt: ago(22 * DAY),
    },
    {
      id: "84000000-0000-4000-8000-000000000103",
      propertyId: P1,
      entityType: "room",
      entityId: KITCHEN_ROOM_ID,
      kind: "inspiration",
      filename: "open-oak-shelves.svg",
      caption: "Open oak shelves with warm dishware",
      mimeType: "image/svg+xml",
      sizeBytes: 4800,
      storageKey: "demo/attachments/room-kitchen-inspiration.svg",
      thumbnailStorageKey: "demo/attachments/room-kitchen-inspiration.svg",
      isPrimary: false,
      sortOrder: 0,
      uploadedBy: DEMO_ADMIN.id,
      createdAt: ago(17 * DAY),
    },
  ]);

  // --- Audit trail -----------------------------------------------------------
  await db.insert(auditEvents).values([
    { id: "86000000-0000-4000-8000-000000000001", propertyId: P1, actorId: DEMO_ADMIN.id, action: "item.update", entityType: "item", entityId: DRILL_ID, diff: { condition: { from: "fair", to: "good" } }, createdAt: ago(3 * HOUR) },
    { id: "86000000-0000-4000-8000-000000000002", propertyId: P1, actorId: DEMO_ADMIN.id, action: "project.update", entityType: "project", entityId: BASEMENT_ID, diff: { status: { from: "planned", to: "active" } }, createdAt: ago(1 * DAY) },
    { id: "86000000-0000-4000-8000-000000000003", propertyId: P1, actorId: DEMO_ADMIN.id, action: "maintenance_log.create", entityType: "maintenance_log", entityId: "81000000-0000-4000-8000-000000000001", diff: { costCents: 2800 }, createdAt: ago(2 * DAY) },
    { id: "86000000-0000-4000-8000-000000000004", propertyId: P1, actorId: DEMO_ADMIN.id, action: "metric_reading.create", entityType: "metric", entityId: ELECTRICITY_ID, diff: { value: 12.4 }, createdAt: ago(4 * DAY) },
    { id: "86000000-0000-4000-8000-000000000005", propertyId: P1, actorId: DEMO_ADMIN.id, action: "dataset.create", entityType: "dataset", entityId: DEMO_DATASET_IDS["willow-creek"][0]!, diff: { name: "Bookshelf catalog" }, createdAt: ago(6 * DAY) },
    { id: "86000000-0000-4000-8000-000000000006", propertyId: P2, actorId: DEMO_ADMIN.id, action: "property.update", entityType: "property", entityId: P2, diff: { notes: { from: null, to: "Weekend cabin." } }, createdAt: ago(8 * DAY) },
    { id: "86000000-0000-4000-8000-000000000007", propertyId: P1, actorId: DEMO_ADMIN.id, action: "room.create", entityType: "room", entityId: GUEST_ROOM_ID, diff: { name: "Guest room", roomType: "bedroom" }, createdAt: ago(40 * DAY) },
    { id: "86000000-0000-4000-8000-000000000008", propertyId: P1, actorId: DEMO_ADMIN.id, action: "room_change.create", entityType: "room_change", entityId: "92000000-0000-4000-8000-000000000001", diff: { roomId: GUEST_ROOM_ID, title: "Built-in window seat", status: "dreaming" }, createdAt: ago(20 * DAY) },
  ]);
}
