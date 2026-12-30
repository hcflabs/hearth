import { z } from "zod";

export const metricKindSchema = z.enum(["measurement", "currency", "count", "ratio"]);

export const metricAggregationSchema = z.enum(["sum", "avg", "last", "max", "min"]);

export const metricBucketSchema = z.enum(["day", "week", "month"]);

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

const metricValue = z.number().min(-1_000_000_000_000).max(1_000_000_000_000);

const optionalTargetValue = z.union([metricValue, z.null()]).optional();

const metricName = z
  .string()
  .trim()
  .min(1, "Give this metric a name.")
  .max(200, "That name is a little too long.");

const metricUnit = z
  .string()
  .trim()
  .min(1, "Add a unit for this metric.")
  .max(50, "That unit is a little too long.");

export const createMetricSchema = z.object({
  name: metricName,
  description: nullableText(5000),
  kind: metricKindSchema,
  unit: metricUnit,
  category: nullableText(120),
  aggregation: metricAggregationSchema,
  targetValue: optionalTargetValue,
  isActive: z.boolean().optional(),
});

export const updateMetricSchema = z
  .object({
    name: metricName.optional(),
    description: nullableText(5000),
    kind: metricKindSchema.optional(),
    unit: metricUnit.optional(),
    category: nullableText(120),
    aggregation: metricAggregationSchema.optional(),
    targetValue: optionalTargetValue,
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });

export const createReadingSchema = z.object({
  value: metricValue,
  recordedOn: dateOnlySchema,
  notes: nullableText(2000),
});

export const updateReadingSchema = z
  .object({
    value: metricValue.optional(),
    recordedOn: dateOnlySchema.optional(),
    notes: nullableText(2000),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });

export const metricReadingsQuerySchema = z.object({
  from: dateOnlySchema.optional(),
  to: dateOnlySchema.optional(),
  bucket: metricBucketSchema.optional(),
});
