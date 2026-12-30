import { z } from "zod";
import { ValidationError } from "@/server/http/errors";
import type { DatasetColumn } from "@/server/db/schema/datasets";

export const columnTypeSchema = z.enum(["text", "number", "date", "boolean", "select", "url"]);

const COLUMN_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;
const MAX_TEXT_LENGTH = 10_000;
const MAX_NUMBER = 1_000_000_000_000_000;

const columnSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1, "Every column needs a key.")
      .max(64, "That column key is a little too long.")
      .regex(COLUMN_KEY_PATTERN, "Use letters, numbers, and underscores, starting with a letter."),
    label: z
      .string()
      .trim()
      .min(1, "Every column needs a label.")
      .max(120, "That column label is a little too long."),
    type: columnTypeSchema,
    required: z.boolean().optional(),
    options: z
      .array(z.string().trim().min(1, "Options can't be empty.").max(120))
      .max(200, "That's a lot of options.")
      .optional(),
  })
  .superRefine((column, ctx) => {
    if (column.type === "select" && (!column.options || column.options.length === 0)) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "Select columns need at least one option.",
      });
    }
  });

export const columnsSchema = z
  .array(columnSchema)
  .min(1, "Add at least one column.")
  .max(100, "Keep it to 100 columns or fewer.")
  .superRefine((columns, ctx) => {
    const seen = new Set<string>();
    for (let index = 0; index < columns.length; index += 1) {
      const column = columns[index]!;
      if (seen.has(column.key)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "key"],
          message: "Column keys need to be unique.",
        });
      }
      seen.add(column.key);
    }
  });

export const createDatasetSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give this dataset a name.")
    .max(160, "That name is a little too long."),
  description: z.union([z.string().trim().max(5000), z.null()]).optional(),
  columns: columnsSchema,
});

export const updateDatasetSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Give this dataset a name.")
      .max(160, "That name is a little too long.")
      .optional(),
    description: z.union([z.string().trim().max(5000), z.null()]).optional(),
  })
  .refine((value) => value.name !== undefined || value.description !== undefined, {
    message: "Nothing to update.",
  });

export const updateColumnsSchema = z.object({
  columns: columnsSchema,
});

export const createRowSchema = z.object({
  data: z.record(z.string(), z.unknown()),
  externalId: z.union([z.string().trim().max(200), z.null()]).optional(),
});

export const updateRowSchema = z
  .object({
    data: z.record(z.string(), z.unknown()).optional(),
    externalId: z.union([z.string().trim().max(200), z.null()]).optional(),
  })
  .refine((value) => value.data !== undefined || value.externalId !== undefined, {
    message: "Nothing to update.",
  });

export const listRowsQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

function zodIssues(error: z.ZodError): Record<string, string[]> {
  const issues: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    issues[key] = [...(issues[key] ?? []), issue.message];
  }
  return issues;
}

function dedupeOptions(options: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const option of options) {
    if (!seen.has(option)) {
      seen.add(option);
      result.push(option);
    }
  }
  return result;
}

/**
 * Parses and normalizes dataset column definitions from untrusted input,
 * throwing a ValidationError with per-column issues on failure.
 */
export function parseColumns(input: unknown): DatasetColumn[] {
  const parsed = columnsSchema.safeParse(input);
  if (!parsed.success) {
    const issues = zodIssues(parsed.error);
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Check the highlighted columns.",
      issues,
    );
  }
  return parsed.data.map((column) => {
    const normalized: DatasetColumn = {
      key: column.key,
      label: column.label,
      type: column.type,
    };
    if (column.required === true) normalized.required = true;
    if (column.type === "select" && column.options) {
      normalized.options = dedupeOptions(column.options);
    }
    return normalized;
  });
}

function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isValidUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Validates a row's data object against the dataset's column definitions.
 * Rejects unknown keys, missing required values, wrong types, select values
 * outside the declared options, and malformed dates, URLs, and numbers.
 * Returns the normalized data to persist.
 */
export function validateDatasetRow(
  columns: DatasetColumn[],
  data: Record<string, unknown>,
): Record<string, unknown> {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new ValidationError("Row data must be an object.", {
      data: ["Row data must be an object keyed by column."],
    });
  }

  const issues: Record<string, string[]> = {};
  const messages: string[] = [];
  const addIssue = (key: string, message: string) => {
    issues[key] = [...(issues[key] ?? []), message];
    if (messages.length === 0) messages.push(message);
  };

  const byKey = new Map(columns.map((column) => [column.key, column]));
  for (const key of Object.keys(data)) {
    if (!byKey.has(key)) {
      addIssue(key, "This column isn't part of the dataset.");
    }
  }

  const normalized: Record<string, unknown> = {};

  for (const column of columns) {
    const value = data[column.key];

    if (value === undefined) {
      if (column.required) addIssue(column.key, "This column is required.");
      continue;
    }
    if (value === null) {
      if (column.required) addIssue(column.key, "This column is required.");
      else normalized[column.key] = null;
      continue;
    }

    switch (column.type) {
      case "text": {
        if (typeof value !== "string") {
          addIssue(column.key, "That value doesn't look like text.");
          break;
        }
        const text = value.trim();
        if (text.length > MAX_TEXT_LENGTH) {
          addIssue(column.key, `Keep text under ${MAX_TEXT_LENGTH} characters.`);
          break;
        }
        if (column.required && text.length === 0) {
          addIssue(column.key, "This column is required.");
          break;
        }
        normalized[column.key] = text;
        break;
      }
      case "number": {
        if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > MAX_NUMBER) {
          addIssue(column.key, "That value doesn't look like a number.");
          break;
        }
        normalized[column.key] = value;
        break;
      }
      case "date": {
        const candidate =
          value instanceof Date && !Number.isNaN(value.getTime())
            ? value.toISOString().slice(0, 10)
            : typeof value === "string"
              ? value.trim()
              : null;
        if (!candidate || !isValidDateOnly(candidate)) {
          addIssue(column.key, "Use a date like 2026-01-31.");
          break;
        }
        normalized[column.key] = candidate;
        break;
      }
      case "boolean": {
        if (typeof value !== "boolean") {
          addIssue(column.key, "That value should be true or false.");
          break;
        }
        normalized[column.key] = value;
        break;
      }
      case "select": {
        if (typeof value !== "string" || !(column.options ?? []).includes(value)) {
          addIssue(column.key, "Choose one of the available options.");
          break;
        }
        normalized[column.key] = value;
        break;
      }
      case "url": {
        if (typeof value !== "string" || !isValidUrl(value.trim())) {
          addIssue(column.key, "Enter a full http or https link.");
          break;
        }
        normalized[column.key] = value.trim();
        break;
      }
      default: {
        addIssue(column.key, "That column type isn't supported.");
      }
    }
  }

  if (messages.length > 0) {
    throw new ValidationError(messages[0] ?? "Check the highlighted cells.", issues);
  }

  return normalized;
}
