import React, { useId } from 'react';
import { CHART_BRAND } from './chartColors.js';

function toFiniteNumber(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Compact inline SVG Sparkline for KPI cards, program cards, and table rows.
 * Default stroke uses brand series red (identity), not W/L polarity.
 */
export default function Sparkline({
  data = [],
  valueKey,
  width = 116,
  height = 30,
  color = CHART_BRAND,
  referenceValue,
  showEndDot = true,
  area = true,
}) {
  const uid = useId().replace(/:/g, '');

  const values = (Array.isArray(data) ? data : [])
    .map((d) =>
      valueKey && typeof d === 'object' && d !== null
        ? toFiniteNumber(d[valueKey])
        : toFiniteNumber(d)
    )
    .filter((v) => v !== null);

  if (values.length < 2) {
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <line
          x1="2"
          x2={width - 2}
          y1={height / 2}
          y2={height / 2}
          stroke="var(--chart-axis, rgba(15,17,21,0.14))"
          strokeDasharray="3 3"
        />
      </svg>
    );
  }

  const pad = 4;
  const refVal = toFiniteNumber(referenceValue);
  const all = refVal !== null ? [...values, refVal] : values;
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;

  const scaleX = (i) => pad + (i / (values.length - 1)) * (width - pad * 2);
  const scaleY = (v) => pad + (height - pad * 2) - ((v - min) / span) * (height - pad * 2);

  const pts = values.map((v, i) => ({ x: scaleX(i), y: scaleY(v) }));
  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(height - pad).toFixed(
    1
  )} L ${pts[0].x.toFixed(1)} ${(height - pad).toFixed(1)} Z`;
  const last = pts[pts.length - 1];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ display: 'block', overflow: 'visible' }}
      aria-hidden="true"
    >
      {area && (
        <defs>
          <linearGradient id={`spark-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.16" />
            <stop offset="100%" stopColor={color} stopOpacity="0.01" />
          </linearGradient>
        </defs>
      )}
      {refVal !== null && (
        <line
          x1={pad}
          x2={width - pad}
          y1={scaleY(refVal)}
          y2={scaleY(refVal)}
          stroke="var(--chart-axis, rgba(15,17,21,0.18))"
          strokeWidth="1"
          strokeDasharray="2 2"
        />
      )}
      {area && <path d={areaPath} fill={`url(#spark-${uid})`} />}
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {showEndDot && (
        <circle cx={last.x} cy={last.y} r="2.8" fill={color} stroke="var(--chart-dot-fill, #ffffff)" strokeWidth="1.2" />
      )}
    </svg>
  );
}
