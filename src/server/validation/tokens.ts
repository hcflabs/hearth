import { z } from "zod";
import {
  MAX_TOKEN_SCOPES,
  canonicalizeScopeValue,
  type ApiTokenScope,
} from "@/server/auth/scopes";

export const tokenScopeSchema = z
  .string()
  .transform((value) => value.trim().toLowerCase())
  .refine((value) => canonicalizeScopeValue(value) !== null, {
    message: "Use read:<type> or write:<type>, like read:item or write:all.",
  })
  .transform((value) => canonicalizeScopeValue(value) as ApiTokenScope);

export const createTokenSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give this key a name.")
    .max(100, "Keep the name under 100 characters."),
  scopes: z
    .array(tokenScopeSchema)
    .min(1, "Pick at least one scope, or omit scopes for read-only.")
    .max(MAX_TOKEN_SCOPES, `Use at most ${MAX_TOKEN_SCOPES} scopes.`)
    .nullable()
    .optional()
    .transform((value) => {
      const scopes = value ?? (["read:all"] as ApiTokenScope[]);
      return [...new Set(scopes)];
    }),
  propertyId: z.string().trim().min(1).nullable().optional(),
  expiresAt: z.union([z.string(), z.date(), z.null()]).optional(),
});

export type CreateTokenSchema = z.infer<typeof createTokenSchema>;
