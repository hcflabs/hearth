import { z } from "zod";

export const roomTypeSchema = z.enum([
  "living_room",
  "bedroom",
  "kitchen",
  "dining_room",
  "bathroom",
  "office",
  "hallway",
  "laundry",
  "garage",
  "basement",
  "attic",
  "outdoor",
  "other",
]);

export const roomChangeStatusSchema = z.enum(["dreaming", "planned", "in_progress", "done"]);

const optionalNullableText = z.union([z.string(), z.null()]).optional();

const paintColorHexSchema = z
  .union([
    z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit hex colour like #A7B39A."),
    z.null(),
  ])
  .optional();

export const createRoomSchema = z.object({
  name: z.string().trim().min(1, "Give this room a name.").max(120, "That room name is a little too long."),
  roomType: roomTypeSchema.optional(),
  notes: optionalNullableText,
  paintColor: optionalNullableText,
  paintColorHex: paintColorHexSchema,
  paintBrand: optionalNullableText,
  paintFinish: optionalNullableText,
  paintCode: optionalNullableText,
});

export const updateRoomSchema = createRoomSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });

export const linkRoomProjectSchema = z.object({
  projectId: z.string().uuid("Choose a valid project."),
});

export const createRoomChangeSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Give this change a short title.")
    .max(160, "That title is a little too long."),
  description: optionalNullableText,
  status: roomChangeStatusSchema.optional(),
  projectId: z.string().uuid("Choose a valid project.").nullable().optional(),
});

export const updateRoomChangeSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Give this change a short title.")
      .max(160, "That title is a little too long.")
      .optional(),
    description: optionalNullableText,
    status: roomChangeStatusSchema.optional(),
    projectId: z.string().uuid("Choose a valid project.").nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });
