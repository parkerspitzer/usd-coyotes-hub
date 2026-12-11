import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Download, Search } from 'lucide-react';
import { findStatEntry } from '../data/statDictionary.js';
import StatTerm from './StatTerm.jsx';

function getValue(row, col) {
  if (!row || !col) return null;
  if (typeof col.accessor === 'function') return col.accessor(row);
  if (typeof col.key === 'string' && col.key.includes('.')) {
    return col.key.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), row);
  }
  return row[col.key];
}

function defaultFormat(val) {
  if (val === null || val === undefined || (typeof val === 'number' && !Number.isFinite(val))) {
    return '—';
  }
  return String(val);
}

/**
 * Sortable, searchable, filterable analytical StatTable with CSV export,
 * Coyote Red top-performer indicator, and automatic <StatTerm /> column header tooltips.
 */
export default function StatTable({
  columns = [],
  rows = [],
  sport,
  defaultSort,
  searchKeys = [],
  searchPlaceholder = 'Search roster or opponent…',
  filterKey,
  filterLabel = 'All',
  filterOptions,
  highlightTopN = 0,
  onRowClick,
  caption,
  exportFileName,
  compact = false,
  maxRows,
  emptyMessage = 'No matching records found.',
}) {
  const [sortState, setSortState] = useState(
    defaultSort || { key: columns[0]?.key || null, dir: 'desc' }
  );
  const [query, setQuery] = useState('');
  const [filterVal, setFilterVal] = useState('ALL');

  const computedFilterOptions = useMemo(() => {
    if (!filterKey) return [];
    if (Array.isArray(filterOptions) && filterOptions.length) return filterOptions;
    const set = new Set();
    (rows || []).forEach((r) => {
      const v = r?.[filterKey];
      if (v !== null && v !== undefined && String(v).trim() !== '') {
        set.add(String(v));
      }
    });
    return Array.from(set).sort();
  }, [filterKey, filterOptions, rows]);

  const filteredRows = useMemo(() => {
    const base = Array.isArray(rows) ? rows : [];
    const q = query.trim().toLowerCase();

    return base.filter((row) => {
      if (filterKey && filterVal !== 'ALL') {
        if (String(row?.[filterKey] ?? '') !== filterVal) return false;
      }
      if (!q) return true;
      const keys = searchKeys.length ? searchKeys : columns.map((c) => c.key).filter(Boolean);
      return keys.some((k) => {
        const val = k.includes('.')
          ? k.split('.').reduce((acc, p) => (acc == null ? undefined : acc[p]), row)
          : row?.[k];
        return val != null && String(val).toLowerCase().includes(q);
      });
    });
  }, [rows, query, searchKeys, columns, filterKey, filterVal]);

  const sortedRows = useMemo(() => {
    if (!sortState?.key) return filteredRows;
    const col = columns.find((c) => c.key === sortState.key);
    if (!col) return filteredRows;

    const dirMul = sortState.dir === 'asc' ? 1 : -1;
    return [...filteredRows].sort((a, b) => {
      const va = col.sortValue ? col.sortValue(a) : getValue(a, col);
      const vb = col.sortValue ? col.sortValue(b) : getValue(b, col);

      const aNull =
        va === null || va === undefined || va === '' || (typeof va === 'number' && !Number.isFinite(va));
      const bNull =
        vb === null || vb === undefined || vb === '' || (typeof vb === 'number' && !Number.isFinite(vb));
      if (aNull && bNull) return 0;
      if (aNull) return 1;
      if (bNull) return -1;

      const na = typeof va === 'number' ? va : Number(va);
      const nb = typeof vb === 'number' ? vb : Number(vb);
      if (col.align === 'right' || (Number.isFinite(na) && Number.isFinite(nb) && va !== '' && vb !== '')) {
        if (Number.isFinite(na) && Number.isFinite(nb)) {
          return (na - nb) * dirMul;
        }
      }
      return String(va).localeCompare(String(vb)) * dirMul;
    });
  }, [filteredRows, sortState, columns]);

  const displayedRows = maxRows ? sortedRows.slice(0, maxRows) : sortedRows;

  const toggleSort = (col) => {
    if (col.sortable === false) return;
    setSortState((prev) => {
      if (prev.key === col.key) {
        return { key: col.key, dir: prev.dir === 'desc' ? 'asc' : 'desc' };
      }
      return { key: col.key, dir: col.align === 'right' ? 'desc' : 'asc' };
    });
  };

  const handleExportCsv = () => {
    const header = columns.map((c) => `"${String(c.label || c.key).replace(/"/g, '""')}"`).join(',');
    const lines = sortedRows.map((row) =>
      columns
        .map((c) => {
          const val = getValue(row, c);
          const text = c.csvFormat ? c.csvFormat(val, row) : defaultFormat(val);
          return `"${String(text).replace(/"/g, '""')}"`;
        })
        .join(',')
    );
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFileName || 'usd-coyotes-stats.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const showToolbar = Boolean(searchKeys.length || filterKey || caption || exportFileName);

  return (
    <div className="stat-table-wrap">
      {showToolbar && (
        <div className="stat-table__toolbar">
          <div className="stat-table__filters">
            {caption && (
              <span className="kicker" style={{ marginRight: '8px', color: 'var(--ink-primary)' }}>
                {caption}
              </span>
            )}
            {searchKeys.length > 0 && (
              <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                <Search
                  size={13}
                  style={{
                    position: 'absolute',
                    left: '10px',
                    color: 'var(--ink-faint)',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  type="search"
                  className="input-control"
                  style={{
                    paddingLeft: '30px',
                    height: '32px',
                    width: '215px',
                    fontSize: '0.79rem',
                    background: 'var(--bg-surface-subtle)',
                  }}
                  placeholder={searchPlaceholder}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            )}
            {filterKey && computedFilterOptions.length > 1 && (
              <div className="segmented" role="group" aria-label={`Filter by ${filterLabel}`}>
                <button
                  type="button"
                  className={`segmented__btn ${filterVal === 'ALL' ? 'segmented__btn--active' : ''}`}
                  onClick={() => setFilterVal('ALL')}
                >
                  {filterLabel}
                </button>
                {computedFilterOptions.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className={`segmented__btn ${filterVal === opt ? 'segmented__btn--active' : ''}`}
                    onClick={() => setFilterVal(opt)}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="row-wrap">
            <span className="kicker">{sortedRows.length} rows</span>
            {exportFileName && sortedRows.length > 0 && (
              <button type="button" className="btn btn--sm" onClick={handleExportCsv}>
                <Download size={12} />
                <span>CSV</span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="stat-table__scroll">
        <table className={`stat-table ${compact ? 'stat-table--compact' : ''}`}>
          <thead>
            <tr>
              {columns.map((col) => {
                const isNum = col.align === 'right';
                const sortable = col.sortable !== false;
                const isSorted = sortState.key === col.key;
                const lookupKey = col.term || col.label;
                const matchedEntry =
                  col.tooltip !== false && lookupKey ? findStatEntry(lookupKey, sport) : null;

                return (
                  <th
                    key={col.key}
                    className={`${isNum ? 'is-num' : ''} ${sortable ? 'is-sortable' : ''} ${
                      isSorted ? 'is-sorted' : ''
                    }`}
                    style={col.width ? { width: col.width } : undefined}
                    onClick={() => sortable && toggleSort(col)}
                    title={
                      matchedEntry
                        ? undefined
                        : typeof col.tooltip === 'string'
                        ? col.tooltip
                        : col.label
                    }
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        flexDirection: isNum ? 'row-reverse' : 'row',
                      }}
                    >
                      {matchedEntry ? (
                        <StatTerm term={lookupKey} sport={sport} openOnClick={false}>
                          {col.label}
                        </StatTerm>
                      ) : (
                        <span>{col.label}</span>
                      )}
                      {sortable &&
                        (isSorted ? (
                          sortState.dir === 'asc' ? (
                            <ArrowUp size={11} />
                          ) : (
                            <ArrowDown size={11} />
                          )
                        ) : (
                          <ArrowUpDown size={10} style={{ opacity: 0.3 }} />
                        ))}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {displayedRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="stat-table__empty">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              displayedRows.map((row, idx) => (
                <tr
                  key={row.id || row.name || idx}
                  className={`${onRowClick ? 'is-clickable' : ''} ${
                    highlightTopN > 0 && idx < highlightTopN ? 'is-leader' : ''
                  }`}
                  onClick={() => onRowClick && onRowClick(row)}
                >
                  {columns.map((col) => {
                    const raw = getValue(row, col);
                    const content = col.render
                      ? col.render(raw, row, idx)
                      : col.format
                      ? col.format(raw, row)
                      : defaultFormat(raw);
                    return (
                      <td key={col.key} className={col.align === 'right' ? 'is-num' : ''}>
                        {content}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
