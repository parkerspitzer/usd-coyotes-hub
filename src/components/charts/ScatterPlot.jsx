import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CHART_BRAND } from './chartColors.js';

const DEFAULT_MARGIN = { top: 24, right: 24, bottom: 46, left: 56 };

function toFiniteNumber(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function niceTicks(min, max, count = 4) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) return [min];
  const step = (max - min) / count;
  return Array.from({ length: count + 1 }, (_, i) => min + step * i);
}

function boxesOverlap(a, b, pad = 3) {
  return !(
    a.x2 + pad < b.x1 ||
    a.x1 - pad > b.x2 ||
    a.y2 + pad < b.y1 ||
    a.y1 - pad > b.y2
  );
}

/**
 * Interactive responsive SVG ScatterPlot with quadrant reference lines,
 * deterministic label de-collision, optional bubble sizing, and Obsidian tooltips.
 */
export default function ScatterPlot({
  data = [],
  xKey = 'x',
  yKey = 'y',
  labelKey = 'label',
  sizeKey,
  colorKey,
  xLabel = '',
  yLabel = '',
  xFormat = (v) => (Number.isFinite(v) ? v.toFixed(1) : '—'),
  yFormat = (v) => (Number.isFinite(v) ? v.toFixed(1) : '—'),
  quadrants,
  xBenchmark,
  yBenchmark,
  height = 340,
  defaultColor = CHART_BRAND,
  showLabels = false,
  onPointClick,
  renderTooltip,
  emptyMessage = 'No valid data points available for scatter analysis.',
}) {
  const containerRef = useRef(null);
  const [width, setWidth] = useState(560);
  const [hovered, setHovered] = useState(null);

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

  const validPoints = useMemo(
    () =>
      (Array.isArray(data) ? data : []).filter(
        (d) => d && toFiniteNumber(d[xKey]) !== null && toFiniteNumber(d[yKey]) !== null
      ),
    [data, xKey, yKey]
  );

  const bounds = useMemo(() => {
    if (!validPoints.length) return null;
    const xs = validPoints.map((d) => toFiniteNumber(d[xKey]));
    const ys = validPoints.map((d) => toFiniteNumber(d[yKey]));
    const xRawMin = Math.min(...xs);
    const xRawMax = Math.max(...xs);
    const yRawMin = Math.min(...ys);
    const yRawMax = Math.max(...ys);

    const xPad = (xRawMax - xRawMin || Math.abs(xRawMax) * 0.2 || 1) * 0.13;
    const yPad = (yRawMax - yRawMin || Math.abs(yRawMax) * 0.2 || 1) * 0.16;

    const xMin = xRawMin - xPad;
    const xMax = xRawMax + xPad;
    const yMin = yRawMin - yPad;
    const yMax = yRawMax + yPad;

    const xMean = xs.reduce((a, b) => a + b, 0) / xs.length;
    const yMean = ys.reduce((a, b) => a + b, 0) / ys.length;

    let sMin = 0;
    let sMax = 1;
    if (sizeKey) {
      const sizes = validPoints.map((d) => toFiniteNumber(d[sizeKey])).filter((v) => v !== null);
      if (sizes.length) {
        sMin = Math.min(...sizes);
        sMax = Math.max(...sizes);
      }
    }

    const xBench = toFiniteNumber(xBenchmark);
    const yBench = toFiniteNumber(yBenchmark);

    return {
      xMin,
      xMax,
      yMin,
      yMax,
      xMid: xBench !== null ? xBench : xMean,
      yMid: yBench !== null ? yBench : yMean,
      sMin,
      sMax,
    };
  }, [validPoints, xKey, yKey, sizeKey, xBenchmark, yBenchmark]);

  const m = DEFAULT_MARGIN;
  const innerW = Math.max(120, width - m.left - m.right);
  const innerH = Math.max(140, height - m.top - m.bottom);

  const labelPlacements = useMemo(() => {
    if (!validPoints.length || !bounds) return new Map();

    const sX = (v) =>
      m.left + ((v - bounds.xMin) / (bounds.xMax - bounds.xMin || 1)) * innerW;
    const sY = (v) =>
      m.top + innerH - ((v - bounds.yMin) / (bounds.yMax - bounds.yMin || 1)) * innerH;
    const sR = (d) => {
      if (!sizeKey) return 5.5;
      const raw = toFiniteNumber(d[sizeKey]);
      if (raw === null) return 5.5;
      if (bounds.sMax === bounds.sMin) return 6.5;
      return 4.5 + ((raw - bounds.sMin) / (bounds.sMax - bounds.sMin)) * 8.5;
    };

    const occupied = [];
    // Reserve quadrant corner watermark boxes so point labels never collide with them
    if (quadrants?.topRight) {
      const w = Math.min(innerW * 0.45, quadrants.topRight.length * 6.4 + 14);
      occupied.push({
        x1: m.left + innerW - w - 6,
        y1: m.top + 2,
        x2: m.left + innerW - 2,
        y2: m.top + 22,
      });
    }
    if (quadrants?.topLeft) {
      const w = Math.min(innerW * 0.45, quadrants.topLeft.length * 6.4 + 14);
      occupied.push({
        x1: m.left + 2,
        y1: m.top + 2,
        x2: m.left + w + 6,
        y2: m.top + 22,
      });
    }
    if (quadrants?.bottomRight) {
      const w = Math.min(innerW * 0.45, quadrants.bottomRight.length * 6.4 + 14);
      occupied.push({
        x1: m.left + innerW - w - 6,
        y1: m.top + innerH - 22,
        x2: m.left + innerW - 2,
        y2: m.top + innerH - 2,
      });
    }
    if (quadrants?.bottomLeft) {
      const w = Math.min(innerW * 0.45, quadrants.bottomLeft.length * 6.4 + 14);
      occupied.push({
        x1: m.left + 2,
        y1: m.top + innerH - 22,
        x2: m.left + w + 6,
        y2: m.top + innerH - 2,
      });
    }

    const map = new Map();
    // Place highlighted points first, then remaining labeled points
    const labeled = validPoints
      .map((d, idx) => ({ d, idx }))
      .filter(({ d }) => (showLabels || d.highlight) && d[labelKey])
      .sort((a, b) => Number(Boolean(b.d.highlight)) - Number(Boolean(a.d.highlight)));

    const plotLeft = m.left + 4;
    const plotRight = m.left + innerW - 4;
    const plotTop = m.top + 12;
    const plotBottom = m.top + innerH - 4;

    labeled.forEach(({ d, idx }) => {
      const text = String(d[labelKey]);
      const cx = sX(Number(d[xKey]));
      const cy = sY(Number(d[yKey]));
      const r = sR(d);
      const estW = Math.max(26, text.length * 6.0);
      const estH = 12;

      const candidates = [
        { x: cx, y: cy - r - 6, anchor: 'middle', dy: 0 },
        { x: cx, y: cy + r + 13, anchor: 'middle', dy: 0 },
        { x: cx + r + 6, y: cy + 3.5, anchor: 'start', dy: 0 },
        { x: cx - r - 6, y: cy + 3.5, anchor: 'end', dy: 0 },
        { x: cx, y: cy - r - 19, anchor: 'middle', dy: -1 },
        { x: cx, y: cy + r + 26, anchor: 'middle', dy: 1 },
        { x: cx + r + 7, y: cy - r - 4, anchor: 'start', dy: -1 },
        { x: cx - r - 7, y: cy - r - 4, anchor: 'end', dy: -1 },
      ];

      let chosen = null;
      for (const c of candidates) {
        let x1;
        let x2;
        let clampedX = c.x;
        let anchor = c.anchor;

        if (anchor === 'middle') {
          x1 = clampedX - estW / 2;
          x2 = clampedX + estW / 2;
          if (x1 < plotLeft) {
            clampedX = plotLeft;
            anchor = 'start';
            x1 = clampedX;
            x2 = clampedX + estW;
          } else if (x2 > plotRight) {
            clampedX = plotRight;
            anchor = 'end';
            x1 = clampedX - estW;
            x2 = clampedX;
          }
        } else if (anchor === 'start') {
          x1 = clampedX;
          x2 = clampedX + estW;
          if (x2 > plotRight) {
            clampedX = Math.max(plotLeft, cx - r - 6);
            anchor = 'end';
            x1 = clampedX - estW;
            x2 = clampedX;
          }
        } else {
          x1 = clampedX - estW;
          x2 = clampedX;
          if (x1 < plotLeft) {
            clampedX = Math.min(plotRight, cx + r + 6);
            anchor = 'start';
            x1 = clampedX;
            x2 = clampedX + estW;
          }
        }

        const clampedY = Math.max(plotTop, Math.min(plotBottom, c.y));
        const box = { x1, y1: clampedY - estH + 2, x2, y2: clampedY + 2 };

        const hits = occupied.some((occ) => boxesOverlap(box, occ, 3));
        if (!hits) {
          chosen = {
            x: clampedX,
            y: clampedY,
            anchor,
            nudged: Math.abs(c.dy) > 0,
            box,
          };
          break;
        }
      }

      // If all standard slots collide, place only if highlighted (or gently offset below)
      if (!chosen) {
        if (d.highlight || labeled.length <= 16) {
          const fallbackY = Math.max(plotTop, Math.min(plotBottom, cy - r - 6));
          const fallbackX = Math.max(plotLeft + estW / 2, Math.min(plotRight - estW / 2, cx));
          chosen = {
            x: fallbackX,
            y: fallbackY,
            anchor: 'middle',
            nudged: false,
            box: {
              x1: fallbackX - estW / 2,
              y1: fallbackY - estH + 2,
              x2: fallbackX + estW / 2,
              y2: fallbackY + 2,
            },
          };
        }
      }

      if (chosen) {
        occupied.push(chosen.box);
        map.set(idx, chosen);
      }
    });

    return map;
  }, [validPoints, bounds, xKey, yKey, labelKey, sizeKey, showLabels, quadrants, innerW, innerH, m]);

  if (!validPoints.length || !bounds) {
    return <div className="chart-empty">{emptyMessage}</div>;
  }

  const scaleX = (v) =>
    m.left + ((v - bounds.xMin) / (bounds.xMax - bounds.xMin || 1)) * innerW;
  const scaleY = (v) =>
    m.top + innerH - ((v - bounds.yMin) / (bounds.yMax - bounds.yMin || 1)) * innerH;
  const scaleR = (d) => {
    if (!sizeKey) return 5.5;
    const raw = toFiniteNumber(d[sizeKey]);
    if (raw === null) return 5.5;
    if (bounds.sMax === bounds.sMin) return 6.5;
    return 4.5 + ((raw - bounds.sMin) / (bounds.sMax - bounds.sMin)) * 8.5;
  };

  const xTicks = niceTicks(bounds.xMin, bounds.xMax, 4);
  const yTicks = niceTicks(bounds.yMin, bounds.yMax, 4);
  const bx = Math.min(m.left + innerW, Math.max(m.left, scaleX(bounds.xMid)));
  const by = Math.min(m.top + innerH, Math.max(m.top, scaleY(bounds.yMid)));

  return (
    <div className="chart-container" ref={containerRef}>
      <svg
        className="chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        height={height}
        role="img"
        aria-label={`${yLabel || yKey} vs ${xLabel || xKey} scatter plot`}
      >
        {/* Architectural plot surface */}
        <rect
          x={m.left}
          y={m.top}
          width={innerW}
          height={innerH}
          fill="var(--chart-plot-bg, #FAFBFD)"
          stroke="var(--border-hairline, #E5E7EC)"
          strokeWidth="1"
        />

        {/* Grid lines */}
        {yTicks.map((t, idx) => {
          const py = scaleY(t);
          return (
            <g key={`y-${idx}`}>
              <line
                x1={m.left}
                x2={m.left + innerW}
                y1={py}
                y2={py}
                stroke="var(--chart-grid, rgba(15,17,21,0.065))"
                strokeWidth="1"
              />
              <text x={m.left - 8} y={py + 3.5} textAnchor="end" className="chart-axis-text">
                {yFormat(t)}
              </text>
            </g>
          );
        })}

        {xTicks.map((t, idx) => {
          const px = scaleX(t);
          return (
            <g key={`x-${idx}`}>
              <line
                x1={px}
                x2={px}
                y1={m.top}
                y2={m.top + innerH}
                stroke="var(--chart-grid, rgba(15,17,21,0.065))"
                strokeWidth="1"
              />
              <text x={px} y={m.top + innerH + 17} textAnchor="middle" className="chart-axis-text">
                {xFormat(t)}
              </text>
            </g>
          );
        })}

        {/* Benchmark / Quadrant Reference Crosshairs */}
        <line
          x1={bx}
          x2={bx}
          y1={m.top}
          y2={m.top + innerH}
          stroke="var(--chart-crosshair, rgba(15,17,21,0.24))"
          strokeDasharray="4 4"
          strokeWidth="1"
        />
        <line
          x1={m.left}
          x2={m.left + innerW}
          y1={by}
          y2={by}
          stroke="var(--chart-crosshair, rgba(15,17,21,0.24))"
          strokeDasharray="4 4"
          strokeWidth="1"
        />

        {/* Quadrant corner labels (low-opacity corner anchors) */}
        {quadrants?.topRight && (
          <text
            x={m.left + innerW - 8}
            y={m.top + 14}
            textAnchor="end"
            className="chart-quadrant-label"
          >
            {quadrants.topRight}
          </text>
        )}
        {quadrants?.topLeft && (
          <text x={m.left + 8} y={m.top + 14} textAnchor="start" className="chart-quadrant-label">
            {quadrants.topLeft}
          </text>
        )}
        {quadrants?.bottomRight && (
          <text
            x={m.left + innerW - 8}
            y={m.top + innerH - 7}
            textAnchor="end"
            className="chart-quadrant-label"
          >
            {quadrants.bottomRight}
          </text>
        )}
        {quadrants?.bottomLeft && (
          <text
            x={m.left + 8}
            y={m.top + innerH - 7}
            textAnchor="start"
            className="chart-quadrant-label"
          >
            {quadrants.bottomLeft}
          </text>
        )}

        {/* Axis Titles */}
        {xLabel && (
          <text
            x={m.left + innerW / 2}
            y={height - 6}
            textAnchor="middle"
            className="chart-axis-title"
          >
            {xLabel}
          </text>
        )}
        {yLabel && (
          <text
            x={14}
            y={m.top + innerH / 2}
            textAnchor="middle"
            className="chart-axis-title"
            transform={`rotate(-90 14 ${m.top + innerH / 2})`}
          >
            {yLabel}
          </text>
        )}

        {/* Data Points */}
        {validPoints.map((d, idx) => {
          const cx = scaleX(Number(d[xKey]));
          const cy = scaleY(Number(d[yKey]));
          const r = scaleR(d);
          const fill = (colorKey && d[colorKey]) || d.color || defaultColor;
          const isActive = hovered?.index === idx;

          return (
            <g
              key={d.id || d[labelKey] || idx}
              style={{ cursor: onPointClick ? 'pointer' : 'default' }}
              onMouseEnter={() => setHovered({ index: idx, datum: d, cx, cy })}
              onMouseLeave={() => setHovered(null)}
              onClick={() => onPointClick && onPointClick(d)}
            >
              {isActive && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={r + 4.5}
                  fill="none"
                  stroke="var(--ink-primary, #0B0B0D)"
                  strokeWidth="1.5"
                />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill={fill}
                fillOpacity={isActive ? 1 : 0.84}
                stroke="var(--chart-dot-fill, #ffffff)"
                strokeWidth="1.5"
              />
            </g>
          );
        })}

        {/* De-collided Point Labels rendered in top layer */}
        {validPoints.map((d, idx) => {
          const placement = labelPlacements.get(idx);
          if (!placement || !d[labelKey]) return null;
          const cx = scaleX(Number(d[xKey]));
          const cy = scaleY(Number(d[yKey]));
          const isActive = hovered?.index === idx;

          return (
            <g key={`lbl-${d.id || idx}`} style={{ pointerEvents: 'none' }}>
              {placement.nudged && (
                <line
                  x1={cx}
                  y1={cy}
                  x2={placement.x}
                  y2={placement.y - 3}
                  stroke="var(--chart-axis, rgba(15,17,21,0.22))"
                  strokeWidth="0.8"
                />
              )}
              <text
                x={placement.x}
                y={placement.y}
                textAnchor={placement.anchor}
                style={{
                  fontFamily: 'var(--font-sans)',
                  fontSize: '10px',
                  fontWeight: d.highlight || isActive ? 700 : 600,
                  fill: isActive ? CHART_BRAND : 'var(--ink-primary)',
                  paintOrder: 'stroke',
                  stroke: 'var(--chart-plot-bg, #FAFBFD)',
                  strokeWidth: 3,
                  strokeLinejoin: 'round',
                }}
              >
                {d[labelKey]}
              </text>
            </g>
          );
        })}
      </svg>

      {hovered && (
        <div
          className="chart-tooltip"
          style={{
            left: Math.min(Math.max(hovered.cx + 12, 8), Math.max(8, width - 215)),
            top: Math.max(8, hovered.cy - 68),
          }}
        >
          {renderTooltip ? (
            renderTooltip(hovered.datum)
          ) : (
            <>
              <div className="chart-tooltip__title">{hovered.datum[labelKey] || 'Point'}</div>
              <div className="chart-tooltip__row">
                <span className="chart-tooltip__key">{xLabel || xKey}</span>
                <span className="chart-tooltip__val">{xFormat(Number(hovered.datum[xKey]))}</span>
              </div>
              <div className="chart-tooltip__row">
                <span className="chart-tooltip__key">{yLabel || yKey}</span>
                <span className="chart-tooltip__val">{yFormat(Number(hovered.datum[yKey]))}</span>
              </div>
              {sizeKey && toFiniteNumber(hovered.datum[sizeKey]) !== null && (
                <div className="chart-tooltip__row">
                  <span className="chart-tooltip__key">{sizeKey}</span>
                  <span className="chart-tooltip__val">
                    {toFiniteNumber(hovered.datum[sizeKey]).toFixed(1)}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
