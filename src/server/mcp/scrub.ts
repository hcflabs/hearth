/**
 * Defense-in-depth output scrubber. Drops keys that look like credentials or
 * auth material at every depth, without rewriting Hearth's field names.
 */
const SECRET_KEY_PATTERN = /password|secret|token|hash|authorization|cookie|api[-_]?key/i;

function scrubValue(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map(scrubValue);

  const result: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY_PATTERN.test(key)) continue;
    result[key] = scrubValue(nested);
  }
  return result;
}

export function scrubSecrets<T>(value: T): T {
  return scrubValue(value) as T;
}
