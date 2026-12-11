import React from 'react';
import { BookOpen, RefreshCw, Calendar, ChevronDown } from 'lucide-react';
import BrandMark from './BrandMark.jsx';

export const SPORT_TABS = [
  { id: 'overview', label: 'Overview', code: 'ALL' },
  { id: 'football', label: 'Football', code: 'FB' },
  { id: 'mbb', label: "Men's Basketball", code: 'MBB' },
  { id: 'wbb', label: "Women's Basketball", code: 'WBB' },
  { id: 'wvb', label: "Women's Volleyball", code: 'WVB' },
  { id: 'wsoc', label: "Women's Soccer", code: 'WSOC' },
];

function formatFreshness(iso) {
  if (!iso) return 'Not synced';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Updated';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function Navbar({
  activeTab,
  onSelectTab,
  seasonOptions = [],
  activeSeason,
  onSeasonChange,
  lastUpdated,
  isSyncing = false,
  onOpenSync,
  onOpenGlossary,
}) {
  return (
    <header className="navbar">
      <div className="navbar__stripe" aria-hidden="true" />
      <div className="navbar__inner">
        <button
          type="button"
          className="navbar__brand"
          onClick={() => onSelectTab('overview')}
          aria-label="USD Coyotes Analytics Home"
        >
          <BrandMark variant="paw" height={30} decorative />
          <span className="navbar__brand-text">
            <span className="navbar__title">Coyotes Analytics</span>
            <span className="navbar__subtitle">University of South Dakota</span>
          </span>
        </button>

        <nav className="navbar__tabs" aria-label="Sports navigation">
          {SPORT_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                id={`nav-tab-${tab.id}`}
                className={`navbar__tab ${active ? 'navbar__tab--active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(tab.id)}
              >
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="navbar__controls">
          {seasonOptions.length > 0 && (
            <div className="navbar__season-wrap">
              <Calendar size={12} className="navbar__season-icon" aria-hidden="true" />
              <select
                id="season-selector"
                aria-label="Select season"
                className="navbar__season-select"
                value={activeSeason || ''}
                onChange={(e) => onSeasonChange && onSeasonChange(e.target.value)}
              >
                {seasonOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={12} className="navbar__season-chevron" aria-hidden="true" />
            </div>
          )}

          {onOpenGlossary && (
            <button
              type="button"
              id="open-glossary-btn"
              className="navbar__guide-btn"
              onClick={() => onOpenGlossary()}
              title="Open plain-English Stat Guide and Data Dictionary"
            >
              <BookOpen size={13} aria-hidden="true" />
              <span className="navbar__guide-label">Stat Guide</span>
            </button>
          )}

          {onOpenSync ? (
            <button
              type="button"
              id="open-sync-btn"
              className="navbar__sync-btn"
              onClick={onOpenSync}
              title={`Data snapshot: ${formatFreshness(lastUpdated)}`}
            >
              <RefreshCw size={12} className={isSyncing ? 'is-spinning' : ''} aria-hidden="true" />
              <span className="navbar__sync-label">{isSyncing ? 'Syncing…' : 'Sync Data'}</span>
              {lastUpdated && !isSyncing && <span className="navbar__live-dot" aria-hidden="true" />}
            </button>
          ) : (
            <span
              id="data-freshness-chip"
              className="navbar__sync-btn navbar__sync-btn--static"
              title="Stats refresh automatically from ESPN and GoYotes.com"
            >
              <Calendar size={12} aria-hidden="true" />
              <span className="navbar__sync-label">
                {lastUpdated ? `Updated ${formatFreshness(lastUpdated)}` : 'Season snapshot'}
              </span>
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
