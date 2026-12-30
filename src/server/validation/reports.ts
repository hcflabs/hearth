import { z } from "zod";
import { itemStatusSchema } from "./items";

const booleanParam = z
  .enum(["true", "false"])
  .transform((value) => value === "true");

export const insuranceReportQuerySchema = z.object({
  locationId: z.string().uuid("Choose a valid location.").optional(),
  categoryId: z.string().uuid("Choose a valid category.").optional(),
  status: itemStatusSchema.optional(),
  missingDocuments: booleanParam.optional(),
  groupBy: z.enum(["currency", "category", "location"]).optional(),
  format: z.enum(["json", "csv"]).optional(),
});

export type InsuranceReportQuery = z.infer<typeof insuranceReportQuerySchema>;
