export const LOCATION_KIND_OPTIONS = [
  { value: "building", label: "Building" },
  { value: "room", label: "Room" },
  { value: "area", label: "Area" },
  { value: "storage", label: "Storage" },
  { value: "container", label: "Container" },
  { value: "other", label: "Other" },
] as const;

export function locationKindLabel(kind: string | null | undefined): string {
  return (
    LOCATION_KIND_OPTIONS.find((option) => option.value === kind)?.label ?? "Other"
  );
}

export const FIELD_TYPE_OPTIONS = [
  { value: "text", label: "Text" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
  { value: "boolean", label: "Yes / no" },
  { value: "select", label: "Choice" },
] as const;

export function fieldTypeLabel(type: string | null | undefined): string {
  return FIELD_TYPE_OPTIONS.find((option) => option.value === type)?.label ?? "Text";
}
