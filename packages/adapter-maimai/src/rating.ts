/**
 * maimai DX chart rating calculation.
 * Clean-room re-expression of the publicly documented achievement→coefficient table.
 * (The reference project is AGPL; this is an independent implementation of a
 *  published game rule, not copied source.)
 */

/** [upper-bound achievement, coefficient] — the first threshold strictly greater than the achievement wins. */
const RATING_COEFFICIENTS: ReadonlyArray<readonly [number, number]> = [
  [10, 0], [20, 1.6], [30, 3.2], [40, 4.8], [50, 6.4], [60, 8],
  [70, 9.6], [75, 11.2], [79.9999, 12], [80, 12.8], [90, 13.6],
  [94, 15.2], [96.9999, 16.8], [97, 17.6], [98, 20], [98.9999, 20.3],
  [99, 20.6], [99.5, 20.8], [99.9999, 21.1], [100, 21.4],
  [100.4999, 21.6], [100.5, 22.2], [Number.POSITIVE_INFINITY, 22.4],
];

/** Compute single-chart rating from difficulty constant (ds) and achievements (%). */
export function calculateChartRating(ds: number, achievements: number): number {
  if (!Number.isFinite(ds) || !Number.isFinite(achievements)) return 0;
  const coefficient = RATING_COEFFICIENTS.find(([threshold]) => achievements < threshold)?.[1] ?? 22.4;
  const capped = Math.min(100.5, Math.max(0, achievements));
  return Math.floor(ds * (capped / 100) * coefficient);
}
