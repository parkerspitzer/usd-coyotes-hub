import React, { useMemo, useState } from 'react';

function cellColor(value, min, max, mode) {
  if (!Number.isFinite(value)) {
    return { bg: 'var(--chart-empty-cell-bg, #F3F4F6)', color: 'var(--ink-faint, #8A909B)', polarity: 'neutral' };
  }

  if (mode === 'sequential') {
    const span = max - min || 1;
    const t = Math.max(0, Math.min(1, (value - min) / span));
    const alpha = 0.1 + t * 0.78;
    // Sequential intensity uses brand Coyote Red (magnitude), not W/L polarity
    return {
      bg: `rgba(var(--chart-negative-rgb, 173, 0, 0), ${alpha.toFixed(2)})`,
      color: t > 0.52 ? 'var(--chart-label-on-dark, #FFFFFF)' : 'var(--chart-label-on-light, #0F1115)',
      polarity: t > 0.55 ? 'negative' : 'neutral',
    };
  }

  // Diverging: green = positive, Coyote Red = negative, gray = baseline
  const maxAbs = Math.max(Math.abs(min), Math.abs(max), 0.001);
  const t = Math.min(1, Math.abs(value) / maxAbs);
  if (Math.abs(value) < 1e-6) {
    return { bg: 'var(--chart-empty-cell-bg, #F3F4F6)', color: 'var(--chart-neutral, #646A74)', polarity: 'neutral' };
  }
  const alpha = 0.14 + t * 0.74;
  if (value > 0) {
    return {
      bg: `rgba(var(--chart-positive-rgb, 20, 108, 67), ${alpha.toFixed(2)})`,
      color: t > 0.5 ? 'var(--chart-label-on-dark, #FFFFFF)' : 'var(--chart-positive-strong, #0E4E30)',
      polarity: 'positive',
    };
  }
  return {
    bg: `rgba(var(--chart-negative-rgb, 173, 0, 0), ${alpha.toFixed(2)})`,
    color: t > 0.5 ? 'var(--chart-label-on-dark, #FFFFFF)' : 'var(--chart-negative-strong, #7A000A)',
    polarity: 'negative',
  };
}

function toFiniteNumber(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Precision HeatmapGrid for Quarter-by-Quarter or Set-by-Set dominance matrices.
 * Diverging mode: green (positive) ↔ gray (zero) ↔ Coyote Red (negative).
 */
export default function HeatmapGrid({
  rows = [],
  columns = [],
  cells,
  mode = 'diverging',
  min,
  max,
  valueFormat = (v) =>
    Number.isFinite(v)
      ? mode === 'diverging' && v > 0
        ? `+${v.toFixed(1)}`
        : v.toFixed(1)
      : '—',
  onCellClick,
  emptyMessage = 'No matrix data available.',
}) {
  const [hovered, setHovered] = useState(null);

  const cellLookup = useMemo(() => {
    const map = new Map();
    if (Array.isArray(cells)) {
      cells.forEach((c) => {
        if (c) map.set(`${c.rowId}::${c.colKey}`, c);
      });
    }
    return map;
  }, [cells]);

  const { minVal, maxVal } = useMemo(() => {
    const vals = [];
    rows.forEach((row) => {
      columns.forEach((col) => {
        const entry = cellLookup.get(`${row.id}::${col.key}`);
        const raw = entry ? entry.value : row?.[col.key];
        const num =
          typeof raw === 'object' && raw !== null
            ? toFiniteNumber(raw.value)
            : toFiniteNumber(raw);
        if (num !== null) vals.push(num);
      });
    });
    const parsedMin = toFiniteNumber(min);
    const parsedMax = toFiniteNumber(max);
    const dMin = parsedMin !== null ? parsedMin : vals.length ? Math.min(...vals) : -1;
    const dMax = parsedMax !== null ? parsedMax : vals.length ? Math.max(...vals) : 1;
    return { minVal: dMin, maxVal: dMax };
  }, [rows, columns, cellLookup, min, max]);

  if (!rows.length || !columns.length) {
    return <div className="chart-empty">{emptyMessage}</div>;
  }

  return (
    <div className="heatmap-wrap">
      <table className="heatmap-table">
        <thead>
          <tr>
            <th>Split</th>
            {columns.map((col) => (
              <th key={col.key}>{col.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id || row.label}>
              <td className="heatmap-row-label">
                {row.label}
                {row.sublabel && <span className="heatmap-row-sub">{row.sublabel}</span>}
              </td>
              {columns.map((col) => {
                const entry = cellLookup.get(`${row.id}::${col.key}`);
                const raw = entry ? entry : row?.[col.key];
                const obj = typeof raw === 'object' && raw !== null ? raw : { value: raw };
                const parsedNum = toFiniteNumber(obj.value);
                const validNum = parsedNum !== null ? parsedNum : NaN;
                const styleColors = cellColor(validNum, minVal, maxVal, mode);
                const display = obj.display !== undefined ? obj.display : valueFormat(validNum);

                return (
                  <td
                    key={col.key}
                    className="heatmap-cell"
                    data-polarity={styleColors.polarity}
                    style={{
                      backgroundColor: styleColors.bg,
                      color: styleColors.color,
                      cursor: onCellClick ? 'pointer' : 'default',
                    }}
                    onMouseEnter={() =>
                      setHovered({
                        rowLabel: row.label,
                        colLabel: col.label,
                        display,
                        detail: obj.detail,
                      })
                    }
                    onMouseLeave={() => setHovered(null)}
                    onClick={() =>
                      onCellClick && onCellClick({ row, col, value: validNum, cell: obj })
                    }
                  >
                    {display}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {hovered && (
        <div className="heatmap-readout">
          <span>
            <strong>{hovered.rowLabel}</strong> · {hovered.colLabel}
          </span>
          <span>
            <strong>{hovered.display}</strong>
            {hovered.detail ? ` — ${hovered.detail}` : ''}
          </span>
        </div>
      )}
    </div>
  );
}
