import { z } from "zod";
import { createItemSchema } from "./items";

export const templateIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Choose a template.")
  .max(64, "That template id is a little too long.");

export const instantiateItemSchema = createItemSchema.extend({
  templateId: templateIdSchema,
});

export type InstantiateItemSchemaInput = z.infer<typeof instantiateItemSchema>;
