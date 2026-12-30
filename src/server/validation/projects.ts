import { z } from "zod";

export const projectStatusSchema = z.enum([
  "planned",
  "active",
  "on_hold",
  "completed",
  "cancelled",
]);

export const projectPrioritySchema = z.enum(["low", "medium", "high", "urgent"]);

export const taskStatusSchema = z.enum(["todo", "in_progress", "blocked", "done"]);

const dateOnlySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-01-31.")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "That date doesn't look right.");

const nullableText = (max: number) =>
  z.union([z.string().trim().max(max), z.null()]).optional();

const optionalMoney = z
  .union([z.number().int().min(0).max(1_000_000_000_000), z.null()])
  .optional();

const optionalDateOnly = z.union([dateOnlySchema, z.null()]).optional();

const optionalAssigneeId = z
  .union([z.string().trim().min(1).max(200), z.null()])
  .optional();

const tagsSchema = z.array(z.string().trim().min(1).max(60)).max(50).optional();

export const createProjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give this project a name.")
    .max(200, "That name is a little too long."),
  description: nullableText(5000),
  status: projectStatusSchema.optional(),
  priority: projectPrioritySchema.optional(),
  budgetCents: optionalMoney,
  startDate: optionalDateOnly,
  targetDate: optionalDateOnly,
  tags: tagsSchema,
  externalId: nullableText(200),
});

export const updateProjectSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Give this project a name.")
      .max(200, "That name is a little too long.")
      .optional(),
    description: nullableText(5000),
    status: projectStatusSchema.optional(),
    priority: projectPrioritySchema.optional(),
    budgetCents: optionalMoney,
    startDate: optionalDateOnly,
    targetDate: optionalDateOnly,
    tags: tagsSchema,
    externalId: nullableText(200),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });

export const createTaskSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Give this task a name.")
    .max(200, "That title is a little too long."),
  description: nullableText(5000),
  status: taskStatusSchema.optional(),
  assigneeId: optionalAssigneeId,
  dueDate: optionalDateOnly,
  estimatedCostCents: optionalMoney,
  sortOrder: z.number().int().min(0).max(1_000_000).optional(),
});

export const updateTaskSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Give this task a name.")
      .max(200, "That title is a little too long.")
      .optional(),
    description: nullableText(5000),
    status: taskStatusSchema.optional(),
    assigneeId: optionalAssigneeId,
    dueDate: optionalDateOnly,
    estimatedCostCents: optionalMoney,
    sortOrder: z.number().int().min(0).max(1_000_000).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });

export const createExpenseSchema = z.object({
  description: z
    .string()
    .trim()
    .min(1, "Describe this expense.")
    .max(1000, "That description is a little too long."),
  amountCents: z.number().int().min(0).max(1_000_000_000_000),
  incurredOn: dateOnlySchema,
  category: nullableText(120),
  taskId: z.union([z.string().uuid(), z.null()]).optional(),
  attachmentId: z.union([z.string().uuid(), z.null()]).optional(),
});

export const projectStatusFilterSchema = projectStatusSchema;
export const projectPriorityFilterSchema = projectPrioritySchema;
export const taskStatusFilterSchema = taskStatusSchema;
