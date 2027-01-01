export const WEIGHT_UNITS = ["g", "kg", "oz", "lb"] as const;

export type WeightUnit = (typeof WEIGHT_UNITS)[number];

const GRAMS_PER_UNIT: Record<WeightUnit, number> = {
  g: 1,
  kg: 1000,
  oz: 28.349523125,
  lb: 453.59237,
};

/**
 * Converts a weight to grams for chart comparison, rounded to three decimals.
 * This is a derived value and is never stored.
 */
export function normalizeWeightToGrams(value: number, unit: WeightUnit): number {
  const grams = value * GRAMS_PER_UNIT[unit];
  return Math.round(grams * 1000) / 1000;
}
