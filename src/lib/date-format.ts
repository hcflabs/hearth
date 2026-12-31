const DATE_LOCALE = "en-US";
const TIME_ZONE = "UTC";

const utcDateFormatter = new Intl.DateTimeFormat(DATE_LOCALE, {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: TIME_ZONE,
});

const utcTimeFormatter = new Intl.DateTimeFormat(DATE_LOCALE, {
  hour: "numeric",
  minute: "2-digit",
  timeZone: TIME_ZONE,
});

function toValidDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Format an instant in UTC with a fixed locale so server-rendered and
 * client-rendered markup stay identical regardless of the viewer's timezone
 * or locale (prevents React hydration mismatches).
 */
export function formatUtcDate(value: string | Date | null | undefined, fallback = "—"): string {
  const date = toValidDate(value);
  if (!date) return fallback;
  return utcDateFormatter.format(date);
}

export function formatUtcDateTime(
  value: string | Date | null | undefined,
  fallback = "—",
): string {
  const date = toValidDate(value);
  if (!date) return fallback;
  return `${utcDateFormatter.format(date)} · ${utcTimeFormatter.format(date)}`;
}
