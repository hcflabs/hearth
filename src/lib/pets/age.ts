import { intervalToDuration, parseISO } from "date-fns";

export interface Age {
  years: number;
  months: number;
  days: number;
}

/** Returns the current UTC calendar date as YYYY-MM-DD. */
export function utcTodayDateOnly(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Computes a calendar age from a birth date. Returns null when no birth date
 * is known. Uses date-only UTC arithmetic so results do not depend on the
 * server timezone.
 */
export function computeAge(
  birthDate: string | null | undefined,
  today: string = utcTodayDateOnly(),
): Age | null {
  if (!birthDate) return null;
  const duration = intervalToDuration({ start: parseISO(birthDate), end: parseISO(today) });
  return {
    years: duration.years ?? 0,
    months: duration.months ?? 0,
    days: duration.days ?? 0,
  };
}
