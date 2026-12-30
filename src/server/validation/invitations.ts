import { z } from "zod";
import { propertyRoleSchema } from "./properties";

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter an email address.")
  .max(254, "That email address is too long.")
  .refine((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), {
    message: "Enter a valid email address.",
  });

export const createInvitationSchema = z.object({
  email: emailSchema,
  role: propertyRoleSchema,
});

export const acceptInvitationSchema = z.object({
  name: z.string().trim().min(1, "Tell us your name.").max(160, "That name is a little too long."),
  password: z
    .string()
    .min(8, "Use at least 8 characters for your password.")
    .max(200, "That password is too long."),
  email: emailSchema.optional(),
});
