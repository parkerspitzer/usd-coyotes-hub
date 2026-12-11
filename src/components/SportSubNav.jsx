import React from 'react';
import './SportSubNav.css';

export const SPORT_SUBTAB_IDS = ['overview', 'next-game', 'players', 'games-trends'];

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

  return (
    <div
      className="sport-subnav"
      role="navigation"
      aria-label={sportLabel ? `${sportLabel} sections` : 'Sport sections'}
    >
      <div className="sport-subnav__inner">
        <div className="sport-subnav__tabs" role="tablist" aria-label="Sport view tabs">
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
                className={`sport-subnav__tab ${isActive ? 'sport-subnav__tab--active' : ''}`}
                onClick={() => onChange && onChange(tab.id)}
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
