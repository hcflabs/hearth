import { z } from "zod";

export const tokenScopeSchema = z.enum(["read", "write"]);

export const createTokenSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give this key a name.")
    .max(100, "Keep the name under 100 characters."),
  scopes: z
    .array(tokenScopeSchema)
    .min(1, "Pick at least one of read or write.")
    .max(2, "Scopes can only be read, write, or both."),
  propertyId: z.string().trim().min(1).nullable().optional(),
  expiresAt: z.union([z.string(), z.date(), z.null()]).optional(),
});

export type CreateTokenSchema = z.infer<typeof createTokenSchema>;
