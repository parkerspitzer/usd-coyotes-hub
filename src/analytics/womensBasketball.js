/**
 * USD Coyotes Women's Basketball (Summit League — 4-Quarter) Analytics Engine.
 *
 * Distinct WBB analytical lens featuring:
 *  - Quarter-by-Quarter Dominance Matrix (Q1–Q4, OT, leading-after-Q1/Q3 win rates, 3Q Surge Index)
 *  - Defensive Disruption Index (STL rate, BLK rate, forced TOV%, stocks/gm, pts-off-turnovers)
 *  - Perimeter vs. Interior Synergy & Ball Movement Culture (AST/FGM, paint/FT pressure, 2P vs 3P)
 *  - Four Factors Profile (Offense vs. Defense) & Tempo/Efficiency
 *  - Bench / Rotation Depth & Concentration Index (HHI & Shannon Entropy of minutes & scoring)
 *  - Clutch Game Performance (games decided by <= 8 pts or OT)
 *  - Player Impact Matrix (Per-40, TS%, ORB/DRB splits, Defensive Stocks/40, Game Score consistency)
 *  - Automated Tactical Insights
 */

import {
  clamp,
  computeRecord,
  computeSplits,
  createInsight,
  extractSeasonSlice,
  getGameLocation,
  getGameResult,
  getGameScores,
  getOpponentInfo,
  herfindahlIndex,
  isCompletedGame,
  isConferenceGame,
  linearRegression,
  mean,
  num,
  numOrNull,
  pctNull,
  pythagoreanWinPct,
  rollingAverage,
  round,
  safeDiv,
  shannonEntropy,
  sortGamesChronologically,
  stdDev,
  sum,
} from './common.js';
import {
  attachBasketballEvaluations,
  computeFourFactors,
  computeHollingerGameScore,
  estimateGamePossessions,
  extractBasketballBox,
  inferBasketballGameMinutes,
} from './mensBasketball.js';

const WBB_PYTHAGOREAN_EXP = 10.5;
const CLUTCH_MARGIN_LIMIT = 8;

/**
 * Extract Q1, Q2, Q3, Q4, OT scores from a WBB game's lineScores.
 */
function extractQuarterScores(game) {
  const ls = game?.lineScores;
  if (!ls || !Array.isArray(ls.usd) || !Array.isArray(ls.opp) || ls.usd.length < 4 || ls.opp.length < 4) {
    return null;
  }
  const u = ls.usd.map((v) => numOrNull(v));
  const o = ls.opp.map((v) => numOrNull(v));
  if (u.slice(0, 4).some((v) => v === null) || o.slice(0, 4).some((v) => v === null)) {
    return null;
  }
  const hasOt = u.length > 4 && o.length > 4;
  const otUsd = hasOt ? sum(u.slice(4)) : null;
  const otOpp = hasOt ? sum(o.slice(4)) : null;

  return {
    q1: { usd: u[0], opp: o[0], diff: u[0] - o[0] },
    q2: { usd: u[1], opp: o[1], diff: u[1] - o[1] },
    q3: { usd: u[2], opp: o[2], diff: u[2] - o[2] },
    q4: { usd: u[3], opp: o[3], diff: u[3] - o[3] },
    ot: hasOt ? { usd: otUsd, opp: otOpp, diff: otUsd - otOpp } : null,
    afterQ1Diff: u[0] - o[0],
    afterQ2Diff: u[0] + u[1] - (o[0] + o[1]),
    afterQ3Diff: u[0] + u[1] + u[2] - (o[0] + o[1] + o[2]),
  };
}

/**
 * Compute composite Defensive Disruption Index (0..100, calibrated around D1 WBB avg ~50).
 * Combines steal rate, block rate, forced turnover rate, and opponent eFG% suppression.
 */
function computeDisruptionIndex({ stealRate, blockRate, forcedTovPct, oppEfgPct }) {
  const parts = [];
  const weights = [];

  if (forcedTovPct !== null) {
    // D1 WBB avg forced TOV% ~21%, elite ~27%+
    parts.push(clamp(50 + (forcedTovPct - 21) * 4.2, 5, 98));
    weights.push(0.35);
  }
  if (stealRate !== null) {
    // D1 WBB avg STL/100 poss ~11%, elite ~16%+
    parts.push(clamp(50 + (stealRate - 11) * 5.0, 5, 98));
    weights.push(0.30);
  }
  if (blockRate !== null) {
    // D1 WBB avg BLK/opp2PA ~7.5%, elite ~13%+
    parts.push(clamp(50 + (blockRate - 7.5) * 4.5, 5, 98));
    weights.push(0.15);
  }
  if (oppEfgPct !== null) {
    // D1 WBB avg opp eFG% ~46.5%, elite <41%
    parts.push(clamp(50 + (46.5 - oppEfgPct) * 4.0, 5, 98));
    weights.push(0.20);
  }

  if (parts.length === 0) return null;
  const wSum = sum(weights);
  let score = 0;
  for (let i = 0; i < parts.length; i++) score += parts[i] * (weights[i] / wSum);
  return round(score, 1);
}

/**
 * Summarize a subset of enriched WBB games.
 */
function summarizeWbbGames(enrichedGames) {
  const n = enrichedGames.length;
  if (n === 0) {
    return {
      ortg: null,
      drtg: null,
      netRtg: null,
      pace: null,
      efgPct: null,
      oppEfgPct: null,
      tovPct: null,
      forcedTovPct: null,
      orbPct: null,
      drbPct: null,
      ftr: null,
      ftPct: null,
      assistToFgmRatio: null,
      disruptionIndex: null,
      q4AvgMargin: null,
    };
  }

  const aggBox = (key) => ({
    points: sum(enrichedGames, (g) => (key === 'usd' ? g.usdScore : g.oppScore)),
    fgm: sum(enrichedGames, (g) => g[key].fgm),
    fga: sum(enrichedGames, (g) => g[key].fga),
    fg2m: sum(enrichedGames, (g) => g[key].fg2m),
    fg2a: sum(enrichedGames, (g) => g[key].fg2a),
    fg3m: sum(enrichedGames, (g) => g[key].fg3m),
    fg3a: sum(enrichedGames, (g) => g[key].fg3a),
    ftm: sum(enrichedGames, (g) => g[key].ftm),
    fta: sum(enrichedGames, (g) => g[key].fta),
    orb: sum(enrichedGames, (g) => g[key].orb),
    drb: sum(enrichedGames, (g) => g[key].drb),
    ast: sum(enrichedGames, (g) => g[key].ast),
    tov: sum(enrichedGames, (g) => g[key].tov),
    stl: sum(enrichedGames, (g) => g[key].stl),
    blk: sum(enrichedGames, (g) => g[key].blk),
  });

  const u = aggBox('usd');
  const o = aggBox('opp');
  const possGames = enrichedGames.filter((g) => g.metrics.possessions !== null);
  const totPoss = sum(possGames, (g) => g.metrics.possessions);
  const totUsdPts = sum(possGames, (g) => g.usdScore);
  const totOppPts = sum(possGames, (g) => g.oppScore);
  const totMins = sum(possGames, (g) => g.gameMinutes);

  const ortg = totPoss > 0 ? round((totUsdPts / totPoss) * 100, 1) : null;
  const drtg = totPoss > 0 ? round((totOppPts / totPoss) * 100, 1) : null;
  const netRtg = ortg !== null && drtg !== null ? round(ortg - drtg, 1) : null;
  const pace = totMins > 0 ? round((totPoss / totMins) * 40, 1) : null;

  const offFF = computeFourFactors(u, o);
  const defFF = computeFourFactors(o, u);
  const drbPct = u.drb + o.orb > 0 ? pctNull(u.drb, u.drb + o.orb, 1) : null;
  const stealRate = totPoss > 0 ? pctNull(u.stl, totPoss, 1) : null;
  const blockRate = o.fg2a > 0 ? pctNull(u.blk, o.fg2a, 1) : null;
  const forcedTovPct = defFF.tovPct;
  const disruptionIndex = computeDisruptionIndex({ stealRate, blockRate, forcedTovPct, oppEfgPct: defFF.efgPct });

  return {
    ortg,
    drtg,
    netRtg,
    pace,
    efgPct: offFF.efgPct,
    oppEfgPct: defFF.efgPct,
    tovPct: offFF.tovPct,
    forcedTovPct,
    orbPct: offFF.orbPct,
    drbPct,
    ftr: offFF.ftr,
    ftPct: pctNull(u.ftm, u.fta, 1),
    assistToFgmRatio: pctNull(u.ast, u.fgm, 1),
    disruptionIndex,
    q4AvgMargin: round(mean(enrichedGames, (g) => g.quarters?.q4?.diff), 1),
  };
}

/**
 * Build the Quarter-by-Quarter Dominance Matrix & Situational Quarter Records.
 */
function buildQuarterMatrix(enrichedGames) {
  const withQ = enrichedGames.filter((g) => g.quarters !== null);

  const summarizePeriod = (key) => {
    const valid = withQ.filter((g) => g.quarters[key] !== null);
    if (valid.length === 0) {
      return {
        period: key.toUpperCase(),
        games: 0,
        avgUsd: null,
        avgOpp: null,
        avgMargin: null,
        totalUsd: 0,
        totalOpp: 0,
        wins: 0,
        losses: 0,
        ties: 0,
        winPct: null,
      };
    }
    let wins = 0;
    let losses = 0;
    let ties = 0;
    for (const g of valid) {
      const d = g.quarters[key].diff;
      if (d > 0) wins++;
      else if (d < 0) losses++;
      else ties++;
    }
    const totU = sum(valid, (g) => g.quarters[key].usd);
    const totO = sum(valid, (g) => g.quarters[key].opp);
    return {
      period: key.toUpperCase(),
      games: valid.length,
      avgUsd: round(totU / valid.length, 1),
      avgOpp: round(totO / valid.length, 1),
      avgMargin: round((totU - totO) / valid.length, 1),
      totalUsd: totU,
      totalOpp: totO,
      wins,
      losses,
      ties,
      winPct: pctNull(wins + 0.5 * ties, valid.length, 1),
    };
  };

  const q1 = summarizePeriod('q1');
  const q2 = summarizePeriod('q2');
  const q3 = summarizePeriod('q3');
  const q4 = summarizePeriod('q4');
  const ot = summarizePeriod('ot');

  const firstHalfPerQ =
    q1.avgMargin !== null && q2.avgMargin !== null ? (q1.avgMargin + q2.avgMargin) / 2 : null;
  const thirdQuarterSurgeIndex =
    q3.avgMargin !== null && firstHalfPerQ !== null ? round(q3.avgMargin - firstHalfPerQ, 1) : null;

  const situationalRecord = (predicate) => {
    const subset = withQ.filter(predicate);
    const rec = computeRecord(subset.map((g) => g.raw));
    return {
      wins: rec.wins,
      losses: rec.losses,
      games: rec.games,
      winPct: rec.games > 0 ? pctNull(rec.wins, rec.games, 1) : null,
      label: rec.label,
    };
  };

  const strongestQuarter = [q1, q2, q3, q4]
    .filter((q) => q.avgMargin !== null)
    .sort((a, b) => b.avgMargin - a.avgMargin)[0] || null;
  const weakestQuarter = [q1, q2, q3, q4]
    .filter((q) => q.avgMargin !== null)
    .sort((a, b) => a.avgMargin - b.avgMargin)[0] || null;

  return {
    gamesTracked: withQ.length,
    periods: [q1, q2, q3, q4, ...(ot.games > 0 ? [ot] : [])],
    byPeriod: { Q1: q1, Q2: q2, Q3: q3, Q4: q4, OT: ot },
    fastStartIndex: q1.avgMargin,
    thirdQuarterSurgeIndex,
    closingPowerIndex: q4.avgMargin,
    strongestQuarter: strongestQuarter ? strongestQuarter.period : null,
    weakestQuarter: weakestQuarter ? weakestQuarter.period : null,
    situational: {
      leadingAfterQ1: situationalRecord((g) => g.quarters.afterQ1Diff > 0),
      trailingAfterQ1: situationalRecord((g) => g.quarters.afterQ1Diff < 0),
      leadingAtHalf: situationalRecord((g) => g.quarters.afterQ2Diff > 0),
      trailingAtHalf: situationalRecord((g) => g.quarters.afterQ2Diff < 0),
      leadingAfterQ3: situationalRecord((g) => g.quarters.afterQ3Diff > 0),
      trailingAfterQ3: situationalRecord((g) => g.quarters.afterQ3Diff < 0),
    },
  };
}

/**
 * Normalize and enrich a WBB player for the Player Impact Matrix.
 */
function normalizeWbbPlayer(raw, teamContext) {
  const gp = Math.max(0, num(raw?.gp, 0));
  const gs = Math.max(0, num(raw?.gs, 0));
  const min = Math.max(0, num(raw?.min, 0));
  const pts = Math.max(0, num(raw?.pts, 0));
  const fgm = Math.max(0, num(raw?.fgm, 0));
  const fga = Math.max(0, num(raw?.fga, 0));
  const fg3m = Math.max(0, num(raw?.fg3m, 0));
  const fg3a = Math.max(0, num(raw?.fg3a, 0));
  const fg2m = Math.max(0, fgm - fg3m);
  const fg2a = Math.max(0, fga - fg3a);
  const ftm = Math.max(0, num(raw?.ftm, 0));
  const fta = Math.max(0, num(raw?.fta, 0));
  const orb = Math.max(0, num(raw?.orb, 0));
  const drb = Math.max(0, num(raw?.drb, 0));
  const reb = Math.max(0, num(raw?.reb, orb + drb));
  const ast = Math.max(0, num(raw?.ast, 0));
  const tov = Math.max(0, num(raw?.tov, 0));
  const stl = Math.max(0, num(raw?.stl, 0));
  const blk = Math.max(0, num(raw?.blk, 0));
  const pf = Math.max(0, num(raw?.pf, 0));

  const denomG = gp > 0 ? gp : 1;
  const ppg = round(pts / denomG, 1);
  const rpg = round(reb / denomG, 1);
  const apg = round(ast / denomG, 1);
  const spg = round(stl / denomG, 1);
  const bpg = round(blk / denomG, 1);
  const tovPg = round(tov / denomG, 1);
  const pfPg = round(pf / denomG, 1);
  const mpg = round(min / denomG, 1);
  const stocks = stl + blk;

  const fgPct = pctNull(fgm, fga, 1);
  const twoPct = pctNull(fg2m, fg2a, 1);
  const threePct = pctNull(fg3m, fg3a, 1);
  const ftPct = pctNull(ftm, fta, 1);
  const efgPct = pctNull(fgm + 0.5 * fg3m, fga, 1);
  const tsa = fga + 0.44 * fta;
  const tsPct = tsa > 0 ? pctNull(pts, 2 * tsa, 1) : null;
  const ftr = pctNull(fta, fga, 1);
  const threeRate = pctNull(fg3a, fga, 1);
  const astToTov = tov > 0 ? round(ast / tov, 2) : ast > 0 ? round(ast, 2) : null;
  const orbShare = reb > 0 ? pctNull(orb, reb, 1) : null;

  const validMin = min >= 10;
  const ptsPer40 = validMin ? round((pts / min) * 40, 1) : null;
  const rebPer40 = validMin ? round((reb / min) * 40, 1) : null;
  const orbPer40 = validMin ? round((orb / min) * 40, 1) : null;
  const drbPer40 = validMin ? round((drb / min) * 40, 1) : null;
  const astPer40 = validMin ? round((ast / min) * 40, 1) : null;
  const stlPer40 = validMin ? round((stl / min) * 40, 1) : null;
  const blkPer40 = validMin ? round((blk / min) * 40, 1) : null;
  const stocksPer40 = validMin ? round((stocks / min) * 40, 1) : null;
  const tovPer40 = validMin ? round((tov / min) * 40, 1) : null;
  const pfPer40 = validMin ? round((pf / min) * 40, 1) : null;

  const teamMin5 = teamContext.totalPlayerMin / 5;
  const playerPossUsed = fga + 0.44 * fta + tov;
  const teamPossUsed = teamContext.fga + 0.44 * teamContext.fta + teamContext.tov;
  const usgPct =
    validMin && teamMin5 > 0 && teamPossUsed > 0
      ? round(clamp((100 * playerPossUsed * teamMin5) / (min * teamPossUsed), 0, 50), 1)
      : null;

  const teamFgmOnFloor = validMin && teamMin5 > 0 ? (min / teamMin5) * teamContext.fgm - fgm : 0;
  const astPct = validMin && teamFgmOnFloor > 0 ? round(clamp((100 * ast) / teamFgmOnFloor, 0, 65), 1) : null;

  const totalRebAvailable = num(teamContext.reb, 0) + num(teamContext.oppReb, 0);
  const trbPct =
    validMin && teamMin5 > 0 && totalRebAvailable > 0
      ? round(clamp((100 * reb * teamMin5) / (min * totalRebAvailable), 0, 35), 1)
      : null;

  const scoringSharePct = teamContext.pts > 0 ? pctNull(pts, teamContext.pts, 1) : null;
  const minutesSharePct = teamContext.totalPlayerMin > 0 ? pctNull(min, teamContext.totalPlayerMin, 1) : null;
  const isPrimaryStarter = gp > 0 ? gs / gp >= 0.5 : false;

  const totalGmSc = computeHollingerGameScore({ pts, fgm, fga, ftm, fta, orb, drb, stl, ast, blk, pf, tov });
  const gameScoreAvg = gp > 0 && totalGmSc !== null ? round(totalGmSc / gp, 1) : 0;
  const gameScorePer40 = validMin && totalGmSc !== null ? round((totalGmSc / min) * 40, 1) : null;

  // Game Score consistency from per-game logs if present
  let gameScoreStdDev = null;
  let consistencyScore = null;
  if (Array.isArray(raw?.gameLogs) && raw.gameLogs.length >= 3) {
    const logScores = raw.gameLogs.map((l) => computeHollingerGameScore(l)).filter((v) => v !== null);
    if (logScores.length >= 3) {
      gameScoreStdDev = round(stdDev(logScores), 2);
      const avg = mean(logScores);
      // Higher consistency score (0..100) = lower volatility relative to output
      consistencyScore = avg > 0 ? round(clamp(100 - (gameScoreStdDev / Math.max(4, avg)) * 45, 10, 99), 1) : 50;
    }
  }

  // WBB player archetype
  let archetype = 'Rotation Contributor';
  if (!validMin) archetype = 'Depth Reserve';
  else if (ppg >= 11 && (stocksPer40 ?? 0) >= 2.8 && (tsPct ?? 0) >= 52) archetype = 'Two-Way Contributor';
  else if ((stocksPer40 ?? 0) >= 3.5) archetype = 'Defensive Specialist';
  else if ((rebPer40 ?? 0) >= 10) archetype = 'Rebounder';
  else if ((astPer40 ?? 0) >= 5.0) archetype = 'Playmaker';
  else if ((threeRate ?? 0) >= 45 && (threePct ?? 0) >= 34) archetype = '3-Point Shooter';
  else if (!isPrimaryStarter && (ptsPer40 ?? 0) >= 14) archetype = 'Key Reserve';

  return {
    id: raw?.id ?? raw?.name,
    name: raw?.name || 'Unknown',
    jersey: raw?.jersey ?? raw?.number ?? null,
    position: raw?.position || 'G',
    year: raw?.year || null,
    height: raw?.height || null,
    headshot: raw?.headshot ?? null,
    gp,
    gs,
    isPrimaryStarter,
    min: round(min, 0),
    mpg,
    pts,
    ppg,
    reb,
    rpg,
    orb,
    drb,
    orbShare,
    ast,
    apg,
    stl,
    spg,
    blk,
    bpg,
    stocks,
    tov,
    tovPg,
    pf,
    pfPg,
    fgm,
    fga,
    fg2m,
    fg2a,
    fg3m,
    fg3a,
    ftm,
    fta,
    fgPct,
    twoPct,
    threePct,
    ftPct,
    efgPct,
    tsPct,
    ftr,
    threeRate,
    astToTov,
    usgPct,
    astPct,
    trbPct,
    scoringSharePct,
    minutesSharePct,
    ptsPer40,
    rebPer40,
    orbPer40,
    drbPer40,
    astPer40,
    stlPer40,
    blkPer40,
    stocksPer40,
    tovPer40,
    pfPer40,
    gameScoreAvg,
    gameScorePer40,
    gameScoreStdDev,
    consistencyScore,
    archetype,
  };
}

/**
 * Generate 3–6 concise Women's Basketball insights.
 */
function generateWbbInsights(summary, quarterMatrix, defense, synergy, rotationDepth, clutch) {
  const insights = [];

  if (summary.record.games === 0) {
    return [
      createInsight({
        id: 'wbb-no-games',
        category: 'Overview',
        severity: 'neutral',
        title: 'Season Not Yet Underway',
        summary: 'No completed games are available for this season filter yet.',
      }),
    ];
  }

  // 1. Quarter-by-Quarter & 3rd Quarter Margin
  if (quarterMatrix.gamesTracked > 0) {
    const q3 = quarterMatrix.byPeriod.Q3;
    const surge = quarterMatrix.thirdQuarterSurgeIndex;
    const leadQ3 = quarterMatrix.situational.leadingAfterQ3;
    insights.push(
      createInsight({
        id: 'wbb-quarter-dominance',
        category: 'Quarter Margin',
        severity: (q3.avgMargin ?? 0) >= 2.0 ? 'strength' : (q3.avgMargin ?? 0) <= -2.0 ? 'warning' : 'neutral',
        title:
          surge !== null && surge >= 1.5
            ? 'Strong 3rd-Quarter Margin After Halftime'
            : (quarterMatrix.closingPowerIndex ?? 0) >= 2.0
              ? 'Strong 4th-Quarter Closing Margin'
              : `Strongest Quarter: ${quarterMatrix.strongestQuarter || 'Q1'}`,
        metric: 'Q3 / Q4 Margin',
        value: `${surge !== null ? `${surge >= 0 ? '+' : ''}${surge}` : '—'} / ${quarterMatrix.closingPowerIndex !== null ? `${quarterMatrix.closingPowerIndex >= 0 ? '+' : ''}${quarterMatrix.closingPowerIndex}` : '—'}`,
        summary: `USD's best quarter is ${quarterMatrix.strongestQuarter || '—'} (${quarterMatrix.byPeriod[quarterMatrix.strongestQuarter]?.avgMargin >= 0 ? '+' : ''}${quarterMatrix.byPeriod[quarterMatrix.strongestQuarter]?.avgMargin ?? '—'} avg margin), while ${quarterMatrix.weakestQuarter || '—'} is its lowest (${quarterMatrix.byPeriod[quarterMatrix.weakestQuarter]?.avgMargin ?? '—'}).`,
        detail:
          leadQ3.games > 0
            ? `South Dakota is ${leadQ3.label} (${leadQ3.winPct}%) when leading after three quarters, and ${quarterMatrix.situational.leadingAfterQ1.label} when winning Q1.`
            : '',
        action:
          quarterMatrix.weakestQuarter === 'Q3'
            ? 'Focus on crisp execution on the opening possessions out of halftime.'
            : `Carry ${quarterMatrix.strongestQuarter || 'early'} tempo into ${quarterMatrix.weakestQuarter || 'late'} rotations.`,
      })
    );
  }

  // 2. Defensive Disruption Identity
  if (defense.disruptionIndex !== null) {
    const idx = defense.disruptionIndex;
    insights.push(
      createInsight({
        id: 'wbb-disruption',
        category: 'Defensive Pressure',
        severity: idx >= 60 ? 'strength' : idx < 42 ? 'warning' : 'neutral',
        title: idx >= 60 ? 'High Turnover & Steals Defense' : idx < 42 ? 'Low Turnover Creation Limiting Transition' : 'Disciplined Half-Court Defense',
        metric: 'Disruption Index',
        value: `${idx}/100`,
        summary: `USD forces turnovers on ${defense.forcedTovPct ?? '—'}% of opponent possessions with ${defense.stocksPerGame ?? '—'} steals + blocks per game (${defense.stealsPerGame ?? '—'} STL, ${defense.blocksPerGame ?? '—'} BLK) and holds opponents to ${defense.oppEfgPct ?? '—'}% eFG%.`,
        detail:
          defense.turnoverPointsPerGame !== null
            ? `Generates ${defense.turnoverPointsPerGame} pts/game off turnovers${defense.turnoverPointsIsProxy ? ' (estimated)' : ''}.`
            : '',
        action:
          idx < 48
            ? 'Mix in light full-court pressure after made free throws to speed up opposing guards.'
            : 'Convert live-ball steals directly into early transition baskets before defenses set.',
      })
    );
  }

  // 3. Ball Movement & Perimeter vs Interior Synergy
  if (synergy.assistToFgmRatio !== null) {
    const astRatio = synergy.assistToFgmRatio;
    insights.push(
      createInsight({
        id: 'wbb-synergy',
        category: 'Ball Movement',
        severity: astRatio >= 58 ? 'strength' : astRatio < 46 ? 'opportunity' : 'neutral',
        title: astRatio >= 58 ? 'High Assisted Basket Rate' : 'Room to Increase Assisted Shots',
        metric: 'AST / FGM',
        value: `${astRatio}%`,
        summary: `${astRatio}% of USD field goals are assisted (${synergy.astToTov ?? '—'} AST/TOV), pairing ${synergy.twoPointPct ?? '—'}% on 2-pointers with ${synergy.threePointPct ?? '—'}% from three (${synergy.threePointRate ?? '—'}% 3PA rate).`,
        detail:
          synergy.pointsInPaintPerGame !== null
            ? `Averages ${synergy.pointsInPaintPerGame} paint pts/game and ${synergy.ftRate ?? '—'}% FT rate.`
            : `FT Rate stands at ${synergy.ftRate ?? '—'}% (${synergy.ftPct ?? '—'}% FT%).`,
        action:
          astRatio < 52
            ? 'Use post-split cuts and weak-side screens to generate more assisted looks.'
            : 'Keep paint-touch kickouts moving to create open catch-and-shoot threes.',
      })
    );
  }

  // 4. Rotation Depth & Scoring Concentration
  if (rotationDepth.effectiveRotationSize > 0) {
    const effRot = rotationDepth.effectiveRotationSize;
    const top3Pts = rotationDepth.top3ScoringShare;
    insights.push(
      createInsight({
        id: 'wbb-rotation-depth',
        category: 'Rotation & Depth',
        severity: effRot >= 7.5 && top3Pts <= 62 ? 'strength' : effRot < 6.0 || top3Pts >= 72 ? 'opportunity' : 'neutral',
        title: effRot >= 7.5 ? 'Balanced Multi-Player Rotation' : 'Top-Heavy Core Carrying Minutes & Scoring',
        metric: 'Effective Rotation',
        value: `${effRot} players`,
        summary: `Minutes HHI (${rotationDepth.minutesHhi}) yields ${effRot} effective rotation players (${rotationDepth.regularRotationCount} averaging 10+ MPG), while the top 3 scorers produce ${top3Pts}% of USD's points.`,
        detail:
          rotationDepth.benchPointsSharePct !== null
            ? `Bench contributors account for ${rotationDepth.benchPointsSharePct}% of total scoring (${rotationDepth.doubleDigitScorers} double-digit scorers).`
            : `${rotationDepth.doubleDigitScorers} players average double figures.`,
        action:
          top3Pts >= 68
            ? 'Develop a fourth consistent scorer during 2nd-quarter stretches to ease the load on primary options.'
            : 'Use bench depth to keep legs fresh for 4th-quarter defense.',
      })
    );
  }

  // 5. Close-Game Performance (<= 8 pts)
  if (clutch.record.games >= 2) {
    const cwPct = round(clutch.record.winPct * 100, 1);
    insights.push(
      createInsight({
        id: 'wbb-clutch',
        category: 'Close Games',
        severity: cwPct >= 60 ? 'strength' : cwPct < 40 ? 'warning' : 'neutral',
        title: cwPct >= 60 ? 'Strong Record in Close Games (≤8 Pts)' : 'Close-Game Margin Opportunity (≤8 Pts)',
        metric: 'Close-Game Record',
        value: `${clutch.record.label} (${cwPct}%)`,
        summary: `In games decided by 8 points or fewer, USD is ${clutch.record.label} with a ${clutch.q4AvgMargin !== null ? `${clutch.q4AvgMargin >= 0 ? '+' : ''}${clutch.q4AvgMargin}` : '—'} Q4 margin and ${clutch.ftPct ?? '—'}% free-throw shooting.`,
        detail: `Close-game TOV%: ${clutch.tovPct ?? '—'}% vs overall ${summary.fourFactors.offense.tovPct ?? '—'}%.`,
        action:
          cwPct < 50
            ? 'Protect the ball late and get the ball to top free-throw shooters in the final two minutes.'
            : 'Stay with the closing lineups that have held up in tight 4th quarters.',
      })
    );
  }

  return insights.slice(0, 6);
}

/**
 * Main Women's Basketball Analytics Entry Point.
 *
 * @param {object} dataset - Raw wbb.json dataset.
 * @param {object} [options]
 * @param {string|null} [options.season]
 * @param {string} [options.split='all'] - 'all' | 'conference' | 'home' | 'away'
 */
export function analyzeWomensBasketball(dataset, { season = null, split = 'all' } = {}) {
  const slice = extractSeasonSlice(dataset, season);
  const allGamesSorted = sortGamesChronologically(slice.games);

  const filterFn = (g) => {
    if (split === 'conference') return isConferenceGame(g);
    if (split === 'home') return getGameLocation(g) === 'home';
    if (split === 'away') return getGameLocation(g) === 'away';
    return true;
  };

  const filteredGames = allGamesSorted.filter(filterFn);
  const completedRaw = filteredGames.filter(isCompletedGame);
  const upcomingGames = filteredGames.filter((g) => !isCompletedGame(g));

  // Enrich completed games
  const enrichedGames = completedRaw.map((game, idx) => {
    const scores = getGameScores(game);
    const result = getGameResult(game);
    const oppInfo = getOpponentInfo(game);
    const usd = extractBasketballBox(game, 'usd');
    const opp = extractBasketballBox(game, 'opp');
    const gameMinutes = inferBasketballGameMinutes(game, 4);
    const quarters = extractQuarterScores(game);

    const possessions = estimateGamePossessions(usd, opp);
    const pace = possessions !== null && gameMinutes > 0 ? round((possessions / gameMinutes) * 40, 1) : null;
    const ortg = possessions && scores.usd !== null ? round((scores.usd / possessions) * 100, 1) : null;
    const drtg = possessions && scores.opp !== null ? round((scores.opp / possessions) * 100, 1) : null;
    const netRtg = ortg !== null && drtg !== null ? round(ortg - drtg, 1) : null;

    const offFF = computeFourFactors(usd, opp);
    const defFF = computeFourFactors(opp, usd);
    const stealRate = possessions ? pctNull(usd.stl, possessions, 1) : null;
    const blockRate = opp.fg2a ? pctNull(usd.blk, opp.fg2a, 1) : null;
    const disruptionIndex = computeDisruptionIndex({
      stealRate,
      blockRate,
      forcedTovPct: defFF.tovPct,
      oppEfgPct: defFF.efgPct,
    });
    const assistToFgmRatio = pctNull(usd.ast, usd.fgm, 1);
    const gameScore = computeHollingerGameScore({ ...usd, points: scores.usd ?? usd.points });

    const pointDiff = scores.usd !== null && scores.opp !== null ? scores.usd - scores.opp : null;
    const isOvertime = gameMinutes > 40 || Boolean(quarters?.ot);
    const isClutch = pointDiff !== null && (Math.abs(pointDiff) <= CLUTCH_MARGIN_LIMIT || isOvertime);

    return {
      index: idx,
      id: game.id ?? `wbb-${idx}`,
      date: game.date || null,
      dateDisplay: game.dateDisplay || (game.date ? String(game.date).slice(0, 10) : null),
      opponent: oppInfo.name,
      opponentShort: oppInfo.shortName,
      opponentAbbr: oppInfo.abbreviation,
      opponentLogo: oppInfo.logo,
      opponentRank: oppInfo.rank,
      venue: game.venue || null,
      location: getGameLocation(game),
      conference: isConferenceGame(game),
      isPostseason: Boolean(game.isPostseason),
      result,
      usdScore: scores.usd,
      oppScore: scores.opp,
      pointDiff,
      gameMinutes,
      isOvertime,
      isClutch,
      lineScores: game.lineScores || null,
      quarters,
      usd,
      opp,
      metrics: {
        possessions,
        pace,
        ortg,
        drtg,
        netRtg,
        efgPct: offFF.efgPct,
        oppEfgPct: defFF.efgPct,
        tovPct: offFF.tovPct,
        forcedTovPct: defFF.tovPct,
        orbPct: offFF.orbPct,
        ftr: offFF.ftr,
        stealRate,
        blockRate,
        disruptionIndex,
        assistToFgmRatio,
        gameScore,
      },
      raw: game,
    };
  });

  // Rolling 5-game trends
  const rollNet = rollingAverage(enrichedGames, 5, (g) => g.metrics.netRtg);
  const rollDisrupt = rollingAverage(enrichedGames, 5, (g) => g.metrics.disruptionIndex);
  const rollOrtg = rollingAverage(enrichedGames, 5, (g) => g.metrics.ortg);
  const rollDrtg = rollingAverage(enrichedGames, 5, (g) => g.metrics.drtg);

  const gameLog = enrichedGames.map((g, i) => ({
    ...g,
    rolling: {
      ortg5: rollOrtg[i] !== null ? round(rollOrtg[i], 1) : null,
      drtg5: rollDrtg[i] !== null ? round(rollDrtg[i], 1) : null,
      netRtg5: rollNet[i] !== null ? round(rollNet[i], 1) : null,
      disruption5: rollDisrupt[i] !== null ? round(rollDisrupt[i], 1) : null,
    },
  }));

  const record = computeRecord(completedRaw);
  const confRecord = computeRecord(completedRaw.filter(isConferenceGame));
  const agg = summarizeWbbGames(enrichedGames);
  const quarterMatrix = buildQuarterMatrix(enrichedGames);

  // Totals
  const totU = {
    points: record.pf,
    fgm: sum(enrichedGames, (g) => g.usd.fgm),
    fga: sum(enrichedGames, (g) => g.usd.fga),
    fg2m: sum(enrichedGames, (g) => g.usd.fg2m),
    fg2a: sum(enrichedGames, (g) => g.usd.fg2a),
    fg3m: sum(enrichedGames, (g) => g.usd.fg3m),
    fg3a: sum(enrichedGames, (g) => g.usd.fg3a),
    ftm: sum(enrichedGames, (g) => g.usd.ftm),
    fta: sum(enrichedGames, (g) => g.usd.fta),
    orb: sum(enrichedGames, (g) => g.usd.orb),
    drb: sum(enrichedGames, (g) => g.usd.drb),
    reb: sum(enrichedGames, (g) => g.usd.reb),
    ast: sum(enrichedGames, (g) => g.usd.ast),
    tov: sum(enrichedGames, (g) => g.usd.tov),
    stl: sum(enrichedGames, (g) => g.usd.stl),
    blk: sum(enrichedGames, (g) => g.usd.blk),
  };
  const totO = {
    points: record.pa,
    fgm: sum(enrichedGames, (g) => g.opp.fgm),
    fga: sum(enrichedGames, (g) => g.opp.fga),
    fg2m: sum(enrichedGames, (g) => g.opp.fg2m),
    fg2a: sum(enrichedGames, (g) => g.opp.fg2a),
    fg3m: sum(enrichedGames, (g) => g.opp.fg3m),
    fg3a: sum(enrichedGames, (g) => g.opp.fg3a),
    ftm: sum(enrichedGames, (g) => g.opp.ftm),
    fta: sum(enrichedGames, (g) => g.opp.fta),
    orb: sum(enrichedGames, (g) => g.opp.orb),
    drb: sum(enrichedGames, (g) => g.opp.drb),
    reb: sum(enrichedGames, (g) => g.opp.reb),
    ast: sum(enrichedGames, (g) => g.opp.ast),
    tov: sum(enrichedGames, (g) => g.opp.tov),
    stl: sum(enrichedGames, (g) => g.opp.stl),
    blk: sum(enrichedGames, (g) => g.opp.blk),
  };

  const offFF = computeFourFactors(totU, totO);
  const defFF = computeFourFactors(totO, totU);
  const fourFactors = {
    offense: offFF,
    defense: defFF,
    diff: {
      efgPct: offFF.efgPct !== null && defFF.efgPct !== null ? round(offFF.efgPct - defFF.efgPct, 1) : null,
      tovPct: offFF.tovPct !== null && defFF.tovPct !== null ? round(offFF.tovPct - defFF.tovPct, 1) : null,
      orbPct: offFF.orbPct !== null && defFF.orbPct !== null ? round(offFF.orbPct - defFF.orbPct, 1) : null,
      ftr: offFF.ftr !== null && defFF.ftr !== null ? round(offFF.ftr - defFF.ftr, 1) : null,
    },
  };

  // Defensive Disruption profile
  const totPoss = sum(enrichedGames, (g) => g.metrics.possessions);
  const stealRate = totPoss > 0 ? pctNull(totU.stl, totPoss, 1) : null;
  const blockRate = totO.fg2a > 0 ? pctNull(totU.blk, totO.fg2a, 1) : null;
  const exactTovPts = mean(enrichedGames, (g) => g.usd.turnoverPoints);
  const oppTovPerGame = record.games > 0 ? round(totO.tov / record.games, 1) : null;
  const turnoverPointsIsProxy = exactTovPts === null && oppTovPerGame !== null;
  const turnoverPointsPerGame =
    exactTovPts !== null ? round(exactTovPts, 1) : oppTovPerGame !== null ? round(oppTovPerGame * 1.05, 1) : null;

  const defensiveDisruption = {
    disruptionIndex: agg.disruptionIndex,
    stealRate,
    blockRate,
    forcedTovPct: defFF.tovPct,
    oppEfgPct: defFF.efgPct,
    drtg: agg.drtg,
    stealsPerGame: record.games > 0 ? round(totU.stl / record.games, 1) : null,
    blocksPerGame: record.games > 0 ? round(totU.blk / record.games, 1) : null,
    stocksPerGame: record.games > 0 ? round((totU.stl + totU.blk) / record.games, 1) : null,
    forcedTurnoversPerGame: oppTovPerGame,
    turnoverMarginPerGame: record.games > 0 ? round((totO.tov - totU.tov) / record.games, 1) : null,
    turnoverPointsPerGame,
    turnoverPointsIsProxy,
  };

  // Perimeter vs Interior Synergy & Ball Movement
  const pts2 = totU.fg2m * 2;
  const pts3 = totU.fg3m * 3;
  const ptsFt = totU.ftm;
  const totScored = pts2 + pts3 + ptsFt;
  const synergy = {
    twoPointPct: pctNull(totU.fg2m, totU.fg2a, 1),
    threePointPct: pctNull(totU.fg3m, totU.fg3a, 1),
    threePointRate: pctNull(totU.fg3a, totU.fga, 1),
    twoPointRate: pctNull(totU.fg2a, totU.fga, 1),
    ftPct: pctNull(totU.ftm, totU.fta, 1),
    ftRate: offFF.ftr,
    assistToFgmRatio: pctNull(totU.ast, totU.fgm, 1),
    assistsPerGame: record.games > 0 ? round(totU.ast / record.games, 1) : null,
    astToTov: totU.tov > 0 ? round(totU.ast / totU.tov, 2) : null,
    pointsInPaintPerGame: round(mean(enrichedGames, (g) => g.usd.pointsInPaint), 1),
    oppPointsInPaintPerGame: round(mean(enrichedGames, (g) => g.opp.pointsInPaint), 1),
    fastBreakPerGame: round(mean(enrichedGames, (g) => g.usd.fastBreakPoints), 1),
    scoringMix: {
      twoPtPct: pctNull(pts2, totScored, 1) ?? 0,
      threePtPct: pctNull(pts3, totScored, 1) ?? 0,
      ftPct: pctNull(ptsFt, totScored, 1) ?? 0,
    },
  };

  // Players & Rotation Depth
  const totalGameTeamMin = sum(enrichedGames, (g) => g.gameMinutes * 5);
  const totalPlayerMin = Math.max(sum(slice.players, (p) => num(p?.min, 0)), totalGameTeamMin);
  const totalPlayerPts = sum(slice.players, (p) => num(p?.pts, 0)) || record.pf;
  const teamContext = {
    totalPlayerMin,
    pts: totalPlayerPts,
    fgm: totU.fgm || sum(slice.players, (p) => num(p?.fgm, 0)),
    fga: totU.fga || sum(slice.players, (p) => num(p?.fga, 0)),
    fta: totU.fta || sum(slice.players, (p) => num(p?.fta, 0)),
    tov: totU.tov || sum(slice.players, (p) => num(p?.tov, 0)),
    reb: totU.reb || sum(slice.players, (p) => num(p?.reb, 0)),
    oppReb: totO.reb || totU.reb || sum(slice.players, (p) => num(p?.reb, 0)),
  };

  const players = attachBasketballEvaluations(
    slice.players.map((p) => normalizeWbbPlayer(p, teamContext)),
    { sport: 'wbb' }
  ).sort((a, b) => b.ppg - a.ppg || b.mpg - a.mpg);

  const minHhi = herfindahlIndex(players.map((p) => p.min));
  const ptsHhi = herfindahlIndex(players.map((p) => p.pts));
  const minEntropy = shannonEntropy(players.map((p) => p.min));
  const ptsEntropy = shannonEntropy(players.map((p) => p.pts));

  const benchPlayers = players.filter((p) => !p.isPrimaryStarter);
  const benchPts = sum(benchPlayers, (p) => p.pts);
  const benchMin = sum(benchPlayers, (p) => p.min);
  const hasStartData = players.some((p) => p.gs > 0);

  const rotationDepth = {
    minutesHhi: minHhi.hhi,
    effectiveRotationSize: minHhi.effectiveN,
    minutesEntropyNormalized: minEntropy.normalized,
    top3MinutesShare: minHhi.top3Share,
    scoringHhi: ptsHhi.hhi,
    effectiveScorers: ptsHhi.effectiveN,
    scoringEntropyNormalized: ptsEntropy.normalized,
    top3ScoringShare: ptsHhi.top3Share,
    doubleDigitScorers: players.filter((p) => p.ppg >= 10).length,
    regularRotationCount: players.filter((p) => p.mpg >= 10).length,
    benchPointsSharePct: hasStartData && totalPlayerPts > 0 ? pctNull(benchPts, totalPlayerPts, 1) : null,
    benchMinutesSharePct: hasStartData && totalPlayerMin > 0 ? pctNull(benchMin, totalPlayerMin, 1) : null,
    benchPpg: hasStartData && record.games > 0 ? round(benchPts / record.games, 1) : null,
  };

  // Clutch Game Performance (<= 8 pts or OT)
  const clutchGames = enrichedGames.filter((g) => g.isClutch);
  const nonClutchGames = enrichedGames.filter((g) => !g.isClutch);
  const clutchSummary = summarizeWbbGames(clutchGames);
  const clutch = {
    marginThreshold: CLUTCH_MARGIN_LIMIT,
    record: computeRecord(clutchGames.map((g) => g.raw)),
    ...clutchSummary,
    nonClutchRecord: computeRecord(nonClutchGames.map((g) => g.raw)),
    games: clutchGames.map((g) => ({
      id: g.id,
      date: g.dateDisplay,
      opponent: g.opponent,
      result: g.result,
      usdScore: g.usdScore,
      oppScore: g.oppScore,
      pointDiff: g.pointDiff,
      q4Diff: g.quarters?.q4?.diff ?? null,
      isOvertime: g.isOvertime,
    })),
  };

  // Situational splits
  const enrichedByRaw = new Map(enrichedGames.map((eg) => [eg.raw, eg]));
  const splits = computeSplits(completedRaw, (subset) => {
    const subEnriched = subset.map((g) => enrichedByRaw.get(g)).filter(Boolean);
    return summarizeWbbGames(subEnriched);
  });

  // Pythagorean
  const pythFor = agg.ortg !== null && agg.drtg !== null ? agg.ortg : record.pf;
  const pythAgainst = agg.ortg !== null && agg.drtg !== null ? agg.drtg : record.pa;
  const expectedWinPct = pythagoreanWinPct(pythFor, pythAgainst, WBB_PYTHAGOREAN_EXP);
  const expectedWins = round(expectedWinPct * record.games, 2);

  // Momentum
  const momentum = {
    netRtgTrend: linearRegression(enrichedGames.map((g) => g.metrics.netRtg)),
    disruptionTrend: linearRegression(enrichedGames.map((g) => g.metrics.disruptionIndex)),
    q4MarginTrend: linearRegression(enrichedGames.map((g) => g.quarters?.q4?.diff)),
  };

  const summary = {
    record,
    conferenceRecord: confRecord,
    offRating: agg.ortg,
    defRating: agg.drtg,
    netRating: agg.netRtg,
    pace: agg.pace,
    efficiency: {
      ortg: agg.ortg,
      drtg: agg.drtg,
      netRtg: agg.netRtg,
      pace: agg.pace,
    },
    pythagorean: {
      exponent: WBB_PYTHAGOREAN_EXP,
      expectedWinPct: round(expectedWinPct, 3),
      expectedWins,
      actualWins: record.wins,
      luckDelta: round(record.wins - expectedWins, 2),
    },
    fourFactors,
  };

  const insights = generateWbbInsights(summary, quarterMatrix, defensiveDisruption, synergy, rotationDepth, clutch);

  return {
    sport: 'wbb',
    season: slice.season,
    label: slice.label,
    availableSeasons: slice.availableSeasons,
    split,
    meta: slice.meta,
    summary,
    quarterMatrix,
    defensiveDisruption,
    synergy,
    fourFactors,
    rotationDepth,
    clutch,
    splits,
    momentum,
    gameLog,
    upcomingGames,
    players,
    insights,
  };
}
