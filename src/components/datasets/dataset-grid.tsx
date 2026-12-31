"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Columns3,
  Database,
  Plus,
  Search,
  X,
} from "lucide-react";
import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type FilterFn,
  type Row,
} from "@tanstack/react-table";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  buildRowPayload,
  cellInputType,
  fieldIssues,
  formatCellValue,
  rowToDraft,
  toCellInputValue,
  type CellInputValue,
} from "@/lib/datasets";
import type { DatasetColumn } from "@/server/db/schema/datasets";
import type { DatasetRowRecord } from "./row-sheet";
import { RowSheet } from "./row-sheet";
import { ColumnEditorSheet } from "./column-editor";
import Link from "next/link";

const features = tableFeatures({
  rowSortingFeature,
  rowPaginationFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
});

type GridRow = DatasetRowRecord;
type GridFeatures = typeof features;

const helper = createColumnHelper<GridFeatures, GridRow>();

const PAGE_SIZES = [10, 25, 50];
const NONE_VALUE = "__none__";
const ACTIONS_COLUMN_ID = "__row__";

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || value === "";
}

function compareDatasetValues(a: unknown, b: unknown): number {
  const aBlank = isBlank(a);
  const bBlank = isBlank(b);
  if (aBlank && bBlank) return 0;
  if (aBlank) return 1;
  if (bBlank) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

const datasetSortFn = (
  rowA: Row<GridFeatures, GridRow>,
  rowB: Row<GridFeatures, GridRow>,
  columnId: string,
): number => compareDatasetValues(rowA.getValue(columnId), rowB.getValue(columnId));

function emptyDraft(columns: DatasetColumn[]): Record<string, CellInputValue> {
  const draft: Record<string, CellInputValue> = {};
  for (const column of columns) {
    draft[column.key] = column.type === "boolean" ? false : "";
  }
  return draft;
}

interface DatasetGridProps {
  datasetId: string;
  datasetName: string;
  propertySlug: string;
  columns: DatasetColumn[];
  rows: GridRow[];
  rowCount: number;
  canWrite: boolean;
}

interface EditingCell {
  rowId: string;
  key: string;
}

function SortIcon({ sorted }: { sorted: false | "asc" | "desc" }) {
  if (sorted === "asc") return <ArrowUp className="size-3.5 text-primary" aria-hidden />;
  if (sorted === "desc") return <ArrowDown className="size-3.5 text-primary" aria-hidden />;
  return <ArrowUpDown className="size-3.5 opacity-35" aria-hidden />;
}

/**
 * Typed dataset grid: inline cell editing, add-row row, search, sort,
 * pagination, row sheet, and the column editor — all wired to the API.
 */
export function DatasetGrid({
  datasetId,
  datasetName,
  propertySlug,
  columns,
  rows,
  rowCount,
  canWrite,
}: DatasetGridProps) {
  const router = useRouter();
  const [rowsSnapshot, setRowsSnapshot] = useState(rows);
  const [localRows, setLocalRows] = useState<GridRow[]>(rows);
  const [editing, setEditing] = useState<EditingCell | null>(null);
  const [editDraft, setEditDraft] = useState<CellInputValue>("");
  const [cellErrors, setCellErrors] = useState<Record<string, Record<string, string>>>({});
  const [newRowOpen, setNewRowOpen] = useState(false);
  const [newRowDraft, setNewRowDraft] = useState<Record<string, CellInputValue>>(() =>
    emptyDraft(columns),
  );
  const [newRowErrors, setNewRowErrors] = useState<Record<string, string>>({});
  const [newRowSaving, setNewRowSaving] = useState(false);
  const [sheetRowId, setSheetRowId] = useState<string | null>(null);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [gridError, setGridError] = useState("");
  const committingRef = useRef(false);

  // Sync fresh server rows into local state during render when props change.
  if (rows !== rowsSnapshot) {
    setRowsSnapshot(rows);
    setLocalRows(rows);
  }

  const tableColumns = useMemo(
    () => [
      ...columns.map((column) =>
        helper.accessor((row: GridRow) => row.data[column.key], {
          id: column.key,
          header: column.label,
          sortFn: datasetSortFn,
          enableSorting: true,
          enableGlobalFilter: true,
        }),
      ),
      helper.display({
        id: ACTIONS_COLUMN_ID,
        header: "",
        enableSorting: false,
        enableGlobalFilter: false,
      }),
    ],
    [columns],
  );

  const globalFilterFn = useMemo<FilterFn<GridFeatures, GridRow>>(() => {
    const byKey = new Map(columns.map((column) => [column.key, column]));
    return (row, columnId, filterValue) => {
      const query = String(filterValue ?? "").trim().toLowerCase();
      if (!query) return true;
      const column = byKey.get(columnId);
      const value = column
        ? formatCellValue(row.original.data[column.key], column.type)
        : String(row.getValue(columnId) ?? "");
      return value.toLowerCase().includes(query);
    };
  }, [columns]);

  const table = useTable({
    features,
    columns: tableColumns,
    data: localRows,
    globalFilterFn,
    initialState: { pagination: { pageIndex: 0, pageSize: 10 } },
  });

  const searchValue = String(table.state.globalFilter ?? "");
  const pagination = table.state.pagination;
  const pageRows = table.getRowModel().rows;
  const selectedRow = sheetRowId
    ? localRows.find((row) => row.id === sheetRowId) ?? null
    : null;
  const filteredRows = table.getFilteredRowModel().rows.length;
  const pageStart = filteredRows === 0 ? 0 : pagination.pageIndex * pagination.pageSize + 1;
  const pageEnd = Math.min(filteredRows, (pagination.pageIndex + 1) * pagination.pageSize);

  function clearMessages() {
    setNotice("");
    setGridError("");
  }

  function startCellEdit(row: GridRow, column: DatasetColumn) {
    clearMessages();
    setEditing({ rowId: row.id, key: column.key });
    setEditDraft(toCellInputValue(row.data[column.key], column.type));
  }

  async function saveCell(row: GridRow, column: DatasetColumn, rawValue: CellInputValue) {
    const initialValue = toCellInputValue(row.data[column.key], column.type);
    if (rawValue === initialValue) {
      setEditing(null);
      return;
    }
    if (committingRef.current) return;
    committingRef.current = true;
    clearMessages();

    try {
      const payload = buildRowPayload(columns, {
        ...rowToDraft(columns, row.data),
        [column.key]: rawValue,
      });
      const response = await fetch(`/api/v1/datasets/${datasetId}/rows/${row.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: payload }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string; issues?: Record<string, string[]> };
        };
        const issues = fieldIssues(body.error?.issues);
        if (Object.keys(issues).length > 0) {
          setCellErrors((current) => ({
            ...current,
            [row.id]: { ...(current[row.id] ?? {}), ...issues },
          }));
        }
        setGridError(
          body.error?.message ?? "That didn't save. Check the highlighted cells and try again.",
        );
        if (!issues[column.key]) setEditing(null);
        return;
      }

      const body = (await response.json()) as {
        row?: { id: string; data: Record<string, unknown>; externalId: string | null };
      };
      if (body.row) {
        const updated = body.row;
        setLocalRows((current) =>
          current.map((item) =>
            item.id === row.id
              ? { ...item, data: updated.data, externalId: updated.externalId }
              : item,
          ),
        );
      }
      setCellErrors((current) => {
        const next = { ...current };
        delete next[row.id];
        return next;
      });
      setEditing(null);
      setNotice("Saved.");
      router.refresh();
    } catch {
      setGridError("That didn't save. Try again.");
    } finally {
      committingRef.current = false;
    }
  }

  async function saveNewRow() {
    setNewRowSaving(true);
    clearMessages();
    try {
      const response = await fetch(`/api/v1/datasets/${datasetId}/rows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: buildRowPayload(columns, newRowDraft) }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string; issues?: Record<string, string[]> };
        };
        setNewRowErrors(fieldIssues(body.error?.issues));
        setGridError(
          body.error?.message ?? "That row didn't save. Check the highlighted cells and try again.",
        );
        return;
      }
      const body = (await response.json()) as {
        row?: { id: string; data: Record<string, unknown>; externalId: string | null };
      };
      if (body.row) {
        const created = body.row;
        setLocalRows((current) => [
          ...current,
          { id: created.id, data: created.data, externalId: created.externalId },
        ]);
      }
      setNewRowOpen(false);
      setNewRowDraft(emptyDraft(columns));
      setNewRowErrors({});
      setNotice("Row added.");
      router.refresh();
    } catch {
      setGridError("That row didn't save. Try again.");
    } finally {
      setNewRowSaving(false);
    }
  }

  function renderInlineEditor(row: GridRow, column: DatasetColumn, message?: string) {
    const inputId = `cell-${row.id}-${column.key}`;
    if (column.type === "boolean") {
      return (
        <div className="px-1.5 py-1">
          <Checkbox
            id={inputId}
            checked={editDraft === true}
            onCheckedChange={(checked) => {
              const next = checked === true;
              setEditDraft(next);
              void saveCell(row, column, next);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") setEditing(null);
            }}
          />
          {message ? <p className="mt-1 text-xs text-destructive">{message}</p> : null}
        </div>
      );
    }
    if (column.type === "select") {
      const options = column.options ?? [];
      const items = [
        ...(column.required ? [] : [{ value: NONE_VALUE, label: "Not set" }]),
        ...options.map((option) => ({ value: option, label: option })),
      ];
      return (
        <div>
          <Select
            items={items}
            value={editDraft === "" ? NONE_VALUE : String(editDraft)}
            onValueChange={(next) => {
              if (typeof next !== "string") return;
              const nextValue = next === NONE_VALUE ? "" : next;
              setEditDraft(nextValue);
              void saveCell(row, column, nextValue);
            }}
          >
            <SelectTrigger
              id={inputId}
              className="h-8 w-full min-w-[120px]"
              aria-invalid={Boolean(message)}
            >
              <SelectValue>
                {editDraft === "" ? "Not set" : String(editDraft)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {!column.required ? (
                <SelectItem value={NONE_VALUE}>Not set</SelectItem>
              ) : null}
              {options.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {message ? <p className="mt-1 text-xs text-destructive">{message}</p> : null}
        </div>
      );
    }

    return (
      <div>
        <Input
          id={inputId}
          autoFocus
          type={cellInputType(column.type)}
          value={String(editDraft)}
          className="h-8 min-w-[110px]"
          aria-invalid={Boolean(message)}
          aria-label={`Edit ${column.label}`}
          onChange={(event) => setEditDraft(event.target.value)}
          onBlur={() => void saveCell(row, column, editDraft)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
            if (event.key === "Escape") {
              setEditing(null);
            }
          }}
        />
        {message ? <p className="mt-1 text-xs text-destructive">{message}</p> : null}
      </div>
    );
  }

  function renderNewRowCell(column: DatasetColumn) {
    const value = newRowDraft[column.key] ?? (column.type === "boolean" ? false : "");
    const message = newRowErrors[column.key];
    const inputId = `new-row-${column.key}`;

    if (column.type === "boolean") {
      return (
        <div>
          <label className="flex min-h-8 items-center gap-2 px-1.5 text-sm text-foreground">
            <Checkbox
              id={inputId}
              checked={value === true}
              aria-invalid={Boolean(message)}
              onCheckedChange={(checked) =>
                setNewRowDraft((current) => ({ ...current, [column.key]: checked === true }))
              }
            />
            {value === true ? "Yes" : "No"}
          </label>
          {message ? <p className="mt-1 text-xs text-destructive">{message}</p> : null}
        </div>
      );
    }

    if (column.type === "select") {
      const options = column.options ?? [];
      const items = [
        ...(column.required ? [] : [{ value: NONE_VALUE, label: "Not set" }]),
        ...options.map((option) => ({ value: option, label: option })),
      ];
      return (
        <div>
          <Select
            items={items}
            value={value === "" ? NONE_VALUE : String(value)}
            onValueChange={(next) => {
              if (typeof next !== "string") return;
              setNewRowDraft((current) => ({
                ...current,
                [column.key]: next === NONE_VALUE ? "" : next,
              }));
            }}
          >
            <SelectTrigger
              id={inputId}
              className="h-8 w-full min-w-[120px]"
              aria-invalid={Boolean(message)}
            >
              <SelectValue>{value === "" ? "Not set" : String(value)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {!column.required ? (
                <SelectItem value={NONE_VALUE}>Not set</SelectItem>
              ) : null}
              {options.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {message ? <p className="mt-1 text-xs text-destructive">{message}</p> : null}
        </div>
      );
    }

    return (
      <div>
        <Input
          id={inputId}
          type={cellInputType(column.type)}
          value={String(value)}
          className="h-8 min-w-[110px]"
          aria-invalid={Boolean(message)}
          aria-label={column.label}
          placeholder={column.type === "date" ? "2026-01-31" : undefined}
          onChange={(event) => {
            const next = event.target.value;
            setNewRowDraft((current) => ({ ...current, [column.key]: next }));
            setNewRowErrors((current) => {
              if (!current[column.key]) return current;
              const copy = { ...current };
              delete copy[column.key];
              return copy;
            });
          }}
        />
        {message ? <p className="mt-1 text-xs text-destructive">{message}</p> : null}
      </div>
    );
  }

  return (
    <section className="mt-8 space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={searchValue}
            placeholder="Search rows"
            aria-label="Search rows"
            className="h-9 pr-8 pl-8"
            onChange={(event) => table.setGlobalFilter(event.target.value)}
          />
          {searchValue ? (
            <button
              type="button"
              aria-label="Clear search"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:text-foreground"
              onClick={() => table.setGlobalFilter("")}
            >
              <X className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>

        {canWrite ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-9 gap-1.5 px-3"
              onClick={() => {
                clearMessages();
                setColumnsOpen(true);
              }}
            >
              <Columns3 className="size-4" aria-hidden />
              Columns
            </Button>
            <Button
              type="button"
              className="h-9 gap-1.5 px-3.5"
              onClick={() => {
                clearMessages();
                setNewRowErrors({});
                setNewRowOpen(true);
              }}
            >
              <Plus className="size-4" aria-hidden />
              Add row
            </Button>
          </div>
        ) : null}
      </div>

      {gridError ? (
        <p
          role="alert"
          className="rounded-[0.625rem] bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {gridError}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-[0.625rem] bg-success/10 px-3 py-2 text-sm text-success">
          {notice}
        </p>
      ) : null}

      {localRows.length === 0 && !newRowOpen ? (
        <div className="rounded-[1rem] bg-card p-8 text-center ring-1 ring-foreground/10">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Database className="size-5" strokeWidth={1.5} aria-hidden />
          </div>
          <h2 className="mt-4 font-heading text-xl font-semibold text-foreground">No rows yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            Add your first row here, or bring a list in from a CSV file.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            {canWrite ? (
              <Button
                type="button"
                className="h-9 gap-1.5 px-4"
                onClick={() => {
                  clearMessages();
                  setNewRowErrors({});
                  setNewRowOpen(true);
                }}
              >
                <Plus className="size-4" aria-hidden />
                Add row
              </Button>
            ) : null}
            <Link
              href={`/p/${propertySlug}/datasets/${datasetId}?import=csv`}
              className={buttonVariants({ variant: "outline", className: "h-9 px-4" })}
            >
              Import from CSV
            </Link>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-[1rem] bg-card ring-1 ring-foreground/10">
          <div className="overflow-x-auto">
            <table className="w-full caption-bottom text-sm">
              <thead className="bg-muted/35">
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr key={headerGroup.id} className="border-b border-border/70">
                    {headerGroup.headers.map((header) => {
                      const isActions = header.column.id === ACTIONS_COLUMN_ID;
                      const sorted = header.column.getIsSorted();
                      return (
                        <th
                          key={header.id}
                          scope="col"
                          className={
                            isActions
                              ? "h-11 w-12 px-2 text-right align-middle"
                              : "h-11 px-3 text-left align-middle text-xs font-medium tracking-[0.04em] whitespace-nowrap text-muted-foreground"
                          }
                        >
                          {header.isPlaceholder ? null : isActions ? (
                            <span className="sr-only">Row details</span>
                          ) : (
                            <button
                              type="button"
                              className="flex items-center gap-1.5 rounded-[0.375rem] text-foreground/80 transition-colors hover:text-foreground"
                              onClick={header.column.getToggleSortingHandler()}
                            >
                              {header.column.columnDef.header as string}
                              <SortIcon sorted={sorted} />
                            </button>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {pageRows.length === 0 && localRows.length > 0 ? (
                  <tr>
                    <td
                      colSpan={columns.length + 1}
                      className="px-4 py-10 text-center text-sm text-muted-foreground"
                    >
                      <p>No rows match that search.</p>
                      <button
                        type="button"
                        className="mt-2 text-sm text-primary underline underline-offset-4"
                        onClick={() => table.setGlobalFilter("")}
                      >
                        Clear search
                      </button>
                    </td>
                  </tr>
                ) : null}

                {pageRows.map((row) => {
                  const gridRow = row.original;
                  const selected = sheetRowId === gridRow.id;
                  const rowErrors = cellErrors[gridRow.id] ?? {};
                  return (
                    <tr
                      key={gridRow.id}
                      data-state={selected ? "selected" : undefined}
                      className="border-b border-border/60 align-top transition-colors last:border-0 hover:bg-accent/40 data-[state=selected]:bg-accent/60"
                    >
                      {columns.map((column) => {
                        const value = gridRow.data[column.key];
                        const error = rowErrors[column.key];
                        const isEditing =
                          editing?.rowId === gridRow.id && editing.key === column.key;
                        return (
                          <td key={column.key} className="max-w-[280px] px-2 py-1.5 align-top">
                            {isEditing ? (
                              renderInlineEditor(gridRow, column, error)
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  if (canWrite) startCellEdit(gridRow, column);
                                  else setSheetRowId(gridRow.id);
                                }}
                                className={[
                                  "flex min-h-9 w-full items-center rounded-[0.5rem] px-2 py-1 text-left text-sm transition-colors",
                                  canWrite ? "hover:bg-accent/70" : "hover:bg-accent/40",
                                  column.type === "number" ? "tabular-nums" : "",
                                  error ? "bg-destructive/5 ring-1 ring-destructive/30" : "",
                                ].join(" ")}
                              >
                                <span
                                  className={[
                                    "line-clamp-1",
                                    column.type === "url" && value
                                      ? "text-primary underline underline-offset-4"
                                      : "",
                                    isBlank(value) ? "text-muted-foreground" : "",
                                  ].join(" ")}
                                >
                                  {formatCellValue(value, column.type) || "—"}
                                </span>
                              </button>
                            )}
                            {error && !isEditing ? (
                              <p className="mt-1 px-2 text-xs text-destructive">{error}</p>
                            ) : null}
                          </td>
                        );
                      })}
                      <td className="px-2 py-1.5 text-right align-top">
                        <button
                          type="button"
                          aria-label={`Open details for ${datasetName} row`}
                          className="inline-flex size-8 items-center justify-center rounded-[0.5rem] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                          onClick={() => setSheetRowId(gridRow.id)}
                        >
                          <ChevronRight className="size-4" aria-hidden />
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {newRowOpen ? (
                  <tr className="border-t border-border/70 bg-muted/20 align-top">
                    {columns.map((column) => (
                      <td key={column.key} className="max-w-[280px] px-2 py-2 align-top">
                        {renderNewRowCell(column)}
                      </td>
                    ))}
                    <td className="px-2 py-2 align-top">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2"
                          disabled={newRowSaving}
                          onClick={() => {
                            setNewRowOpen(false);
                            setNewRowErrors({});
                            setNewRowDraft(emptyDraft(columns));
                            clearMessages();
                          }}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          className="h-8 px-3"
                          disabled={newRowSaving}
                          onClick={() => void saveNewRow()}
                        >
                          {newRowSaving ? "Saving..." : "Save"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 px-4 py-3 text-sm text-muted-foreground">
            <p className="tabular-nums">
              {filteredRows === 0
                ? "No rows to show"
                : `Showing ${pageStart}–${pageEnd} of ${filteredRows}`}
            </p>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs">
                <span>Rows per page</span>
                <Select
                  items={PAGE_SIZES.map((size) => ({
                    value: String(size),
                    label: String(size),
                  }))}
                  value={String(pagination.pageSize)}
                  onValueChange={(next) => {
                    if (typeof next === "string") table.setPageSize(Number(next));
                  }}
                >
                  <SelectTrigger className="h-8 w-[72px]" aria-label="Rows per page">
                    <SelectValue>{String(pagination.pageSize)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZES.map((size) => (
                      <SelectItem key={size} value={String(size)}>
                        {String(size)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 px-2.5"
                  disabled={!table.getCanPreviousPage()}
                  onClick={() => table.previousPage()}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 px-2.5"
                  disabled={!table.getCanNextPage()}
                  onClick={() => table.nextPage()}
                >
                  Next
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {selectedRow ? (
        <RowSheet
          key={selectedRow.id}
          datasetId={datasetId}
          columns={columns}
          row={selectedRow}
          open
          onOpenChange={(open) => {
            if (!open) setSheetRowId(null);
          }}
          onSaved={(saved) => {
            setLocalRows((current) =>
              current.map((item) => (item.id === saved.id ? saved : item)),
            );
            setNotice("Saved.");
            router.refresh();
          }}
          onDeleted={(rowId) => {
            setLocalRows((current) => current.filter((item) => item.id !== rowId));
            setSheetRowId(null);
            setNotice("Row removed.");
            router.refresh();
          }}
        />
      ) : null}

      {columnsOpen ? (
        <ColumnEditorSheet
          open
          onOpenChange={setColumnsOpen}
          datasetId={datasetId}
          columns={columns}
          rowCount={rowCount}
          onSaved={() => setNotice("Columns saved.")}
        />
      ) : null}
    </section>
  );
}
