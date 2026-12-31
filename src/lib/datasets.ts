import type { DatasetColumn } from "@/server/db/schema/datasets";

export type DatasetColumnType = DatasetColumn["type"];
export type CellInputValue = string | boolean;

export type CellInputType = "text" | "number" | "date" | "checkbox" | "url";

export const DATASET_COLUMN_TYPE_OPTIONS: { value: DatasetColumnType; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
  { value: "boolean", label: "Yes / No" },
  { value: "select", label: "Choose one" },
  { value: "url", label: "Link" },
];

export function datasetColumnTypeLabel(type: string | null | undefined): string {
  return (
    DATASET_COLUMN_TYPE_OPTIONS.find((option) => option.value === type)?.label ?? "Text"
  );
}

/** Native input control to use for a column type inside the grid and row sheet. */
export function cellInputType(type: DatasetColumnType): CellInputType {
  switch (type) {
    case "number":
      return "number";
    case "date":
      return "date";
    case "boolean":
      return "checkbox";
    case "url":
      return "url";
    default:
      return "text";
  }
}

function dateOnly(value: unknown): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    return /^\d{4}-\d{2}-\d{2}/.test(trimmed) ? trimmed.slice(0, 10) : trimmed;
  }
  return "";
}

/** Readable cell text for the grid: booleans as Yes/No, dates as yyyy-MM-dd, blanks empty. */
export function formatCellValue(value: unknown, type: DatasetColumnType): string {
  if (value === null || value === undefined) return "";
  switch (type) {
    case "boolean":
      return value === true || value === "true" ? "Yes" : "No";
    case "date":
      return dateOnly(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? String(value) : String(value);
    default:
      return String(value);
  }
}

/** Converts a stored cell value into the state used by an inline editor. */
export function toCellInputValue(value: unknown, type: DatasetColumnType): CellInputValue {
  if (type === "boolean") return value === true || value === "true";
  if (value === null || value === undefined) return "";
  if (type === "date") return dateOnly(value);
  return String(value);
}

/**
 * Converts raw editor input back into the typed value sent to the API.
 * Blank inputs become null so optional columns stay empty and required
 * columns surface a gentle server-side validation message.
 */
export function parseCellInput(raw: CellInputValue, type: DatasetColumnType): unknown {
  if (type === "boolean") return raw === true || raw === "true";
  const text = String(raw).trim();
  if (text === "") return null;
  if (type === "number") {
    const numeric = Number(text);
    // Leave non-numeric input as text so the API returns its friendly message.
    return Number.isFinite(numeric) ? numeric : text;
  }
  return text;
}

/** Builds the complete row payload expected by the row create/update endpoints. */
export function buildRowPayload(
  columns: DatasetColumn[],
  draft: Record<string, CellInputValue>,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const column of columns) {
    const raw = draft[column.key] ?? (column.type === "boolean" ? false : "");
    payload[column.key] = parseCellInput(raw, column.type);
  }
  return payload;
}

/** Converts an existing row's data into an editable draft keyed by column. */
export function rowToDraft(
  columns: DatasetColumn[],
  data: Record<string, unknown>,
): Record<string, CellInputValue> {
  const draft: Record<string, CellInputValue> = {};
  for (const column of columns) {
    draft[column.key] = toCellInputValue(data[column.key], column.type);
  }
  return draft;
}

export interface DatasetColumnIssue {
  index: number;
  key?: string;
  message: string;
}

/**
 * Pulls per-column issues out of the API issues map. Column saves may report
 * paths like `0.key` or `columns.0.key`; both are mapped back to row indexes.
 */
export function columnIssuesFromApi(
  issues: Record<string, string[]> | undefined,
  columnCount: number,
): { byIndex: Record<number, Record<string, string>>; general: string[] } {
  const byIndex: Record<number, Record<string, string>> = {};
  const general: string[] = [];
  if (!issues) return { byIndex, general };

  for (const [path, messages] of Object.entries(issues)) {
    const firstMessage = messages[0];
    if (!firstMessage) continue;
    const parts = path.split(".");
    const numericIndex = parts.findIndex((part) => /^\d+$/.test(part));
    if (numericIndex !== -1) {
      const index = Number(parts[numericIndex]);
      if (Number.isInteger(index) && index >= 0 && index < columnCount) {
        const field = parts[numericIndex + 1] ?? "row";
        byIndex[index] = { ...(byIndex[index] ?? {}), [field]: firstMessage };
        continue;
      }
    }
    general.push(firstMessage);
  }

  return { byIndex, general };
}

/** Maps a row validation issues map onto a single column's first message. */
export function fieldIssues(issues: Record<string, string[]> | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!issues) return result;
  for (const [field, messages] of Object.entries(issues)) {
    if (messages?.[0]) result[field] = messages[0];
  }
  return result;
}
