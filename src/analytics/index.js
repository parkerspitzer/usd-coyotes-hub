/**
 * Unified entry point for the USD Coyotes Sports Analytics Engine.
 * Pure ES Module exports for Football, Men's Basketball, Women's Basketball,
 * Women's Volleyball, Women's Soccer, plus cross-program Hub Overview aggregation.
 */

export * from './common.js';
export { analyzeFootball, attachFootballEvaluations, computeAnyA, computeNcaaPassEfficiency } from './football.js';
export {
  analyzeMensBasketball,
  attachBasketballEvaluations,
  computeFourFactors,
  computeHollingerGameScore,
  estimateGamePossessions,
  estimateTeamPossessions,
} from './mensBasketball.js';
export { analyzeWomensBasketball } from './womensBasketball.js';
export {
  analyzeWomensVolleyball,
  attachVolleyballEvaluations,
  computeSideoutBreakModel,
} from './womensVolleyball.js';
export {
  analyzeWomensSoccer,
  attachWomensSoccerEvaluations,
  estimateSoccerXg,
} from './womensSoccer.js';
export { analyzeNextGameMatchup } from './matchup.js';
export { analyzePlayerProfile } from './playerProfile.js';

import { getOpponentInfo, round } from './common.js';
import { analyzeFootball } from './football.js';
import { analyzeMensBasketball } from './mensBasketball.js';
import { analyzeWomensBasketball } from './womensBasketball.js';
import { analyzeWomensVolleyball } from './womensVolleyball.js';
import { analyzeWomensSoccer } from './womensSoccer.js';

export const SPORT_ANALYZERS = {
  football: analyzeFootball,
  mbb: analyzeMensBasketball,
  wbb: analyzeWomensBasketball,
  wvb: analyzeWomensVolleyball,
  wsoc: analyzeWomensSoccer,
};

/**
 * Dispatch analysis to the right sport engine by key ('football' | 'mbb' | 'wbb' | 'wvb' | 'wsoc').
 */
export function analyzeSport(sportKey, dataset, options = {}) {
  const fn = SPORT_ANALYZERS[sportKey];
  if (!fn) {
    throw new Error(`Unsupported sport key: "${sportKey}". Expected one of: football, mbb, wbb, wvb, wsoc.`);
  }
  return fn(dataset, options);
}

/**
 * Build a cross-program Hub Overview digest across all 5 USD Coyotes sports.
 *
 * @param {object} datasets - Map `{ football, mbb, wbb, wvb, wsoc }` of raw sport JSON datasets.
 * @param {object} [seasonOverrides] - Optional map `{ football?: string, mbb?: string, ... }`.
 * @returns {object} Cross-program summary, per-sport cards, unified recent & upcoming feeds.
 */
export function buildHubSummary(datasets = {}, seasonOverrides = {}) {
  const sportConfigs = [
    { key: 'football', name: "Men's Football", shortName: 'Football', conference: 'MVFC' },
    { key: 'mbb', name: "Men's Basketball", shortName: "Men's Hoops", conference: 'Summit League' },
    { key: 'wbb', name: "Women's Basketball", shortName: "Women's Hoops", conference: 'Summit League' },
    { key: 'wvb', name: "Women's Volleyball", shortName: 'Volleyball', conference: 'Summit League' },
    { key: 'wsoc', name: "Women's Soccer", shortName: 'Soccer', conference: 'Summit League' },
  ];

  const bySport = {};
  const cards = [];
  const recentFeed = [];
  const upcomingFeed = [];

  let totalWins = 0;
  let totalLosses = 0;
  let totalTies = 0;

  for (const cfg of sportConfigs) {
    const raw = datasets[cfg.key];
    if (!raw) continue;

    const analysis = analyzeSport(cfg.key, raw, { season: seasonOverrides[cfg.key] || null });
    bySport[cfg.key] = analysis;

    const rec = analysis.summary.record;
    const confRec = analysis.summary.conferenceRecord;
    totalWins += rec.wins;
    totalLosses += rec.losses;
    totalTies += rec.ties;

    // Sport-specific signature metric for the Hub Overview
    let signatureMetric = { label: 'Win %', value: `${round(rec.winPct * 100, 1)}%`, sublabel: rec.label, positive: rec.winPct >= 0.5 };
    let momentumSeries = [];

    if (cfg.key === 'football') {
      const netYpp = analysis.summary.efficiency.netYpp;
      const havoc = analysis.summary.havoc.defHavocRate;
      signatureMetric =
        netYpp !== null
          ? {
              label: 'Net YPP',
              value: `${netYpp >= 0 ? '+' : ''}${netYpp.toFixed(2)}`,
              sublabel: havoc !== null ? `Havoc ${havoc}%` : `EPA ${analysis.summary.efficiency.netEpaPerPlay ?? '—'}`,
              positive: netYpp >= 0,
            }
          : signatureMetric;
      momentumSeries = analysis.gameLog.map((g) => g.metrics.netYpp ?? g.pointDiff ?? 0);
    } else if (cfg.key === 'mbb') {
      const netRtg = analysis.summary.efficiency.netRtg;
      signatureMetric =
        netRtg !== null
          ? {
              label: 'Net Rating',
              value: `${netRtg >= 0 ? '+' : ''}${netRtg.toFixed(1)}`,
              sublabel: `ORtg ${analysis.summary.efficiency.ortg} / DRtg ${analysis.summary.efficiency.drtg}`,
              positive: netRtg >= 0,
            }
          : signatureMetric;
      momentumSeries = analysis.gameLog.map((g) => g.metrics.netRtg ?? g.pointDiff ?? 0);
    } else if (cfg.key === 'wbb') {
      const disrupt = analysis.defensiveDisruption.disruptionIndex;
      const netRtg = analysis.summary.efficiency.netRtg;
      signatureMetric =
        disrupt !== null
          ? {
              label: 'Disruption Index',
              value: `${disrupt}`,
              sublabel: netRtg !== null ? `NetRtg ${netRtg >= 0 ? '+' : ''}${netRtg}` : `Q3 Margin ${analysis.quarterMatrix.thirdQuarterSurgeIndex ?? '—'}`,
              positive: disrupt >= 50,
            }
          : signatureMetric;
      momentumSeries = analysis.gameLog.map((g) => g.metrics.netRtg ?? g.pointDiff ?? 0);
    } else if (cfg.key === 'wvb') {
      const hit = analysis.attack.hitPct;
      const fmtHit = (v) => (v === null ? '—' : v >= 0 ? `.${String(Math.round(v * 1000)).padStart(3, '0')}` : v.toFixed(3));
      signatureMetric =
        hit !== null
          ? {
              label: 'Hitting Eff.',
              value: fmtHit(hit),
              sublabel: analysis.rallyModel.sideoutPct !== null ? `Sideout ${analysis.rallyModel.sideoutPct}%` : `Blocks ${analysis.netDefense.blocksPerSet}/s`,
              positive: (analysis.attack.hitPctDiff ?? 0) >= 0,
            }
          : signatureMetric;
      momentumSeries = analysis.gameLog.map((g) => (g.metrics.hitPctDiff !== null ? round(g.metrics.hitPctDiff * 100, 1) : g.pointDiff ?? 0));
    } else if (cfg.key === 'wsoc') {
      const netXg = analysis.summary.netXgPerMatch;
      const cs = analysis.goalkeeping.cleanSheets;
      signatureMetric =
        netXg !== null
          ? {
              label: 'Net xG / Match',
              value: `${netXg >= 0 ? '+' : ''}${netXg.toFixed(2)}`,
              sublabel: `${analysis.summary.goalsPerMatch} G/M · ${cs} Clean Sheets`,
              positive: netXg >= 0,
            }
          : {
              label: 'Goal Diff',
              value: `${analysis.summary.goalDiff >= 0 ? '+' : ''}${analysis.summary.goalDiff}`,
              sublabel: `${analysis.summary.goalsPerMatch} G/M · ${analysis.summary.gaa} GAA`,
              positive: analysis.summary.goalDiff >= 0,
            };
      momentumSeries = analysis.gameLog.map((g) => g.netXg ?? g.pointDiff ?? 0);
    }

    cards.push({
      sport: cfg.key,
      name: cfg.name,
      shortName: cfg.shortName,
      conference: analysis.meta.conference || cfg.conference,
      season: analysis.season,
      label: analysis.label || analysis.season,
      availableSeasons: analysis.availableSeasons,
      record: rec,
      conferenceRecord: confRec,
      standing: analysis.meta.standing ?? null,
      signatureMetric,
      momentumSeries: momentumSeries.slice(-10),
      topInsight: analysis.insights[0] || null,
      lastUpdated: analysis.meta.lastUpdated || null,
      recentGames: analysis.gameLog.slice(-5).reverse(),
      nextGame: analysis.upcomingGames[0] || null,
    });

    for (const g of analysis.gameLog.slice(-6)) {
      recentFeed.push({
        sport: cfg.key,
        sportName: cfg.shortName,
        id: g.id,
        date: g.date,
        dateDisplay: g.dateDisplay,
        opponent: g.opponent,
        opponentShort: g.opponentShort,
        opponentLogo: g.opponentLogo,
        location: g.location,
        conference: g.conference,
        result: g.result,
        usdScore: g.usdScore,
        oppScore: g.oppScore,
        pointDiff: g.pointDiff,
        raw: g.raw,
      });
    }

    for (const u of analysis.upcomingGames.slice(0, 4)) {
      const oppInfo = getOpponentInfo(u);
      upcomingFeed.push({
        sport: cfg.key,
        sportName: cfg.shortName,
        id: u.id,
        date: u.date || null,
        dateDisplay: u.dateDisplay || (u.date ? String(u.date).slice(0, 10) : null),
        opponent: oppInfo.name,
        opponentShort: oppInfo.shortName,
        opponentLogo: oppInfo.logo,
        location: u.location || 'home',
        conference: Boolean(u.isConference),
        venue: u.venue || null,
      });
    }
  }

  recentFeed.sort((a, b) => (Date.parse(b.date || '') || 0) - (Date.parse(a.date || '') || 0));
  upcomingFeed.sort((a, b) => (Date.parse(a.date || '') || Infinity) - (Date.parse(b.date || '') || Infinity));

  const totalGames = totalWins + totalLosses + totalTies;
  return {
    programRecord: {
      wins: totalWins,
      losses: totalLosses,
      ties: totalTies,
      games: totalGames,
      winPct: totalGames > 0 ? round((totalWins + 0.5 * totalTies) / totalGames, 3) : 0,
      label: totalTies > 0 ? `${totalWins}-${totalLosses}-${totalTies}` : `${totalWins}-${totalLosses}`,
    },
    cards,
    recentFeed: recentFeed.slice(0, 16),
    upcomingFeed: upcomingFeed.slice(0, 12),
    analyses: bySport,
  };
}
