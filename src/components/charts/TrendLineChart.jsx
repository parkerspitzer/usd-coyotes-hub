import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CHART_SERIES, CHART_NEUTRAL } from './chartColors.js';

const MARGIN = { top: 20, right: 20, bottom: 38, left: 52 };
const USD_SERIES_PALETTE = CHART_SERIES;

function toFiniteNumber(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function buildPath(points) {
  if (!points.length) return '';
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
}

/**
 * Interactive multi-series SVG TrendLineChart with soft gradient area fill,
 * USD Coyotes default palette, benchmark reference line, and Obsidian hover tooltip.
 */
export default function TrendLineChart({
  data = [],
  xKey = 'label',
  series = [],
  yLabel = '',
  yFormat = (v) => (Number.isFinite(v) ? v.toFixed(1) : '—'),
  referenceLine,
  height = 290,
  showDots = true,
  onPointClick,
  renderTooltip,
  emptyMessage = 'No game-by-game trend data available.',
}) {
  const uid = useId().replace(/:/g, '');
  const containerRef = useRef(null);
  const [width, setWidth] = useState(580);
  const [hoverIdx, setHoverIdx] = useState(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 120) setWidth(Math.floor(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rows = Array.isArray(data) ? data : [];
  const activeSeries = useMemo(
    () =>
      (Array.isArray(series) ? series : []).map((s, idx) => ({
        key: s.key,
        label: s.label || s.key,
        color: s.color || USD_SERIES_PALETTE[idx % USD_SERIES_PALETTE.length],
        area: Boolean(s.area),
        dashed: Boolean(s.dashed),
      })),
    [series]
  );

  const refValue = referenceLine ? toFiniteNumber(referenceLine.value) : null;

  const yDomain = useMemo(() => {
    const vals = [];
    rows.forEach((row) => {
      activeSeries.forEach((s) => {
        const v = toFiniteNumber(row?.[s.key]);
        if (v !== null) vals.push(v);
      });
    });
    if (refValue !== null) {
      vals.push(refValue);
    }
    if (!vals.length) return null;
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const pad = (max - min || Math.abs(max) * 0.2 || 1) * 0.14;
    return { min: min - pad, max: max + pad };
  }, [rows, activeSeries, refValue]);

  if (!rows.length || !activeSeries.length || !yDomain) {
    return <div className="chart-empty">{emptyMessage}</div>;
  }

  const innerW = Math.max(120, width - MARGIN.left - MARGIN.right);
  const innerH = Math.max(120, height - MARGIN.top - MARGIN.bottom);

  const scaleX = (i) =>
    rows.length === 1
      ? MARGIN.left + innerW / 2
      : MARGIN.left + (i / (rows.length - 1)) * innerW;
  const scaleY = (v) =>
    MARGIN.top + innerH - ((v - yDomain.min) / (yDomain.max - yDomain.min || 1)) * innerH;

  const yTicks = Array.from(
    { length: 5 },
    (_, i) => yDomain.min + ((yDomain.max - yDomain.min) * i) / 4
  );
  const labelStride = Math.max(1, Math.ceil(rows.length / Math.max(4, Math.floor(innerW / 78))));

  const handleMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const clamped = Math.max(MARGIN.left, Math.min(MARGIN.left + innerW, relX));
    const ratio = (clamped - MARGIN.left) / (innerW || 1);
    const idx = rows.length === 1 ? 0 : Math.round(ratio * (rows.length - 1));
    setHoverIdx(Math.max(0, Math.min(rows.length - 1, idx)));
  };

  const hoveredRow = hoverIdx !== null ? rows[hoverIdx] : null;
  const hoverX = hoverIdx !== null ? scaleX(hoverIdx) : 0;

  return (
    <div className="chart-container" ref={containerRef}>
      {activeSeries.length > 1 && (
        <div className="chart-legend">
          {activeSeries.map((s) => (
            <span key={s.key} className="chart-legend__item">
              <span
                className="chart-legend__swatch"
                style={{
                  background: s.dashed ? 'transparent' : s.color,
                  borderTop: s.dashed ? `2px dashed ${s.color}` : 'none',
                }}
              />
              {s.label}
            </span>
          ))}
        </div>
      )}

      <svg
        className="chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        height={height}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
        onClick={() => {
          if (onPointClick && hoveredRow) onPointClick(hoveredRow, hoverIdx);
        }}
        style={{ cursor: onPointClick ? 'pointer' : 'crosshair' }}
        role="img"
        aria-label={`${yLabel || 'Performance'} trend line chart`}
      >
        <defs>
          {activeSeries.map((s, sIdx) =>
            s.area ? (
              <linearGradient
                key={`grad-${s.key}`}
                id={`trend-area-${uid}-${sIdx}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor={s.color} stopOpacity="0.14" />
                <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
              </linearGradient>
            ) : null
          )}
        </defs>

        {/* Grid lines */}
        {yTicks.map((t, i) => {
          const py = scaleY(t);
          return (
            <g key={i}>
              <line
                x1={MARGIN.left}
                x2={MARGIN.left + innerW}
                y1={py}
                y2={py}
                stroke="var(--chart-grid, rgba(15,17,21,0.065))"
                strokeWidth="1"
              />
              <text x={MARGIN.left - 8} y={py + 3.5} textAnchor="end" className="chart-axis-text">
                {yFormat(t)}
              </text>
            </g>
          );
        })}

        {/* Baseline axis */}
        <line
          x1={MARGIN.left}
          x2={MARGIN.left + innerW}
          y1={MARGIN.top + innerH}
          y2={MARGIN.top + innerH}
          stroke="var(--chart-axis, rgba(15,17,21,0.22))"
          strokeWidth="1"
        />

        {/* Reference / Benchmark Line */}
        {refValue !== null && (
          <g>
            <line
              x1={MARGIN.left}
              x2={MARGIN.left + innerW}
              y1={scaleY(refValue)}
              y2={scaleY(refValue)}
              stroke={referenceLine.color || CHART_NEUTRAL}
              strokeDasharray="4 4"
              strokeWidth="1.15"
            />
            {referenceLine.label && (
              <text
                x={MARGIN.left + innerW - 4}
                y={scaleY(refValue) - 6}
                textAnchor="end"
                className="chart-quadrant-label"
              >
                {referenceLine.label}
              </text>
            )}
          </g>
        )}

        {/* X Axis labels */}
        {rows.map((r, idx) => {
          if (idx % labelStride !== 0 && idx !== rows.length - 1) return null;
          const lbl = String(r?.[xKey] ?? idx + 1);
          return (
            <text
              key={idx}
              x={scaleX(idx)}
              y={MARGIN.top + innerH + 19}
              textAnchor="middle"
              className="chart-axis-text"
            >
              {lbl.length > 10 ? `${lbl.slice(0, 9)}…` : lbl}
            </text>
          );
        })}

        {/* Y axis title */}
        {yLabel && (
          <text
            x={13}
            y={MARGIN.top + innerH / 2}
            textAnchor="middle"
            className="chart-axis-title"
            transform={`rotate(-90 13 ${MARGIN.top + innerH / 2})`}
          >
            {yLabel}
          </text>
        )}

        {/* Series Areas & Lines */}
        {activeSeries.map((s, sIdx) => {
          const pts = rows
            .map((r, i) => {
              const v = toFiniteNumber(r?.[s.key]);
              if (v === null) return null;
              return { x: scaleX(i), y: scaleY(v), i, value: v };
            })
            .filter(Boolean);

          if (!pts.length) return null;
          const linePath = buildPath(pts);
          const areaPath =
            s.area && pts.length > 1
              ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(MARGIN.top + innerH).toFixed(
                  1
                )} L ${pts[0].x.toFixed(1)} ${(MARGIN.top + innerH).toFixed(1)} Z`
              : '';

          return (
            <g key={s.key}>
              {areaPath && <path d={areaPath} fill={`url(#trend-area-${uid}-${sIdx})`} />}
              <path
                d={linePath}
                fill="none"
                stroke={s.color}
                strokeWidth="2.15"
                strokeDasharray={s.dashed ? '6 4' : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {showDots &&
                pts.map((p) => (
                  <circle
                    key={p.i}
                    cx={p.x}
                    cy={p.y}
                    r={hoverIdx === p.i ? 4.8 : 3}
                    fill={hoverIdx === p.i ? s.color : 'var(--chart-dot-fill, #ffffff)'}
                    stroke={s.color}
                    strokeWidth="1.9"
                  />
                ))}
            </g>
          );
        })}

        {/* Hover Crosshair */}
        {hoverIdx !== null && (
          <line
            x1={hoverX}
            x2={hoverX}
            y1={MARGIN.top}
            y2={MARGIN.top + innerH}
            stroke="var(--chart-hover-line, rgba(15,17,21,0.38))"
            strokeOpacity="0.85"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        )}
      </svg>

      {hoveredRow && (
        <div
          className="chart-tooltip"
          style={{
            left: Math.min(Math.max(hoverX + 12, 8), Math.max(8, width - 215)),
            top: 14,
          }}
        >
          {renderTooltip ? (
            renderTooltip(hoveredRow, hoverIdx)
          ) : (
            <>
              <div className="chart-tooltip__title">
                {hoveredRow[xKey] || `Point ${hoverIdx + 1}`}
              </div>
              {activeSeries.map((s) => {
                const v = toFiniteNumber(hoveredRow[s.key]);
                return (
                  <div className="chart-tooltip__row" key={s.key}>
                    <span className="chart-tooltip__key">{s.label}</span>
                    <span className="chart-tooltip__val">{v !== null ? yFormat(v) : '—'}</span>
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}
