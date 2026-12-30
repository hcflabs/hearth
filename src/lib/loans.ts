import { maintenanceState, type BadgeTone, type DateTone } from "./items";

export const ITEM_RELATION_OPTIONS = [
  { value: "accessory_of", label: "Accessory of", phrase: "an accessory of" },
  { value: "component_of", label: "Component of", phrase: "a component of" },
  { value: "spare_for", label: "Spare for", phrase: "a spare for" },
  { value: "related", label: "Related to", phrase: "related to" },
] as const;

export type ItemRelationValue = (typeof ITEM_RELATION_OPTIONS)[number]["value"];

export function relationLabel(relation: string | null | undefined): string {
  return (
    ITEM_RELATION_OPTIONS.find((option) => option.value === relation)?.label ?? "Related to"
  );
}

export function relationPhrase(relation: string | null | undefined): string {
  return (
    ITEM_RELATION_OPTIONS.find((option) => option.value === relation)?.phrase ?? "related to"
  );
}

export function relationBadgeVariant(relation: string | null | undefined): BadgeTone {
  switch (relation) {
    case "accessory_of":
      return "info";
    case "component_of":
      return "secondary";
    case "spare_for":
      return "warning";
    default:
      return "outline";
  }
}

/** Open loans show overdue/due-soon; returned loans stay quiet. */
export function loanDueState(
  dueOn: string | null | undefined,
  returnedOn: string | null | undefined,
  today: Date = new Date(),
): { tone: DateTone; label: string } {
  if (returnedOn) return { tone: "none", label: "" };
  return maintenanceState(dueOn, today);
}
