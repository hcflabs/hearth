const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True when `value` is a canonical 36-character UUID (any version, hex). */
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}
