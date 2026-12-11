import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Search, X } from 'lucide-react';
import {
  STAT_CATEGORIES,
  STAT_DICTIONARY,
  STAT_SPORTS,
  searchStats,
} from '../data/statDictionary.js';
import './GlossaryDrawer.css';

const SPORT_FILTER_PILLS =
  Array.isArray(STAT_SPORTS) && STAT_SPORTS.length > 0
    ? [
        ...STAT_SPORTS.filter((s) => s.id !== 'general'),
        ...STAT_SPORTS.filter((s) => s.id === 'general'),
      ]
    : [
        { id: 'all', label: 'All Sports' },
        { id: 'football', label: 'Football' },
        { id: 'mbb', label: "Men's Basketball" },
        { id: 'wbb', label: "Women's Basketball" },
        { id: 'wvb', label: "Women's Volleyball" },
        { id: 'wsoc', label: "Women's Soccer" },
        { id: 'general', label: 'General' },
      ];

const SPORT_SHORT_LABELS = {
  football: 'FB',
  mbb: 'MBB',
  wbb: 'WBB',
  wvb: 'WVB',
  wsoc: 'WSOC',
  general: 'ALL',
};

function matchesSportFilter(entry, sportFilter) {
  if (!sportFilter || sportFilter === 'all') return true;
  const sports = Array.isArray(entry.sports) ? entry.sports : [];
  if (sportFilter === 'general') {
    return sports.includes('general') || sports.length === 0;
  }
  return sports.includes(sportFilter) || sports.includes('general');
}

function directionLabel(higherIsBetter) {
  if (higherIsBetter === true) return { text: 'Higher is better', cls: 'glossary-card__dir--high' };
  if (higherIsBetter === false) return { text: 'Lower is better', cls: 'glossary-card__dir--low' };
  if (higherIsBetter === 'context') {
    return { text: 'Context-dependent', cls: 'glossary-card__dir--ctx' };
  }
  return null;
}

/**
 * Searchable, sport-filterable Stat Guide & Data Dictionary slide-over drawer.
 *
 * Props:
 * - isOpen: boolean
 * - onClose: () => void
 * - initialTermId?: string | null (scrolls to & highlights this entry on open)
 * - initialSport?: string ('all' | 'football' | 'mbb' | 'wbb' | 'wvb' | 'wsoc' | 'general')
 */
export default function GlossaryDrawer({
  isOpen,
  onClose,
  initialTermId = null,
  initialSport = 'all',
}) {
  const [query, setQuery] = useState('');
  const [sportFilter, setSportFilter] = useState('all');
  const [highlightedId, setHighlightedId] = useState(null);
  const searchInputRef = useRef(null);
  const bodyRef = useRef(null);

  // Sync filter & highlight whenever drawer opens or target term changes
  useEffect(() => {
    if (!isOpen) return;

    const targetSport =
      initialSport && SPORT_FILTER_PILLS.some((p) => p.id === initialSport)
        ? initialSport
        : 'all';

    if (initialTermId) {
      setQuery('');
      const targetEntry = STAT_DICTIONARY.find((item) => item.id === initialTermId);
      if (targetEntry && !matchesSportFilter(targetEntry, targetSport)) {
        setSportFilter('all');
      } else {
        setSportFilter(targetSport);
      }
      setHighlightedId(initialTermId);
    } else {
      setSportFilter(targetSport);
      setHighlightedId(null);
    }
  }, [isOpen, initialTermId, initialSport]);

  // Scroll smoothly to highlighted term when visible
  useEffect(() => {
    if (!isOpen || !highlightedId) return undefined;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`glossary-term-${highlightedId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isOpen, highlightedId, sportFilter, query]);

  // Escape key closes drawer
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const { filteredEntries, isCrossSportFallback } = useMemo(() => {
    const runFilter = (targetSport) => {
      if (typeof searchStats === 'function') {
        return searchStats(query, targetSport);
      }
      const q = query.trim().toLowerCase();
      return STAT_DICTIONARY.filter((entry) => {
        if (!matchesSportFilter(entry, targetSport)) return false;
        if (!q) return true;
        const haystack = [
          entry.id,
          entry.abbr,
          entry.name,
          entry.category,
          entry.short,
          entry.plainEnglish,
          entry.formula,
          entry.benchmark,
          ...(Array.isArray(entry.aliases) ? entry.aliases : []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      });
    };

    const primary = runFilter(sportFilter);
    if (query.trim() && sportFilter !== 'all' && primary.length === 0) {
      const globalMatches = runFilter('all');
      if (globalMatches.length > 0) {
        return { filteredEntries: globalMatches, isCrossSportFallback: true };
      }
    }
    return { filteredEntries: primary, isCrossSportFallback: false };
  }, [query, sportFilter]);

  const activeSportLabel =
    SPORT_FILTER_PILLS.find((p) => p.id === sportFilter)?.label || sportFilter;

  const groupedEntries = useMemo(() => {
    const map = new Map();
    filteredEntries.forEach((entry) => {
      const cat = entry.category || 'Core & Cross-Sport';
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat).push(entry);
    });
    const order = Array.isArray(STAT_CATEGORIES) ? STAT_CATEGORIES : [];
    return Array.from(map.entries())
      .sort(([a], [b]) => {
        const ia = order.indexOf(a);
        const ib = order.indexOf(b);
        if (ia === -1 && ib === -1) return a.localeCompare(b);
        if (ia === -1) return 1;
        if (ib === -1) return -1;
        return ia - ib;
      })
      .map(([category, items]) => ({
        category,
        items,
      }));
  }, [filteredEntries]);

  if (!isOpen) return null;

  return (
    <div
      className="glossary-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Stat Guide and Data Dictionary"
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <aside className="glossary-drawer" id="glossary-drawer">
        <header className="glossary-header">
          <div className="glossary-header__top">
            <div>
              <div className="glossary-header__kicker">
                <BookOpen size={12} aria-hidden="true" />
                <span>USD Coyotes Reference</span>
              </div>
              <h2 className="glossary-header__title">Stat Guide &amp; Data Dictionary</h2>
              <p className="glossary-header__sub">
                Plain-English explanations for every metric used across USD Coyotes Athletics
              </p>
            </div>

            <button
              type="button"
              id="glossary-close-btn"
              className="btn btn--inverse btn--sm"
              onClick={onClose}
              aria-label="Close Stat Guide"
              title="Close Stat Guide"
            >
              <X size={15} />
            </button>
          </div>

          <div className="glossary-search-row">
            <div className="glossary-search">
              <Search size={14} className="glossary-search__icon" aria-hidden="true" />
              <input
                ref={searchInputRef}
                id="glossary-search-input"
                type="search"
                className="glossary-search__input"
                placeholder="Search by stat, abbreviation, or keyword — e.g. eFG%, xG, Havoc, Sideout…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightedId(null);
                }}
              />
              {query && (
                <button
                  type="button"
                  className="glossary-search__clear"
                  aria-label="Clear search"
                  onClick={() => setQuery('')}
                >
                  <X size={12} />
                </button>
              )}
            </div>
            <span className="glossary-count">
              {filteredEntries.length} of {STAT_DICTIONARY.length} stats
            </span>
          </div>

          <div className="glossary-pills" role="group" aria-label="Filter metrics by sport">
            {SPORT_FILTER_PILLS.map((pill) => {
              const active = sportFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  id={`glossary-filter-${pill.id}`}
                  className={`glossary-pill ${active ? 'glossary-pill--active' : ''}`}
                  aria-pressed={active}
                  onClick={() => {
                    setSportFilter(pill.id);
                    if (bodyRef.current) bodyRef.current.scrollTop = 0;
                  }}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        </header>

        <div className="glossary-body" ref={bodyRef}>
          {isCrossSportFallback && (
            <div className="glossary-fallback-note" role="status">
              <span>
                No matches under <strong>{activeSportLabel}</strong> for &ldquo;{query.trim()}
                &rdquo; — showing {filteredEntries.length}{' '}
                {filteredEntries.length === 1 ? 'match' : 'matches'} across All Sports.
              </span>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => setSportFilter('all')}
              >
                Switch to All Sports
              </button>
            </div>
          )}

          {groupedEntries.length === 0 ? (
            <div className="glossary-empty">
              <div className="glossary-empty__title">No matching stats found</div>
              <p style={{ fontSize: '0.82rem', maxWidth: '42ch' }}>
                Try searching by abbreviation (like eFG%, xG, YPP, or Sideout) or switch to All
                Sports.
              </p>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => {
                  setQuery('');
                  setSportFilter('all');
                }}
              >
                Reset Filters
              </button>
            </div>
          ) : (
            groupedEntries.map((group) => (
              <section key={group.category} className="glossary-group">
                <div className="glossary-group__head">
                  <h3 className="glossary-group__title">{group.category}</h3>
                  <span className="glossary-group__count">
                    {group.items.length} {group.items.length === 1 ? 'metric' : 'metrics'}
                  </span>
                </div>

                <div className="glossary-grid">
                  {group.items.map((entry) => {
                    const isHighlighted = highlightedId === entry.id;
                    const dir = directionLabel(entry.higherIsBetter);
                    const sportsList = Array.isArray(entry.sports) ? entry.sports : [];

                    return (
                      <article
                        key={entry.id}
                        id={`glossary-term-${entry.id}`}
                        className={`glossary-card ${
                          isHighlighted ? 'glossary-card--highlighted' : ''
                        }`}
                      >
                        <div className="glossary-card__top">
                          <div className="glossary-card__title-wrap">
                            {entry.abbr && (
                              <span className="glossary-card__abbr">{entry.abbr}</span>
                            )}
                            <h4 className="glossary-card__name">{entry.name}</h4>
                          </div>
                          {dir && (
                            <span className={`glossary-card__dir ${dir.cls}`}>{dir.text}</span>
                          )}
                        </div>

                        <p className="glossary-card__desc">
                          {entry.plainEnglish || entry.short}
                        </p>

                        {entry.formula && (
                          <div className="glossary-card__formula">
                            <span className="glossary-card__formula-label">Formula</span>
                            <span>{entry.formula}</span>
                          </div>
                        )}

                        {entry.benchmark && (
                          <div className="glossary-card__bench">
                            <span className="glossary-card__bench-label">What&apos;s Good</span>
                            <span>{entry.benchmark}</span>
                          </div>
                        )}

                        {sportFilter === 'all' && sportsList.length > 0 && (
                          <div className="glossary-card__sports">
                            {sportsList.map((sp) => (
                              <span key={sp} className="glossary-card__sport-chip">
                                {SPORT_SHORT_LABELS[sp] || sp}
                              </span>
                            ))}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
