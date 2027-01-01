import { z } from "zod";

export const timeIntervalUnitSchema = z.enum(["days", "weeks", "months", "years"]);
export const mileageIntervalUnitSchema = z.enum(["miles", "kilometers"]);
export const intervalUnitSchema = z.enum([
  "days",
  "weeks",
  "months",
  "years",
  "miles",
  "kilometers",
]);
export const triggerTypeSchema = z.enum(["time", "mileage", "manual"]);

export const planFilterSchema = z.enum(["all", "overdue", "upcoming", "active"]);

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

const optionalMoney = z.union([z.number().int().min(0).max(1_000_000_000_000), z.null()]).optional();

const intervalValueSchema = z
  .number()
  .int("Use a whole number.")
  .min(1, "Use at least 1.")
  .max(100000, "That interval is too long.");

const partsNeededSchema = z
  .array(z.string().trim().min(1).max(120))
  .max(50)
  .optional();

export const createMaintenancePlanSchema = z
  .object({
    itemId: z.string().uuid("Choose an item."),
    name: z
      .string()
      .trim()
      .min(1, "A plan name is required.")
      .max(200, "That name is a little too long."),
    triggerType: triggerTypeSchema.optional(),
    instructions: nullableText(5000),
    partsNeeded: partsNeededSchema,
    provider: nullableText(200),
    contact: nullableText(200),
    intervalValue: intervalValueSchema.optional(),
    intervalUnit: intervalUnitSchema.optional(),
    estimatedCostCents: optionalMoney,
  })
  .superRefine((value, ctx) => {
    const trigger = value.triggerType ?? "time";
    if (trigger === "manual") return;
    if (value.intervalValue === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["intervalValue"],
        message: "Enter how often this comes around.",
      });
    }
    if (value.intervalUnit === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["intervalUnit"],
        message: trigger === "time" ? "Choose days, weeks, months, or years." : "Choose miles or kilometers.",
      });
      return;
    }
    const allowed =
      trigger === "time"
        ? timeIntervalUnitSchema.options
        : mileageIntervalUnitSchema.options;
    if (!(allowed as readonly string[]).includes(value.intervalUnit)) {
      ctx.addIssue({
        code: "custom",
        path: ["intervalUnit"],
        message:
          trigger === "time" ? "Choose days, weeks, months, or years." : "Choose miles or kilometers.",
      });
    }
  });

export const updateMaintenancePlanSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "A plan name is required.")
      .max(200, "That name is a little too long.")
      .optional(),
    triggerType: triggerTypeSchema.optional(),
    instructions: nullableText(5000),
    partsNeeded: partsNeededSchema,
    provider: nullableText(200),
    contact: nullableText(200),
    intervalValue: intervalValueSchema.optional(),
    intervalUnit: intervalUnitSchema.optional(),
    estimatedCostCents: optionalMoney,
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });

export const maintenanceLogSchema = z.object({
  performedOn: dateOnlySchema,
  costCents: optionalMoney,
  notes: nullableText(5000),
});
