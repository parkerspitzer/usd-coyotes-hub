import React, { useState } from 'react';
import {
  CHART_POSITIVE_CSS,
  CHART_NEGATIVE_CSS,
  CHART_NEUTRAL_CSS,
  CHART_BRAND,
  CHART_NEUTRAL_STRONG,
} from './chartColors.js';

function toFiniteNumber(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Centered DivergingBarChart for Four Factors differentials, Offense vs Defense,
 * and Win-Rate / Net Margin splits.
 *
 * Default (semanticColors=true): green = favorable edge, Coyote Red = unfavorable.
 * Brand mode (semanticColors=false): Coyote Red = USD/right edge, pewter = opponent.
 */
export default function DivergingBarChart({
  data = [],
  leftLabel = 'Opponent Edge',
  rightLabel = 'Coyotes Edge',
  maxAbs,
  valueFormat = (v) => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1)),
  positiveColor,
  negativeColor,
  semanticColors = true,
  onRowClick,
  emptyMessage = 'No differential comparisons available.',
}) {
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const valid = (Array.isArray(data) ? data : []).filter(
    (d) => d && toFiniteNumber(d.value) !== null
  );

  if (!valid.length) {
    return <div className="chart-empty">{emptyMessage}</div>;
  }

  const parsedMaxAbs = toFiniteNumber(maxAbs);
  const computedMax =
    parsedMaxAbs !== null && parsedMaxAbs > 0
      ? parsedMaxAbs
      : Math.max(...valid.map((d) => Math.abs(toFiniteNumber(d.value))), 0.001);

  const goodFill =
    positiveColor || (semanticColors ? CHART_POSITIVE_CSS : CHART_BRAND);
  const badFill =
    negativeColor || (semanticColors ? CHART_NEGATIVE_CSS : CHART_NEUTRAL_STRONG);
  const goodText =
    positiveColor || (semanticColors ? CHART_POSITIVE_CSS : CHART_BRAND);
  const badText =
    negativeColor || (semanticColors ? CHART_NEGATIVE_CSS : CHART_NEUTRAL_STRONG);

  return (
    <div className="diverging-chart">
      <div className="diverging-chart__axis-labels">
        <span>Factor</span>
        <span style={{ textAlign: 'right' }}>← {leftLabel}</span>
        <span>{rightLabel} →</span>
        <span style={{ textAlign: 'right' }}>Diff</span>
      </div>

      {valid.map((row, idx) => {
        const raw = toFiniteNumber(row.value);
        const positiveIsGood = row.positiveIsGood !== false;
        const isGood = positiveIsGood ? raw >= 0 : raw <= 0;
        const goRight = positiveIsGood ? raw >= 0 : raw <= 0;
        const pct = Math.min(100, (Math.abs(raw) / computedMax) * 100);
        const isZero = Math.abs(raw) < 1e-6;
        const barColor = isZero ? CHART_NEUTRAL_CSS : isGood ? goodFill : badFill;
        const valColor = isZero ? CHART_NEUTRAL_CSS : isGood ? goodText : badText;
        const polarityClass = isZero
          ? 'chart-polarity--neutral'
          : isGood
            ? 'chart-polarity--positive'
            : 'chart-polarity--negative';
        const displayDiff = row.formattedDiff ?? valueFormat(raw);
        const subText =
          row.sublabel ??
          (row.teamValue !== undefined || row.oppValue !== undefined
            ? `USD ${row.teamValue ?? '—'} · OPP ${row.oppValue ?? '—'}`
            : null);

        return (
          <div
            key={row.id || row.label || idx}
            className="diverging-row"
            style={{ cursor: onRowClick ? 'pointer' : 'default' }}
            onMouseEnter={() => setHoveredIdx(idx)}
            onMouseLeave={() => setHoveredIdx(null)}
            onClick={() => onRowClick && onRowClick(row)}
            title={row.detail || `${row.label}: ${displayDiff}`}
          >
            <div>
              <div className="diverging-row__label">{row.label}</div>
              {subText && <div className="diverging-row__sub">{subText}</div>}
            </div>

            <div className="diverging-row__track">
              <div className="diverging-row__half diverging-row__half--left">
                {!goRight && (
                  <div
                    className="diverging-row__bar"
                    style={{
                      width: `${pct}%`,
                      background: barColor,
                      opacity: hoveredIdx === idx ? 1 : 0.9,
                    }}
                  />
                )}
              </div>
              <div className="diverging-row__half diverging-row__half--right">
                {goRight && (
                  <div
                    className="diverging-row__bar"
                    style={{
                      width: `${pct}%`,
                      background: barColor,
                      opacity: hoveredIdx === idx ? 1 : 0.9,
                    }}
                  />
                )}
              </div>
              <span className="diverging-row__center" aria-hidden="true" />
            </div>

            <div className={`diverging-row__val ${polarityClass}`} style={{ color: valColor }}>
              {displayDiff}
            </div>
          </div>
        );
      })}
    </div>
  );
}
