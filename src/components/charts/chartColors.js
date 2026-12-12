/**
 * Shared chart color semantics for USD Coyotes Hub.
 *
 * Performance polarity (outcomes, edges, score tiers):
 *   positive → green   |  caution → amber  |  negative → Coyote Red  |  neutral → pewter
 *
 * Series identity (USD vs opp vs benchmark) stays on the brand series ramp —
 * Coyote Red / Obsidian / Pewter — and must not be read as W/L polarity.
 */

export const CHART_POSITIVE = '#146c43';
export const CHART_POSITIVE_STRONG = '#0e4e30';
export const CHART_POSITIVE_SOFT = '#3d9b6c';
export const CHART_CAUTION = '#9a6300';
export const CHART_CAUTION_SOFT = '#c48a1a';
export const CHART_NEGATIVE = '#ad0000';
export const CHART_NEGATIVE_STRONG = '#82000b';
export const CHART_NEGATIVE_SOFT = '#d44552';
export const CHART_NEUTRAL = '#6e737b';
export const CHART_NEUTRAL_STRONG = '#4d4d4f';
export const CHART_NEUTRAL_MUTED = '#b4b4b4';
export const CHART_BASELINE = '#8a909b';

/** Brand identity series (not outcome polarity). */
export const CHART_SERIES = ['#ad0000', '#14161a', '#6e737b', '#b4b4b4'];
export const CHART_BRAND = '#ad0000';
export const CHART_BRAND_SECONDARY = '#14161a';
export const CHART_BRAND_TERTIARY = '#6e737b';

export const CHART_POSITIVE_CSS = 'var(--chart-positive, #146c43)';
export const CHART_CAUTION_CSS = 'var(--chart-caution, #9a6300)';
export const CHART_NEGATIVE_CSS = 'var(--chart-negative, #ad0000)';
export const CHART_NEUTRAL_CSS = 'var(--chart-neutral, #6e737b)';
export const CHART_BASELINE_CSS = 'var(--chart-baseline, #8a909b)';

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
