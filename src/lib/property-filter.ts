/** Route for the unified cross-property view. */
export const GLOBAL_VIEW_PATH = "/global";

/** Query parameter recognized by GET /api/v1/global and the global view page. */
export const PROPERTY_FILTER_PARAM = "property_id";

export interface PropertyOption {
  id: string;
  slug: string;
  name: string;
}

const PROPERTY_PATH_PATTERN = /^\/p\/([^/]+)(?:\/|$)/;

/** Returns the slug for `/p/<slug>/...` paths, or null outside a property. */
export function propertySlugFromPathname(pathname: string): string | null {
  const match = PROPERTY_PATH_PATTERN.exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

/** True when the pathname is the unified global view (or a child path). */
export function isGlobalViewPath(pathname: string): boolean {
  return pathname === GLOBAL_VIEW_PATH || pathname.startsWith(`${GLOBAL_VIEW_PATH}/`);
}

/**
 * Builds the global view URL for a property filter. A null or blank property
 * id means "All properties" and clears the `property_id` parameter.
 */
export function propertyFilterHref(propertyId?: string | null): string {
  const value = propertyId?.trim();
  if (!value) return GLOBAL_VIEW_PATH;
  return `${GLOBAL_VIEW_PATH}?${PROPERTY_FILTER_PARAM}=${encodeURIComponent(value)}`;
}

/**
 * Resolves which accessible property the filter control should show as active.
 *
 * On a property-scoped page (`/p/<slug>/...`) that property is the current
 * scope. Otherwise the `property_id` query parameter from the URL drives the
 * filter; anything missing or not in the accessible list falls back to
 * "All properties" (null).
 */
export function resolvePropertyFilterId(
  pathname: string,
  requestedPropertyId: string | null | undefined,
  properties: readonly Pick<PropertyOption, "id" | "slug">[],
): string | null {
  const slug = propertySlugFromPathname(pathname);
  if (slug) {
    const current = properties.find((property) => property.slug === slug);
    if (current) return current.id;
  }

  const requested = requestedPropertyId?.trim();
  if (!requested) return null;
  return properties.some((property) => property.id === requested) ? requested : null;
}
