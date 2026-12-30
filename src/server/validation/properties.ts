import { z } from "zod";
import { ValidationError } from "@/server/http/errors";

export const propertyKindSchema = z.enum([
  "primary_residence",
  "rental",
  "secondary",
  "land",
  "storage",
  "vehicle",
  "other",
]);

export const propertyRoleSchema = z.enum(["owner", "editor", "viewer"]);

const optionalText = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value) => (value === undefined ? undefined : value));
const optionalSlug = z.string().trim().min(1).max(80).optional();
const optionalCurrency = z.string().trim().length(3).toUpperCase().optional();
const optionalTimezone = z.union([z.string(), z.null()]).optional();

export const createPropertySchema = z.object({
  name: z.string().trim().min(1, "Give the property a name.").max(160),
  slug: optionalSlug,
  kind: propertyKindSchema,
  addressLine1: optionalText,
  addressLine2: optionalText,
  city: optionalText,
  region: optionalText,
  postalCode: optionalText,
  country: optionalText,
  currency: optionalCurrency,
  timezone: optionalTimezone,
  notes: optionalText,
});

export const updatePropertySchema = createPropertySchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });

export const addMemberSchema = z.object({
  userId: z.string().trim().min(1, "Choose a user to add."),
  role: propertyRoleSchema,
});

export const updateMemberSchema = z.object({
  userId: z.string().trim().min(1, "Choose a member."),
  role: propertyRoleSchema,
});

export function parseBody<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const issues: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".") || "form";
      issues[key] = [...(issues[key] ?? []), issue.message];
    }
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Please check the highlighted fields.",
      issues,
    );
  }
  return parsed.data;
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ValidationError("The request body must be valid JSON.");
  }
}
