import { z } from "zod";
import { IMPORT_MODULES } from "@/server/services/importExport/csv";

export const importModuleSchema = z.enum(IMPORT_MODULES);

export const importConflictSchema = z.enum(["skip", "update"]);

export const importRequestSchema = z.object({
  module: importModuleSchema,
  csv: z.string().min(1, "Drop in a CSV file with a header row.").max(10_000_000),
  datasetId: z.string().uuid("Choose a valid dataset.").optional(),
  onConflict: importConflictSchema.optional(),
  previewToken: z.string().trim().min(1).max(512).optional(),
});

export const commitImportRequestSchema = importRequestSchema.extend({
  previewToken: z.string().trim().min(1, "Run the check first, then commit.").max(512),
});

export type ImportRequestInput = z.infer<typeof importRequestSchema>;
