import { z } from "zod";

const roleSchema = z.enum(["user", "admin"]);

const nameSchema = z
  .string()
  .trim()
  .min(1, "Tell us their name.")
  .max(160, "Keep the name under 160 characters.");

const emailSchema = z.email("Enter a valid email address.");

const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(200, "Keep the password under 200 characters.");

export const adminCreateUserSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  role: roleSchema.optional().default("user"),
});

export const adminUpdateUserSchema = z
  .object({
    role: roleSchema.optional(),
    banned: z.boolean().optional(),
    banReason: z.string().trim().max(500).optional(),
    password: passwordSchema.optional(),
  })
  .refine(
    (value) =>
      value.role !== undefined ||
      value.banned !== undefined ||
      value.password !== undefined,
    { message: "Nothing to update." },
  );

export type AdminCreateUserSchema = z.infer<typeof adminCreateUserSchema>;
export type AdminUpdateUserSchema = z.infer<typeof adminUpdateUserSchema>;
