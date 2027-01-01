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

export const roomMediaCategorySchema = z.enum(["inspiration", "other"]);

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const MAX_URL_LENGTH = 2048;

const nullableText = (max: number) =>
  z
    .union([
      z.string().trim().max(max, `Keep it under ${max} characters.`),
      z.null(),
    ])
    .optional();

const optionalPaintHex = z
  .union([
    z.string().trim().regex(HEX_COLOR_PATTERN, "Use a six-digit hex colour like #A7B39A."),
    z.null(),
  ])
  .optional();

const optionalUuid = z
  .union([z.uuid("Choose a valid project."), z.null()])
  .optional();

const httpUrlSchema = z
  .string()
  .trim()
  .min(1, "Enter a web link.")
  .max(MAX_URL_LENGTH, "That link is a little too long.")
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "Enter a web link starting with http:// or https://.");

const roomFields = {
  name: z
    .string()
    .trim()
    .min(1, "Give this room a name.")
    .max(120, "That room name is a little too long."),
  roomType: roomTypeSchema.optional(),
  notes: nullableText(5000),
  paintColor: nullableText(120),
  paintColorHex: optionalPaintHex,
  paintBrand: nullableText(120),
  paintFinish: nullableText(120),
  paintCode: nullableText(64),
  sortOrder: z.number().int().min(0).max(1_000_000).optional(),
};

export const createRoomSchema = z.object(roomFields);

export const updateRoomSchema = z
  .object({
    ...roomFields,
    name: roomFields.name.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
    path: ["form"],
  });

const designEntryFields = {
  title: z
    .string()
    .trim()
    .min(1, "Give this design entry a title.")
    .max(160, "That title is a little too long."),
  description: nullableText(5000),
  status: roomChangeStatusSchema.optional(),
  projectId: optionalUuid,
};

export const createDesignEntrySchema = z.object(designEntryFields);

export const updateDesignEntrySchema = z
  .object({
    ...designEntryFields,
    title: designEntryFields.title.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
    path: ["form"],
  });

export const createRoomProjectLinkSchema = z
  .object({
    projectId: optionalUuid,
    url: z.union([httpUrlSchema, z.null()]).optional(),
    title: nullableText(200),
  })
  .superRefine((value, ctx) => {
    const hasProject = typeof value.projectId === "string" && value.projectId.length > 0;
    const hasUrl = typeof value.url === "string" && value.url.length > 0;
    if (hasProject === hasUrl) {
      ctx.addIssue({
        code: "custom",
        path: ["form"],
        message: "Choose either an internal project or an external link.",
      });
    }
  });

export const updateRoomMediaSchema = z
  .object({
    caption: nullableText(500),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
    path: ["form"],
  });

export const roomListQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  roomType: roomTypeSchema.optional(),
  includeArchived: z.boolean().optional(),
});

export const designEntryListQuerySchema = z.object({
  status: roomChangeStatusSchema.optional(),
  includeArchived: z.boolean().optional(),
});

export const roomMediaListQuerySchema = z.object({
  category: roomMediaCategorySchema.optional(),
  includeArchived: z.boolean().optional(),
});
