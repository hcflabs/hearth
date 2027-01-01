import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import type { VaccinationStatus } from "@/server/db/schema/pets";

export interface VaccinationStatusInput {
  dueOn: string | null;
  today: string;
  alertDays: number;
}

/** Adds calendar days to a YYYY-MM-DD date string without timezone drift. */
export function addDaysDateOnly(dateOnly: string, days: number): string {
  return format(addDays(parseISO(dateOnly), days), "yyyy-MM-dd");
}

/** Signed day difference dueOn - today; null when no due date is set. */
export function daysUntilDue(dueOn: string | null, today: string): number | null {
  if (!dueOn) return null;
  return differenceInCalendarDays(parseISO(dueOn), parseISO(today));
}

export function computeVaccinationStatus({
  dueOn,
  today,
  alertDays,
}: VaccinationStatusInput): VaccinationStatus {
  if (!dueOn) return "ok";
  if (dueOn < today) return "overdue";
  if (dueOn <= addDaysDateOnly(today, alertDays)) return "due_soon";
  return "ok";
}
