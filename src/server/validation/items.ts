import { z } from "zod";

export const itemStatusSchema = z.enum(["owned", "loaned", "sold", "disposed", "lost"]);
export const itemConditionSchema = z.enum(["new", "good", "fair", "poor", "unknown"]);

const dateOnlySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-01-31.")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "That date doesn't look right.");

const nullableText = z.union([z.string().trim(), z.null()]).optional();

const optionalDate = z.union([dateOnlySchema, z.null()]).optional();

const money = z.number().int().min(0, "Amounts can't be negative.").max(1_000_000_000_000);

const optionalMoney = z.union([money, z.null()]).optional();

const optionalQuantity = z
  .union([
    z.number().min(0, "Quantity can't be negative.").max(1_000_000_000),
    z.string().trim().min(1).max(40),
    z.null(),
  ])
  .optional();

const optionalUuid = z.union([z.string().uuid("Choose a valid value."), z.null()]).optional();

const tagsSchema = z
  .array(z.string().trim().min(1).max(64))
  .max(50)
  .transform((tags) => [...new Set(tags)]);

const customFieldsSchema = z.record(z.string(), z.unknown());

export const itemCodeSchema = z
  .string()
  .trim()
  .min(1, "Enter an item code.")
  .max(64, "That item code is a little too long.")
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "Use letters, numbers, dots, dashes, or underscores.")
  .transform((value) => value.toUpperCase());

export const itemTypeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z][a-z0-9_]{0,63}$/,
    "Use lowercase letters, numbers, and underscores, starting with a letter.",
  );

const metadataSchema = z.record(z.string(), z.unknown());

const baseFields = {
  itemCode: itemCodeSchema.optional(),
  type: itemTypeSchema.optional(),
  metadata: z.union([metadataSchema, z.null()]).optional(),
  description: nullableText,
  notes: nullableText,
  quantity: optionalQuantity,
  unit: nullableText,
  condition: itemConditionSchema.optional(),
  status: itemStatusSchema.optional(),
  serialNumber: nullableText,
  sku: nullableText,
  barcode: nullableText,
  assetTag: nullableText,
  model: nullableText,
  modelYear: z
    .union([z.number().int().min(1000).max(9999), z.null()])
    .optional(),
  manufacturer: nullableText,
  brand: nullableText,
  purchaseDate: optionalDate,
  purchaseCostCents: optionalMoney,
  purchaseVendor: nullableText,
  receiptNumber: nullableText,
  currentValueCents: optionalMoney,
  valuationDate: optionalDate,
  replacementCostCents: optionalMoney,
  insuredValueCents: optionalMoney,
  warrantyExpiresOn: optionalDate,
  warrantyProvider: nullableText,
  warrantyNotes: nullableText,
  expiresOn: optionalDate,
  reorderPoint: optionalQuantity,
  tags: tagsSchema.optional(),
  customFields: z.union([customFieldsSchema, z.null()]).optional(),
  externalId: nullableText,
  locationId: optionalUuid,
  parentItemId: optionalUuid,
  categoryId: optionalUuid,
};

export const createItemSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give this item a name.")
    .max(200, "That name is a little too long."),
  ...baseFields,
});

export const updateItemSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Give this item a name.")
      .max(200, "That name is a little too long.")
      .optional(),
    ...baseFields,
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });

const booleanParam = z
  .enum(["true", "false"])
  .transform((value) => value === "true");

export const itemListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  locationId: z.string().uuid("Choose a valid location.").optional(),
  categoryId: z.string().uuid("Choose a valid category.").optional(),
  status: itemStatusSchema.optional(),
  condition: itemConditionSchema.optional(),
  tag: z.string().trim().min(1).max(64).optional(),
  warrantyBefore: dateOnlySchema.optional(),
  maintenanceDue: booleanParam.optional(),
  hasAttachments: booleanParam.optional(),
  minValueCents: z.coerce.number().int().min(0).optional(),
  maxValueCents: z.coerce.number().int().min(0).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  sort: z.string().trim().max(64).optional(),
});

export const bulkItemsSchema = z
  .object({
    ids: z.array(z.string().uuid("Choose valid items.")).min(1, "Choose at least one item.").max(200),
    action: z.enum(["move", "tag", "categorize", "archive"]),
    locationId: z.string().uuid("Choose a valid location.").optional(),
    tag: z.string().trim().min(1, "Type a tag.").max(64).optional(),
    categoryId: z.string().uuid("Choose a valid category.").optional(),
  })
  .superRefine((value, ctx) => {
    if (value.action === "move" && !value.locationId) {
      ctx.addIssue({
        code: "custom",
        path: ["locationId"],
        message: "Choose where these items should go.",
      });
    }
    if (value.action === "tag" && !value.tag) {
      ctx.addIssue({ code: "custom", path: ["tag"], message: "Type a tag to add." });
    }
    if (value.action === "categorize" && !value.categoryId) {
      ctx.addIssue({
        code: "custom",
        path: ["categoryId"],
        message: "Choose a category.",
      });
    }
  });

export const linkItemRoomSchema = z.object({
  roomId: z.string().trim().uuid("Choose a room from the design catalog."),
});

export type CreateItemSchemaInput = z.infer<typeof createItemSchema>;
export type UpdateItemSchemaInput = z.infer<typeof updateItemSchema>;
export type ItemListQuerySchema = z.infer<typeof itemListQuerySchema>;
export type BulkItemsSchemaInput = z.infer<typeof bulkItemsSchema>;
