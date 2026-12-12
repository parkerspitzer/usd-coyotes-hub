import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import Navbar from './components/Navbar.jsx';
import BrandMark from './components/BrandMark.jsx';
import GameDetailDrawer from './components/GameDetailDrawer.jsx';
import PlayerProfileDrawer from './components/PlayerProfileDrawer.jsx';
import GlossaryDrawer from './components/GlossaryDrawer.jsx';
import { GlossaryContext } from './components/StatTerm.jsx';
import { SPORT_SUBTAB_IDS } from './components/SportSubNav.jsx';
import SyncModal from './components/SyncModal.jsx';
import { SYNC_ENABLED } from './config.js';
import HubOverview from './views/HubOverview.jsx';
import FootballView from './views/FootballView.jsx';
import MensBasketballView from './views/MensBasketballView.jsx';
import WomensBasketballView from './views/WomensBasketballView.jsx';
import WomensVolleyballView from './views/WomensVolleyballView.jsx';
import WomensSoccerView from './views/WomensSoccerView.jsx';
import { SPORT_KEYS, useSportsData } from './hooks/useSportsData.js';
import { useTheme } from './hooks/useTheme.js';

// Automatically binds to src/analytics/index.js
const analyticsModules = import.meta.glob('./analytics/index.js', { eager: true });
const analyticsEngine = analyticsModules['./analytics/index.js'] || null;

const VALID_TABS = new Set(['overview', ...SPORT_KEYS]);
const VALID_SUBTABS = new Set(SPORT_SUBTAB_IDS);

const THEME_BY_TAB = {
  overview: '',
  football: 'theme-football',
  mbb: 'theme-mbb',
  wbb: 'theme-wbb',
  wvb: 'theme-wvb',
  wsoc: 'theme-wsoc',
};

const SPORT_LABELS = {
  overview: 'Hub Overview',
  football: 'Football',
  mbb: "Men's Basketball",
  wbb: "Women's Basketball",
  wvb: "Women's Volleyball",
  wsoc: "Women's Soccer",
};

function computeSportAnalytics(sportKey, dataset, season) {
  if (!analyticsEngine || !dataset) return null;
  try {
    if (typeof analyticsEngine.analyzeSport === 'function') {
      return analyticsEngine.analyzeSport(sportKey, dataset, { season });
    }
    const fnMap = {
      football: analyticsEngine.analyzeFootball,
      mbb: analyticsEngine.analyzeMensBasketball || analyticsEngine.analyzeMBB,
      wbb: analyticsEngine.analyzeWomensBasketball || analyticsEngine.analyzeWBB,
      wvb: analyticsEngine.analyzeWomensVolleyball || analyticsEngine.analyzeWVB,
      wsoc: analyticsEngine.analyzeWomensSoccer || analyticsEngine.analyzeWSOC,
    };
    const fn = fnMap[sportKey];
    if (typeof fn === 'function') {
      return fn(dataset, { season });
    }
    return null;
  } catch (err) {
    console.error(`[USD Analytics] Error running ${sportKey} analytics:`, err);
    return null;
  }
}

function computeNextMatchup(sportKey, dataset, sportAnalytics) {
  if (!analyticsEngine || !dataset || typeof analyticsEngine.analyzeNextGameMatchup !== 'function') {
    return null;
  }
  try {
    return analyticsEngine.analyzeNextGameMatchup(sportKey, dataset, sportAnalytics);
  } catch (err) {
    console.error(`[USD Analytics] Error computing ${sportKey} next-game matchup:`, err);
    return null;
  }
}

function resolveGameFromDataset(dataset, selectedSeason, gameOrRef) {
  if (!gameOrRef) return null;
  // Already a full game object (has opponent object, stats, or completed flag)
  if (
    typeof gameOrRef === 'object' &&
    ((typeof gameOrRef.opponent === 'object' && gameOrRef.opponent !== null) ||
      gameOrRef.teamStats ||
      gameOrRef.playerStats ||
      gameOrRef.completed !== undefined)
  ) {
    return gameOrRef;
  }
  if (!dataset?.seasons) return null;

  const refSeason = typeof gameOrRef === 'object' ? gameOrRef.season : null;
  const seasonOrder = [
    refSeason,
    selectedSeason,
    dataset.defaultSeason,
    ...Object.keys(dataset.seasons).sort().reverse(),
  ].filter(Boolean);

  const uniqueSeasons = [...new Set(seasonOrder)];

  if (typeof gameOrRef === 'string' || typeof gameOrRef === 'number') {
    const targetId = String(gameOrRef);
    for (const sk of uniqueSeasons) {
      const games = dataset.seasons[sk]?.games || [];
      const found = games.find((g) => String(g.id) === targetId);
      if (found) return found;
    }
    return null;
  }

  if (typeof gameOrRef === 'object') {
    const targetDate = gameOrRef.date ? String(gameOrRef.date).slice(0, 10) : null;
    const targetOpp = gameOrRef.opponent ? String(gameOrRef.opponent).toLowerCase() : null;
    for (const sk of uniqueSeasons) {
      const games = dataset.seasons[sk]?.games || [];
      const found = games.find((g) => {
        if (gameOrRef.id && String(g.id) === String(gameOrRef.id)) return true;
        const gDate = g.date ? String(g.date).slice(0, 10) : '';
        const gOpp = String(g.opponent?.name || g.opponent?.shortName || '').toLowerCase();
        return Boolean(
          targetDate &&
            gDate === targetDate &&
            (!targetOpp || gOpp.includes(targetOpp) || targetOpp.includes(gOpp))
        );
      });
      if (found) return found;
    }
  }

  return null;
}

function buildGameLabel(game) {
  if (!game) return 'Game Detail';
  const prefix = game.location === 'away' ? '@' : 'vs';
  const opp =
    game.opponent?.shortName ||
    game.opponent?.name ||
    game.opponentName ||
    game.opponent?.abbreviation ||
    'Opponent';
  return `${prefix} ${opp}`;
}

function buildPlayerLabel(playerOrId, dataset, selectedSeason) {
  if (playerOrId && typeof playerOrId === 'object') {
    const rawName = playerOrId.name || playerOrId.displayName || playerOrId.playerName || '';
    const jersey =
      playerOrId.jersey !== null &&
      playerOrId.jersey !== undefined &&
      String(playerOrId.jersey).trim() !== ''
        ? `#${String(playerOrId.jersey).replace(/^#/, '').trim()} `
        : '';
    if (rawName) return `${jersey}${rawName}`.trim();
  }
  const refStr = String(playerOrId || '').trim();
  if (dataset?.seasons && refStr) {
    const sk = selectedSeason || dataset.defaultSeason;
    const players = dataset.seasons[sk]?.players || [];
    const found = players.find(
      (p) =>
        String(p.id) === refStr ||
        String(p.playerId) === refStr ||
        String(p.name || '').toLowerCase() === refStr.toLowerCase()
    );
    if (found) {
      const jersey =
        found.jersey !== null && found.jersey !== undefined && String(found.jersey).trim() !== ''
          ? `#${String(found.jersey).replace(/^#/, '').trim()} `
          : '';
      return `${jersey}${found.name || refStr}`.trim();
    }
  }
  return refStr || 'Player Profile';
}

function buildPlayerKey(sportKey, playerOrId) {
  if (playerOrId && typeof playerOrId === 'object') {
    const token =
      playerOrId.id ||
      playerOrId.playerId ||
      playerOrId.espnId ||
      playerOrId.name ||
      playerOrId.displayName ||
      'unknown';
    return `player:${sportKey}:${String(token).toLowerCase()}`;
  }
  return `player:${sportKey}:${String(playerOrId || 'unknown').toLowerCase()}`;
}

function parseHashRoute() {
  if (typeof window === 'undefined') return { tab: 'overview', subTab: null };
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (!raw) return { tab: 'overview', subTab: null };
  const [tabPart, subPart] = raw.split('/');
  const tab = VALID_TABS.has(tabPart) ? tabPart : 'overview';
  const subTab = subPart && VALID_SUBTABS.has(subPart) ? subPart : null;
  return { tab, subTab };
}

function buildDefaultSubTabs() {
  const initial = {
    football: 'overview',
    mbb: 'overview',
    wbb: 'overview',
    wvb: 'overview',
    wsoc: 'overview',
  };
  const { tab, subTab } = parseHashRoute();
  if (tab !== 'overview' && subTab) {
    initial[tab] = subTab;
  }
  return initial;
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState(() => parseHashRoute().tab);
  const [previousTab, setPreviousTab] = useState(null);
  const [subTabsBySport, setSubTabsBySport] = useState(buildDefaultSubTabs);
  const [drawerStack, setDrawerStack] = useState([]);
  const [isSyncOpen, setIsSyncOpen] = useState(false);
  const [glossaryState, setGlossaryState] = useState({
    isOpen: false,
    termId: null,
    sport: 'all',
  });

  const {
    meta,
    datasets,
    selectedSeasons,
    setSeasonForSport,
    globalCycle,
    setGlobalCycle,
    loading,
    errors,
    serverStatus,
    syncState,
    checkServerStatus,
    triggerSync,
    importData,
  } = useSportsData();

  useEffect(() => {
    if (SYNC_ENABLED) checkServerStatus();
  }, [checkServerStatus]);

  useEffect(() => {
    const onHashChange = () => {
      const { tab: next, subTab } = parseHashRoute();
      setActiveTab((prev) => {
        if (prev !== next) setPreviousTab(prev);
        return next;
      });
      if (next !== 'overview' && subTab) {
        setSubTabsBySport((prev) => ({ ...prev, [next]: subTab }));
      }
      setDrawerStack([]);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const openGlossary = useCallback(
    (termId = null, sportOverride = null) => {
      const targetSport =
        sportOverride || (activeTab !== 'overview' ? activeTab : 'all');
      setGlossaryState({
        isOpen: true,
        termId: termId || null,
        sport: targetSport,
      });
    },
    [activeTab]
  );

  const closeGlossary = useCallback(() => {
    setGlossaryState((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const handleSelectTab = useCallback((tabId, targetSubTab = null) => {
    if (!VALID_TABS.has(tabId)) return;
    setActiveTab((prev) => {
      if (prev !== tabId) setPreviousTab(prev);
      return tabId;
    });
    if (tabId !== 'overview' && targetSubTab && VALID_SUBTABS.has(targetSubTab)) {
      setSubTabsBySport((prev) => ({ ...prev, [tabId]: targetSubTab }));
    }
    setDrawerStack([]);
    if (typeof window !== 'undefined') {
      if (tabId === 'overview') {
        window.location.hash = '';
      } else if (targetSubTab && targetSubTab !== 'overview') {
        window.location.hash = `#${tabId}/${targetSubTab}`;
      } else {
        window.location.hash = `#${tabId}`;
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handleSubTabChange = useCallback((sportKey, subTabId) => {
    if (!VALID_SUBTABS.has(subTabId)) return;
    setSubTabsBySport((prev) => ({ ...prev, [sportKey]: subTabId }));
    if (typeof window !== 'undefined') {
      window.location.hash =
        subTabId === 'overview' ? `#${sportKey}` : `#${sportKey}/${subTabId}`;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handleBackToHub = useCallback(() => {
    handleSelectTab('overview');
  }, [handleSelectTab]);

  const handleOpenScout = useCallback(
    (sportKey) => {
      if (!VALID_TABS.has(sportKey) || sportKey === 'overview') return;
      handleSelectTab(sportKey, 'next-game');
    },
    [handleSelectTab]
  );

  const pushGame = useCallback(
    (gameOrRef, sportOverride) => {
      if (!gameOrRef) return;
      const sportKey =
        sportOverride ||
        (activeTab !== 'overview' ? activeTab : gameOrRef._sport || 'football');
      const resolved = resolveGameFromDataset(
        datasets[sportKey],
        selectedSeasons[sportKey],
        gameOrRef
      );
      if (!resolved) return;

      const gameKey = `game:${sportKey}:${String(
        resolved.id || `${resolved.dateDisplay || resolved.date}-${resolved.opponent?.name || ''}`
      )}`;
      const entry = {
        type: 'game',
        key: gameKey,
        sport: sportKey,
        game: resolved,
        label: buildGameLabel(resolved),
      };

      setDrawerStack((prev) => {
        const top = prev[prev.length - 1];
        if (top && top.key === entry.key) return prev;
        return [...prev, entry];
      });
    },
    [activeTab, datasets, selectedSeasons]
  );

  const pushPlayer = useCallback(
    (playerOrId, sportOverride) => {
      if (!playerOrId) return;
      const sportKey =
        sportOverride ||
        (activeTab !== 'overview' ? activeTab : playerOrId._sport || 'football');

      const entry = {
        type: 'player',
        key: buildPlayerKey(sportKey, playerOrId),
        sport: sportKey,
        playerRef: playerOrId,
        label: buildPlayerLabel(playerOrId, datasets[sportKey], selectedSeasons[sportKey]),
      };

      setDrawerStack((prev) => {
        const top = prev[prev.length - 1];
        if (top && top.key === entry.key) return prev;
        return [...prev, entry];
      });
    },
    [activeTab, datasets, selectedSeasons]
  );

  const goBack = useCallback(() => {
    setDrawerStack((prev) => (prev.length > 0 ? prev.slice(0, -1) : prev));
  }, []);

  const jumpToBreadcrumb = useCallback((index) => {
    if (index < 0) {
      setDrawerStack([]);
      return;
    }
    setDrawerStack((prev) => prev.slice(0, index + 1));
  }, []);

  const closeAllDrawers = useCallback(() => {
    setDrawerStack([]);
  }, []);

  const analyticsBySport = useMemo(() => {
    return {
      football: computeSportAnalytics('football', datasets.football, selectedSeasons.football),
      mbb: computeSportAnalytics('mbb', datasets.mbb, selectedSeasons.mbb),
      wbb: computeSportAnalytics('wbb', datasets.wbb, selectedSeasons.wbb),
      wvb: computeSportAnalytics('wvb', datasets.wvb, selectedSeasons.wvb),
      wsoc: computeSportAnalytics('wsoc', datasets.wsoc, selectedSeasons.wsoc),
    };
  }, [datasets, selectedSeasons]);

  const matchupsBySport = useMemo(() => {
    return {
      football: computeNextMatchup('football', datasets.football, analyticsBySport.football),
      mbb: computeNextMatchup('mbb', datasets.mbb, analyticsBySport.mbb),
      wbb: computeNextMatchup('wbb', datasets.wbb, analyticsBySport.wbb),
      wvb: computeNextMatchup('wvb', datasets.wvb, analyticsBySport.wvb),
      wsoc: computeNextMatchup('wsoc', datasets.wsoc, analyticsBySport.wsoc),
    };
  }, [datasets, analyticsBySport]);

  const activeDrawer = drawerStack.length > 0 ? drawerStack[drawerStack.length - 1] : null;
  const rootBreadcrumbLabel = SPORT_LABELS[activeTab] || 'Hub Overview';

  const drawerBreadcrumbs = useMemo(() => {
    if (!drawerStack.length) return [];
    return [
      { label: rootBreadcrumbLabel, index: -1 },
      ...drawerStack.map((item, idx) => ({
        label: item.label,
        index: idx,
      })),
    ];
  }, [drawerStack, rootBreadcrumbLabel]);

  const drawerBackLabel = useMemo(() => {
    if (drawerStack.length <= 1) return rootBreadcrumbLabel;
    return drawerStack[drawerStack.length - 2].label;
  }, [drawerStack, rootBreadcrumbLabel]);

  const selectedPlayerProfile = useMemo(() => {
    if (
      !activeDrawer ||
      activeDrawer.type !== 'player' ||
      !analyticsEngine ||
      typeof analyticsEngine.analyzePlayerProfile !== 'function'
    ) {
      return null;
    }
    const sportKey = activeDrawer.sport;
    const ds = datasets[sportKey];
    if (!ds) return null;
    try {
      return analyticsEngine.analyzePlayerProfile(
        sportKey,
        activeDrawer.playerRef,
        ds,
        analyticsBySport[sportKey]
      );
    } catch (err) {
      console.error(`[USD Analytics] Error computing player profile for ${sportKey}:`, err);
      return null;
    }
  }, [activeDrawer, datasets, analyticsBySport]);

  // Season dropdown options adapt to active sport tab or Hub global cycle
  const { seasonOptions, activeSeasonValue, handleNavbarSeasonChange } = useMemo(() => {
    if (activeTab === 'overview') {
      return {
        seasonOptions: [
          { value: 'current', label: 'Current Cycle' },
          { value: 'previous', label: 'Prior Cycle' },
        ],
        activeSeasonValue: globalCycle,
        handleNavbarSeasonChange: (val) => setGlobalCycle(val),
      };
    }

    const ds = datasets[activeTab];
    const keys = Object.keys(ds?.seasons || {}).sort().reverse();
    return {
      seasonOptions: keys.map((k) => ({
        value: k,
        label: ds.seasons[k]?.label || k,
      })),
      activeSeasonValue: selectedSeasons[activeTab] || ds?.defaultSeason || '',
      handleNavbarSeasonChange: (val) => setSeasonForSport(activeTab, val),
    };
  }, [activeTab, datasets, selectedSeasons, globalCycle, setGlobalCycle, setSeasonForSport]);

  const activeThemeClass = THEME_BY_TAB[activeTab] || '';
  const activeLastUpdated =
    activeTab === 'overview'
      ? meta?.generatedAt
      : datasets[activeTab]?.lastUpdated || meta?.sports?.[activeTab]?.lastUpdated;

  const activeSeasonLabel =
    activeTab !== 'overview'
      ? datasets[activeTab]?.seasons?.[activeSeasonValue]?.label || activeSeasonValue
      : '';

  const glossaryCtxValue = useMemo(
    () => ({
      openGlossary,
      closeGlossary,
      activeSport: activeTab !== 'overview' ? activeTab : undefined,
    }),
    [openGlossary, closeGlossary, activeTab]
  );

  const makeSportProps = (sportKey) => ({
    data: datasets[sportKey],
    analytics: analyticsBySport[sportKey],
    matchup: matchupsBySport[sportKey],
    season: selectedSeasons[sportKey] || datasets[sportKey]?.defaultSeason || '',
    onSeasonChange: (nextSeason) => setSeasonForSport(sportKey, nextSeason),
    onSyncSport: (target = sportKey) => triggerSync(target),
    onSelectGame: (game) => pushGame(game, sportKey),
    onSelectPlayer: (playerOrId) => pushPlayer(playerOrId, sportKey),
    onBackToHub: handleBackToHub,
    activeSubTab: subTabsBySport[sportKey] || 'overview',
    onSubTabChange: (subTabId) => handleSubTabChange(sportKey, subTabId),
    onOpenGlossary: (termId, sportOverride) =>
      openGlossary(termId || null, sportOverride || sportKey),
  });

  return (
    <GlossaryContext.Provider value={glossaryCtxValue}>
      <div className={`app-shell ${activeThemeClass}`}>
        <Navbar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          seasonOptions={seasonOptions}
          activeSeason={activeSeasonValue}
          onSeasonChange={handleNavbarSeasonChange}
          lastUpdated={activeLastUpdated}
          isSyncing={syncState.loading}
          onOpenSync={SYNC_ENABLED ? () => setIsSyncOpen(true) : null}
          onOpenGlossary={() =>
            openGlossary(null, activeTab !== 'overview' ? activeTab : 'all')
          }
          theme={theme}
          onToggleTheme={toggleTheme}
        />

        {activeTab !== 'overview' && (
          <div className="app-backbar" role="navigation" aria-label="Sport navigation">
            <div className="app-backbar__inner">
              <div className="row-wrap" style={{ gap: '10px' }}>
                <button
                  type="button"
                  id="back-to-overview-btn"
                  className="app-backbar__btn"
                  onClick={handleBackToHub}
                >
                  <ArrowLeft size={13} aria-hidden="true" />
                  <span>Back to Hub Overview</span>
                </button>
                {previousTab && previousTab !== 'overview' && previousTab !== activeTab && (
                  <button
                    type="button"
                    className="app-backbar__crumb"
                    onClick={() => handleSelectTab(previousTab)}
                  >
                    Return to {SPORT_LABELS[previousTab]}
                  </button>
                )}
              </div>

              <div className="app-backbar__trail">
                <button type="button" className="app-backbar__crumb" onClick={handleBackToHub}>
                  Overview
                </button>
                <span className="app-backbar__sep" aria-hidden="true">
                  /
                </span>
                <span className="app-backbar__current">{SPORT_LABELS[activeTab]}</span>
                {activeSeasonLabel && (
                  <>
                    <span className="app-backbar__sep" aria-hidden="true">
                      ·
                    </span>
                    <span>{activeSeasonLabel}</span>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        <main className="app-main" id="main-content">
          {Object.keys(errors).length > 0 && !loading && !datasets.football && !datasets.mbb && (
            <div
              className="panel"
              style={{
                marginBottom: '20px',
                borderLeft: '3px solid var(--coyote-red)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div>
                <strong>Datasets not yet populated in <code>public/data/</code>.</strong>
                <p className="text-muted" style={{ fontSize: '0.82rem', marginTop: '2px' }}>
                  Run <code>python3 pipeline/sync_all.py</code> or click Sync Data to pull live USD
                  Coyotes stats.
                </p>
              </div>
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={() => setIsSyncOpen(true)}
              >
                Open Sync Manager
              </button>
            </div>
          )}

          {activeTab === 'overview' && (
            <HubOverview
              meta={meta}
              datasets={datasets}
              analyticsBySport={analyticsBySport}
              matchupsBySport={matchupsBySport}
              selectedSeasons={selectedSeasons}
              globalCycle={globalCycle}
              onGlobalCycleChange={setGlobalCycle}
              onNavigateSport={handleSelectTab}
              onOpenScout={handleOpenScout}
              onSelectGame={pushGame}
              onSelectPlayer={pushPlayer}
              onOpenSync={SYNC_ENABLED ? () => setIsSyncOpen(true) : null}
              onOpenGlossary={openGlossary}
              onTriggerSync={SYNC_ENABLED ? triggerSync : null}
              serverStatus={serverStatus}
              syncState={syncState}
              loading={loading}
            />
          )}

          {activeTab === 'football' && <FootballView {...makeSportProps('football')} />}
          {activeTab === 'mbb' && <MensBasketballView {...makeSportProps('mbb')} />}
          {activeTab === 'wbb' && <WomensBasketballView {...makeSportProps('wbb')} />}
          {activeTab === 'wvb' && <WomensVolleyballView {...makeSportProps('wvb')} />}
          {activeTab === 'wsoc' && <WomensSoccerView {...makeSportProps('wsoc')} />}
        </main>

        <footer className="app-footer">
          <div className="app-footer__inner">
            <div className="app-footer__brand">
              <BrandMark variant="usd-white" height={28} />
              <span className="app-footer__divider" aria-hidden="true" />
              <div className="app-footer__meta">
                <span className="app-footer__title">
                  Coyotes Analytics · Season Statistics &amp; Matchup Insights
                </span>
                <span className="app-footer__sub">
                  Fan-built stats for Football · Basketball · Volleyball · Soccer
                </span>
              </div>
            </div>

            <div className="app-footer__leagues" aria-label="Athletic conferences">
              <BrandMark
                variant="mvfc"
                height={26}
                className="app-footer__league-mark"
                alt="Missouri Valley Football Conference"
              />
              <BrandMark
                variant="summit"
                height={24}
                className="app-footer__league-mark"
                alt="Summit League"
              />
            </div>
          </div>
          <p className="app-footer__disclaimer" role="note">
            This site is made by fans and has no affiliation with the University of South Dakota as an
            institution.
          </p>
        </footer>

        <GameDetailDrawer
          game={activeDrawer?.type === 'game' ? activeDrawer.game : null}
          sport={activeDrawer?.sport || activeTab}
          breadcrumbs={drawerBreadcrumbs}
          backLabel={drawerBackLabel}
          onBack={goBack}
          onJumpToBreadcrumb={jumpToBreadcrumb}
          onClose={closeAllDrawers}
          onSelectPlayer={(playerOrId) =>
            pushPlayer(playerOrId, activeDrawer?.sport || activeTab)
          }
        />

        <PlayerProfileDrawer
          profile={activeDrawer?.type === 'player' ? selectedPlayerProfile : null}
          sport={activeDrawer?.sport || activeTab}
          breadcrumbs={drawerBreadcrumbs}
          backLabel={drawerBackLabel}
          onBack={goBack}
          onJumpToBreadcrumb={jumpToBreadcrumb}
          onClose={closeAllDrawers}
          onSelectGame={(gameRef) =>
            pushGame(gameRef, activeDrawer?.sport || activeTab)
          }
        />

        <GlossaryDrawer
          isOpen={glossaryState.isOpen}
          onClose={closeGlossary}
          initialTermId={glossaryState.termId}
          initialSport={glossaryState.sport}
        />

        {SYNC_ENABLED && (
          <SyncModal
            isOpen={isSyncOpen}
            onClose={() => setIsSyncOpen(false)}
            meta={meta}
            selectedSeasons={selectedSeasons}
            serverStatus={serverStatus}
            syncState={syncState}
            onCheckStatus={checkServerStatus}
            onTriggerSync={triggerSync}
            onImportData={importData}
          />
        )}
      </div>
    </GlossaryContext.Provider>
  );
}
