/**
 * Shared chart color semantics for USD Coyotes Hub.
 *
 * Performance polarity (outcomes, edges, score tiers):
 *   positive → green   |  caution → amber  |  negative → Coyote Red  |  neutral → pewter
 *
 * Series identity (USD vs opp vs benchmark) stays on the brand series ramp —
 * Coyote Red / Obsidian / Pewter — and must not be read as W/L polarity.
 */

export const CHART_POSITIVE = 'var(--chart-positive, #146c43)';
export const CHART_POSITIVE_STRONG = 'var(--chart-positive-strong, #0e4e30)';
export const CHART_POSITIVE_SOFT = 'var(--chart-positive-soft, #3d9b6c)';
export const CHART_CAUTION = 'var(--chart-caution, #9a6300)';
export const CHART_CAUTION_SOFT = 'var(--chart-caution-soft, #c48a1a)';
export const CHART_NEGATIVE = 'var(--chart-negative, #ad0000)';
export const CHART_NEGATIVE_STRONG = 'var(--chart-negative-strong, #82000b)';
export const CHART_NEGATIVE_SOFT = 'var(--chart-negative-soft, #d44552)';
export const CHART_NEUTRAL = 'var(--chart-neutral, #6e737b)';
export const CHART_NEUTRAL_STRONG = 'var(--chart-neutral-strong, #4d4d4f)';
export const CHART_NEUTRAL_MUTED = 'var(--chart-neutral-muted, #b4b4b4)';
export const CHART_BASELINE = 'var(--chart-baseline, #8a909b)';

/** Brand identity series (not outcome polarity). */
export const CHART_SERIES = [
  'var(--chart-series-1, #ad0000)',
  'var(--chart-series-2, #14161a)',
  'var(--chart-series-3, #6e737b)',
  'var(--chart-series-4, #b4b4b4)',
];
export const CHART_BRAND = 'var(--chart-series-1, #ad0000)';
export const CHART_BRAND_SECONDARY = 'var(--chart-series-2, #14161a)';
export const CHART_BRAND_TERTIARY = 'var(--chart-series-3, #6e737b)';

export const CHART_POSITIVE_CSS = CHART_POSITIVE;
export const CHART_CAUTION_CSS = CHART_CAUTION;
export const CHART_NEGATIVE_CSS = CHART_NEGATIVE;
export const CHART_NEUTRAL_CSS = CHART_NEUTRAL;
export const CHART_BASELINE_CSS = CHART_BASELINE;

/**
 * Map a W / L / D (or empty) result code to a polarity color.
 */
export function resultPolarityColor(result) {
  const code = String(result || '')
    .trim()
    .toUpperCase()
    .charAt(0);
  if (code === 'W') return CHART_POSITIVE;
  if (code === 'L') return CHART_NEGATIVE;
  if (code === 'D' || code === 'T') return CHART_NEUTRAL;
  return CHART_NEUTRAL_STRONG;
}

/**
 * Score-tier ramp for impact / index bars (high = positive).
 */
export function scoreTierColor(score, { high = 70, mid = 56 } = {}) {
  if (score === null || score === undefined || score === '' || Number.isNaN(Number(score))) {
    return CHART_NEUTRAL_MUTED;
  }
  const n = Number(score);
  if (n >= high) return CHART_POSITIVE;
  if (n >= mid) return CHART_CAUTION;
  return CHART_NEGATIVE_SOFT;
}

/**
 * Signed value → polarity color (zero / near-zero → neutral).
 */
export function signedPolarityColor(value, epsilon = 1e-6) {
  const n = Number(value);
  if (!Number.isFinite(n) || Math.abs(n) < epsilon) return CHART_NEUTRAL;
  return n > 0 ? CHART_POSITIVE : CHART_NEGATIVE;
}
