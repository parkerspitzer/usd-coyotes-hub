import React from 'react';
import './SportSubNav.css';

export const SPORT_SUBTAB_IDS = ['overview', 'next-game', 'players', 'games-trends', 'season'];

/**
 * Default 4-tab workspace structure shared across all 5 USD sport views.
 */
export const DEFAULT_SPORT_SUBTABS = [
  {
    id: 'overview',
    label: 'Overview',
    description: 'Team summary, core metrics, and season takeaways.',
  },
  {
    id: 'next-game',
    label: 'Next Game',
    description: 'Upcoming matchup comparison, win odds, and key players to watch.',
  },
  {
    id: 'players',
    label: 'Players',
    description: 'Individual leaders, roster tables, and player performance profiles.',
  },
  {
    id: 'games-trends',
    label: 'Games & Trends',
    description: 'Full schedule, game-by-game results, and season progression charts.',
  },
];

/**
 * Sticky architectural sub-navigation bar for focused 4-tab sport workspaces.
 *
 * Props:
 * - tabs: Array<{ id: string, label: string, badge?: string | number, description?: string }>
 * - activeTab: string
 * - onChange: (tabId: string) => void
 * - sportLabel?: string
 */
export default function SportSubNav({
  tabs = DEFAULT_SPORT_SUBTABS,
  activeTab = 'overview',
  onChange,
  sportLabel,
}) {
  const safeTabs = Array.isArray(tabs) && tabs.length > 0 ? tabs : DEFAULT_SPORT_SUBTABS;
  const activeTabObj = safeTabs.find((t) => t.id === activeTab) || safeTabs[0];
  const navLabel = sportLabel ? `${sportLabel} sections` : 'Sport sections';

  return (
    <div className="sport-subnav" role="navigation" aria-label={navLabel}>
      <div className="sport-subnav__inner">
        {sportLabel ? (
          <p className="sport-subnav__sport" aria-hidden="true">
            {sportLabel}
          </p>
        ) : null}

        <div className="sport-subnav__tabs" role="tablist" aria-label={navLabel}>
          {safeTabs.map((tab) => {
            const isActive = tab.id === activeTabObj?.id;
            const hasBadge =
              tab.badge !== undefined &&
              tab.badge !== null &&
              String(tab.badge).trim() !== '';

            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`sport-subtab-${tab.id}`}
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                className={`sport-subnav__tab ${isActive ? 'sport-subnav__tab--active' : ''}`}
                onClick={() => onChange && onChange(tab.id)}
                onKeyDown={(event) => {
                  if (!onChange) return;
                  const key = event.key;
                  if (key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'Home' && key !== 'End') {
                    return;
                  }
                  event.preventDefault();
                  const idx = safeTabs.findIndex((t) => t.id === activeTabObj?.id);
                  let nextIdx = idx;
                  if (key === 'ArrowRight') nextIdx = (idx + 1) % safeTabs.length;
                  if (key === 'ArrowLeft') nextIdx = (idx - 1 + safeTabs.length) % safeTabs.length;
                  if (key === 'Home') nextIdx = 0;
                  if (key === 'End') nextIdx = safeTabs.length - 1;
                  onChange(safeTabs[nextIdx].id);
                  window.requestAnimationFrame(() => {
                    document.getElementById(`sport-subtab-${safeTabs[nextIdx].id}`)?.focus();
                  });
                }}
              >
                <span className="sport-subnav__label">{tab.label}</span>
                {hasBadge && (
                  <span
                    className={`sport-subnav__badge ${
                      isActive ? 'sport-subnav__badge--active' : ''
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {activeTabObj?.description && (
          <p className="sport-subnav__desc" aria-live="polite">
            {activeTabObj.description}
          </p>
        )}
      </div>
    </div>
  );
}
