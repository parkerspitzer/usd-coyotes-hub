import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { BookOpen, RefreshCw, Calendar, ChevronDown, Menu, Moon, Sun, X } from 'lucide-react';
import BrandMark from './BrandMark.jsx';
import './Navbar.css';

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

function SeasonControl({ seasonOptions, activeSeason, onSeasonChange, id }) {
  if (!seasonOptions.length) return null;
  return (
    <div className="navbar__season-wrap">
      <Calendar size={12} className="navbar__season-icon" aria-hidden="true" />
      <select
        id={id}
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
  );
}

function GuideButton({ onOpenGlossary, id = 'open-glossary-btn' }) {
  if (!onOpenGlossary) return null;
  return (
    <button
      type="button"
      id={id}
      className="navbar__guide-btn"
      onClick={() => onOpenGlossary()}
      title="Open plain-English Stat Guide and Data Dictionary"
    >
      <BookOpen size={13} aria-hidden="true" />
      <span className="navbar__guide-label">Stat Guide</span>
    </button>
  );
}

function SyncControl({ onOpenSync, isSyncing, lastUpdated, idPrefix = '' }) {
  const syncId = idPrefix ? `${idPrefix}-open-sync-btn` : 'open-sync-btn';
  const chipId = idPrefix ? `${idPrefix}-data-freshness-chip` : 'data-freshness-chip';

  if (onOpenSync) {
    return (
      <button
        type="button"
        id={syncId}
        className="navbar__sync-btn"
        onClick={onOpenSync}
        title={`Data snapshot: ${formatFreshness(lastUpdated)}`}
      >
        <RefreshCw size={12} className={isSyncing ? 'is-spinning' : ''} aria-hidden="true" />
        <span className="navbar__sync-label">{isSyncing ? 'Syncing…' : 'Sync Data'}</span>
        {lastUpdated && !isSyncing && <span className="navbar__live-dot" aria-hidden="true" />}
      </button>
    );
  }

  return (
    <span
      id={chipId}
      className="navbar__sync-btn navbar__sync-btn--static"
      title="Stats refresh automatically from ESPN and GoYotes.com"
    >
      <Calendar size={12} aria-hidden="true" />
      <span className="navbar__sync-label">
        {lastUpdated ? `Updated ${formatFreshness(lastUpdated)}` : 'Season snapshot'}
      </span>
    </span>
  );
}

function ThemeToggle({ theme = 'light', onToggleTheme, variant = 'desktop', id }) {
  if (!onToggleTheme) return null;
  const isDark = theme === 'dark';
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  if (variant === 'mobile') {
    return (
      <button
        type="button"
        id={id || 'theme-toggle-btn-mobile'}
        className={`navbar__theme-row ${isDark ? 'navbar__theme-row--dark' : ''}`}
        onClick={onToggleTheme}
        aria-pressed={isDark}
        aria-label={label}
      >
        <span className="navbar__theme-row-left">
          {isDark ? (
            <Sun size={16} className="navbar__theme-icon navbar__theme-icon--sun" aria-hidden="true" />
          ) : (
            <Moon size={16} className="navbar__theme-icon" aria-hidden="true" />
          )}
          <span className="navbar__theme-row-label">Dark Mode</span>
        </span>
        <span className="navbar__theme-switch" aria-hidden="true">
          <span className="navbar__theme-switch-state">{isDark ? 'On' : 'Off'}</span>
          <span className="navbar__theme-track">
            <span className="navbar__theme-thumb" />
          </span>
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      id={id || 'theme-toggle-btn'}
      className={`navbar__theme-btn ${isDark ? 'navbar__theme-btn--dark' : ''}`}
      onClick={onToggleTheme}
      aria-pressed={isDark}
      aria-label={label}
      title={label}
    >
      {isDark ? (
        <Sun size={14} className="navbar__theme-icon navbar__theme-icon--sun" aria-hidden="true" />
      ) : (
        <Moon size={14} className="navbar__theme-icon" aria-hidden="true" />
      )}
    </button>
  );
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
  theme = 'light',
  onToggleTheme,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuBtnRef = useRef(null);
  const closeBtnRef = useRef(null);
  const panelRef = useRef(null);
  const overlayId = useId();
  const titleId = `${overlayId}-title`;

  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const openMenu = useCallback(() => setMenuOpen(true), []);

  const handleSelectTab = useCallback(
    (tabId) => {
      onSelectTab(tabId);
      setMenuOpen(false);
    },
    [onSelectTab],
  );

  // Escape to close + restore focus; lock body scroll while open
  useEffect(() => {
    if (!menuOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        return;
      }

      if (event.key !== 'Tab' || !panelRef.current) return;

      const focusable = panelRef.current.querySelectorAll(
        'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);

    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 0);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(focusTimer);
      menuBtnRef.current?.focus();
    };
  }, [menuOpen]);

  return (
    <header className="navbar">
      <div className="navbar__stripe" aria-hidden="true" />
      <div className="navbar__inner">
        <button
          type="button"
          className="navbar__brand"
          onClick={() => handleSelectTab('overview')}
          aria-label="USD Coyotes Analytics Home"
        >
          <BrandMark variant="paw" height={30} decorative />
          <span className="navbar__brand-text">
            <span className="navbar__title">Coyotes Analytics</span>
            <span className="navbar__subtitle">University of South Dakota</span>
          </span>
        </button>

        <nav className="navbar__tabs navbar__tabs--desktop" aria-label="Sports navigation">
          {SPORT_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                id={`nav-tab-${tab.id}`}
                className={`navbar__tab ${active ? 'navbar__tab--active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => handleSelectTab(tab.id)}
              >
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="navbar__controls navbar__controls--desktop">
          <SeasonControl
            seasonOptions={seasonOptions}
            activeSeason={activeSeason}
            onSeasonChange={onSeasonChange}
            id="season-selector"
          />
          <GuideButton onOpenGlossary={onOpenGlossary} />
          <SyncControl onOpenSync={onOpenSync} isSyncing={isSyncing} lastUpdated={lastUpdated} />
          <ThemeToggle theme={theme} onToggleTheme={onToggleTheme} variant="desktop" />
        </div>

        <button
          ref={menuBtnRef}
          type="button"
          className="navbar__menu-btn"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={menuOpen}
          aria-controls={overlayId}
          onClick={() => (menuOpen ? closeMenu() : openMenu())}
        >
          {menuOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
        </button>
      </div>

      <div
        className={`navbar-overlay ${menuOpen ? 'navbar-overlay--open' : ''}`}
        aria-hidden={!menuOpen}
        {...(!menuOpen ? { inert: '' } : {})}
      >
        <button
          type="button"
          className="navbar-overlay__backdrop"
          tabIndex={menuOpen ? 0 : -1}
          aria-label="Close navigation menu"
          onClick={closeMenu}
        />
        <div
          ref={panelRef}
          id={overlayId}
          className="navbar-overlay__panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
        >
          <div className="navbar-overlay__header">
            <div className="navbar-overlay__heading">
              <span className="navbar-overlay__eyebrow">Navigate</span>
              <span id={titleId} className="navbar-overlay__title">
                Sports Menu
              </span>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              className="navbar-overlay__close"
              aria-label="Close navigation menu"
              onClick={closeMenu}
            >
              <X size={22} aria-hidden="true" />
            </button>
          </div>

          <nav className="navbar-overlay__nav" aria-label="Sports navigation">
            <p className="navbar-overlay__section-label" id={`${overlayId}-sports-label`}>
              Programs
            </p>
            <ul className="navbar-overlay__list" aria-labelledby={`${overlayId}-sports-label`}>
              {SPORT_TABS.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <li key={tab.id}>
                    <button
                      type="button"
                      id={`nav-overlay-tab-${tab.id}`}
                      className={`navbar-overlay__link ${
                        active ? 'navbar-overlay__link--active' : ''
                      }`}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => handleSelectTab(tab.id)}
                    >
                      <span>{tab.label}</span>
                      <span className="navbar-overlay__link-code">{tab.code}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="navbar-overlay__actions">
            <ThemeToggle theme={theme} onToggleTheme={onToggleTheme} variant="mobile" />
            <SeasonControl
              seasonOptions={seasonOptions}
              activeSeason={activeSeason}
              onSeasonChange={onSeasonChange}
              id="season-selector-mobile"
            />
            <GuideButton onOpenGlossary={onOpenGlossary} id="open-glossary-btn-mobile" />
            <SyncControl
              onOpenSync={onOpenSync}
              isSyncing={isSyncing}
              lastUpdated={lastUpdated}
              idPrefix="mobile"
            />
          </div>
        </div>
      </div>
    </header>
  );
}
