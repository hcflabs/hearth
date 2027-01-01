import { z } from "zod";
import type { RoomChangeStatus, RoomType } from "./types";

export type IssueMap = Record<string, string[]>;

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const optionalNullableText = (max: number) =>
  z.union([z.string().trim().max(max, "That is a little too long."), z.null()]);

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

export const roomStatusSchema = z.enum(["dreaming", "planned", "in_progress", "done"]);

export const roomFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give this room a name.")
    .max(120, "That room name is a little too long."),
  roomType: roomTypeSchema,
  notes: optionalNullableText(5000),
  paintColor: optionalNullableText(120),
  paintColorHex: z.union([
    z.string().trim().regex(HEX_COLOR_PATTERN, "Use a six-digit hex colour like #A7B39A."),
    z.null(),
  ]),
  paintBrand: optionalNullableText(120),
  paintFinish: optionalNullableText(120),
  paintCode: optionalNullableText(64),
});

export const designEntryFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Give this design entry a title.")
    .max(160, "That title is a little too long."),
  description: optionalNullableText(5000),
  status: roomStatusSchema,
  projectId: z.union([z.string().trim().regex(UUID_PATTERN, "Choose a valid project."), z.null()]),
});

export const projectLinkFormSchema = z
  .object({
    mode: z.enum(["internal", "external"]),
    projectId: z.string().trim(),
    url: z.string().trim(),
    title: z.string().trim().max(200, "That title is a little too long."),
  })
  .superRefine((value, ctx) => {
    if (value.mode === "internal") {
      if (!UUID_PATTERN.test(value.projectId)) {
        ctx.addIssue({
          code: "custom",
          path: ["projectId"],
          message: "Choose a project at this home.",
        });
      }
      return;
    }
    if (!value.url) {
      ctx.addIssue({ code: "custom", path: ["url"], message: "Enter a web link." });
      return;
    }
    try {
      const parsed = new URL(value.url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("scheme");
      }
    } catch {
      ctx.addIssue({
        code: "custom",
        path: ["url"],
        message: "Enter a web link starting with http:// or https://.",
      });
    }
  });

export const photoCaptionSchema = z.object({
  caption: optionalNullableText(500),
});

export function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function zodIssues(error: z.ZodError): IssueMap {
  const issues: IssueMap = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join(".") : "_form";
    issues[key] = [...(issues[key] ?? []), issue.message];
  }
  return issues;
}

export function parseIssues<T>(schema: z.ZodType<T>, input: unknown): { data?: T; issues: IssueMap } {
  const result = schema.safeParse(input);
  if (result.success) return { data: result.data, issues: {} };
  return { issues: zodIssues(result.error) };
}

export type ParsedRoomForm = {
  name: string;
  roomType: RoomType;
  notes: string | null;
  paintColor: string | null;
  paintColorHex: string | null;
  paintBrand: string | null;
  paintFinish: string | null;
  paintCode: string | null;
};

export type ParsedDesignEntryForm = {
  title: string;
  description: string | null;
  status: RoomChangeStatus;
  projectId: string | null;
};

export type ParsedProjectLinkForm = {
  mode: "internal" | "external";
  projectId: string;
  url: string;
  title: string;
};

/** Copies parsed form values into a plain input object with normalized blanks. */
export function normalizeRoomHex(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return HEX_COLOR_PATTERN.test(trimmed) ? trimmed.toUpperCase() : trimmed;
}
