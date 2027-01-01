import { z } from "zod";
import {
  MAX_BOOKLET_METRICS,
  MAX_BOOKLET_OWNER_NOTE_ENTRIES,
  MAX_BOOKLET_ROOMS,
  SHAREABLE_DESIGN_FIELDS,
} from "./share-booklet";

const TITLE_MAX = 200;
const INTRO_MAX = 5000;
const NOTE_TITLE_MAX = 160;
const NOTE_BODY_MAX = 5000;

const titleSchema = z
  .string()
  .trim()
  .min(1, "Give this booklet a title.")
  .max(TITLE_MAX, "That title is a little too long.");

const localeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/, "Use a locale like en-US.");

const roomIdsSchema = z
  .array(z.uuid("Choose a valid room."))
  .max(MAX_BOOKLET_ROOMS, "That's a lot of rooms for one booklet.")
  .refine((ids) => new Set(ids).size === ids.length, "Choose each room once.");

const metricIdsSchema = z
  .array(z.uuid("Choose a valid metric."))
  .max(MAX_BOOKLET_METRICS, "That's a lot of metrics for one booklet.")
  .refine((ids) => new Set(ids).size === ids.length, "Choose each metric once.");

const designFieldsSchema = z
  .array(z.enum(SHAREABLE_DESIGN_FIELDS))
  .max(SHAREABLE_DESIGN_FIELDS.length, "That's more design fields than exist.")
  .refine((fields) => new Set(fields).size === fields.length, "Choose each room design field once.");

const ownerNoteEntrySchema = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1, "Give this note a title.")
    .max(NOTE_TITLE_MAX, "That note title is a little too long."),
  body: z
    .string()
    .trim()
    .min(1, "Add the note text.")
    .max(NOTE_BODY_MAX, "That note is a little too long."),
});

const ownerNotesInputSchema = z.strictObject({
  intro: z
    .string()
    .trim()
    .max(INTRO_MAX, "That intro is a little too long.")
    .nullable()
    .optional(),
  entries: z
    .array(ownerNoteEntrySchema)
    .max(MAX_BOOKLET_OWNER_NOTE_ENTRIES, "That's a lot of notes.")
    .optional(),
});

const bookletFields = {
  title: titleSchema,
  locale: localeSchema.optional(),
  roomIds: roomIdsSchema.optional(),
  roomDesignFields: designFieldsSchema.optional(),
  metricIds: metricIdsSchema.optional(),
  includeOwnerNotes: z.boolean().optional(),
  ownerNotes: ownerNotesInputSchema.nullable().optional(),
};

export const createBookletDraftSchema = z.strictObject(bookletFields);

export const updateBookletDraftSchema = z
  .strictObject({
    title: titleSchema.optional(),
    locale: localeSchema.optional(),
    roomIds: roomIdsSchema.optional(),
    roomDesignFields: designFieldsSchema.optional(),
    metricIds: metricIdsSchema.optional(),
    includeOwnerNotes: z.boolean().optional(),
    ownerNotes: ownerNotesInputSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });

const optionalPreviewTitle = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z
    .string()
    .trim()
    .max(TITLE_MAX, "That title is a little too long.")
    .optional(),
);

export const previewBookletSchema = z.strictObject({
  title: optionalPreviewTitle,
  locale: localeSchema.optional(),
  roomIds: roomIdsSchema.optional(),
  roomDesignFields: designFieldsSchema.optional(),
  metricIds: metricIdsSchema.optional(),
  includeOwnerNotes: z.boolean().optional(),
  ownerNotes: ownerNotesInputSchema.nullable().optional(),
});

export type CreateBookletDraftInput = z.infer<typeof createBookletDraftSchema>;
export type UpdateBookletDraftInput = z.infer<typeof updateBookletDraftSchema>;
export type PreviewBookletInput = z.infer<typeof previewBookletSchema>;
export type OwnerNotesInput = z.infer<typeof ownerNotesInputSchema>;
