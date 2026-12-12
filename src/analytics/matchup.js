/**
 * USD Coyotes Next-Game Competitive Intelligence & Matchup Scout Engine.
 *
 * Produces sport-native competitive analysis across all 5 USD programs
 * ('football' | 'mbb' | 'wbb' | 'wvb' | 'wsoc'):
 *  - Upcoming game or Rival Rematch Benchmark metadata & recent 5-game form
 *  - Transparent Win Probability (plus 3-way W/D/L for soccer) & Projected Score / Margin model
 *  - 6–8 sport-native Tale of the Tape side-by-side comparison metrics
 *  - Top 4–6 Opponent Players to Watch with threat levels & multi-facet scouting notes
 *  - 2–3 Head-to-Head Positional / Star Player Battles (USD vs. Opponent)
 *  - 4–6 "What to Expect" tactical cards directly compatible with <InsightCard />
 *  - Historical Head-to-Head meeting digest
 *
 * Strictly zero-NaN / zero-Infinity even when opponent data is partial or null.
 */

import {
  clamp,
  computeRecord,
  extractSeasonSlice,
  formatDec,
  formatInt,
  formatPrimaryStat,
  getGameLocation,
  getGameResult,
  getGameScores,
  getOpponentInfo,
  isCompletedGame,
  isConferenceGame,
  num,
  numOrNull,
  pctNull,
  pickNum,
  pythagoreanWinPct,
  round,
  safeDiv,
  sortGamesChronologically,
} from './common.js';
import { computeNcaaPassEfficiency } from './football.js';
import { estimateSoccerXg } from './womensSoccer.js';

function normName(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Normalize a percentage value that might be stored either as 0..1 or 0..100 into 0..100.
 */
function toPct100(val, decimals = 1) {
  const n = numOrNull(val);
  if (n === null) return null;
  if (n >= 0 && n <= 1.0001) return round(n * 100, decimals);
  return round(n, decimals);
}

function fmtHitPct(val) {
  const n = numOrNull(val);
  if (n === null) return '—';
  if (n >= 0 && n < 1) return `.${String(Math.round(n * 1000)).padStart(3, '0')}`;
  if (n < 0 && n > -1) return `-.${String(Math.round(Math.abs(n) * 1000)).padStart(3, '0')}`;
  return n.toFixed(3);
}

function fmtDateShort(dateStr) {
  if (!dateStr) return 'TBD';
  const s = String(dateStr);
  const iso = s.slice(0, 10);
  const parts = iso.split('-');
  if (parts.length === 3) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mIdx = Number(parts[1]) - 1;
    const day = Number(parts[2]);
    if (mIdx >= 0 && mIdx < 12 && Number.isFinite(day)) {
      return `${months[mIdx]} ${day}, ${parts[0]}`;
    }
  }
  return iso;
}

/**
 * Log5 head-to-head win probability from two team win-strength probabilities (0..1).
 */
function log5(pA, pB) {
  const a = clamp(pA, 0.05, 0.95);
  const b = clamp(pB, 0.05, 0.95);
  const denom = a + b - 2 * a * b;
  if (denom <= 0) return 0.5;
  return clamp((a - a * b) / denom, 0.04, 0.96);
}

/**
 * Build a standardized Tale-of-the-Tape comparison row.
 */
function makeTapeRow({ id, label, usdValue, oppValue, format, higherIsBetter = true, diffDecimals = 1, diffSuffix = '', threshold = 0.01, detail = '' }) {
  const u = numOrNull(usdValue);
  const o = numOrNull(oppValue);
  const fmt = (v) => (v === null ? '—' : format(v));
  const rawDiff = u !== null && o !== null ? u - o : null;
  const advantageDiff = rawDiff === null ? null : higherIsBetter ? rawDiff : -rawDiff;

  let edge = 'even';
  if (advantageDiff !== null) {
    if (advantageDiff > threshold) edge = 'usd';
    else if (advantageDiff < -threshold) edge = 'opp';
  }

  let formattedDiff = '—';
  if (rawDiff !== null) {
    const sign = rawDiff > 0 ? '+' : '';
    if (diffSuffix === 'hit') {
      const pts = Math.round(rawDiff * 1000);
      formattedDiff = `${pts > 0 ? '+' : ''}${pts} pts`;
    } else {
      formattedDiff = `${sign}${round(rawDiff, diffDecimals).toFixed(diffDecimals)}${diffSuffix}`;
    }
  }

  return {
    id,
    label,
    usdValue: u !== null ? round(u, 3) : null,
    oppValue: o !== null ? round(o, 3) : null,
    usdFormatted: fmt(u),
    oppFormatted: fmt(o),
    diff: rawDiff !== null ? round(rawDiff, 3) : null,
    advantageDiff: advantageDiff !== null ? round(advantageDiff, 3) : null,
    edgeStrength: advantageDiff !== null ? round(Math.abs(advantageDiff) / Math.max(0.001, threshold), 2) : 0,
    formattedDiff,
    edge,
    higherIsBetter,
    detail,
  };
}

/**
 * Resolve nextGame payload from active season slice, top-level dataset, or fallback to first upcoming game.
 */
function resolveNextGamePayload(dataset, slice, sportAnalytics) {
  const seasonKey = slice.season;
  const seasonRaw =
    dataset?.seasons && !Array.isArray(dataset.seasons) && seasonKey ? dataset.seasons[seasonKey] : null;

  const direct = seasonRaw?.nextGame || dataset?.nextGame || null;
  if (direct && (direct.game || direct.opponent)) {
    return direct;
  }

  // Fallback: synthesize lightweight nextGame from first uncompleted game in dataset/sportAnalytics
  const upcoming = Array.isArray(sportAnalytics?.upcomingGames) && sportAnalytics.upcomingGames.length > 0
    ? sportAnalytics.upcomingGames[0]
    : (slice.games || []).find((g) => !isCompletedGame(g)) || null;

  if (!upcoming) return null;

  const opp = getOpponentInfo(upcoming);
  return {
    game: {
      id: upcoming.id ?? null,
      date: upcoming.date ?? null,
      dateDisplay: upcoming.dateDisplay || fmtDateShort(upcoming.date),
      timeDisplay: upcoming.timeDisplay || null,
      location: getGameLocation(upcoming),
      venue: upcoming.venue || null,
      broadcast: upcoming.broadcast || null,
      isConference: isConferenceGame(upcoming),
      isPostseason: Boolean(upcoming.isPostseason || upcoming.postseason),
      mode: 'upcoming',
      modeLabel: 'NEXT GAME SCOUT',
      odds: null,
      espnPredictor: null,
    },
    opponent: {
      id: opp.id,
      name: opp.name,
      shortName: opp.shortName,
      abbreviation: opp.abbreviation,
      logo: opp.logo,
      color: null,
      rank: opp.rank,
      conference: null,
      standing: null,
      record: null,
      recentForm: [],
      teamStats: null,
      oppAllowedStats: null,
      players: [],
    },
    headToHead: [],
  };
}

/**
 * Compute USD's last 5 completed games as a standardized recentForm array.
 */
function buildUsdRecentForm(slice) {
  const completed = sortGamesChronologically((slice.games || []).filter(isCompletedGame));
  return completed.slice(-5).map((g) => {
    const opp = getOpponentInfo(g);
    const scores = getGameScores(g);
    return {
      gameId: g.id ? String(g.id) : null,
      date: g.date || null,
      opponent: opp.shortName || opp.name,
      opponentAbbr: opp.abbreviation || opp.shortName?.slice(0, 4).toUpperCase() || 'OPP',
      result: getGameResult(g) || '—',
      usdScore: scores.usd,
      oppScore: scores.opp,
      location: getGameLocation(g),
    };
  });
}

/**
 * Normalize opponent recentForm array (supports any missing/variant fields).
 */
function normalizeOppRecentForm(rawForm) {
  if (!Array.isArray(rawForm)) return [];
  return rawForm.slice(-5).map((f) => ({
    date: f?.date || null,
    opponent: f?.opponent || f?.opponentAbbr || 'Opponent',
    opponentAbbr: f?.opponentAbbr || String(f?.opponent || 'OPP').slice(0, 4).toUpperCase(),
    result: String(f?.result || '—').toUpperCase().slice(0, 1),
    oppScore: numOrNull(f?.oppScore ?? f?.theirScore ?? f?.teamScore),
    theirScore: numOrNull(f?.theirScore ?? f?.opponentScore ?? f?.allowedScore),
    location: String(f?.location || 'home').toLowerCase(),
  }));
}

/**
 * Extract normalized Football team rates for either USD or Opponent.
 */
function extractFootballRates(teamStats, oppAllowedStats, gamesCountFallback, sportAnalyticsSide = null) {
  const ts = teamStats || {};
  const oa = oppAllowedStats || {};
  const g = Math.max(
    1,
    num(pickNum(ts, ['gamesWithStats', 'games', 'gp']) ?? gamesCountFallback, 0)
  );
  const gOpp = Math.max(
    1,
    num(pickNum(oa, ['gamesWithStats', 'games', 'gp']) ?? gamesCountFallback, 0)
  );

  // If sportAnalyticsSide (USD) is available, prefer its verified metrics where applicable
  const ppg =
    sportAnalyticsSide?.summary?.record?.avgPf ??
    pickNum(ts, ['ppg', 'pointsPerGame']) ??
    (pickNum(ts, ['points']) !== null ? round(ts.points / g, 1) : null);

  const oppPpg =
    sportAnalyticsSide?.summary?.record?.avgPa ??
    pickNum(oa, ['ppg', 'pointsPerGame']) ??
    (pickNum(oa, ['points']) !== null ? round(oa.points / gOpp, 1) : null);

  const plays = pickNum(ts, ['plays', 'totalPlays']);
  const totalYds = pickNum(ts, ['totalYards', 'totalYds']);
  const ypp =
    sportAnalyticsSide?.summary?.efficiency?.offYpp ??
    pickNum(ts, ['yardsPerPlay', 'ypp']) ??
    (plays && totalYds !== null ? round(totalYds / plays, 2) : null);

  const oppPlays = pickNum(oa, ['plays', 'totalPlays']);
  const oppTotalYds = pickNum(oa, ['totalYards', 'totalYds']);
  const defYpp =
    sportAnalyticsSide?.summary?.efficiency?.defYpp ??
    pickNum(oa, ['yardsPerPlay', 'ypp']) ??
    (oppPlays && oppTotalYds !== null ? round(oppTotalYds / oppPlays, 2) : null);

  const passYpg =
    sportAnalyticsSide?.passRun?.passYardsPerGame ??
    pickNum(ts, ['passYardsPerGame', 'passingYardsPerGame']) ??
    (pickNum(ts, ['passYards', 'passYds']) !== null ? round(pickNum(ts, ['passYards', 'passYds']) / g, 1) : null);

  const rushYpg =
    sportAnalyticsSide?.passRun?.rushYardsPerGame ??
    pickNum(ts, ['rushYardsPerGame', 'rushingYardsPerGame']) ??
    (pickNum(ts, ['rushYards', 'rushYds']) !== null ? round(pickNum(ts, ['rushYards', 'rushYds']) / g, 1) : null);

  const totalYpg =
    sportAnalyticsSide?.summary?.efficiency?.offYardsPerGame ??
    pickNum(ts, ['totalYardsPerGame', 'yardsPerGame']) ??
    (totalYds !== null ? round(totalYds / g, 1) : passYpg !== null && rushYpg !== null ? round(passYpg + rushYpg, 1) : null);

  const thirdDownPct =
    sportAnalyticsSide?.summary?.downs?.thirdDownPct ??
    (pickNum(ts, ['thirdDownAtt']) > 0
      ? pctNull(pickNum(ts, ['thirdDownConv']), pickNum(ts, ['thirdDownAtt']), 1)
      : toPct100(pickNum(ts, ['thirdDownPct']), 1));

  const redZoneTdPct =
    sportAnalyticsSide?.summary?.redZone?.usdTdPct ??
    (pickNum(ts, ['redZoneAtt']) > 0 && pickNum(ts, ['redZoneTDs', 'redZoneTd']) !== null
      ? pctNull(pickNum(ts, ['redZoneTDs', 'redZoneTd']), pickNum(ts, ['redZoneAtt']), 1)
      : toPct100(pickNum(ts, ['redZoneTdPct', 'redZonePct']), 1));

  const giveaways = pickNum(ts, ['turnovers']);
  const takeaways =
    pickNum(oa, ['turnovers']) ??
    (pickNum(ts, ['defInt']) !== null || pickNum(ts, ['fumblesRecovered']) !== null
      ? num(ts.defInt, 0) + num(ts.fumblesRecovered, 0)
      : null);

  const toMarginPerGame =
    sportAnalyticsSide?.summary?.turnovers?.marginPerGame ??
    pickNum(ts, ['turnoverMarginPerGame']) ??
    (takeaways !== null && giveaways !== null ? round((takeaways - giveaways) / g, 2) : null);

  const netYpp = ypp !== null && defYpp !== null ? round(ypp - defYpp, 2) : null;
  const scoringMargin = ppg !== null && oppPpg !== null ? round(ppg - oppPpg, 1) : null;

  return {
    ppg,
    oppPpg,
    scoringMargin,
    ypp,
    defYpp,
    netYpp,
    totalYpg,
    passYpg,
    rushYpg,
    thirdDownPct,
    redZoneTdPct,
    toMarginPerGame,
  };
}

/**
 * Extract normalized Basketball (MBB / WBB) team rates for USD or Opponent.
 */
function extractBasketballRates(teamStats, oppAllowedStats, gamesCountFallback, sportAnalyticsSide = null) {
  const ts = teamStats || {};
  const oa = oppAllowedStats || {};
  const g = Math.max(1, num(pickNum(ts, ['gamesWithStats', 'games', 'gp']) ?? gamesCountFallback, 0));
  const gOpp = Math.max(1, num(pickNum(oa, ['gamesWithStats', 'games', 'gp']) ?? gamesCountFallback, 0));

  const ppg =
    sportAnalyticsSide?.summary?.record?.avgPf ??
    pickNum(ts, ['ppg', 'pointsPerGame']) ??
    (pickNum(ts, ['points', 'pts']) !== null ? round(pickNum(ts, ['points', 'pts']) / g, 1) : null);

  const oppPpg =
    sportAnalyticsSide?.summary?.record?.avgPa ??
    pickNum(oa, ['ppg', 'pointsPerGame']) ??
    (pickNum(oa, ['points', 'pts']) !== null ? round(pickNum(oa, ['points', 'pts']) / gOpp, 1) : null);

  const fgm = pickNum(ts, ['fgm']);
  const fga = pickNum(ts, ['fga']);
  const fg3m = pickNum(ts, ['fg3m', 'threePm']);
  const fg3a = pickNum(ts, ['fg3a', 'threePa']);
  const ftm = pickNum(ts, ['ftm']);
  const fta = pickNum(ts, ['fta']);
  const orb = pickNum(ts, ['orb']);
  const reb = pickNum(ts, ['reb']);
  const ast = pickNum(ts, ['ast']);
  const tov = pickNum(ts, ['tov']);
  const stl = pickNum(ts, ['stl']);
  const blk = pickNum(ts, ['blk']);

  const fgPct =
    sportAnalyticsSide?.shotDiet?.fgPct ??
    sportAnalyticsSide?.synergy?.fgPct ??
    (fga > 0 && fgm !== null ? pctNull(fgm, fga, 1) : toPct100(pickNum(ts, ['fgPct']), 1));

  const efgPct =
    sportAnalyticsSide?.fourFactors?.offense?.efgPct ??
    (fga > 0 && fgm !== null && fg3m !== null ? pctNull(fgm + 0.5 * fg3m, fga, 1) : fgPct);

  const fg3Pct =
    sportAnalyticsSide?.shotDiet?.threePointPct ??
    sportAnalyticsSide?.synergy?.threePointPct ??
    (fg3a > 0 && fg3m !== null ? pctNull(fg3m, fg3a, 1) : toPct100(pickNum(ts, ['fg3Pct', 'threePointPct']), 1));

  const rpg = pickNum(ts, ['rpg', 'reboundsPerGame']) ?? (reb !== null ? round(reb / g, 1) : null);
  const apg = pickNum(ts, ['apg', 'assistsPerGame']) ?? (ast !== null ? round(ast / g, 1) : null);
  const topg = pickNum(ts, ['topg', 'turnoversPerGame']) ?? (tov !== null ? round(tov / g, 1) : null);
  const spg = pickNum(ts, ['spg', 'stealsPerGame']) ?? (stl !== null ? round(stl / g, 1) : null);
  const bpg = pickNum(ts, ['bpg', 'blocksPerGame']) ?? (blk !== null ? round(blk / g, 1) : null);
  const stocksPg = spg !== null || bpg !== null ? round(num(spg, 0) + num(bpg, 0), 1) : null;

  const astToTov =
    sportAnalyticsSide?.shotDiet?.astToTov ??
    sportAnalyticsSide?.synergy?.astToTov ??
    (ast !== null && tov > 0 ? round(ast / tov, 2) : apg !== null && topg > 0 ? round(apg / topg, 2) : null);

  // Estimate possessions & ORtg/DRtg/NetRtg if not directly supplied by sportAnalytics
  let ortg = sportAnalyticsSide?.summary?.efficiency?.ortg ?? null;
  let drtg = sportAnalyticsSide?.summary?.efficiency?.drtg ?? null;
  let netRtg = sportAnalyticsSide?.summary?.efficiency?.netRtg ?? null;

  if (ortg === null && fga !== null && fga > 0 && pickNum(ts, ['points', 'pts']) !== null) {
    const estPoss = 0.96 * (fga - num(orb, 0) + num(tov, 0) + 0.44 * num(fta, 0));
    if (estPoss > 0) {
      ortg = round((pickNum(ts, ['points', 'pts']) / estPoss) * 100, 1);
      if (oppPpg !== null && ppg !== null && estPoss / g > 0) {
        const possPerGame = estPoss / g;
        drtg = round((oppPpg / possPerGame) * 100, 1);
        netRtg = round(ortg - drtg, 1);
      }
    }
  }
  if (netRtg === null && ppg !== null && oppPpg !== null) {
    // Fallback net efficiency approximation (~1.42 pts per 100 possessions per raw PPG margin at ~70 pace)
    netRtg = round((ppg - oppPpg) * 1.42, 1);
  }

  const scoringMargin = ppg !== null && oppPpg !== null ? round(ppg - oppPpg, 1) : null;

  return {
    ppg,
    oppPpg,
    scoringMargin,
    fgPct,
    efgPct,
    fg3Pct,
    rpg,
    apg,
    topg,
    spg,
    bpg,
    stocksPg,
    astToTov,
    ortg,
    drtg,
    netRtg,
  };
}

/**
 * Extract normalized Women's Volleyball team rates for USD or Opponent.
 */
function extractWvbRates(teamStats, oppAllowedStats, sportAnalyticsSide = null) {
  const ts = teamStats || {};
  const oa = oppAllowedStats || {};
  const sets = Math.max(
    1,
    num(
      pickNum(ts, ['setsPlayed', 'sp']) ??
        (pickNum(ts, ['setsWon']) !== null && pickNum(ts, ['setsLost']) !== null
          ? ts.setsWon + ts.setsLost
          : null),
      0
    )
  );

  const hitPct =
    sportAnalyticsSide?.attack?.hitPct ??
    pickNum(ts, ['hitPct', 'hittingPct']) ??
    (pickNum(ts, ['ta']) > 0 && pickNum(ts, ['kills']) !== null && pickNum(ts, ['errors']) !== null
      ? round((ts.kills - ts.errors) / ts.ta, 3)
      : null);

  const oppHitPct =
    sportAnalyticsSide?.attack?.oppHitPct ??
    pickNum(oa, ['hitPct', 'hittingPct']) ??
    (pickNum(oa, ['ta']) > 0 && pickNum(oa, ['kills']) !== null && pickNum(oa, ['errors']) !== null
      ? round((oa.kills - oa.errors) / oa.ta, 3)
      : null);

  const killsPerSet =
    sportAnalyticsSide?.attack?.killsPerSet ??
    pickNum(ts, ['killsPerSet']) ??
    (pickNum(ts, ['kills']) !== null ? round(ts.kills / sets, 2) : null);

  const acesPerSet =
    sportAnalyticsSide?.servePass?.acesPerSet ??
    pickNum(ts, ['acesPerSet']) ??
    (pickNum(ts, ['aces']) !== null ? round(ts.aces / sets, 2) : null);

  const blocksPerSet =
    sportAnalyticsSide?.netDefense?.blocksPerSet ??
    pickNum(ts, ['blocksPerSet']) ??
    (pickNum(ts, ['totalBlocks']) !== null
      ? round(ts.totalBlocks / sets, 2)
      : pickNum(ts, ['bs']) !== null || pickNum(ts, ['ba']) !== null
        ? round((num(ts.bs, 0) + 0.5 * num(ts.ba, 0)) / sets, 2)
        : null);

  const digsPerSet =
    sportAnalyticsSide?.servePass?.digsPerSet ??
    pickNum(ts, ['digsPerSet']) ??
    (pickNum(ts, ['digs']) !== null ? round(ts.digs / sets, 2) : null);

  const setsWon = sportAnalyticsSide?.summary?.setsWon ?? pickNum(ts, ['setsWon']);
  const setsLost = sportAnalyticsSide?.summary?.setsLost ?? pickNum(ts, ['setsLost']);
  const setWinPct =
    sportAnalyticsSide?.summary?.setWinPct ??
    (setsWon !== null && setsLost !== null && setsWon + setsLost > 0
      ? pctNull(setsWon, setsWon + setsLost, 1)
      : null);

  const ptsFor = sportAnalyticsSide?.summary?.totalPointsFor ?? pickNum(ts, ['totalPointsScored']);
  const ptsAgainst = sportAnalyticsSide?.summary?.totalPointsAgainst ?? pickNum(ts, ['totalPointsAllowed']);
  const hitPctDiff = hitPct !== null && oppHitPct !== null ? round(hitPct - oppHitPct, 3) : null;

  return {
    hitPct,
    oppHitPct,
    hitPctDiff,
    killsPerSet,
    acesPerSet,
    blocksPerSet,
    digsPerSet,
    setWinPct,
    ptsFor,
    ptsAgainst,
  };
}

/**
 * Extract normalized Women's Soccer team rates for USD or Opponent.
 */
function extractWsocRates(teamStats, oppAllowedStats, gamesCountFallback, sportAnalyticsSide = null) {
  const ts = teamStats || {};
  const oa = oppAllowedStats || {};
  const g = Math.max(1, num(pickNum(ts, ['matchesWithStats', 'gamesWithStats', 'games', 'gp', 'matches']) ?? gamesCountFallback, 0));
  const gOpp = Math.max(1, num(pickNum(oa, ['matchesWithStats', 'gamesWithStats', 'games', 'gp', 'matches']) ?? gamesCountFallback, 0));

  const goalsFor = sportAnalyticsSide?.summary?.goalsFor ?? pickNum(ts, ['goals', 'goalsFor', 'gf']);
  const goalsAgainst = sportAnalyticsSide?.summary?.goalsAgainst ?? pickNum(oa, ['goals', 'goalsAllowed', 'ga']);

  const goalsPerMatch =
    sportAnalyticsSide?.summary?.goalsPerMatch ??
    pickNum(ts, ['goalsPerMatch', 'goalsPerGame', 'gpg']) ??
    (goalsFor !== null ? round(goalsFor / g, 2) : null);

  const gaa =
    sportAnalyticsSide?.summary?.gaa ??
    pickNum(ts, ['gaa']) ??
    pickNum(oa, ['goalsPerMatch', 'goalsPerGame', 'gaa']) ??
    (goalsAgainst !== null ? round(goalsAgainst / gOpp, 2) : null);

  const shots = pickNum(ts, ['shots', 'sh']);
  const sog = pickNum(ts, ['shotsOnGoal', 'sog']);
  const corners = pickNum(ts, ['corners', 'ck']);
  const oppShots = pickNum(oa, ['shots', 'sh']);
  const oppSog = pickNum(oa, ['shotsOnGoal', 'sog']);
  const oppCorners = pickNum(oa, ['corners', 'ck']);
  const saves = pickNum(ts, ['saves', 'sv']);

  const shotsPerMatch =
    sportAnalyticsSide?.attackAndControl?.shotsPerMatch ??
    pickNum(ts, ['shotsPerMatch', 'shotsPerGame']) ??
    (shots !== null ? round(shots / g, 1) : null);

  const sogPct =
    sportAnalyticsSide?.attackAndControl?.sogAccuracyPct ??
    (shots > 0 && sog !== null ? pctNull(sog, shots, 1) : toPct100(pickNum(ts, ['sogPct', 'sogAccuracyPct']), 1));

  const cornersPerMatch =
    sportAnalyticsSide?.attackAndControl?.cornersPerMatch ??
    pickNum(ts, ['cornersPerMatch', 'cornersPerGame']) ??
    (corners !== null ? round(corners / g, 1) : null);

  const savePct =
    sportAnalyticsSide?.goalkeeping?.savePct ??
    (saves !== null && goalsAgainst !== null && saves + goalsAgainst > 0
      ? pctNull(saves, saves + goalsAgainst, 1)
      : toPct100(pickNum(ts, ['savePct']), 1));

  const shutouts = sportAnalyticsSide?.goalkeeping?.cleanSheets ?? pickNum(ts, ['shutouts', 'cleanSheets', 'sho']);
  const cleanSheetPct =
    sportAnalyticsSide?.goalkeeping?.cleanSheetPct ??
    toPct100(pickNum(ts, ['cleanSheetPct', 'shutoutPct']), 1) ??
    (shutouts !== null ? pctNull(shutouts, g, 1) : null);

  const estXgTotal = estimateSoccerXg({ shots, shotsOnGoal: sog, corners });
  const estXgaTotal = estimateSoccerXg({ shots: oppShots, shotsOnGoal: oppSog, corners: oppCorners });

  const xgPerMatch =
    sportAnalyticsSide?.summary?.xgForPerMatch ??
    pickNum(ts, ['xgPerMatch', 'xgForPerMatch']) ??
    (estXgTotal !== null ? round(estXgTotal / g, 2) : goalsPerMatch);

  const xgaPerMatch =
    sportAnalyticsSide?.summary?.xgAgainstPerMatch ??
    pickNum(oa, ['xgPerMatch', 'xgAgainstPerMatch']) ??
    (estXgaTotal !== null ? round(estXgaTotal / gOpp, 2) : gaa);

  const netXgPerMatch =
    sportAnalyticsSide?.summary?.netXgPerMatch ??
    (xgPerMatch !== null && xgaPerMatch !== null ? round(xgPerMatch - xgaPerMatch, 2) : null);

  return {
    goalsFor,
    goalsAgainst,
    goalsPerMatch,
    gaa,
    xgPerMatch,
    xgaPerMatch,
    netXgPerMatch,
    shotsPerMatch,
    sogPct,
    cornersPerMatch,
    savePct,
    cleanSheetPct,
  };
}

/**
 * Build 6-8 sport-native Tale of the Tape rows.
 */
function buildTaleOfTheTape(sportKey, usdRates, oppRates) {
  if (sportKey === 'football') {
    return [
      makeTapeRow({ id: 'ppg', label: 'Points / Game', usdValue: usdRates.ppg, oppValue: oppRates.ppg, format: (v) => v.toFixed(1), higherIsBetter: true, diffDecimals: 1, threshold: 0.5, detail: 'Scoring offense' }),
      makeTapeRow({ id: 'opp-ppg', label: 'Points Allowed / G', usdValue: usdRates.oppPpg, oppValue: oppRates.oppPpg, format: (v) => v.toFixed(1), higherIsBetter: false, diffDecimals: 1, threshold: 0.5, detail: 'Scoring defense (lower is better)' }),
      makeTapeRow({ id: 'ypp', label: 'Yards / Play', usdValue: usdRates.ypp, oppValue: oppRates.ypp, format: (v) => v.toFixed(2), higherIsBetter: true, diffDecimals: 2, threshold: 0.15, detail: 'Down-to-down offensive efficiency' }),
      makeTapeRow({ id: 'pass-ypg', label: 'Passing YPG', usdValue: usdRates.passYpg, oppValue: oppRates.passYpg, format: (v) => v.toFixed(1), higherIsBetter: true, diffDecimals: 1, threshold: 5, detail: 'Aerial production per game' }),
      makeTapeRow({ id: 'rush-ypg', label: 'Rushing YPG', usdValue: usdRates.rushYpg, oppValue: oppRates.rushYpg, format: (v) => v.toFixed(1), higherIsBetter: true, diffDecimals: 1, threshold: 5, detail: 'Ground game production' }),
      makeTapeRow({ id: 'third-down', label: '3rd Down Conv %', usdValue: usdRates.thirdDownPct, oppValue: oppRates.thirdDownPct, format: (v) => `${v.toFixed(1)}%`, higherIsBetter: true, diffDecimals: 1, diffSuffix: '%', threshold: 1.5, detail: 'Drive sustainability' }),
      oppRates.redZoneTdPct !== null
        ? makeTapeRow({ id: 'rz-td', label: 'Red Zone TD %', usdValue: usdRates.redZoneTdPct, oppValue: oppRates.redZoneTdPct, format: (v) => `${v.toFixed(1)}%`, higherIsBetter: true, diffDecimals: 1, diffSuffix: '%', threshold: 2.0, detail: 'Finishing drives with 6' })
        : makeTapeRow({ id: 'def-ypp', label: 'Yards / Play Allowed', usdValue: usdRates.defYpp, oppValue: oppRates.defYpp, format: (v) => v.toFixed(2), higherIsBetter: false, diffDecimals: 2, threshold: 0.15, detail: 'Defensive down-to-down efficiency (lower is better)' }),
      makeTapeRow({ id: 'to-margin', label: 'Turnover Margin / G', usdValue: usdRates.toMarginPerGame, oppValue: oppRates.toMarginPerGame, format: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`, higherIsBetter: true, diffDecimals: 2, threshold: 0.15, detail: 'Takeaways minus giveaways' }),
    ];
  }

  if (sportKey === 'mbb') {
    return [
      makeTapeRow({ id: 'ppg', label: 'Points / Game', usdValue: usdRates.ppg, oppValue: oppRates.ppg, format: (v) => v.toFixed(1), higherIsBetter: true, diffDecimals: 1, threshold: 1.0, detail: 'Scoring output' }),
      makeTapeRow({ id: 'opp-ppg', label: 'Points Allowed / G', usdValue: usdRates.oppPpg, oppValue: oppRates.oppPpg, format: (v) => v.toFixed(1), higherIsBetter: false, diffDecimals: 1, threshold: 1.0, detail: 'Defensive scoring suppression' }),
      makeTapeRow({ id: 'efg', label: 'Effective FG %', usdValue: usdRates.efgPct, oppValue: oppRates.efgPct, format: (v) => `${v.toFixed(1)}%`, higherIsBetter: true, diffDecimals: 1, diffSuffix: '%', threshold: 0.8, detail: 'Shot-making efficiency (3PT weighted)' }),
      makeTapeRow({ id: 'fg3', label: '3-Point %', usdValue: usdRates.fg3Pct, oppValue: oppRates.fg3Pct, format: (v) => `${v.toFixed(1)}%`, higherIsBetter: true, diffDecimals: 1, diffSuffix: '%', threshold: 1.0, detail: 'Perimeter spacing accuracy' }),
      makeTapeRow({ id: 'rpg', label: 'Rebounds / Game', usdValue: usdRates.rpg, oppValue: oppRates.rpg, format: (v) => v.toFixed(1), higherIsBetter: true, diffDecimals: 1, threshold: 1.0, detail: 'Glass control' }),
      makeTapeRow({ id: 'apg', label: 'Assists / Game', usdValue: usdRates.apg, oppValue: oppRates.apg, format: (v) => v.toFixed(1), higherIsBetter: true, diffDecimals: 1, threshold: 0.7, detail: 'Ball movement & shot creation' }),
      makeTapeRow({ id: 'tov', label: 'Turnovers / Game', usdValue: usdRates.topg, oppValue: oppRates.topg, format: (v) => v.toFixed(1), higherIsBetter: false, diffDecimals: 1, threshold: 0.5, detail: 'Ball security (lower is better)' }),
      makeTapeRow({ id: 'net-rtg', label: 'Est. Net Efficiency', usdValue: usdRates.netRtg, oppValue: oppRates.netRtg, format: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`, higherIsBetter: true, diffDecimals: 1, threshold: 1.5, detail: 'Points per 100 possessions margin' }),
    ];
  }

  if (sportKey === 'wbb') {
    return [
      makeTapeRow({ id: 'ppg', label: 'Points / Game', usdValue: usdRates.ppg, oppValue: oppRates.ppg, format: (v) => v.toFixed(1), higherIsBetter: true, diffDecimals: 1, threshold: 1.0, detail: 'Scoring offense per game' }),
      makeTapeRow({ id: 'opp-ppg', label: 'Points Allowed / G', usdValue: usdRates.oppPpg, oppValue: oppRates.oppPpg, format: (v) => v.toFixed(1), higherIsBetter: false, diffDecimals: 1, threshold: 1.0, detail: 'Scoring defense (lower is better)' }),
      makeTapeRow({ id: 'fg', label: 'Field Goal %', usdValue: usdRates.fgPct, oppValue: oppRates.fgPct, format: (v) => `${v.toFixed(1)}%`, higherIsBetter: true, diffDecimals: 1, diffSuffix: '%', threshold: 0.8, detail: 'Overall shooting efficiency' }),
      makeTapeRow({ id: 'fg3', label: '3-Point %', usdValue: usdRates.fg3Pct, oppValue: oppRates.fg3Pct, format: (v) => `${v.toFixed(1)}%`, higherIsBetter: true, diffDecimals: 1, diffSuffix: '%', threshold: 1.0, detail: '3-point shooting accuracy' }),
      makeTapeRow({ id: 'stocks', label: 'Steals + Blocks / G', usdValue: usdRates.stocksPg, oppValue: oppRates.stocksPg, format: (v) => v.toFixed(1), higherIsBetter: true, diffDecimals: 1, threshold: 0.5, detail: 'Combined steals and blocks per game' }),
      makeTapeRow({ id: 'ast-tov', label: 'Assist / Turnover', usdValue: usdRates.astToTov, oppValue: oppRates.astToTov, format: (v) => v.toFixed(2), higherIsBetter: true, diffDecimals: 2, threshold: 0.08, detail: 'Ball security and passing ratio' }),
      makeTapeRow({ id: 'rpg', label: 'Rebounds / Game', usdValue: usdRates.rpg, oppValue: oppRates.rpg, format: (v) => v.toFixed(1), higherIsBetter: true, diffDecimals: 1, threshold: 1.0, detail: 'Rebounding control' }),
      makeTapeRow({ id: 'margin', label: 'Scoring Margin', usdValue: usdRates.scoringMargin, oppValue: oppRates.scoringMargin, format: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`, higherIsBetter: true, diffDecimals: 1, threshold: 1.5, detail: 'Average point differential' }),
    ];
  }

  if (sportKey === 'wsoc') {
    return [
      makeTapeRow({ id: 'goals-g', label: 'Goals / Match', usdValue: usdRates.goalsPerMatch, oppValue: oppRates.goalsPerMatch, format: (v) => v.toFixed(2), higherIsBetter: true, diffDecimals: 2, threshold: 0.15, detail: 'Attacking scoring output' }),
      makeTapeRow({ id: 'gaa', label: 'Goals Allowed (GAA)', usdValue: usdRates.gaa, oppValue: oppRates.gaa, format: (v) => v.toFixed(2), higherIsBetter: false, diffDecimals: 2, threshold: 0.15, detail: 'Goals allowed per match (lower is better)' }),
      makeTapeRow({ id: 'xg-g', label: 'Est. xG / Match', usdValue: usdRates.xgPerMatch, oppValue: oppRates.xgPerMatch, format: (v) => v.toFixed(2), higherIsBetter: true, diffDecimals: 2, threshold: 0.15, detail: 'Estimated chance quality per match' }),
      makeTapeRow({ id: 'shots-g', label: 'Shots / Match', usdValue: usdRates.shotsPerMatch, oppValue: oppRates.shotsPerMatch, format: (v) => v.toFixed(1), higherIsBetter: true, diffDecimals: 1, threshold: 0.8, detail: 'Attacking shot volume' }),
      makeTapeRow({ id: 'sog-pct', label: 'SOG Accuracy %', usdValue: usdRates.sogPct, oppValue: oppRates.sogPct, format: (v) => `${v.toFixed(1)}%`, higherIsBetter: true, diffDecimals: 1, diffSuffix: '%', threshold: 2.0, detail: 'Share of shots placed on frame' }),
      makeTapeRow({ id: 'corners-g', label: 'Corners / Match', usdValue: usdRates.cornersPerMatch, oppValue: oppRates.cornersPerMatch, format: (v) => v.toFixed(1), higherIsBetter: true, diffDecimals: 1, threshold: 0.5, detail: 'Set-piece pressure in opponent half' }),
      makeTapeRow({ id: 'save-pct', label: 'Save %', usdValue: usdRates.savePct, oppValue: oppRates.savePct, format: (v) => `${v.toFixed(1)}%`, higherIsBetter: true, diffDecimals: 1, diffSuffix: '%', threshold: 2.0, detail: 'Goalkeeping shot-stopping rate' }),
      makeTapeRow({ id: 'cs-pct', label: 'Clean Sheet %', usdValue: usdRates.cleanSheetPct, oppValue: oppRates.cleanSheetPct, format: (v) => `${v.toFixed(1)}%`, higherIsBetter: true, diffDecimals: 1, diffSuffix: '%', threshold: 3.5, detail: 'Shutout rate across matches' }),
    ];
  }

  // WVB
  return [
    makeTapeRow({ id: 'hit-pct', label: 'Hitting Efficiency', usdValue: usdRates.hitPct, oppValue: oppRates.hitPct, format: fmtHitPct, higherIsBetter: true, diffSuffix: 'hit', threshold: 0.012, detail: '(Kills - Errors) / Total Attempts' }),
    makeTapeRow({ id: 'opp-hit-pct', label: 'Opponent Hit %', usdValue: usdRates.oppHitPct, oppValue: oppRates.oppHitPct, format: fmtHitPct, higherIsBetter: false, diffSuffix: 'hit', threshold: 0.012, detail: 'Opponent attack efficiency allowed (lower is better)' }),
    makeTapeRow({ id: 'kills-s', label: 'Kills / Set', usdValue: usdRates.killsPerSet, oppValue: oppRates.killsPerSet, format: (v) => v.toFixed(2), higherIsBetter: true, diffDecimals: 2, threshold: 0.3, detail: 'Average kills scored per set' }),
    makeTapeRow({ id: 'aces-s', label: 'Service Aces / Set', usdValue: usdRates.acesPerSet, oppValue: oppRates.acesPerSet, format: (v) => v.toFixed(2), higherIsBetter: true, diffDecimals: 2, threshold: 0.12, detail: 'Direct points won from the service line' }),
    makeTapeRow({ id: 'blocks-s', label: 'Blocks / Set', usdValue: usdRates.blocksPerSet, oppValue: oppRates.blocksPerSet, format: (v) => v.toFixed(2), higherIsBetter: true, diffDecimals: 2, threshold: 0.12, detail: 'Front-row net defense' }),
    makeTapeRow({ id: 'digs-s', label: 'Digs / Set', usdValue: usdRates.digsPerSet, oppValue: oppRates.digsPerSet, format: (v) => v.toFixed(2), higherIsBetter: true, diffDecimals: 2, threshold: 0.4, detail: 'Back-row floor defense' }),
    makeTapeRow({ id: 'set-win-pct', label: 'Set Win %', usdValue: usdRates.setWinPct, oppValue: oppRates.setWinPct, format: (v) => `${v.toFixed(1)}%`, higherIsBetter: true, diffDecimals: 1, diffSuffix: '%', threshold: 2.0, detail: 'Share of sets won' }),
  ];
}

/**
 * Compute transparent Win Probability, Projected Score, Margin, Confidence, and Model Drivers.
 */
function buildProjection(sportKey, { usdRecord, oppRec, usdRates, oppRates, usdForm, oppForm, location, gameObj, oppAbbr }) {
  const drivers = [];

  // 1. Pythagorean Win Strength
  let usdPyth = usdRecord.games > 0 ? usdRecord.winPct : 0.5;
  let oppPyth = oppRec.games > 0 ? oppRec.winPct : 0.5;

  if (sportKey === 'football') {
    if (usdRates.ppg > 0 && usdRates.oppPpg > 0) usdPyth = pythagoreanWinPct(usdRates.ppg, usdRates.oppPpg, 2.37);
    if (oppRates.ppg > 0 && oppRates.oppPpg > 0) oppPyth = pythagoreanWinPct(oppRates.ppg, oppRates.oppPpg, 2.37);
  } else if (sportKey === 'mbb' || sportKey === 'wbb') {
    const exp = sportKey === 'mbb' ? 11.5 : 10.5;
    if (usdRates.ppg > 0 && usdRates.oppPpg > 0) usdPyth = pythagoreanWinPct(usdRates.ppg, usdRates.oppPpg, exp);
    if (oppRates.ppg > 0 && oppRates.oppPpg > 0) oppPyth = pythagoreanWinPct(oppRates.ppg, oppRates.oppPpg, exp);
  } else if (sportKey === 'wsoc') {
    if (usdRates.goalsPerMatch !== null && usdRates.gaa !== null) {
      usdPyth = pythagoreanWinPct(usdRates.goalsPerMatch + 0.25, usdRates.gaa + 0.25, 1.35);
    }
    if (oppRates.goalsPerMatch !== null && oppRates.gaa !== null) {
      oppPyth = pythagoreanWinPct(oppRates.goalsPerMatch + 0.25, oppRates.gaa + 0.25, 1.35);
    }
  } else {
    if (usdRates.ptsFor > 0 && usdRates.ptsAgainst > 0) usdPyth = pythagoreanWinPct(usdRates.ptsFor, usdRates.ptsAgainst, 5.0);
    else if (usdRates.setWinPct !== null) usdPyth = clamp(usdRates.setWinPct / 100, 0.1, 0.9);
    if (oppRates.ptsFor > 0 && oppRates.ptsAgainst > 0) oppPyth = pythagoreanWinPct(oppRates.ptsFor, oppRates.ptsAgainst, 5.0);
    else if (oppRates.setWinPct !== null) oppPyth = clamp(oppRates.setWinPct / 100, 0.1, 0.9);
  }

  // Blend Pythagorean with actual W-L% (70/30) so undefeated/elite records carry proper weight
  const usdStrength = usdRecord.games > 0 ? 0.7 * usdPyth + 0.3 * usdRecord.winPct : 0.5;
  const oppStrength = oppRec.games > 0 ? 0.7 * oppPyth + 0.3 * oppRec.winPct : 0.5;
  const baseProb = log5(usdStrength, oppStrength);

  const strengthDiff = round((usdStrength - oppStrength) * 100, 1);
  drivers.push({
    label: 'Pythagorean & Record Strength',
    edge: strengthDiff > 2.5 ? 'usd' : strengthDiff < -2.5 ? 'opp' : 'even',
    impact: `${strengthDiff >= 0 ? '+' : ''}${strengthDiff} pts`,
    detail: `USD ${round(usdStrength * 100, 0)}% vs ${oppAbbr} ${round(oppStrength * 100, 0)}% composite win expectation`,
  });

  // 2. Efficiency / Margin Delta
  let effShift = 0;
  let effDetail = 'Comparable efficiency profiles';
  let effImpact = 'Even';
  if (sportKey === 'football' && usdRates.netYpp !== null && oppRates.netYpp !== null) {
    const d = round(usdRates.netYpp - oppRates.netYpp, 2);
    effShift = clamp(d * 0.045, -0.1, 0.1);
    effImpact = `${d >= 0 ? '+' : ''}${d.toFixed(2)} Net YPP`;
    effDetail = `USD ${usdRates.netYpp >= 0 ? '+' : ''}${usdRates.netYpp} vs ${oppAbbr} ${oppRates.netYpp >= 0 ? '+' : ''}${oppRates.netYpp} Net YPP`;
  } else if ((sportKey === 'mbb' || sportKey === 'wbb') && usdRates.netRtg !== null && oppRates.netRtg !== null) {
    const d = round(usdRates.netRtg - oppRates.netRtg, 1);
    effShift = clamp(d * 0.006, -0.12, 0.12);
    effImpact = `${d >= 0 ? '+' : ''}${d.toFixed(1)} NetRtg`;
    effDetail = `USD ${usdRates.netRtg >= 0 ? '+' : ''}${usdRates.netRtg} vs ${oppAbbr} ${oppRates.netRtg >= 0 ? '+' : ''}${oppRates.netRtg} Net Efficiency`;
  } else if (sportKey === 'wsoc' && usdRates.netXgPerMatch !== null && oppRates.netXgPerMatch !== null) {
    const d = round(usdRates.netXgPerMatch - oppRates.netXgPerMatch, 2);
    effShift = clamp(d * 0.08, -0.11, 0.11);
    effImpact = `${d >= 0 ? '+' : ''}${d.toFixed(2)} Net xG/M`;
    effDetail = `USD ${usdRates.netXgPerMatch >= 0 ? '+' : ''}${usdRates.netXgPerMatch} vs ${oppAbbr} ${oppRates.netXgPerMatch >= 0 ? '+' : ''}${oppRates.netXgPerMatch} Net xG/match`;
  } else if (sportKey === 'wvb' && usdRates.hitPctDiff !== null && oppRates.hitPctDiff !== null) {
    const d = round((usdRates.hitPctDiff - oppRates.hitPctDiff) * 1000, 0);
    effShift = clamp(d * 0.0014, -0.12, 0.12);
    effImpact = `${d >= 0 ? '+' : ''}${d} hit pts`;
    effDetail = `Hitting efficiency margin edge (${fmtHitPct(usdRates.hitPctDiff)} vs ${fmtHitPct(oppRates.hitPctDiff)})`;
  } else if (sportKey === 'wvb' && usdRates.hitPct !== null && oppRates.hitPct !== null) {
    const d = round((usdRates.hitPct - oppRates.hitPct) * 1000, 0);
    effShift = clamp(d * 0.0012, -0.1, 0.1);
    effImpact = `${d >= 0 ? '+' : ''}${d} hit pts`;
    effDetail = `Hitting efficiency (${fmtHitPct(usdRates.hitPct)} vs ${fmtHitPct(oppRates.hitPct)})`;
  }
  drivers.push({
    label:
      sportKey === 'football'
        ? 'Play-by-Play Efficiency'
        : sportKey === 'wvb'
          ? 'Attack Efficiency Edge'
          : sportKey === 'wsoc'
            ? 'Expected Goals (xG) Edge'
            : 'Net Rating Efficiency',
    edge: effShift > 0.012 ? 'usd' : effShift < -0.012 ? 'opp' : 'even',
    impact: effImpact,
    detail: effDetail,
  });

  // 3. Venue / Home-Field Advantage
  const homeBoost = sportKey === 'wvb' ? 0.045 : sportKey === 'football' || sportKey === 'wsoc' ? 0.065 : 0.075;
  const venueShift = location === 'home' ? homeBoost : location === 'away' ? -homeBoost : 0;
  drivers.push({
    label: 'Venue Factor',
    edge: venueShift > 0 ? 'usd' : venueShift < 0 ? 'opp' : 'even',
    impact: location === 'home' ? 'USD Home' : location === 'away' ? 'Road Test' : 'Neutral Site',
    detail:
      location === 'home'
        ? `Home-venue edge in Vermillion (+${round(homeBoost * 100, 1)}% win prob)`
        : location === 'away'
          ? `Host-venue advantage for ${oppAbbr} (-${round(homeBoost * 100, 1)}% win prob)`
          : 'Neutral floor — zero venue adjustment',
  });

  // 4. Recent 5-Game Form (counts T/D draws as 0.5 for soccer!)
  const formWinRate = (arr) => {
    const valid = arr.filter((x) => x.result === 'W' || x.result === 'L' || x.result === 'T' || x.result === 'D');
    if (valid.length === 0) return null;
    const pts = valid.reduce((acc, x) => acc + (x.result === 'W' ? 1 : x.result === 'T' || x.result === 'D' ? 0.5 : 0), 0);
    return pts / valid.length;
  };
  const usdL5 = formWinRate(usdForm);
  const oppL5 = formWinRate(oppForm);
  let formShift = 0;
  if (usdL5 !== null && oppL5 !== null) {
    formShift = clamp((usdL5 - oppL5) * 0.05, -0.04, 0.04);
    const fmtFormRec = (arr) => {
      const w = arr.filter((x) => x.result === 'W').length;
      const l = arr.filter((x) => x.result === 'L').length;
      const t = arr.filter((x) => x.result === 'T' || x.result === 'D').length;
      return t > 0 ? `${w}-${l}-${t}` : `${w}-${l}`;
    };
    drivers.push({
      label: 'Recent 5-Match Form',
      edge: formShift > 0.008 ? 'usd' : formShift < -0.008 ? 'opp' : 'even',
      impact: `USD ${fmtFormRec(usdForm)} vs ${fmtFormRec(oppForm)}`,
      detail: 'Last 5 outings momentum factor',
    });
  }

  let rawProb = clamp(baseProb + effShift + venueShift + formShift, 0.06, 0.94);

  // 5. Optional ESPN Predictor Reference (25% blend when available)
  const espnUsdPct = numOrNull(gameObj?.espnPredictor?.usdWinPct);
  if (espnUsdPct !== null && espnUsdPct > 0 && espnUsdPct < 100) {
    const espnP = clamp(espnUsdPct / 100, 0.03, 0.97);
    rawProb = clamp(0.75 * rawProb + 0.25 * espnP, 0.05, 0.95);
    drivers.push({
      label: 'ESPN Matchup Predictor',
      edge: espnUsdPct >= 53 ? 'usd' : espnUsdPct <= 47 ? 'opp' : 'even',
      impact: `${round(espnUsdPct, 1)}% USD`,
      detail: 'External pregame win probability reference',
    });
  }

  const usdWinProb = round(rawProb * 100, 1);
  const oppWinProb = round(100 - usdWinProb, 1);
  const gapFromEven = Math.abs(usdWinProb - 50);
  const confidence = gapFromEven >= 18 ? 'High' : gapFromEven >= 8 ? 'Moderate' : 'Toss-Up';
  const favoredTeam = usdWinProb > 51.5 ? 'usd' : oppWinProb > 51.5 ? 'opp' : 'even';

  // Projected Score / Margin + Optional 3-Way Draw Probabilities for Soccer
  let projectedUsdScore = null;
  let projectedOppScore = null;
  let projectedMargin = null;
  let projectedScoreDisplay = '—';
  let drawProb = null;
  let threeWayProbs = null;

  if (sportKey === 'wvb') {
    if (usdWinProb >= 72) {
      projectedUsdScore = 3;
      projectedOppScore = 0;
    } else if (usdWinProb >= 60) {
      projectedUsdScore = 3;
      projectedOppScore = 1;
    } else if (usdWinProb >= 50) {
      projectedUsdScore = 3;
      projectedOppScore = 2;
    } else if (usdWinProb >= 40) {
      projectedUsdScore = 2;
      projectedOppScore = 3;
    } else if (usdWinProb >= 28) {
      projectedUsdScore = 1;
      projectedOppScore = 3;
    } else {
      projectedUsdScore = 0;
      projectedOppScore = 3;
    }
    projectedMargin = projectedUsdScore - projectedOppScore;
    projectedScoreDisplay = `USD ${projectedUsdScore} – ${projectedOppScore} ${oppAbbr}`;
  } else if (sportKey === 'wsoc') {
    const homeGoals = location === 'home' ? 0.22 : location === 'away' ? -0.22 : 0;
    const uOff = usdRates.xgPerMatch ?? usdRates.goalsPerMatch ?? 1.25;
    const uDef = usdRates.xgaPerMatch ?? usdRates.gaa ?? 1.25;
    const oOff = oppRates.xgPerMatch ?? oppRates.goalsPerMatch ?? 1.25;
    const oDef = oppRates.xgaPerMatch ?? oppRates.gaa ?? 1.25;

    const projU = clamp(0.5 * (uOff + oDef) + homeGoals / 2, 0.3, 3.8);
    const projO = clamp(0.5 * (oOff + uDef) - homeGoals / 2, 0.3, 3.8);

    projectedUsdScore = Math.round(projU);
    projectedOppScore = Math.round(projO);
    // Align with clear favorite when win prob gap is substantial
    if (projectedUsdScore === projectedOppScore && gapFromEven >= 9) {
      if (usdWinProb > 50) projectedUsdScore += 1;
      else projectedOppScore += 1;
    }
    projectedMargin = projectedUsdScore - projectedOppScore;
    projectedScoreDisplay = `USD ${projectedUsdScore} – ${projectedOppScore} ${oppAbbr}`;

    drawProb = round(clamp(28 - gapFromEven * 0.45, 11, 30), 1);
    const rem = 100 - drawProb;
    const threeUsd = round((rem * usdWinProb) / 100, 1);
    const threeOpp = round(100 - drawProb - threeUsd, 1);
    threeWayProbs = { usdWin: threeUsd, draw: drawProb, oppWin: threeOpp };
  } else {
    const homePts = sportKey === 'football' ? (location === 'home' ? 2.8 : location === 'away' ? -2.8 : 0) : location === 'home' ? 3.2 : location === 'away' ? -3.2 : 0;
    const minScore = sportKey === 'football' ? 10 : 48;
    const maxScore = sportKey === 'football' ? 52 : 102;
    const defaultAvg = sportKey === 'football' ? 26 : sportKey === 'mbb' ? 74 : 66;

    const uOff = usdRates.ppg ?? defaultAvg;
    const uDef = usdRates.oppPpg ?? defaultAvg;
    const oOff = oppRates.ppg ?? defaultAvg;
    const oDef = oppRates.oppPpg ?? uOff;

    let projU = 0.5 * (uOff + oDef) + homePts / 2;
    let projO = 0.5 * (oOff + uDef) - homePts / 2;

    // Align projected margin with win probability so score never contradicts favorite
    const probScale = sportKey === 'football' ? 0.36 : 0.38;
    const targetMargin = (usdWinProb - 50) * probScale;
    const rawMargin = projU - projO;
    const blendedMargin = 0.55 * rawMargin + 0.45 * targetMargin;
    const totalPts = clamp(projU + projO, minScore * 2, maxScore * 2);

    projectedUsdScore = Math.round(clamp((totalPts + blendedMargin) / 2, minScore, maxScore));
    projectedOppScore = Math.round(clamp((totalPts - blendedMargin) / 2, minScore, maxScore));

    // Avoid ties in basketball/football projections when one side is favored
    if (projectedUsdScore === projectedOppScore) {
      if (usdWinProb >= 50) projectedUsdScore += 1;
      else projectedOppScore += 1;
    }
    projectedMargin = projectedUsdScore - projectedOppScore;
    projectedScoreDisplay = `USD ${projectedUsdScore} – ${projectedOppScore} ${oppAbbr}`;
  }

  return {
    usdWinProb,
    oppWinProb,
    ...(drawProb !== null ? { drawProb, threeWayProbs } : {}),
    projectedUsdScore,
    projectedOppScore,
    projectedMargin,
    projectedScoreDisplay,
    confidence,
    favoredTeam,
    modelDrivers: drivers,
  };
}

/**
 * Rank and profile top 4-6 Opponent Players to Watch with sport-native stats & scouting notes.
 */
function buildOpponentPlayersToWatch(sportKey, oppPlayersRaw, oppGamesCount) {
  if (!Array.isArray(oppPlayersRaw) || oppPlayersRaw.length === 0) return [];
  const defaultG = Math.max(1, num(oppGamesCount, 1));

  const scored = [];

  for (const raw of oppPlayersRaw) {
    if (!raw || !raw.name) continue;
    const id = String(raw.id ?? raw.playerId ?? normName(raw.name));
    const jersey = raw.jersey ?? raw.number ?? null;
    const position = String(raw.position || '').toUpperCase().trim() || (sportKey === 'football' ? 'ATH' : sportKey === 'wvb' ? 'OH' : 'G');
    const year = raw.year ?? raw.class ?? null;
    const height = raw.height ?? null;
    const headshot = raw.headshot ?? null;

    if (sportKey === 'football') {
      const p = raw.passing || {};
      const r = raw.rushing || {};
      const rc = raw.receiving || {};
      const d = raw.defense || {};

      const passComp = pickNum(p, ['comp', 'completions'], 0);
      const passAtt = pickNum(p, ['att', 'attempts'], 0);
      const passYds = pickNum(p, ['yards', 'yds'], 0);
      const passTd = pickNum(p, ['td', 'tds'], 0);
      const passInt = pickNum(p, ['int', 'ints'], 0);

      const rushAtt = pickNum(r, ['att', 'attempts', 'carries'], 0);
      const rushYds = pickNum(r, ['yards', 'yds'], 0);
      const rushTd = pickNum(r, ['td', 'tds'], 0);

      const rec = pickNum(rc, ['rec', 'receptions'], 0);
      const recYds = pickNum(rc, ['yards', 'yds'], 0);
      const recTd = pickNum(rc, ['td', 'tds'], 0);

      const tackles = pickNum(d, ['tackles', 'total'], 0);
      const sacks = pickNum(d, ['sacks'], 0);
      const tfl = pickNum(d, ['tfl'], 0);
      const defInt = pickNum(d, ['int', 'ints'], 0);
      const pbu = pickNum(d, ['pbu', 'pd'], 0);
      const ff = pickNum(d, ['ff'], 0);

      const gp = Math.max(1, num(pickNum(raw, ['gp', 'games']), defaultG));

      let bucket = 'OTHER';
      let impactScore = 0;
      let roleTag = position;
      let primaryStatLabel = 'Impact';
      let primaryStatValue = '—';
      let secondaryStats = [];
      let scoutingNote = '';

      if (passAtt >= 25 || (position === 'QB' && passYds > 200)) {
        bucket = 'QB';
        const passEff = computeNcaaPassEfficiency({ comp: passComp, att: passAtt, yards: passYds, td: passTd, int: passInt });
        const compPct = pctNull(passComp, passAtt, 1);
        impactScore = round(passYds / 14 + passTd * 4.5 - passInt * 3 + rushYds / 18 + rushTd * 5, 1);
        roleTag = rushYds >= 250 ? 'Dual-Threat QB' : 'Starting Quarterback';
        primaryStatLabel = 'Pass Yards';
        primaryStatValue = formatPrimaryStat(passYds, 'pass yds');
        secondaryStats = [
          { label: 'TD / INT', value: `${passTd}/${passInt}` },
          { label: 'Comp %', value: compPct !== null ? `${compPct}%` : '—' },
          { label: 'Pass Eff', value: passEff !== null ? passEff.toFixed(1) : '—' },
        ];
        if (rushYds >= 150) {
          secondaryStats[2] = { label: 'Rush Yds', value: `${formatInt(rushYds)} (${rushTd} TD)` };
        }
        scoutingNote = `Leads the passing attack with ${round(passYds / gp, 1)} pass YPG and ${passTd} TDs${rushYds >= 150 ? ` plus ${formatInt(rushYds)} rushing yards` : ''}.`;
      } else if (rushYds >= recYds && (rushAtt >= 20 || rushYds >= 200)) {
        bucket = 'RB';
        const ypc = rushAtt > 0 ? round(rushYds / rushAtt, 2) : null;
        impactScore = round((rushYds + recYds) / 11 + (rushTd + recTd) * 6 + rec * 0.6, 1);
        roleTag = (ypc ?? 0) >= 5.2 ? 'Primary Running Back' : 'Lead Rusher';
        primaryStatLabel = 'Rush Yards';
        primaryStatValue = formatPrimaryStat(rushYds, 'rush yds');
        secondaryStats = [
          { label: 'YPC', value: ypc !== null ? ypc.toFixed(2) : '—' },
          { label: 'Rush TD', value: String(rushTd) },
          { label: 'Carries', value: String(rushAtt) },
        ];
        scoutingNote = `Primary ball carrier averaging ${ypc ?? '—'} YPC with ${rushTd} rushing TDs on ${rushAtt} carries.`;
      } else if (rec >= 10 || recYds >= 200) {
        bucket = 'WR';
        const ypr = rec > 0 ? round(recYds / rec, 1) : null;
        impactScore = round(recYds / 10 + recTd * 6.5 + rec * 1.1, 1);
        roleTag = (ypr ?? 0) >= 15 ? 'Deep Receiver' : 'Primary Receiver';
        primaryStatLabel = 'Rec Yards';
        primaryStatValue = formatPrimaryStat(recYds, 'rec yds');
        secondaryStats = [
          { label: 'Rec', value: String(rec) },
          { label: 'Rec TD', value: String(recTd) },
          { label: 'YPR', value: ypr !== null ? ypr.toFixed(1) : '—' },
        ];
        scoutingNote = `Top receiving target with ${rec} catches at ${ypr ?? '—'} yards per reception and ${recTd} TDs.`;
      } else if (tackles >= 15 || sacks >= 2 || tfl >= 4 || defInt >= 2) {
        bucket = 'DEF';
        const havoc = round(tfl + sacks + defInt + ff + pbu, 1);
        impactScore = round(tackles * 1.1 + tfl * 3.0 + sacks * 5.0 + defInt * 8.0 + pbu * 2.5 + ff * 4.5, 1);
        roleTag = sacks >= 4 ? 'Pass Rusher' : defInt >= 2 ? 'Coverage Defender' : 'Lead Tackler';
        primaryStatLabel = sacks >= 4 ? 'Sacks' : defInt >= 3 ? 'INTs' : 'Tackles';
        primaryStatValue =
          sacks >= 4
            ? formatPrimaryStat(sacks, 'sacks', { decimals: Number.isInteger(sacks) ? 0 : 1 })
            : defInt >= 3
              ? formatPrimaryStat(defInt, 'INTs')
              : formatPrimaryStat(tackles, 'tackles', { decimals: Number.isInteger(tackles) ? 0 : 1 });
        secondaryStats = [
          { label: 'TKL', value: String(tackles) },
          { label: 'TFL / SCK', value: `${tfl} / ${sacks}` },
          { label: 'INT / PBU', value: `${defInt} / ${pbu}` },
        ];
        scoutingNote = `Totals ${havoc} defensive impact plays (${tfl} TFL, ${sacks} sacks, ${defInt} INT) and leads pressure on USD's offense.`;
      } else {
        continue;
      }

      scored.push({
        id,
        name: raw.name,
        jersey,
        position,
        year,
        height,
        headshot,
        bucket,
        roleTag,
        impactScore,
        primaryStatLabel,
        primaryStatValue,
        secondaryStats,
        scoutingNote,
        rawStats: { passYds, passTd, passInt, passComp, passAtt, rushYds, rushTd, rushAtt, rec, recYds, recTd, tackles, sacks, tfl, defInt, pbu, havoc: round(tfl + sacks + defInt + ff + pbu, 1) },
      });
    } else if (sportKey === 'mbb' || sportKey === 'wbb') {
      const gp = Math.max(1, num(pickNum(raw, ['gp', 'games']), defaultG));
      const ppg = pickNum(raw, ['ppg']) ?? round(num(raw.pts, 0) / gp, 1);
      const rpg = pickNum(raw, ['rpg']) ?? round(num(raw.reb, 0) / gp, 1);
      const apg = pickNum(raw, ['apg']) ?? round(num(raw.ast, 0) / gp, 1);
      const spg = pickNum(raw, ['spg']) ?? round(num(raw.stl, 0) / gp, 1);
      const bpg = pickNum(raw, ['bpg']) ?? round(num(raw.blk, 0) / gp, 1);
      const fgPct = pickNum(raw, ['fga']) > 0 ? pctNull(raw.fgm, raw.fga, 1) : toPct100(pickNum(raw, ['fgPct']), 1);
      const fg3Pct = pickNum(raw, ['fg3a']) > 0 ? pctNull(raw.fg3m, raw.fg3a, 1) : toPct100(pickNum(raw, ['fg3Pct', 'threePointPct']), 1);
      const fg3mPg = pickNum(raw, ['fg3m']) !== null ? round(raw.fg3m / gp, 1) : 0;

      if (ppg < 2 && rpg < 2 && apg < 1.5) continue;

      const tsa = num(raw.fga, 0) + 0.44 * num(raw.fta, 0);
      const tsPct = tsa > 0 ? pctNull(raw.pts, 2 * tsa, 1) : null;
      const impactScore = round(ppg * 1.15 + rpg * 0.75 + apg * 1.05 + (spg + bpg) * 1.8 + (tsPct ? (tsPct - 50) * 0.15 : 0), 1);

      let roleTag = 'Key Rotation';
      if (ppg >= 14 && apg >= 3.5) roleTag = 'Lead Playmaker';
      else if (ppg >= 13) roleTag = 'Primary Scorer';
      else if (apg >= 3.8) roleTag = 'Playmaker';
      else if (rpg >= 6.5) roleTag = 'Lead Rebounder';
      else if (fg3mPg >= 1.8 && (fg3Pct ?? 0) >= 34) roleTag = '3-Point Shooter';
      else if (spg + bpg >= 2.2) roleTag = 'Defensive Specialist';

      const scoutingNote =
        roleTag === 'Lead Rebounder'
          ? `Leads the frontcourt with ${rpg} RPG and ${ppg} PPG${fgPct !== null ? ` on ${fgPct}% FG` : ''}.`
          : roleTag === 'Playmaker'
            ? `Leads the offense with ${apg} APG alongside ${ppg} PPG${spg >= 1.2 ? ` and ${spg} SPG` : ''}.`
            : `Leads scoring at ${ppg} PPG${fgPct !== null ? ` (${fgPct}% FG` : ''}${fg3Pct !== null && fg3mPg >= 1 ? `, ${fg3Pct}% 3PT)` : fgPct !== null ? ')' : ''} with ${rpg} RPG and ${apg} APG.`;

      scored.push({
        id,
        name: raw.name,
        jersey,
        position,
        year,
        height,
        headshot,
        bucket: 'BB',
        roleTag,
        impactScore,
        primaryStatLabel: 'PPG',
        primaryStatValue: formatPrimaryStat(ppg, 'PPG', { decimals: 1 }),
        secondaryStats: [
          { label: 'RPG', value: rpg.toFixed(1) },
          { label: 'APG', value: apg.toFixed(1) },
          { label: fgPct !== null ? 'FG%' : 'STL+BLK', value: fgPct !== null ? `${fgPct}%` : (spg + bpg).toFixed(1) },
        ],
        scoutingNote,
        rawStats: { ppg, rpg, apg, spg, bpg, fgPct, fg3Pct, tsPct },
      });
    } else if (sportKey === 'wsoc') {
      const gp = Math.max(1, num(pickNum(raw, ['gp', 'games']), defaultG));
      const gkRaw = raw.gk && typeof raw.gk === 'object' ? raw.gk : null;
      const isGk =
        Boolean(raw.isGoalkeeper) ||
        position === 'GK' ||
        position.includes('KEEP') ||
        (gkRaw && (num(gkRaw.saves, 0) > 0 || num(gkRaw.minutes, 0) > 0));

      if (isGk) {
        const saves = num(gkRaw?.saves ?? raw.saves, 0);
        const ga = num(gkRaw?.goalsAllowed ?? raw.goalsAllowed, 0);
        const shutouts = num(gkRaw?.shutouts ?? raw.shutouts, 0);
        const gkMin = num(gkRaw?.minutes ?? raw.minutes, 0);
        const savePct =
          saves + ga > 0
            ? pctNull(saves, saves + ga, 1)
            : toPct100(pickNum(gkRaw || raw, ['savePct']), 1);
        const gaa =
          pickNum(gkRaw || raw, ['gaa']) ??
          (gkMin > 0 ? round((ga * 90) / gkMin, 2) : round(ga / gp, 2));
        if (saves < 5 && gkMin < 90 && shutouts === 0) continue;

        const impactScore = round((savePct ?? 70) * 0.4 + shutouts * 4.5 + saves * 0.25 - (gaa ?? 1.5) * 6, 1);
        scored.push({
          id,
          name: raw.name,
          jersey,
          position: 'GK',
          year,
          height,
          headshot,
          bucket: 'GK',
          roleTag: 'Starting Goalkeeper',
          impactScore,
          primaryStatLabel: 'Save %',
          primaryStatValue:
            savePct !== null ? `${formatDec(savePct, 1)}% save` : formatPrimaryStat(saves, 'SV'),
          secondaryStats: [
            { label: 'GAA', value: gaa !== null ? gaa.toFixed(2) : '—' },
            { label: 'Saves', value: String(saves) },
            { label: 'Shutouts', value: String(shutouts) },
          ],
          scoutingNote: `In goal with ${savePct !== null ? `${savePct}% save rate` : `${saves} saves`}, ${gaa !== null ? `${gaa.toFixed(2)} GAA` : 'steady goalkeeping'}, and ${shutouts} clean sheets.`,
          rawStats: { isGk: true, saves, ga, shutouts, savePct, gaa, gkMin },
        });
      } else {
        const goals = num(raw.goals, 0);
        const assists = num(raw.assists, 0);
        const points = num(raw.points, goals * 2 + assists);
        const shots = num(raw.shots, 0);
        const sog = num(raw.shotsOnGoal ?? raw.sog, 0);
        const gwg = num(raw.gwg, 0);
        const minutes = num(raw.minutes ?? raw.min, 0);
        if (points === 0 && shots < 6 && minutes < 250) continue;

        const isMid = position.includes('M') || (assists > goals && assists >= 2);
        const isDef = position.includes('D') || position.includes('B');
        const bucket = isDef ? 'DEF' : isMid ? 'MID' : 'FWD';
        const roleTag =
          goals >= 5
            ? 'Lead Striker'
            : assists >= 4
              ? 'Playmaking Midfielder'
              : bucket === 'DEF'
                ? 'Starting Defender'
                : bucket === 'MID'
                  ? 'Central Midfielder'
                  : 'Forward / Attacker';
        const impactScore = round(goals * 5.2 + assists * 3.8 + gwg * 3.0 + sog * 0.7 + shots * 0.25 + minutes * 0.01, 1);
        const primaryStatLabel = assists > goals && assists >= 3 ? 'Assists' : goals > 0 ? 'Goals' : 'Points';
        const primaryStatValue =
          primaryStatLabel === 'Assists'
            ? formatPrimaryStat(assists, 'assists')
            : primaryStatLabel === 'Goals'
              ? formatPrimaryStat(goals, 'goals')
              : formatPrimaryStat(points, 'pts');

        scored.push({
          id,
          name: raw.name,
          jersey,
          position: position || bucket,
          year,
          height,
          headshot,
          bucket,
          roleTag,
          impactScore,
          primaryStatLabel,
          primaryStatValue,
          secondaryStats: [
            { label: 'G / A', value: `${goals} / ${assists}` },
            { label: 'Points', value: String(points) },
            { label: 'Shots (SOG)', value: `${shots} (${sog})` },
          ],
          scoutingNote: `Leads the attack with ${goals} goals, ${assists} assists (${points} pts), and ${shots} shots (${sog} on frame)${gwg > 0 ? ` including ${gwg} GWG` : ''}.`,
          rawStats: { isGk: false, goals, assists, points, shots, sog, gwg, minutes },
        });
      }
    } else {
      // WVB
      const sp = Math.max(1, num(pickNum(raw, ['sp', 'setsPlayed']), defaultG * 3));
      const kills = num(raw.kills, 0);
      const errors = num(raw.errors, 0);
      const ta = num(raw.ta, 0);
      const assists = num(raw.assists, 0);
      const aces = num(raw.aces, 0);
      const digs = num(raw.digs, 0);
      const totalBlocks = pickNum(raw, ['totalBlocks']) ?? round(num(raw.bs, 0) + 0.5 * num(raw.ba, 0), 1);
      const points = pickNum(raw, ['points']) ?? round(kills + aces + totalBlocks, 1);

      const hitPct = ta > 0 ? round((kills - errors) / ta, 3) : pickNum(raw, ['hitPct']);
      const kps = pickNum(raw, ['killsPerSet']) ?? round(kills / sp, 2);
      const aps = pickNum(raw, ['assistsPerSet']) ?? round(assists / sp, 2);
      const dps = pickNum(raw, ['digsPerSet']) ?? round(digs / sp, 2);
      const bps = pickNum(raw, ['blocksPerSet']) ?? round(totalBlocks / sp, 2);
      const acesPs = pickNum(raw, ['acesPerSet']) ?? round(aces / sp, 2);
      const pps = pickNum(raw, ['pointsPerSet']) ?? round(points / sp, 2);

      if (kills < 10 && assists < 30 && digs < 30 && totalBlocks < 10) continue;

      let bucket = 'PIN';
      let roleTag = 'Outside Hitter';
      let primaryStatLabel = 'Kills / Set';
      let primaryStatValue = formatPrimaryStat(kps, 'kills/set', { decimals: 2 });
      let secondaryStats = [];
      let scoutingNote = '';

      if (aps >= 4.5 || (position === 'S' && assists >= 150)) {
        bucket = 'S';
        roleTag = 'Primary Setter';
        primaryStatLabel = 'Ast / Set';
        primaryStatValue = formatPrimaryStat(aps, 'ast/set', { decimals: 2 });
        secondaryStats = [
          { label: 'Digs/S', value: dps.toFixed(2) },
          { label: 'Aces', value: String(aces) },
          { label: 'Blk/S', value: bps.toFixed(2) },
        ];
        scoutingNote = `Runs the offense at ${aps.toFixed(2)} assists/set while adding ${dps.toFixed(2)} digs/set and ${aces} service aces.`;
      } else if ((position.includes('L') || position.includes('DS')) && dps >= 2.5 && kps < 1.5) {
        bucket = 'LIB';
        roleTag = 'Libero';
        primaryStatLabel = 'Digs / Set';
        primaryStatValue = formatPrimaryStat(dps, 'digs/set', { decimals: 2 });
        secondaryStats = [
          { label: 'Digs', value: String(digs) },
          { label: 'Ast/S', value: aps.toFixed(2) },
          { label: 'Aces', value: String(aces) },
        ];
        scoutingNote = `Leads back-row defense with ${dps.toFixed(2)} digs/set (${digs} total digs).`;
      } else if (position.includes('MB') || position.includes('MH') || (bps >= 0.9 && kps < 2.8)) {
        bucket = 'MB';
        roleTag = 'Middle Blocker';
        primaryStatLabel = 'Hit %';
        primaryStatValue = hitPct !== null && hitPct !== undefined ? `${fmtHitPct(hitPct)} hit%` : '—';
        secondaryStats = [
          { label: 'Blk/S', value: bps.toFixed(2) },
          { label: 'K/S', value: kps.toFixed(2) },
          { label: 'Pts/S', value: pps.toFixed(2) },
        ];
        scoutingNote = `Leads the net at ${bps.toFixed(2)} blocks/set while hitting ${fmtHitPct(hitPct)}.`;
      } else {
        bucket = 'PIN';
        roleTag = position.includes('OPP') || position.includes('RS') ? 'Right-Side Hitter' : 'Outside Hitter';
        primaryStatLabel = 'Kills / Set';
        primaryStatValue = formatPrimaryStat(kps, 'kills/set', { decimals: 2 });
        secondaryStats = [
          { label: 'Hit %', value: fmtHitPct(hitPct) },
          { label: 'Pts/S', value: pps.toFixed(2) },
          { label: 'Digs/S', value: dps.toFixed(2) },
        ];
        scoutingNote = `Lead attacker averaging ${kps.toFixed(2)} kills/set (${kills} total) on ${fmtHitPct(hitPct)} hitting %.`;
      }

      const impactScore =
        bucket === 'S'
          ? round(aps * 2.4 + dps * 1.3 + pps * 3.0 + bps * 2.0, 1)
          : round(pps * 4.0 + aps * 1.3 + dps * 1.2 + bps * 2.5 + (hitPct !== null ? hitPct * 12 : 0), 1);

      scored.push({
        id,
        name: raw.name,
        jersey,
        position,
        year,
        height,
        headshot,
        bucket,
        roleTag,
        impactScore,
        primaryStatLabel,
        primaryStatValue,
        secondaryStats,
        scoutingNote,
        rawStats: { kps, aps, dps, bps, acesPs, pps, hitPct, kills, assists, digs, totalBlocks },
      });
    }
  }

  scored.sort((a, b) => b.impactScore - a.impactScore);

  // Pick top 5 ensuring positional diversity for Football, WVB, and WSOC
  let selected = [];
  if (sportKey === 'football') {
    const used = new Set();
    for (const want of ['QB', 'RB', 'WR', 'DEF']) {
      const match = scored.find((p) => p.bucket === want && !used.has(p.id));
      if (match) {
        selected.push(match);
        used.add(match.id);
      }
    }
    for (const p of scored) {
      if (selected.length >= 5) break;
      if (!used.has(p.id)) {
        selected.push(p);
        used.add(p.id);
      }
    }
  } else if (sportKey === 'wvb') {
    const used = new Set();
    for (const want of ['PIN', 'S', 'MB', 'LIB']) {
      const match = scored.find((p) => p.bucket === want && !used.has(p.id));
      if (match) {
        selected.push(match);
        used.add(match.id);
      }
    }
    for (const p of scored) {
      if (selected.length >= 5) break;
      if (!used.has(p.id)) {
        selected.push(p);
        used.add(p.id);
      }
    }
  } else if (sportKey === 'wsoc') {
    const used = new Set();
    for (const want of ['FWD', 'MID', 'GK', 'DEF']) {
      const match = scored.find((p) => p.bucket === want && !used.has(p.id));
      if (match) {
        selected.push(match);
        used.add(match.id);
      }
    }
    for (const p of scored) {
      if (selected.length >= 5) break;
      if (!used.has(p.id)) {
        selected.push(p);
        used.add(p.id);
      }
    }
  } else {
    selected = scored.slice(0, 5);
  }

  selected.sort((a, b) => b.impactScore - a.impactScore);

  return selected.map((p, idx) => ({
    id: p.id,
    name: p.name,
    jersey: p.jersey,
    position: p.position,
    year: p.year,
    height: p.height,
    headshot: p.headshot,
    roleTag: p.roleTag,
    threatLevel: idx === 0 ? 'High' : idx <= 2 ? 'Key' : 'Watch',
    impactScore: p.impactScore,
    primaryStatLabel: p.primaryStatLabel,
    primaryStatValue: p.primaryStatValue,
    secondaryStats: p.secondaryStats,
    scoutingNote: p.scoutingNote,
    _bucket: p.bucket,
    _rawStats: p.rawStats,
  }));
}

/**
 * Helper to look up USD player's headshot from raw dataset players array.
 */
function buildUsdHeadshotMap(slice) {
  const byId = new Map();
  const byName = new Map();
  for (const p of slice.players || []) {
    if (!p) continue;
    const hs = p.headshot ?? null;
    if (p.id !== undefined && p.id !== null) byId.set(String(p.id), { headshot: hs, jersey: p.jersey ?? null });
    if (p.name) byName.set(normName(p.name), { headshot: hs, jersey: p.jersey ?? null });
  }
  return (player) => {
    if (!player) return { headshot: null, jersey: null };
    const hit =
      (player.id !== undefined && byId.get(String(player.id))) ||
      byName.get(normName(player.name)) ||
      null;
    return {
      headshot: player.headshot ?? hit?.headshot ?? null,
      jersey: player.jersey ?? player.number ?? hit?.jersey ?? null,
    };
  };
}

/**
 * Build 2-3 Head-to-Head Star / Positional Player Battles (USD vs Opponent).
 */
function buildKeyBattles(sportKey, slice, sportAnalytics, oppWatchAll) {
  if (!Array.isArray(oppWatchAll) || oppWatchAll.length === 0) return [];
  const resolveBio = buildUsdHeadshotMap(slice);
  const battles = [];

  if (sportKey === 'football') {
    const usdQbs = sportAnalytics?.players?.quarterbacks || [];
    const usdRush = sportAnalytics?.players?.rushers || [];
    const usdDef = sportAnalytics?.players?.havocLeaders || [];

    const oppQb = oppWatchAll.find((p) => p._bucket === 'QB');
    const oppRb = oppWatchAll.find((p) => p._bucket === 'RB');
    const oppWr = oppWatchAll.find((p) => p._bucket === 'WR');
    const oppDef = oppWatchAll.find((p) => p._bucket === 'DEF');

    if (usdQbs[0] && oppQb) {
      const u = usdQbs[0];
      const uMeta = resolveBio(u);
      const uPassYds = num(u.passYds, 0);
      const oPassYds = num(oppQb._rawStats?.passYds, 0);
      const uTd = num(u.passTd, 0);
      const oTd = num(oppQb._rawStats?.passTd, 0);
      const edge = uPassYds + uTd * 40 > oPassYds + oTd * 40 + 150 ? 'usd' : oPassYds + oTd * 40 > uPassYds + uTd * 40 + 150 ? 'opp' : 'even';
      battles.push({
        id: 'battle-qb',
        title: 'Quarterback Matchup',
        subtitle: 'Passing Efficiency & Production',
        usdPlayer: {
          id: String(u.id),
          name: u.name,
          jersey: uMeta.jersey,
          position: u.position || 'QB',
          headshot: uMeta.headshot,
          statLine: `${formatInt(uPassYds)} yds · ${uTd} TD / ${num(u.passInt, 0)} INT${u.passEff ? ` · ${u.passEff} Eff` : ''}`,
        },
        oppPlayer: {
          id: oppQb.id,
          name: oppQb.name,
          jersey: oppQb.jersey,
          position: oppQb.position,
          headshot: oppQb.headshot,
          statLine: `${formatInt(oPassYds)} yds · ${oTd} TD / ${num(oppQb._rawStats?.passInt, 0)} INT`,
        },
        edge,
        edgeLabel: edge === 'usd' ? 'USD Edge' : edge === 'opp' ? 'Opp Edge' : 'Even Matchup',
        analysis: `${u.name} (${uTd} pass TD, ${u.compPct ?? '—'}% cmp) faces ${oppQb.name} (${formatInt(oPassYds)} yds, ${oTd} TD) in the key passing comparison.`,
      });
    }

    if (usdRush[0] && (oppRb || oppDef)) {
      const u = usdRush[0];
      const o = oppRb || oppDef;
      const uMeta = resolveBio(u);
      const isRbDuel = o._bucket === 'RB';
      const uYds = num(u.rushYds, 0);
      const oYds = num(o._rawStats?.rushYds, 0);
      const edge = isRbDuel ? (uYds > oYds + 120 ? 'usd' : oYds > uYds + 120 ? 'opp' : 'even') : 'even';
      battles.push({
        id: 'battle-ground',
        title: isRbDuel ? 'Top Rusher Matchup' : 'Rushing Offense vs. Run Defense',
        subtitle: isRbDuel ? 'Rushing Volume & Yards per Carry' : 'USD Ground Game vs. Top Defender',
        usdPlayer: {
          id: String(u.id),
          name: u.name,
          jersey: uMeta.jersey,
          position: u.position || 'RB',
          headshot: uMeta.headshot,
          statLine: `${formatInt(uYds)} rush yds · ${u.ypc ?? '—'} YPC · ${num(u.rushTd, 0)} TD`,
        },
        oppPlayer: {
          id: o.id,
          name: o.name,
          jersey: o.jersey,
          position: o.position,
          headshot: o.headshot,
          statLine: isRbDuel
            ? `${formatInt(oYds)} rush yds · ${num(o._rawStats?.rushTd, 0)} TD`
            : `${num(o._rawStats?.tackles, 0)} TKL · ${num(o._rawStats?.tfl, 0)} TFL · ${num(o._rawStats?.sacks, 0)} SCK`,
        },
        edge,
        edgeLabel: edge === 'usd' ? 'USD Edge' : edge === 'opp' ? 'Opp Edge' : 'Even Matchup',
        analysis: isRbDuel
          ? `Both teams lean on their lead rushers: ${u.name} (${u.ypc ?? '—'} YPC) vs. ${o.name} (${formatInt(oYds)} yds).`
          : `${u.name} (${formatInt(uYds)} yds) tests an opposing front led by ${o.name} (${num(o._rawStats?.tfl, 0)} TFL).`,
      });
    }

    if (usdDef[0] && (oppWr || oppDef)) {
      const u = usdDef[0];
      const o = oppWr || (oppDef && oppDef.id !== battles[1]?.oppPlayer?.id ? oppDef : oppWatchAll[oppWatchAll.length - 1]);
      if (o) {
        const uMeta = resolveBio(u);
        const isWr = o._bucket === 'WR';
        battles.push({
          id: 'battle-havoc',
          title: isWr ? 'Pass Defense vs. Top Receiver' : 'Defensive Leaders Matchup',
          subtitle: isWr ? 'Coverage & Pass Rush Pressure' : 'Tackles, Sacks & Takeaways',
          usdPlayer: {
            id: String(u.id),
            name: u.name,
            jersey: uMeta.jersey,
            position: u.position || 'DEF',
            headshot: uMeta.headshot,
            statLine: `${num(u.tackles, 0)} TKL · ${num(u.havocPlays, 0)} Havoc · ${num(u.sacks, 0)} SCK`,
          },
          oppPlayer: {
            id: o.id,
            name: o.name,
            jersey: o.jersey,
            position: o.position,
            headshot: o.headshot,
            statLine: isWr
              ? `${num(o._rawStats?.rec, 0)} rec · ${num(o._rawStats?.recYds, 0)} yds · ${num(o._rawStats?.recTd, 0)} TD`
              : `${num(o._rawStats?.tackles, 0)} TKL · ${num(o._rawStats?.havoc, 0)} Havoc · ${num(o._rawStats?.sacks, 0)} SCK`,
          },
          edge: 'even',
          edgeLabel: 'Key Matchup',
          analysis: isWr
            ? `USD defender ${u.name} (${num(u.havocPlays, 0)} havoc plays) helps slow down top receiver ${o.name}.`
            : `Defensive leaders ${u.name} and ${o.name} set the tone for field position and negative plays.`,
        });
      }
    }
    return battles.slice(0, 3);
  }

  if (sportKey === 'mbb' || sportKey === 'wbb') {
    const usdPlayers = Array.isArray(sportAnalytics?.players) ? sportAnalytics.players : [];
    if (usdPlayers.length === 0) return [];

    // Battle 1: Top All-Around Performers
    const uAnchor = [...usdPlayers].sort((a, b) => num(b.evaluation?.overallIndex ?? b.ppg, 0) - num(a.evaluation?.overallIndex ?? a.ppg, 0))[0];
    const oAnchor = [...oppWatchAll].sort((a, b) => num(b.impactScore, 0) - num(a.impactScore, 0))[0];
    if (uAnchor && oAnchor) {
      const uMeta = resolveBio(uAnchor);
      const diff = round(num(uAnchor.ppg, 0) - num(oAnchor._rawStats?.ppg, 0), 1);
      const edge = diff >= 1.5 ? 'usd' : diff <= -1.5 ? 'opp' : 'even';
      battles.push({
        id: 'battle-scorers',
        title: 'Scoring Matchup',
        subtitle: 'Scoring Volume, Rebounding & Efficiency',
        usdPlayer: {
          id: String(uAnchor.id),
          name: uAnchor.name,
          jersey: uMeta.jersey,
          position: uAnchor.position || 'G',
          headshot: uMeta.headshot,
          statLine: `${uAnchor.ppg} PPG · ${uAnchor.rpg} RPG · ${uAnchor.apg} APG${uAnchor.tsPct !== null ? ` · ${uAnchor.tsPct}% TS` : ''}`,
        },
        oppPlayer: {
          id: oAnchor.id,
          name: oAnchor.name,
          jersey: oAnchor.jersey,
          position: oAnchor.position,
          headshot: oAnchor.headshot,
          statLine: `${oAnchor._rawStats.ppg.toFixed(1)} PPG · ${oAnchor._rawStats.rpg.toFixed(1)} RPG · ${oAnchor._rawStats.apg.toFixed(1)} APG${oAnchor._rawStats.fgPct !== null ? ` · ${oAnchor._rawStats.fgPct}% FG` : ''}`,
        },
        edge,
        edgeLabel: edge === 'usd' ? `USD +${Math.abs(diff)} PPG` : edge === 'opp' ? `Opp +${Math.abs(diff)} PPG` : 'Even Matchup',
        analysis: `${uAnchor.name} (${uAnchor.evaluation ? `Impact ${uAnchor.evaluation.overallIndex}/100, ` : ''}${uAnchor.ppg} PPG, ${uAnchor.rpg} RPG) matches up with ${oAnchor.name} (${oAnchor._rawStats.ppg.toFixed(1)} PPG, ${oAnchor._rawStats.rpg.toFixed(1)} RPG).`,
      });
    }

    // Battle 2: Frontcourt Matchup
    const uReb = [...usdPlayers].sort((a, b) => num(b.evaluation?.lensScores?.defenseGlass ?? b.rpg, 0) - num(a.evaluation?.lensScores?.defenseGlass ?? a.rpg, 0)).find((p) => p.id !== uAnchor?.id) || usdPlayers[0];
    const oReb = [...oppWatchAll].sort((a, b) => num(b._rawStats?.rpg, 0) - num(a._rawStats?.rpg, 0)).find((p) => p.id !== oAnchor?.id) || oppWatchAll[0];
    if (uReb && oReb && (uReb.id !== uAnchor?.id || oReb.id !== oAnchor?.id)) {
      const uMeta = resolveBio(uReb);
      const diff = round(num(uReb.rpg, 0) - num(oReb._rawStats?.rpg, 0), 1);
      const edge = diff >= 1.0 ? 'usd' : diff <= -1.0 ? 'opp' : 'even';
      battles.push({
        id: 'battle-glass',
        title: 'Frontcourt Matchup',
        subtitle: 'Rebounding & Interior Defense',
        usdPlayer: {
          id: String(uReb.id),
          name: uReb.name,
          jersey: uMeta.jersey,
          position: uReb.position || 'F',
          headshot: uMeta.headshot,
          statLine: `${uReb.rpg} RPG · ${uReb.stocksPer40 !== null ? `${uReb.stocksPer40} STK/40` : `${uReb.bpg} BPG`} · ${uReb.ppg} PPG`,
        },
        oppPlayer: {
          id: oReb.id,
          name: oReb.name,
          jersey: oReb.jersey,
          position: oReb.position,
          headshot: oReb.headshot,
          statLine: `${oReb._rawStats.rpg.toFixed(1)} RPG · ${(oReb._rawStats.spg + oReb._rawStats.bpg).toFixed(1)} STK/G · ${oReb._rawStats.ppg.toFixed(1)} PPG`,
        },
        edge,
        edgeLabel: edge === 'usd' ? `USD +${Math.abs(diff)} RPG` : edge === 'opp' ? `Opp +${Math.abs(diff)} RPG` : 'Even Matchup',
        analysis: `Rebounding and interior defense between ${uReb.name} (${uReb.rpg} RPG) and ${oReb.name} (${oReb._rawStats.rpg.toFixed(1)} RPG) will shape second-chance points.`,
      });
    }

    // Battle 3: Lead Playmaker Matchup
    const usedU = new Set(battles.map((b) => b.usdPlayer.id));
    const usedO = new Set(battles.map((b) => b.oppPlayer.id));
    const uAst = [...usdPlayers].sort((a, b) => num(b.evaluation?.lensScores?.playmaking ?? b.apg, 0) - num(a.evaluation?.lensScores?.playmaking ?? a.apg, 0)).find((p) => !usedU.has(String(p.id)));
    const oAst = [...oppWatchAll].sort((a, b) => num(b._rawStats?.apg, 0) - num(a._rawStats?.apg, 0)).find((p) => !usedO.has(p.id));
    if (uAst && oAst) {
      const uMeta = resolveBio(uAst);
      const diff = round(num(uAst.apg, 0) - num(oAst._rawStats?.apg, 0), 1);
      const edge = diff >= 0.7 ? 'usd' : diff <= -0.7 ? 'opp' : 'even';
      battles.push({
        id: 'battle-playmakers',
        title: 'Lead Playmaker Matchup',
        subtitle: 'Assists, Ball Security & Steals',
        usdPlayer: {
          id: String(uAst.id),
          name: uAst.name,
          jersey: uMeta.jersey,
          position: uAst.position || 'G',
          headshot: uMeta.headshot,
          statLine: `${uAst.apg} APG${uAst.astToTov !== null ? ` (${uAst.astToTov} A:TO)` : ''} · ${uAst.spg} SPG`,
        },
        oppPlayer: {
          id: oAst.id,
          name: oAst.name,
          jersey: oAst.jersey,
          position: oAst.position,
          headshot: oAst.headshot,
          statLine: `${oAst._rawStats.apg.toFixed(1)} APG · ${oAst._rawStats.ppg.toFixed(1)} PPG · ${oAst._rawStats.spg.toFixed(1)} SPG`,
        },
        edge,
        edgeLabel: edge === 'usd' ? `USD +${Math.abs(diff)} APG` : edge === 'opp' ? `Opp +${Math.abs(diff)} APG` : 'Even Matchup',
        analysis: `${uAst.name} (${uAst.apg} APG) vs. ${oAst.name} (${oAst._rawStats.apg.toFixed(1)} APG) sets the pace for ball movement and turnover control.`,
      });
    }
    return battles.slice(0, 3);
  }

  if (sportKey === 'wsoc') {
    const usdOut = Array.isArray(sportAnalytics?.players?.outfield) ? sportAnalytics.players.outfield : [];
    const usdGks = Array.isArray(sportAnalytics?.players?.goalkeepers) ? sportAnalytics.players.goalkeepers : [];

    // Battle 1: Lead Scorers
    const uStriker = [...usdOut].sort((a, b) => num(b.goals, 0) - num(a.goals, 0) || num(b.points, 0) - num(a.points, 0))[0];
    const oStriker = oppWatchAll.find((p) => p._bucket === 'FWD') || oppWatchAll.find((p) => !p._rawStats?.isGk);
    if (uStriker && oStriker) {
      const uMeta = resolveBio(uStriker);
      const uG = num(uStriker.goals, 0);
      const oG = num(oStriker._rawStats?.goals, 0);
      const edge = uG >= oG + 2 ? 'usd' : oG >= uG + 2 ? 'opp' : 'even';
      battles.push({
        id: 'battle-strikers',
        title: 'Lead Scorer Matchup',
        subtitle: 'Goals, Shot Volume & Accuracy',
        usdPlayer: {
          id: String(uStriker.id),
          name: uStriker.name,
          jersey: uMeta.jersey,
          position: uStriker.position || 'FWD',
          headshot: uMeta.headshot,
          statLine: `${uG} G · ${num(uStriker.assists, 0)} A · ${num(uStriker.shots, 0)} SH (${uStriker.sogPct ?? '—'}% SOG)`,
        },
        oppPlayer: {
          id: oStriker.id,
          name: oStriker.name,
          jersey: oStriker.jersey,
          position: oStriker.position,
          headshot: oStriker.headshot,
          statLine: `${oG} G · ${num(oStriker._rawStats?.assists, 0)} A · ${num(oStriker._rawStats?.shots, 0)} SH`,
        },
        edge,
        edgeLabel: edge === 'usd' ? `USD +${uG - oG} G` : edge === 'opp' ? `Opp +${oG - uG} G` : 'Even Matchup',
        analysis: `${uStriker.name} (${uG} goals, ${uStriker.points} pts) compares with ${oStriker.name} (${oG} goals, ${num(oStriker._rawStats?.points, 0)} pts) among the match's top scoring threats.`,
      });
    }

    // Battle 2: Midfield Playmaking
    const uMid = [...usdOut]
      .filter((p) => p.id !== uStriker?.id)
      .sort((a, b) => num(b.assists, 0) - num(a.assists, 0) || num(b.evaluation?.lensScores?.creation, 0) - num(a.evaluation?.lensScores?.creation, 0))[0];
    const oMid =
      oppWatchAll.find((p) => p._bucket === 'MID' && p.id !== oStriker?.id) ||
      oppWatchAll.find((p) => !p._rawStats?.isGk && p.id !== oStriker?.id);
    if (uMid && oMid) {
      const uMeta = resolveBio(uMid);
      const uPts = num(uMid.points, 0);
      const oPts = num(oMid._rawStats?.points, 0);
      const edge = uPts >= oPts + 3 ? 'usd' : oPts >= uPts + 3 ? 'opp' : 'even';
      battles.push({
        id: 'battle-midfield',
        title: 'Lead Playmaker Matchup',
        subtitle: 'Assists, Chance Creation & Possession',
        usdPlayer: {
          id: String(uMid.id),
          name: uMid.name,
          jersey: uMeta.jersey,
          position: uMid.position || 'MID',
          headshot: uMeta.headshot,
          statLine: `${num(uMid.assists, 0)} A · ${num(uMid.goals, 0)} G · ${uMid.minutes}'`,
        },
        oppPlayer: {
          id: oMid.id,
          name: oMid.name,
          jersey: oMid.jersey,
          position: oMid.position,
          headshot: oMid.headshot,
          statLine: `${num(oMid._rawStats?.assists, 0)} A · ${num(oMid._rawStats?.goals, 0)} G · ${oPts} Pts`,
        },
        edge,
        edgeLabel: edge === 'usd' ? 'USD Edge' : edge === 'opp' ? 'Opp Edge' : 'Even Matchup',
        analysis: `Midfield distribution runs through ${uMid.name} (${uMid.assists} A, ${uMid.goals} G) against ${oMid.name} (${num(oMid._rawStats?.assists, 0)} A, ${num(oMid._rawStats?.goals, 0)} G).`,
      });
    }

    // Battle 3: Goalkeeper Matchup
    const uGk = usdGks[0];
    const oGk = oppWatchAll.find((p) => p._bucket === 'GK');
    if (uGk && oGk) {
      const uMeta = resolveBio(uGk);
      const uSv = numOrNull(uGk.gk?.savePct);
      const oSv = numOrNull(oGk._rawStats?.savePct);
      const diff = uSv !== null && oSv !== null ? round(uSv - oSv, 1) : 0;
      const edge = diff >= 2.5 ? 'usd' : diff <= -2.5 ? 'opp' : 'even';
      battles.push({
        id: 'battle-keepers',
        title: 'Goalkeeper Matchup',
        subtitle: 'Save Percentage, GAA & Shutouts',
        usdPlayer: {
          id: String(uGk.id),
          name: uGk.name,
          jersey: uMeta.jersey,
          position: 'GK',
          headshot: uMeta.headshot,
          statLine: `${uSv !== null ? `${uSv}% SV` : `${num(uGk.gk?.saves, 0)} SV`} · ${uGk.gk?.gaa !== null && uGk.gk?.gaa !== undefined ? `${uGk.gk.gaa.toFixed(2)} GAA` : '—'} · ${num(uGk.gk?.shutouts, 0)} SHO`,
        },
        oppPlayer: {
          id: oGk.id,
          name: oGk.name,
          jersey: oGk.jersey,
          position: 'GK',
          headshot: oGk.headshot,
          statLine: `${oSv !== null ? `${oSv}% SV` : `${num(oGk._rawStats?.saves, 0)} SV`} · ${oGk._rawStats?.gaa !== null && oGk._rawStats?.gaa !== undefined ? `${oGk._rawStats.gaa.toFixed(2)} GAA` : '—'} · ${num(oGk._rawStats?.shutouts, 0)} SHO`,
        },
        edge,
        edgeLabel: edge === 'usd' ? `USD +${Math.abs(diff)}% SV` : edge === 'opp' ? `Opp +${Math.abs(diff)}% SV` : 'Even Matchup',
        analysis: `In goal, ${uGk.name} (${uSv ?? '—'}% SV, ${num(uGk.gk?.shutouts, 0)} shutouts) compares with ${oGk.name} (${oSv ?? '—'}% SV, ${num(oGk._rawStats?.shutouts, 0)} shutouts).`,
      });
    }

    return battles.slice(0, 3);
  }

  // WVB
  const usdPlayers = Array.isArray(sportAnalytics?.players) ? sportAnalytics.players : [];
  if (usdPlayers.length === 0) return [];

  // Battle 1: Top Attackers
  const uPin = [...usdPlayers].sort((a, b) => num(b.killsPerSet, 0) - num(a.killsPerSet, 0))[0];
  const oPin = [...oppWatchAll].sort((a, b) => num(b._rawStats?.kps, 0) - num(a._rawStats?.kps, 0))[0];
  if (uPin && oPin) {
    const uMeta = resolveBio(uPin);
    const diff = round(num(uPin.killsPerSet, 0) - num(oPin._rawStats?.kps, 0), 2);
    const edge = diff >= 0.25 ? 'usd' : diff <= -0.25 ? 'opp' : 'even';
    battles.push({
      id: 'battle-pins',
      title: 'Top Attacker Matchup',
      subtitle: 'Kills per Set & Hitting Efficiency',
      usdPlayer: {
        id: String(uPin.id),
        name: uPin.name,
        jersey: uMeta.jersey,
        position: uPin.positionalArchetype || uPin.position || 'OH',
        headshot: uMeta.headshot,
        statLine: `${uPin.killsPerSet} K/S · ${fmtHitPct(uPin.hitPct)} Hit% · ${uPin.pointsPerSet} Pts/S`,
      },
      oppPlayer: {
        id: oPin.id,
        name: oPin.name,
        jersey: oPin.jersey,
        position: oPin.position,
        headshot: oPin.headshot,
        statLine: `${oPin._rawStats.kps.toFixed(2)} K/S · ${fmtHitPct(oPin._rawStats.hitPct)} Hit% · ${oPin._rawStats.pps.toFixed(2)} Pts/S`,
      },
      edge,
      edgeLabel: edge === 'usd' ? `USD +${Math.abs(diff).toFixed(2)} K/S` : edge === 'opp' ? `Opp +${Math.abs(diff).toFixed(2)} K/S` : 'Even Matchup',
      analysis: `Lead outside hitters ${uPin.name} (${uPin.killsPerSet} K/S) and ${oPin.name} (${oPin._rawStats.kps.toFixed(2)} K/S) carry the primary attacking workload.`,
    });
  }

  // Battle 2: Setters
  const uSet = [...usdPlayers].sort((a, b) => num(b.assistsPerSet, 0) - num(a.assistsPerSet, 0))[0];
  const oSet = oppWatchAll.find((p) => p._bucket === 'S') || [...oppWatchAll].sort((a, b) => num(b._rawStats?.aps, 0) - num(a._rawStats?.aps, 0))[0];
  if (uSet && oSet && uSet.assistsPerSet >= 3 && num(oSet._rawStats?.aps, 0) >= 3) {
    const uMeta = resolveBio(uSet);
    const diff = round(num(uSet.assistsPerSet, 0) - num(oSet._rawStats?.aps, 0), 2);
    const edge = diff >= 0.5 ? 'usd' : diff <= -0.5 ? 'opp' : 'even';
    battles.push({
      id: 'battle-setters',
      title: 'Setter Matchup',
      subtitle: 'Assists per Set & Offense Distribution',
      usdPlayer: {
        id: String(uSet.id),
        name: uSet.name,
        jersey: uMeta.jersey,
        position: 'S',
        headshot: uMeta.headshot,
        statLine: `${uSet.assistsPerSet} Ast/S · ${uSet.digsPerSet} Digs/S · ${uSet.aces} Aces`,
      },
      oppPlayer: {
        id: oSet.id,
        name: oSet.name,
        jersey: oSet.jersey,
        position: oSet.position,
        headshot: oSet.headshot,
        statLine: `${oSet._rawStats.aps.toFixed(2)} Ast/S · ${oSet._rawStats.dps.toFixed(2)} Digs/S`,
      },
      edge,
      edgeLabel: edge === 'usd' ? `USD +${Math.abs(diff).toFixed(2)} A/S` : edge === 'opp' ? `Opp +${Math.abs(diff).toFixed(2)} A/S` : 'Even Matchup',
      analysis: `${uSet.name} (${uSet.assistsPerSet} Ast/S) vs. ${oSet.name} (${oSet._rawStats.aps.toFixed(2)} Ast/S) shapes tempo and middle-blocker involvement.`,
    });
  }

  // Battle 3: Middle Blockers or Net vs. Floor Defense
  const uMb = [...usdPlayers].sort((a, b) => num(b.blocksPerSet, 0) - num(a.blocksPerSet, 0)).find((p) => p.id !== uPin?.id);
  const oMb = oppWatchAll.find((p) => p._bucket === 'MB' && p.id !== oPin?.id) || oppWatchAll.find((p) => p._bucket === 'LIB');
  if (uMb && oMb) {
    const uMeta = resolveBio(uMb);
    const isMb = oMb._bucket === 'MB';
    const diff = isMb ? round(num(uMb.blocksPerSet, 0) - num(oMb._rawStats?.bps, 0), 2) : 0;
    const edge = isMb ? (diff >= 0.15 ? 'usd' : diff <= -0.15 ? 'opp' : 'even') : 'even';
    battles.push({
      id: 'battle-net',
      title: isMb ? 'Middle Blocker Matchup' : 'Net Blocking vs. Floor Defense',
      subtitle: isMb ? 'Blocks per Set & Middle Hitting' : 'Front-Row Blocking vs. Back-Row Digs',
      usdPlayer: {
        id: String(uMb.id),
        name: uMb.name,
        jersey: uMeta.jersey,
        position: uMb.positionalArchetype || uMb.position || 'MB',
        headshot: uMeta.headshot,
        statLine: `${uMb.blocksPerSet} Blk/S · ${fmtHitPct(uMb.hitPct)} Hit% · ${uMb.totalBlocks} TB`,
      },
      oppPlayer: {
        id: oMb.id,
        name: oMb.name,
        jersey: oMb.jersey,
        position: oMb.position,
        headshot: oMb.headshot,
        statLine: isMb
          ? `${oMb._rawStats.bps.toFixed(2)} Blk/S · ${fmtHitPct(oMb._rawStats.hitPct)} Hit%`
          : `${oMb._rawStats.dps.toFixed(2)} Digs/S · ${oMb._rawStats.digs} Digs`,
      },
      edge,
      edgeLabel: edge === 'usd' ? `USD +${Math.abs(diff).toFixed(2)} B/S` : edge === 'opp' ? `Opp +${Math.abs(diff).toFixed(2)} B/S` : 'Even Matchup',
      analysis: isMb
        ? `At the net, ${uMb.name} (${uMb.blocksPerSet} Blk/S) compares with ${oMb.name} (${oMb._rawStats.bps.toFixed(2)} Blk/S) in closing hitting lanes.`
        : `USD's net defense led by ${uMb.name} (${uMb.blocksPerSet} Blk/S) tests ${oMb.name}'s back-row coverage (${oMb._rawStats.dps.toFixed(2)} Digs/S).`,
    });
  }

  return battles.slice(0, 3);
}

/**
 * Build 4-6 sharp, data-backed "What to Expect" tactical cards directly compatible with <InsightCard />.
 */
function buildWhatToExpect(sportKey, { game, usd, opponent, projection, taleOfTheTape, oppPlayersToWatch, headToHead }) {
  const cards = [];
  const oppShort = opponent.shortName || opponent.name;

  // 1. Game Script
  const venueDesc =
    game.location === 'home'
      ? `at ${game.venue || 'home in Vermillion'}`
      : game.location === 'away'
        ? `on the road at ${game.venue || oppShort}`
        : `at neutral site ${game.venue || ''}`.trim();
  const favDesc =
    projection.favoredTeam === 'usd'
      ? `Model favors South Dakota (${projection.usdWinProb}%)`
      : projection.favoredTeam === 'opp'
        ? `Model leans ${oppShort} (${projection.oppWinProb}%)`
        : `Model projects a virtual toss-up (${projection.usdWinProb}% USD)`;
  const oddsBit = game.odds?.details ? ` Market line: ${game.odds.details}${game.odds.overUnder ? ` (O/U ${game.odds.overUnder})` : ''}.` : '';

  cards.push({
    id: 'expect-game-script',
    category: 'Game Outlook',
    tone: projection.favoredTeam === 'usd' ? 'brand' : projection.favoredTeam === 'opp' ? 'caution' : 'neutral',
    title:
      projection.confidence === 'Toss-Up'
        ? 'Projected Close Matchup'
        : projection.favoredTeam === 'usd'
          ? `South Dakota Favored ${game.location === 'home' ? 'at Home' : ''}`.trim()
          : `${game.isPostseason ? 'Postseason ' : ''}Road Test vs. ${oppShort}`,
    metric: projection.projectedScoreDisplay,
    metricLabel: `${projection.confidence} Confidence`,
    summary: `${favDesc} ${venueDesc}. USD (${usd.record}, ${usd.streak}) meets ${oppShort} (${opponent.record}${opponent.streak && opponent.streak !== '—' ? `, ${opponent.streak}` : ''}) with ${usd.keyRatingLabel} at ${usd.keyRatingValue}.${oddsBit}`,
    body: `${favDesc} ${venueDesc}. USD (${usd.record}, ${usd.streak}) meets ${oppShort} (${opponent.record}${opponent.streak && opponent.streak !== '—' ? `, ${opponent.streak}` : ''}) with ${usd.keyRatingLabel} at ${usd.keyRatingValue}.${oddsBit}`,
    keyStat: `${projection.usdWinProb}% USD Win Prob · ${projection.projectedScoreDisplay}`,
    evidence: `${projection.usdWinProb}% USD Win Prob · ${projection.projectedScoreDisplay}`,
  });

  // 2. Coyotes Advantage (best scale-normalized USD advantage row from Tale of the Tape)
  const usdEdges = taleOfTheTape.filter((r) => r.edge === 'usd' && r.usdValue !== null && r.oppValue !== null);
  const bestUsd = usdEdges.sort((a, b) => (b.edgeStrength || 0) - (a.edgeStrength || 0))[0] || null;
  if (bestUsd) {
    const summary = `South Dakota holds a clear advantage in ${bestUsd.label}: ${bestUsd.usdFormatted} vs. ${oppShort}'s ${bestUsd.oppFormatted} (${bestUsd.formattedDiff}). Leaning on this strength gives USD its clearest path to control.`;
    cards.push({
      id: 'expect-coyotes-edge',
      category: 'Coyotes Advantage',
      tone: 'positive',
      title: `USD Edge in ${bestUsd.label}`,
      metric: bestUsd.usdFormatted,
      metricLabel: `vs. ${bestUsd.oppFormatted} ${opponent.abbr}`,
      summary,
      body: summary,
      keyStat: `${bestUsd.label}: USD ${bestUsd.usdFormatted} vs ${opponent.abbr} ${bestUsd.oppFormatted} (${bestUsd.formattedDiff})`,
      evidence: `${bestUsd.label}: USD ${bestUsd.usdFormatted} vs ${opponent.abbr} ${bestUsd.oppFormatted} (${bestUsd.formattedDiff})`,
    });
  } else {
    const summary = `South Dakota enters at ${usd.record} (${usd.streak}) with ${usd.keyRatingLabel} of ${usd.keyRatingValue}. Clean situational execution gives USD its best chance to pull off the win.`;
    cards.push({
      id: 'expect-coyotes-edge',
      category: 'Coyotes Advantage',
      tone: 'positive',
      title: `USD Baseline: ${usd.keyRatingLabel}`,
      metric: usd.keyRatingValue,
      metricLabel: `USD ${usd.keyRatingLabel}`,
      summary,
      body: summary,
      keyStat: `USD enters ${usd.record} (${usd.streak})`,
      evidence: `USD enters ${usd.record} (${usd.streak})`,
    });
  }

  // 3. Key Risk (biggest scale-normalized Opponent edge or mistake avoidance)
  const oppEdges = taleOfTheTape.filter((r) => r.edge === 'opp' && r.usdValue !== null && r.oppValue !== null);
  const biggestThreat = oppEdges.sort((a, b) => (b.edgeStrength || 0) - (a.edgeStrength || 0))[0] || null;
  if (biggestThreat) {
    const summary = `${oppShort} leads USD in ${biggestThreat.label} (${biggestThreat.oppFormatted} vs. USD's ${biggestThreat.usdFormatted}). Closing this gap early helps keep the game on South Dakota's terms.`;
    cards.push({
      id: 'expect-danger-zone',
      category: 'Key Risk',
      tone: 'negative',
      title: `${oppShort} Edge in ${biggestThreat.label}`,
      metric: biggestThreat.oppFormatted,
      metricLabel: `vs. ${biggestThreat.usdFormatted} USD`,
      summary,
      body: summary,
      keyStat: `${biggestThreat.label}: ${opponent.abbr} ${biggestThreat.oppFormatted} vs USD ${biggestThreat.usdFormatted}`,
      evidence: `${biggestThreat.label}: ${opponent.abbr} ${biggestThreat.oppFormatted} vs USD ${biggestThreat.usdFormatted}`,
    });
  } else {
    const summary = `USD matches or leads ${oppShort} across the main season metrics, making unforced errors and slow starts the main risks to watch.`;
    cards.push({
      id: 'expect-danger-zone',
      category: 'Key Risk',
      tone: 'caution',
      title: 'Limiting Mistakes & Slow Starts',
      metric: opponent.record,
      metricLabel: `${opponent.abbr} Record`,
      summary,
      body: summary,
      keyStat: `Stay disciplined against ${oppShort} (${opponent.record})`,
      evidence: `Stay disciplined against ${oppShort} (${opponent.record})`,
    });
  }

  // 4. Player to Watch (Opponent #1 producer)
  const topThreat = oppPlayersToWatch[0] || null;
  if (topThreat) {
    const secStr = topThreat.secondaryStats.map((s) => `${s.value} ${s.label}`).join(' · ');
    const summary = `${oppShort}'s attack centers on ${topThreat.name} (${topThreat.position}, ${topThreat.primaryStatValue}). ${topThreat.scoutingNote}`;
    cards.push({
      id: 'expect-containment',
      category: 'Player to Watch',
      tone: 'caution',
      title: `Watch #${topThreat.jersey ?? '—'} ${topThreat.name}`,
      metric: `${topThreat.primaryStatValue}`,
      metricLabel: topThreat.primaryStatLabel,
      summary,
      body: summary,
      keyStat: `${topThreat.roleTag}: ${secStr}`,
      evidence: `${topThreat.roleTag}: ${secStr}`,
    });
  }

  // 5. Key Factor (Sport-specific swing stat or H2H context)
  let xRow = null;
  if (sportKey === 'football') xRow = taleOfTheTape.find((r) => r.id === 'to-margin' || r.id === 'rz-td');
  else if (sportKey === 'mbb') xRow = taleOfTheTape.find((r) => r.id === 'fg3' || r.id === 'tov');
  else if (sportKey === 'wbb') xRow = taleOfTheTape.find((r) => r.id === 'stocks' || r.id === 'ast-tov');
  else if (sportKey === 'wsoc') xRow = taleOfTheTape.find((r) => r.id === 'xg-g' || r.id === 'save-pct' || r.id === 'corners-g');
  else xRow = taleOfTheTape.find((r) => r.id === 'aces-s' || r.id === 'blocks-s');

  if (xRow && xRow.usdValue !== null) {
    const h2hNote =
      headToHead.totalMeetings > 0 && headToHead.lastMeeting
        ? ` Recent series (${headToHead.recordLabel}) last finished ${headToHead.lastMeeting.scoreDisplay} on ${headToHead.lastMeeting.dateDisplay}.`
        : '';
    const summary = `${xRow.label} often decides close ${sportKey.toUpperCase()} matchups: USD sits at ${xRow.usdFormatted}${xRow.oppValue !== null ? ` compared to ${oppShort}'s ${xRow.oppFormatted}` : ''}.${h2hNote}`;
    cards.push({
      id: 'expect-xfactor',
      category: 'Key Factor',
      tone: xRow.edge === 'usd' ? 'positive' : xRow.edge === 'opp' ? 'caution' : 'brand',
      title: `Key Stat: ${xRow.label}`,
      metric: xRow.usdFormatted,
      metricLabel: xRow.oppValue !== null ? `vs ${xRow.oppFormatted} ${opponent.abbr}` : 'USD Season',
      summary,
      body: summary,
      keyStat: xRow.detail || `${xRow.label} differential: ${xRow.formattedDiff}`,
      evidence: xRow.detail || `${xRow.label} differential: ${xRow.formattedDiff}`,
    });
  }

  return cards.slice(0, 5);
}

/**
 * Normalize Head-to-Head meetings from nextGame.headToHead + scan USD's multi-season dataset.
 */
function buildHeadToHead(rawH2h, dataset, opponent) {
  const meetingsList = [];
  const oppId = opponent?.id ? String(opponent.id) : null;
  const oppNorm = normName(opponent?.name || opponent?.shortName);
  const oppShortNorm = normName(opponent?.shortName);
  const oppAbbrNorm = normName(opponent?.abbr || opponent?.abbreviation);

  const pushMeeting = (m) => {
    if (!m) return;
    const dateKey = String(m.date || '').slice(0, 10);
    const ts = dateKey ? Date.parse(dateKey) : NaN;
    const incomingGameId = m.gameId ?? m.id ?? null;
    const res = m.result ? String(m.result).toUpperCase().slice(0, 1) : null;
    const u = numOrNull(m.usdScore);
    const o = numOrNull(m.oppScore);

    // Deduplicate identical meetings even when UTC ISO timestamp crosses midnight (+1 day vs local CT date)
    const existing = meetingsList.find((ex) => {
      if (incomingGameId && ex.gameId && String(incomingGameId) === ex.gameId) return true;
      if (ex.usdScore !== u || ex.oppScore !== o || ex.result !== res) return false;
      const exTs = ex.date ? Date.parse(String(ex.date).slice(0, 10)) : NaN;
      if (Number.isFinite(ts) && Number.isFinite(exTs)) {
        return Math.abs(ts - exTs) <= 2 * 86400 * 1000;
      }
      return String(ex.date || '').slice(0, 10) === dateKey;
    });

    if (existing) {
      if (!existing.gameId && incomingGameId) existing.gameId = String(incomingGameId);
      if (!existing.venue && m.venue) existing.venue = m.venue;
      return;
    }

    meetingsList.push({
      gameId: incomingGameId ? String(incomingGameId) : null,
      season: m.season || (dateKey ? dateKey.slice(0, 4) : null),
      date: m.date || null,
      dateDisplay: fmtDateShort(m.date),
      location: String(m.location || 'home').toLowerCase(),
      result: res,
      usdScore: u,
      oppScore: o,
      scoreDisplay: res && u !== null && o !== null ? `${res} ${u}-${o}` : res || '—',
      venue: m.venue || null,
      isConference: Boolean(m.isConference),
      isPostseason: Boolean(m.isPostseason),
    });
  };

  if (Array.isArray(rawH2h)) {
    for (const m of rawH2h) pushMeeting(m);
  }

  // Also scan dataset.seasons for any completed games vs this opponent
  if (dataset?.seasons && typeof dataset.seasons === 'object') {
    const entries = Array.isArray(dataset.seasons)
      ? dataset.seasons.map((s) => [String(s.season ?? s.year ?? ''), s])
      : Object.entries(dataset.seasons);

    for (const [sKey, sObj] of entries) {
      for (const g of sObj?.games || []) {
        if (!isCompletedGame(g)) continue;
        const gOpp = getOpponentInfo(g);
        const matchById = oppId && gOpp.id && String(gOpp.id) === oppId;
        const gNameNorm = normName(gOpp.name);
        const gShortNorm = normName(gOpp.shortName);
        const gAbbrNorm = normName(gOpp.abbreviation);
        const matchByName =
          (oppNorm && (gNameNorm === oppNorm || gShortNorm === oppNorm)) ||
          (oppShortNorm && (gNameNorm === oppShortNorm || gShortNorm === oppShortNorm));
        const matchByAbbr = oppAbbrNorm && gAbbrNorm && oppAbbrNorm === gAbbrNorm;
        if (matchById || matchByName || matchByAbbr) {
          const sc = getGameScores(g);
          pushMeeting({
            gameId: g.id ? String(g.id) : null,
            season: sKey,
            date: g.date,
            location: getGameLocation(g),
            result: getGameResult(g),
            usdScore: sc.usd,
            oppScore: sc.opp,
            venue: g.venue || null,
            isConference: isConferenceGame(g),
            isPostseason: Boolean(g.isPostseason || g.postseason),
          });
        }
      }
    }
  }

  const meetings = [...meetingsList].sort(
    (a, b) => (Date.parse(b.date || '') || 0) - (Date.parse(a.date || '') || 0)
  );
  const usdWins = meetings.filter((m) => m.result === 'W').length;
  const oppWins = meetings.filter((m) => m.result === 'L').length;
  const ties = meetings.filter((m) => m.result === 'T').length;
  const totalMeetings = meetings.length;
  const recordLabel =
    totalMeetings === 0
      ? 'No Recent Meetings'
      : ties > 0
        ? `USD ${usdWins}-${oppWins}-${ties}`
        : `USD ${usdWins}-${oppWins}`;

  return {
    totalMeetings,
    usdWins,
    oppWins,
    ties,
    recordLabel,
    lastMeeting: meetings[0] || null,
    meetings: meetings.slice(0, 6),
  };
}

/**
 * Analyze the upcoming matchup (or rival benchmark in offseason) for any USD Coyotes sport.
 *
 * @param {'football'|'mbb'|'wbb'|'wvb'|'wsoc'} sportKey
 * @param {object} dataset - Raw sport JSON dataset
 * @param {object} [sportAnalytics] - Output from analyzeSport(sportKey, dataset)
 * @returns {object} UI-ready NextGameMatchup competitive intelligence object
 */
export function analyzeNextGameMatchup(sportKey, dataset, sportAnalytics = null) {
  const requestedSeason = sportAnalytics?.season || null;
  const slice = extractSeasonSlice(dataset, requestedSeason);
  const nextRaw = resolveNextGamePayload(dataset, slice, sportAnalytics);

  if (!nextRaw || (!nextRaw.game && !nextRaw.opponent)) {
    return {
      available: false,
      sport: sportKey,
      season: slice.season,
      mode: 'upcoming',
      modeLabel: 'NO UPCOMING GAME',
      game: null,
      usd: null,
      opponent: null,
      projection: null,
      taleOfTheTape: [],
      opponentPlayersToWatch: [],
      keyBattles: [],
      whatToExpect: [],
      headToHead: { totalMeetings: 0, usdWins: 0, oppWins: 0, ties: 0, recordLabel: 'No Recent Meetings', lastMeeting: null, meetings: [] },
    };
  }

  const rawGame = nextRaw.game || {};
  const rawOpp = nextRaw.opponent || {};

  const mode = rawGame.mode === 'rival_benchmark' ? 'rival_benchmark' : 'upcoming';
  const modeLabel = rawGame.modeLabel || (mode === 'rival_benchmark' ? 'RIVAL REMATCH PREVIEW' : 'NEXT GAME PREVIEW');
  const location = String(rawGame.location || 'home').toLowerCase();

  const game = {
    id: rawGame.id ? String(rawGame.id) : null,
    date: rawGame.date || null,
    dateDisplay: rawGame.dateDisplay || fmtDateShort(rawGame.date),
    timeDisplay: rawGame.timeDisplay || null,
    location: ['home', 'away', 'neutral'].includes(location) ? location : 'home',
    venue: rawGame.venue || null,
    broadcast: rawGame.broadcast || null,
    isConference: Boolean(rawGame.isConference),
    isPostseason: Boolean(rawGame.isPostseason),
    odds: rawGame.odds || null,
    espnPredictor: rawGame.espnPredictor || null,
  };

  // USD Summary
  const completedGames = (slice.games || []).filter(isCompletedGame);
  const usdRec = sportAnalytics?.summary?.record || computeRecord(completedGames);
  const usdConfRec = sportAnalytics?.summary?.conferenceRecord || computeRecord(completedGames.filter(isConferenceGame));
  const usdForm = buildUsdRecentForm(slice);

  // Opponent Record Summary (handles soccer W-L-D ties cleanly!)
  const oppW = num(rawOpp.record?.wins, 0);
  const oppL = num(rawOpp.record?.losses, 0);
  const oppT = num(rawOpp.record?.ties ?? rawOpp.record?.draws, 0);
  const oppG = oppW + oppL + oppT;
  const oppRecObj = {
    wins: oppW,
    losses: oppL,
    ties: oppT,
    games: oppG,
    winPct: oppG > 0 ? round((oppW + 0.5 * oppT) / oppG, 3) : 0.5,
    label: oppG > 0 ? (sportKey === 'wsoc' || oppT > 0 ? `${oppW}-${oppL}-${oppT}` : `${oppW}-${oppL}`) : '—',
  };
  const oppConfW = numOrNull(rawOpp.record?.conferenceWins);
  const oppConfL = numOrNull(rawOpp.record?.conferenceLosses);
  const oppConfT = num(rawOpp.record?.conferenceTies ?? rawOpp.record?.conferenceDraws, 0);
  const oppConfLabel =
    oppConfW !== null && oppConfL !== null && oppConfW + oppConfL + oppConfT > 0
      ? sportKey === 'wsoc' || oppConfT > 0
        ? `${oppConfW}-${oppConfL}-${oppConfT}`
        : `${oppConfW}-${oppConfL}`
      : null;
  const oppForm = normalizeOppRecentForm(rawOpp.recentForm);
  const oppAbbr = rawOpp.abbreviation || rawOpp.abbr || String(rawOpp.shortName || rawOpp.name || 'OPP').slice(0, 4).toUpperCase();

  // Extract sport-native team rates for USD & Opponent
  let usdRates;
  let oppRates;
  let usdKeyRating = { label: 'Win %', value: `${round(usdRec.winPct * 100, 1)}%` };
  let oppKeyRating = { label: 'Win %', value: `${round(oppRecObj.winPct * 100, 1)}%` };

  if (sportKey === 'football') {
    usdRates = extractFootballRates(slice.teamStats?.usd, slice.teamStats?.opp, usdRec.games, sportAnalytics);
    oppRates = extractFootballRates(rawOpp.teamStats, rawOpp.oppAllowedStats, oppRecObj.games, null);
    if (usdRates.netYpp !== null) usdKeyRating = { label: 'Net YPP', value: `${usdRates.netYpp >= 0 ? '+' : ''}${usdRates.netYpp.toFixed(2)}` };
    if (oppRates.netYpp !== null) oppKeyRating = { label: 'Net YPP', value: `${oppRates.netYpp >= 0 ? '+' : ''}${oppRates.netYpp.toFixed(2)}` };
    else if (oppRates.ypp !== null) oppKeyRating = { label: 'Off YPP', value: oppRates.ypp.toFixed(2) };
  } else if (sportKey === 'mbb' || sportKey === 'wbb') {
    usdRates = extractBasketballRates(slice.teamStats?.usd, slice.teamStats?.opp, usdRec.games, sportAnalytics);
    oppRates = extractBasketballRates(rawOpp.teamStats, rawOpp.oppAllowedStats, oppRecObj.games, null);
    if (sportKey === 'wbb' && sportAnalytics?.defensiveDisruption?.disruptionIndex != null) {
      usdKeyRating = { label: 'Disruption', value: `${sportAnalytics.defensiveDisruption.disruptionIndex}` };
    } else if (usdRates.netRtg !== null) {
      usdKeyRating = { label: 'Net Rtg', value: `${usdRates.netRtg >= 0 ? '+' : ''}${usdRates.netRtg.toFixed(1)}` };
    }
    if (oppRates.netRtg !== null) oppKeyRating = { label: 'Net Rtg', value: `${oppRates.netRtg >= 0 ? '+' : ''}${oppRates.netRtg.toFixed(1)}` };
    else if (oppRates.ppg !== null) oppKeyRating = { label: 'PPG', value: oppRates.ppg.toFixed(1) };
  } else if (sportKey === 'wsoc') {
    usdRates = extractWsocRates(slice.teamStats?.usd, slice.teamStats?.opp, usdRec.games, sportAnalytics);
    oppRates = extractWsocRates(rawOpp.teamStats, rawOpp.oppAllowedStats, oppRecObj.games, null);
    if (usdRates.netXgPerMatch !== null) {
      usdKeyRating = { label: 'Net xG/M', value: `${usdRates.netXgPerMatch >= 0 ? '+' : ''}${usdRates.netXgPerMatch.toFixed(2)}` };
    } else if (usdRates.goalsPerMatch !== null) {
      usdKeyRating = { label: 'Goals/M', value: usdRates.goalsPerMatch.toFixed(2) };
    }
    if (oppRates.netXgPerMatch !== null) {
      oppKeyRating = { label: 'Net xG/M', value: `${oppRates.netXgPerMatch >= 0 ? '+' : ''}${oppRates.netXgPerMatch.toFixed(2)}` };
    } else if (oppRates.goalsPerMatch !== null) {
      oppKeyRating = { label: 'Goals/M', value: oppRates.goalsPerMatch.toFixed(2) };
    }
  } else {
    usdRates = extractWvbRates(slice.teamStats?.usd, slice.teamStats?.opp, sportAnalytics);
    oppRates = extractWvbRates(rawOpp.teamStats, rawOpp.oppAllowedStats, null);
    if (usdRates.hitPct !== null) usdKeyRating = { label: 'Hitting %', value: fmtHitPct(usdRates.hitPct) };
    if (oppRates.hitPct !== null) oppKeyRating = { label: 'Hitting %', value: fmtHitPct(oppRates.hitPct) };
  }

  const usd = {
    name: slice.meta?.team?.name || 'South Dakota Coyotes',
    shortName: slice.meta?.team?.shortName || 'South Dakota',
    abbr: slice.meta?.team?.abbreviation || 'SDAK',
    record: usdRec.label,
    conferenceRecord: usdConfRec.games > 0 ? usdConfRec.label : '—',
    streak: usdRec.streak || '—',
    recentForm: usdForm,
    keyRatingLabel: usdKeyRating.label,
    keyRatingValue: usdKeyRating.value,
  };

  const opponent = {
    id: rawOpp.id ? String(rawOpp.id) : null,
    name: rawOpp.name || rawOpp.shortName || 'Opponent',
    shortName: rawOpp.shortName || rawOpp.name || 'Opponent',
    abbr: oppAbbr,
    logo: rawOpp.logo || null,
    color: rawOpp.color || null,
    rank: numOrNull(rawOpp.rank),
    conference: rawOpp.conference || null,
    standing: rawOpp.standing || null,
    record: oppRecObj.label,
    conferenceRecord: oppConfLabel,
    homeRecord: rawOpp.record?.homeRecord || null,
    awayRecord: rawOpp.record?.awayRecord || null,
    streak: rawOpp.record?.streak || '—',
    recentForm: oppForm,
    keyRatingLabel: oppKeyRating.label,
    keyRatingValue: oppKeyRating.value,
  };

  const taleOfTheTape = buildTaleOfTheTape(sportKey, usdRates, oppRates);
  const projection = buildProjection(sportKey, {
    usdRecord: usdRec,
    oppRec: oppRecObj,
    usdRates,
    oppRates,
    usdForm,
    oppForm,
    location: game.location,
    gameObj: game,
    oppAbbr: opponent.abbr,
  });

  const oppPlayersInternal = buildOpponentPlayersToWatch(sportKey, rawOpp.players, oppRecObj.games);
  const keyBattles = buildKeyBattles(sportKey, slice, sportAnalytics, oppPlayersInternal);
  const opponentPlayersToWatch = oppPlayersInternal.map(({ _bucket, _rawStats, ...clean }) => clean);
  const headToHead = buildHeadToHead(nextRaw.headToHead, dataset, opponent);

  const whatToExpect = buildWhatToExpect(sportKey, {
    game,
    usd,
    opponent,
    projection,
    taleOfTheTape,
    oppPlayersToWatch: opponentPlayersToWatch,
    headToHead,
  });

  return {
    available: true,
    sport: sportKey,
    season: slice.season,
    mode,
    modeLabel,
    game,
    usd,
    opponent,
    projection,
    taleOfTheTape,
    opponentPlayersToWatch,
    keyBattles,
    whatToExpect,
    headToHead,
  };
}
