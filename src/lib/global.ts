export interface GlobalViewCounts {
  propertyCount: number;
  projectCount: number;
  metricCount: number;
}

/**
 * Summary counts for the unified global view. Counts always describe what is
 * actually rendered (post-filter, post-cap) so the headline numbers match the
 * cards below.
 */
export function globalViewCounts(input: {
  properties: readonly unknown[];
  projects: readonly unknown[];
  metrics: readonly unknown[];
}): GlobalViewCounts {
  return {
    propertyCount: input.properties.length,
    projectCount: input.projects.length,
    metricCount: input.metrics.length,
  };
}

export interface PropertyGroup<T> {
  propertyId: string;
  records: T[];
}

/**
 * Buckets projects or metrics by property while keeping the property order
 * supplied by the caller (the same order as the accessible properties list).
 */
export function groupRecordsByProperty<T extends { propertyId: string }>(
  propertyIds: readonly string[],
  records: readonly T[],
): PropertyGroup<T>[] {
  const buckets = new Map<string, T[]>();
  for (const propertyId of propertyIds) buckets.set(propertyId, []);
  for (const record of records) {
    const bucket = buckets.get(record.propertyId);
    if (bucket) bucket.push(record);
  }
  return propertyIds.map((propertyId) => ({
    propertyId,
    records: buckets.get(propertyId) ?? [],
  }));
}

/** Calm count label used above grouped sections. */
export function recordCountLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
