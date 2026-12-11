import { useCallback, useEffect, useState } from 'react';

export const SPORT_KEYS = ['football', 'mbb', 'wbb', 'wvb', 'wsoc'];

const DATA_FILES = {
  football: '/data/football.json',
  mbb: '/data/mbb.json',
  wbb: '/data/wbb.json',
  wvb: '/data/wvb.json',
  wsoc: '/data/wsoc.json',
};

function parseCsvGames(csvText) {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error('CSV must include a header row and at least one game row.');
  }
  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  return lines.slice(1).map((line, idx) => {
    const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const raw = {};
    headers.forEach((h, i) => {
      raw[h] = cols[i] ?? '';
    });
    const usdScore = raw.usdScore !== undefined && raw.usdScore !== '' ? Number(raw.usdScore) : null;
    const oppScore = raw.oppScore !== undefined && raw.oppScore !== '' ? Number(raw.oppScore) : null;
    const completed = usdScore !== null && oppScore !== null && Number.isFinite(usdScore) && Number.isFinite(oppScore);
    const result =
      raw.result ||
      (completed ? (usdScore > oppScore ? 'W' : usdScore < oppScore ? 'L' : 'T') : null);
    return {
      id: raw.id || `imported-${Date.now()}-${idx}`,
      date: raw.date || new Date().toISOString(),
      dateDisplay: raw.dateDisplay || (raw.date ? raw.date.slice(0, 10) : new Date().toISOString().slice(0, 10)),
      opponent: {
        id: raw.opponentId || `opp-${idx}`,
        name: raw.opponent || raw.opponentName || 'Imported Opponent',
        shortName: raw.opponentShort || raw.opponent || 'OPP',
        abbreviation: raw.opponentAbbr || 'OPP',
        logo: null,
        rank: raw.opponentRank ? Number(raw.opponentRank) : null,
      },
      location: raw.location || 'home',
      venue: raw.venue || 'Uploaded Box Score',
      attendance: raw.attendance ? Number(raw.attendance) : null,
      isConference: String(raw.isConference).toLowerCase() === 'true',
      isPostseason: String(raw.isPostseason).toLowerCase() === 'true',
      completed,
      result,
      usdScore,
      oppScore,
      lineScores: { periods: [], usd: [], opp: [] },
      teamStats: null,
      oppStats: null,
      playerStats: [],
      source: 'browser-csv-import',
    };
  });
}

function recomputeRecord(games = [], fallbackRecord = {}) {
  let wins = 0;
  let losses = 0;
  let ties = 0;
  let conferenceWins = 0;
  let conferenceLosses = 0;
  let conferenceTies = 0;
  let homeWins = 0;
  let homeLosses = 0;
  let homeTies = 0;
  let awayWins = 0;
  let awayLosses = 0;
  let awayTies = 0;
  let neutralWins = 0;
  let neutralLosses = 0;
  let neutralTies = 0;

  games.forEach((g) => {
    if (!g?.completed) return;
    if (g.result === 'W') {
      wins += 1;
      if (g.isConference) conferenceWins += 1;
      if (g.location === 'home') homeWins += 1;
      else if (g.location === 'away') awayWins += 1;
      else neutralWins += 1;
    } else if (g.result === 'L') {
      losses += 1;
      if (g.isConference) conferenceLosses += 1;
      if (g.location === 'home') homeLosses += 1;
      else if (g.location === 'away') awayLosses += 1;
      else neutralLosses += 1;
    } else if (g.result === 'T' || g.result === 'D') {
      ties += 1;
      if (g.isConference) conferenceTies += 1;
      if (g.location === 'home') homeTies += 1;
      else if (g.location === 'away') awayTies += 1;
      else neutralTies += 1;
    }
  });

  return {
    ...fallbackRecord,
    wins,
    losses,
    ties,
    conferenceWins,
    conferenceLosses,
    conferenceTies,
    homeWins,
    homeLosses,
    homeTies,
    awayWins,
    awayLosses,
    awayTies,
    neutralWins,
    neutralLosses,
    neutralTies,
  };
}

async function fetchJsonSafe(url, bust = false) {
  const target = bust ? `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}` : url;
  const res = await fetch(target, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.json();
}

export function useSportsData() {
  const [meta, setMeta] = useState(null);
  const [datasets, setDatasets] = useState({
    football: null,
    mbb: null,
    wbb: null,
    wvb: null,
    wsoc: null,
  });
  const [selectedSeasons, setSelectedSeasons] = useState({});
  const [globalCycle, setGlobalCycleState] = useState('current'); // 'current' | 'previous'
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState({});
  const [serverStatus, setServerStatus] = useState({ online: false, checked: false, data: null });
  const [syncState, setSyncState] = useState({
    loading: false,
    sport: null,
    message: null,
    error: false,
  });

  const loadAll = useCallback(async (bustCache = false) => {
    setLoading(true);
    const nextErrors = {};

    const [metaRes, ...sportResults] = await Promise.allSettled([
      fetchJsonSafe('/data/meta.json', bustCache),
      ...SPORT_KEYS.map((k) => fetchJsonSafe(DATA_FILES[k], bustCache)),
    ]);

    if (metaRes.status === 'fulfilled') {
      setMeta(metaRes.value);
    } else {
      nextErrors.meta = metaRes.reason?.message || 'Failed to load meta.json';
    }

    const nextDatasets = {};
    const defaultSeasons = {};

    SPORT_KEYS.forEach((key, idx) => {
      const r = sportResults[idx];
      if (r.status === 'fulfilled' && r.value) {
        nextDatasets[key] = r.value;
        const seasonKeys = Object.keys(r.value.seasons || {});
        defaultSeasons[key] = r.value.defaultSeason || seasonKeys[0] || '';
      } else {
        nextDatasets[key] = null;
        nextErrors[key] = r.reason?.message || `Failed to load ${key}.json`;
      }
    });

    setDatasets(nextDatasets);
    setSelectedSeasons((prev) => {
      const merged = { ...defaultSeasons };
      SPORT_KEYS.forEach((k) => {
        if (prev[k] && nextDatasets[k]?.seasons?.[prev[k]]) {
          merged[k] = prev[k];
        }
      });
      return merged;
    });
    setErrors(nextErrors);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

  const checkServerStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/status', { cache: 'no-store' });
      if (!res.ok) throw new Error(`Status ${res.status}`);
      const json = await res.json();
      setServerStatus({ online: Boolean(json?.ok), checked: true, data: json });
      if (json?.meta) setMeta(json.meta);
      return true;
    } catch {
      setServerStatus({ online: false, checked: true, data: null });
      return false;
    }
  }, []);

  const setSeasonForSport = useCallback((sport, seasonKey) => {
    setSelectedSeasons((prev) => ({ ...prev, [sport]: seasonKey }));
  }, []);

  const setGlobalCycle = useCallback(
    (cycle) => {
      setGlobalCycleState(cycle);
      setSelectedSeasons((prev) => {
        const next = { ...prev };
        SPORT_KEYS.forEach((k) => {
          const ds = datasets[k];
          if (!ds?.seasons) return;
          const keys = Object.keys(ds.seasons).sort().reverse();
          const def = ds.defaultSeason || keys[0];
          if (cycle === 'current') {
            next[k] = def;
          } else {
            const other = keys.find((s) => s !== def) || def;
            next[k] = other;
          }
        });
        return next;
      });
    },
    [datasets]
  );

  const triggerSync = useCallback(
    async (sport = 'all') => {
      setSyncState({
        loading: true,
        sport,
        message: `Syncing ${sport === 'all' ? 'all 5 USD Coyotes sports' : sport.toUpperCase()} from live feeds…`,
        error: false,
      });

      try {
        const res = await fetch('/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sport }),
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok || payload.ok === false) {
          throw new Error(payload.error || `Sync failed with HTTP ${res.status}`);
        }
        await loadAll(true);
        await checkServerStatus();
        const dur =
          payload.durationSeconds != null ? ` in ${Number(payload.durationSeconds).toFixed(1)}s` : '';
        setSyncState({
          loading: false,
          sport,
          message: `Synced ${sport === 'all' ? 'all 5 sports' : sport.toUpperCase()}${dur}. Fresh stats loaded.`,
          error: false,
        });
        return payload;
      } catch (err) {
        const offline = !serverStatus.online;
        setSyncState({
          loading: false,
          sport,
          message: offline
            ? 'Local sync server is not running on port 8787. Start `python3 pipeline/server.py` or use JSON/CSV import below.'
            : err?.message || 'Unable to complete live sync.',
          error: true,
        });
        return null;
      }
    },
    [loadAll, checkServerStatus, serverStatus.online]
  );

  const importData = useCallback(
    async ({ sport, season, format, content }) => {
      if (!SPORT_KEYS.includes(sport)) {
        throw new Error(`Unsupported sport key: ${sport}`);
      }
      const targetSeason = season || selectedSeasons[sport] || datasets[sport]?.defaultSeason || '2026';

      let parsedJson = null;
      if (format === 'json') {
        parsedJson = JSON.parse(content);
        if (parsedJson && parsedJson.seasons && typeof parsedJson.seasons === 'object') {
          // Full sport JSON replacement (handled directly in browser state; /api/import expects game rows)
          setDatasets((prev) => ({ ...prev, [sport]: parsedJson }));
          const def = parsedJson.defaultSeason || Object.keys(parsedJson.seasons)[0];
          if (def) setSelectedSeasons((prev) => ({ ...prev, [sport]: def }));
          return {
            ok: true,
            mode: 'browser',
            importedCount: Object.values(parsedJson.seasons).reduce(
              (acc, s) => acc + (s?.games?.length || 0),
              0
            ),
            message: `Replaced ${sport.toUpperCase()} dataset in browser session.`,
          };
        }
      }

      // 1. Try local sync server /api/import first if online
      try {
        const body =
          format === 'json'
            ? (() => {
                const games = Array.isArray(parsedJson)
                  ? parsedJson
                  : Array.isArray(parsedJson?.games)
                  ? parsedJson.games
                  : [parsedJson];
                return { sport, season: targetSeason, format: 'json', games };
              })()
            : { sport, season: targetSeason, format: 'csv', content };

        const res = await fetch('/api/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.ok) {
            await loadAll(true);
            return { ...json, mode: 'server' };
          }
        }
      } catch {
        // Fall back seamlessly to immediate client-side in-browser merge
      }

      // 2. Client-side immediate fallback (works completely offline)
      let incomingGames = [];
      let fullSeasonPayload = null;

      if (format === 'csv') {
        incomingGames = parseCsvGames(content);
      } else {
        if (parsedJson && Array.isArray(parsedJson.games)) {
          fullSeasonPayload = parsedJson;
          incomingGames = parsedJson.games;
        } else if (Array.isArray(parsedJson)) {
          incomingGames = parsedJson;
        } else if (parsedJson && typeof parsedJson === 'object') {
          incomingGames = [parsedJson];
        } else {
          throw new Error('JSON must be a game object, array of games, or sport dataset.');
        }
      }

      setDatasets((prev) => {
        const existingSport = prev[sport] || {
          sport,
          sportName: sport.toUpperCase(),
          defaultSeason: targetSeason,
          seasons: {},
        };
        const existingSeason = existingSport.seasons?.[targetSeason] || {
          season: targetSeason,
          label: targetSeason,
          record: {},
          teamStats: { usd: {}, opp: {} },
          games: [],
          players: [],
        };

        const byId = new Map();
        (existingSeason.games || []).forEach((g) => byId.set(g.id || `${g.dateDisplay}-${g.opponent?.name}`, g));
        incomingGames.forEach((g, idx) => {
          const id = g.id || `import-${Date.now()}-${idx}`;
          byId.set(id, { ...g, id });
        });
        const mergedGames = Array.from(byId.values()).sort((a, b) =>
          String(a.date || a.dateDisplay || '').localeCompare(String(b.date || b.dateDisplay || ''))
        );

        const nextSeason = {
          ...existingSeason,
          ...(fullSeasonPayload?.players ? { players: fullSeasonPayload.players } : {}),
          games: mergedGames,
          record: recomputeRecord(mergedGames, existingSeason.record),
        };

        return {
          ...prev,
          [sport]: {
            ...existingSport,
            lastUpdated: new Date().toISOString(),
            seasons: {
              ...existingSport.seasons,
              [targetSeason]: nextSeason,
            },
          },
        };
      });

      return {
        ok: true,
        mode: 'browser',
        importedCount: incomingGames.length,
        message: `Merged ${incomingGames.length} game(s) into ${sport.toUpperCase()} ${targetSeason} in browser session.`,
      };
    },
    [datasets, selectedSeasons, loadAll]
  );

  return {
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
    reloadAll: () => loadAll(true),
  };
}
