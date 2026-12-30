import { z } from "zod";

export const itemRelationSchema = z.enum([
  "accessory_of",
  "component_of",
  "spare_for",
  "related",
]);

const dateOnlySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-01-31.")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "That date doesn't look right.");

const nullableText = (max: number) =>
  z.union([z.string().trim().max(max), z.null()]).optional();

export const loanFieldsSchema = z.object({
  borrowerName: z
    .string()
    .trim()
    .min(1, "Who is borrowing this?")
    .max(200, "That name is a little too long."),
  borrowerContact: nullableText(200),
  dueOn: z.union([dateOnlySchema, z.null()]).optional(),
  notes: nullableText(5000),
});

export const createLoanSchema = loanFieldsSchema.extend({
  itemId: z.string().uuid("Choose an item."),
});

export const returnLoanSchema = z.object({
  returnedOn: dateOnlySchema.optional(),
  notes: nullableText(5000),
});

export const linkItemSchema = z.object({
  relatedItemId: z.string().uuid("Choose an item."),
  relation: itemRelationSchema,
  notes: nullableText(5000),
});

export const unlinkItemSchema = z.object({
  linkId: z.string().uuid("Choose a link."),
});

export type CreateLoanSchemaInput = z.infer<typeof createLoanSchema>;
export type ReturnLoanSchemaInput = z.infer<typeof returnLoanSchema>;
export type LinkItemSchemaInput = z.infer<typeof linkItemSchema>;
