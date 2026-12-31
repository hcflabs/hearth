import Ajv, { type ErrorObject, type ValidateFunction } from "ajv";
import addFormats from "ajv-formats";
import { TOOL_DEFINITIONS } from "./schemas";

export type ValidatedInput = Record<string, unknown>;

export type ValidationResult =
  | { ok: true; value: ValidatedInput }
  | { ok: false; issues: Record<string, string[]> };

const ajv = new Ajv({ allErrors: true, strict: false, useDefaults: true });
addFormats(ajv);

const validators = new Map<string, ValidateFunction>();
for (const tool of TOOL_DEFINITIONS) {
  validators.set(tool.name, ajv.compile(tool.inputSchema));
}

function fieldForError(error: ErrorObject): string {
  if (error.keyword === "required") {
    const params = error.params as { missingProperty?: string };
    return params.missingProperty ?? "(root)";
  }
  if (error.keyword === "additionalProperties") {
    const params = error.params as { additionalProperty?: string };
    return params.additionalProperty ?? "(root)";
  }
  const segments = error.instancePath.split("/").filter(Boolean);
  return segments.length > 0 ? segments.join(".") : "(root)";
}

function messageForError(error: ErrorObject): string {
  const params = error.params as Record<string, unknown>;
  switch (error.keyword) {
    case "required":
      return "Required.";
    case "additionalProperties":
      return "Unknown field.";
    case "type":
      return `Expected ${String(params.type ?? "the correct type")}.`;
    case "format":
      return `Must be a valid ${String(params.format ?? "value")}.`;
    case "enum": {
      const allowed = (params.allowedValues as unknown[] | undefined) ?? [];
      return `Choose one of: ${allowed.join(", ")}.`;
    }
    case "minimum":
      return `Must be at least ${String(params.limit ?? "")}.`;
    case "maximum":
      return `Must be at most ${String(params.limit ?? "")}.`;
    case "minLength":
      return `Must be at least ${String(params.limit ?? "")} characters.`;
    case "maxLength":
      return `Must be at most ${String(params.limit ?? "")} characters.`;
    default:
      return error.message ?? "Invalid value.";
  }
}

function collectIssues(errors: ErrorObject[] | null | undefined): Record<string, string[]> {
  const issues: Record<string, string[]> = {};
  for (const error of errors ?? []) {
    const field = fieldForError(error);
    const message = messageForError(error);
    const bucket = issues[field] ?? [];
    if (!bucket.includes(message)) bucket.push(message);
    issues[field] = bucket;
  }
  return issues;
}

/**
 * Validates tool arguments against the exact JSON Schema declared in
 * `TOOL_DEFINITIONS`, applying JSON Schema defaults and rejecting unknown keys.
 */
export function validateToolInput(toolName: string, args: unknown): ValidationResult {
  const validate = validators.get(toolName);
  if (!validate) {
    return { ok: false, issues: { tool: [`Unknown tool: ${toolName.slice(0, 100)}`] } };
  }

  const raw = args === undefined || args === null ? {} : args;
  const candidate =
    typeof raw === "object" && raw !== null && !Array.isArray(raw)
      ? structuredClone(raw)
      : raw;

  if (validate(candidate)) {
    return { ok: true, value: candidate as ValidatedInput };
  }

  return { ok: false, issues: collectIssues(validate.errors) };
}
