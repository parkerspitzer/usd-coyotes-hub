import React, { useState } from 'react';
import { CHART_SERIES, CHART_BRAND } from './chartColors.js';

const USD_RADAR_PALETTE = CHART_SERIES;

/**
 * Interactive multi-axis SVG RadarChart for comparing Coyotes vs Opponents
 * or League Benchmarks across normalized axes with generous label padding.
 */
export default function RadarChart({
  axes = [],
  series = [],
  size = 310,
  levels = 4,
  emptyMessage = 'Not enough axes or series data for radar profile.',
}) {
  const [hoveredAxis, setHoveredAxis] = useState(null);

  const validAxes = Array.isArray(axes) ? axes.filter((a) => a && a.key) : [];
  const validSeries = Array.isArray(series) ? series.filter((s) => s && s.values) : [];

  if (validAxes.length < 3 || !validSeries.length) {
    return <div className="chart-empty">{emptyMessage}</div>;
  }

  // Generous horizontal padding prevents axis label clipping on narrow/wide viewports
  const padX = 56;
  const padY = 24;
  const vbW = size + padX * 2;
  const vbH = size + padY * 2;
  const cx = vbW / 2;
  const cy = vbH / 2;
  const radius = size * 0.34;
  const angleStep = (Math.PI * 2) / validAxes.length;

  const toFiniteNumber = (v) => {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const getRawVal = (s, axis, idx) => {
    const raw = Array.isArray(s.values) ? s.values[idx] : s.values?.[axis.key];
    return toFiniteNumber(raw);
  };

  const getNorm = (s, axis, idx) => {
    const val = getRawVal(s, axis, idx);
    if (val === null) return 0;
    const minVal = toFiniteNumber(axis.min);
    const maxVal = toFiniteNumber(axis.max);
    const min = minVal !== null ? minVal : 0;
    const max = maxVal !== null ? maxVal : 100;
    if (max <= min) return 0;
    return Math.max(0, Math.min(1, (val - min) / (max - min)));
  };

  const polarToXY = (idx, ratio) => {
    const angle = -Math.PI / 2 + idx * angleStep;
    return {
      x: cx + Math.cos(angle) * radius * ratio,
      y: cy + Math.sin(angle) * radius * ratio,
    };
  };

  return (
    <div
      className="chart-container"
      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}
    >
      <div className="chart-legend" style={{ justifyContent: 'center' }}>
        {validSeries.map((s, idx) => {
          const color = s.color || USD_RADAR_PALETTE[idx % USD_RADAR_PALETTE.length];
          const isDashed = s.dashed ?? idx === 1;
          return (
            <span key={s.label || idx} className="chart-legend__item">
              <span
                className="chart-legend__swatch"
                style={{
                  background: isDashed ? 'transparent' : color,
                  borderTop: isDashed ? `2px dashed ${color}` : 'none',
                }}
              />
              {s.label || `Series ${idx + 1}`}
            </span>
          );
        })}
      </div>

      <svg
        width="100%"
        viewBox={`0 0 ${vbW} ${vbH}`}
        style={{ maxWidth: `${vbW}px`, overflow: 'visible' }}
        role="img"
        aria-label="Multi-axis performance radar chart"
      >
        {/* Concentric architectural grid polygons */}
        {Array.from({ length: levels }, (_, lvl) => {
          const ratio = (lvl + 1) / levels;
          const pts = validAxes
            .map((_, i) => {
              const p = polarToXY(i, ratio);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            })
            .join(' ');
          return (
            <polygon
              key={lvl}
              points={pts}
              fill={lvl === levels - 1 ? 'var(--chart-plot-bg, #FAFBFD)' : 'none'}
              stroke="var(--border-hairline, #E5E7EC)"
              strokeWidth="1"
            />
          );
        })}

        {/* Radial spokes & crisp legible axis labels */}
        {validAxes.map((axis, idx) => {
          const end = polarToXY(idx, 1);
          const lbl = polarToXY(idx, 1.2);
          const isHot = hoveredAxis === idx;
          let anchor = 'middle';
          if (lbl.x < cx - 12) anchor = 'end';
          if (lbl.x > cx + 12) anchor = 'start';

          return (
            <g
              key={axis.key}
              onMouseEnter={() => setHoveredAxis(idx)}
              onMouseLeave={() => setHoveredAxis(null)}
              style={{ cursor: 'pointer' }}
            >
              <line
                x1={cx}
                y1={cy}
                x2={end.x}
                y2={end.y}
                stroke={isHot ? 'var(--ink-primary, #0B0B0D)' : 'var(--chart-spoke, rgba(15,17,21,0.12))'}
                strokeWidth={isHot ? '1.4' : '1'}
              />
              <text
                x={lbl.x}
                y={lbl.y + 3.5}
                textAnchor={anchor}
                className="chart-axis-title"
                style={{
                  fontSize: '10.5px',
                  fill: isHot ? CHART_BRAND : 'var(--chart-neutral-strong, #4B5563)',
                }}
              >
                {axis.label || axis.key}
              </text>
            </g>
          );
        })}

        {/* Series Polygons */}
        {validSeries.map((s, sIdx) => {
          const color = s.color || USD_RADAR_PALETTE[sIdx % USD_RADAR_PALETTE.length];
          const isDashed = s.dashed ?? sIdx === 1;
          const points = validAxes.map((axis, aIdx) => polarToXY(aIdx, getNorm(s, axis, aIdx)));
          const polyStr = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

          return (
            <g key={s.label || sIdx}>
              <polygon
                points={polyStr}
                fill={color}
                fillOpacity={s.fillOpacity ?? (sIdx === 0 ? 0.14 : 0.06)}
                stroke={color}
                strokeWidth={sIdx === 0 ? '2.2' : '1.6'}
                strokeDasharray={isDashed ? '5 4' : undefined}
              />
              {points.map((p, aIdx) => (
                <circle
                  key={aIdx}
                  cx={p.x}
                  cy={p.y}
                  r={hoveredAxis === aIdx ? 4.8 : 3}
                  fill="var(--chart-dot-fill, #ffffff)"
                  stroke={color}
                  strokeWidth="2"
                  onMouseEnter={() => setHoveredAxis(aIdx)}
                  onMouseLeave={() => setHoveredAxis(null)}
                />
              ))}
            </g>
          );
        })}
      </svg>

      {hoveredAxis !== null && validAxes[hoveredAxis] && (
        <div
          className="chart-tooltip"
          style={{
            position: 'relative',
            marginTop: '6px',
            minWidth: '210px',
          }}
        >
          <div className="chart-tooltip__title">
            {validAxes[hoveredAxis].label || validAxes[hoveredAxis].key}
          </div>
          {validSeries.map((s, sIdx) => {
            const axis = validAxes[hoveredAxis];
            const val = getRawVal(s, axis, hoveredAxis);
            const formatted =
              val === null ? '—' : axis.format ? axis.format(val) : val.toFixed(1);
            return (
              <div className="chart-tooltip__row" key={s.label || sIdx}>
                <span className="chart-tooltip__key">{s.label || `Series ${sIdx + 1}`}</span>
                <span className="chart-tooltip__val">{formatted}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
