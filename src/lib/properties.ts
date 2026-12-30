export const PROPERTY_KIND_OPTIONS = [
  { value: "primary_residence", label: "Primary residence" },
  { value: "rental", label: "Rental" },
  { value: "secondary", label: "Secondary home" },
  { value: "land", label: "Land" },
  { value: "storage", label: "Storage" },
  { value: "vehicle", label: "Vehicle" },
  { value: "other", label: "Other" },
] as const;

export const PROPERTY_ROLE_OPTIONS = [
  { value: "owner", label: "Owner" },
  { value: "editor", label: "Editor" },
  { value: "viewer", label: "Viewer" },
] as const;

export function propertyKindLabel(kind: string): string {
  return PROPERTY_KIND_OPTIONS.find((option) => option.value === kind)?.label ?? "Other";
}

export function propertyRoleLabel(role: string): string {
  return PROPERTY_ROLE_OPTIONS.find((option) => option.value === role)?.label ?? "Viewer";
}

interface AddressLike {
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
}

export function formatPropertyAddress(property: AddressLike): string {
  const parts = [
    property.addressLine1,
    property.addressLine2,
    [property.city, property.region, property.postalCode].filter(Boolean).join(", "),
    property.country,
  ].filter((part) => Boolean(part && part.trim()));
  return parts.join(" · ");
}
