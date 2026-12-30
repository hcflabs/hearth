import { z } from "zod";

export const locationKindSchema = z.enum([
  "building",
  "room",
  "area",
  "storage",
  "container",
  "other",
]);

export const itemFieldTypeSchema = z.enum(["text", "number", "date", "boolean", "select"]);

const trimmedName = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `${label} is a little too long.`);

const optionalNullableText = z.union([z.string(), z.null()]).optional();

export const createLocationSchema = z.object({
  name: trimmedName("A location name", 120),
  kind: locationKindSchema,
  parentId: z.string().uuid("Choose a valid parent location.").nullable().optional(),
  notes: optionalNullableText,
});

export const updateLocationSchema = z
  .object({
    name: trimmedName("A location name", 120).optional(),
    kind: locationKindSchema.optional(),
    parentId: z.string().uuid("Choose a valid parent location.").nullable().optional(),
    notes: optionalNullableText,
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });

const colorSchema = z
  .union([
    z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit hex colour like #B45F3B."),
    z.null(),
  ])
  .optional();

export const createCategorySchema = z.object({
  name: trimmedName("A category name", 80),
  description: optionalNullableText,
  color: colorSchema,
});

export const updateCategorySchema = z
  .object({
    name: trimmedName("A category name", 80).optional(),
    description: optionalNullableText,
    color: colorSchema,
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });

const fieldKeySchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "A field key is required.")
  .max(64, "That key is a little too long.")
  .regex(
    /^[a-z][a-z0-9_]*$/,
    "Use lowercase letters, numbers, and underscores, starting with a letter.",
  );

const fieldOptionsSchema = z
  .union([z.array(z.string()), z.null()])
  .optional()
  .transform((value) =>
    value === undefined || value === null
      ? value
      : value.map((option) => option.trim()).filter((option) => option.length > 0),
  );

export const createFieldDefinitionSchema = z.object({
  key: fieldKeySchema,
  label: trimmedName("A field label", 120),
  type: itemFieldTypeSchema,
  options: fieldOptionsSchema,
  required: z.boolean().optional(),
});

export const updateFieldDefinitionSchema = z
  .object({
    key: fieldKeySchema.optional(),
    label: trimmedName("A field label", 120).optional(),
    type: itemFieldTypeSchema.optional(),
    options: fieldOptionsSchema,
    required: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });
