/**
 * USD Coyotes Men's Basketball (Summit League) Analytics Engine.
 *
 * Implements Dean Oliver possession estimation, OT-aware Pace, ORtg/DRtg/NetRtg,
 * KenPom-style Pythagorean expectation (exp 11.5), Dean Oliver's Four Factors
 * (Offense, Defense & weighted differentials), Shot Diet & Scoring Mix,
 * Hollinger Game Score, rolling 5-game efficiency trends, situational splits,
 * player advanced profiles (TS%, eFG%, USG%, AST%, TRB%, Per-40, Win Share proxy,
 * Usage-vs-Efficiency quadrants), and automated tactical insights.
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
  isCompletedGame,
  isConferenceGame,
  linearRegression,
  mean,
  num,
  numOrNull,
  pctNull,
  pickNum,
  pythagoreanWinPct,
  rollingAverage,
  round,
  safeDiv,
  safeDivNull,
  sortGamesChronologically,
  stdDev,
  sum,
} from './common.js';

const PYTHAGOREAN_EXP = 11.5;

/**
 * Extract normalized basketball box-score stats for one side (USD or Opponent).
 */
export function extractBasketballBox(game, side = 'usd') {
  const box = side === 'usd' ? game?.teamStats || {} : game?.oppStats || {};
  const fgm = pickNum(box, ['fgm']);
  const fga = pickNum(box, ['fga']);
  const fg3m = pickNum(box, ['fg3m', 'threePm', 'tpm']);
  const fg3a = pickNum(box, ['fg3a', 'threePa', 'tpa']);
  const ftm = pickNum(box, ['ftm']);
  const fta = pickNum(box, ['fta']);
  const orb = pickNum(box, ['orb', 'oreb']);
  const drb = pickNum(box, ['drb', 'dreb']);
  const reb = pickNum(box, ['reb', 'trb']) ?? (orb !== null || drb !== null ? num(orb, 0) + num(drb, 0) : null);
  const ast = pickNum(box, ['ast']);
  const tov = pickNum(box, ['tov', 'to']);
  const stl = pickNum(box, ['stl']);
  const blk = pickNum(box, ['blk']);
  const pf = pickNum(box, ['pf', 'fouls']);
  const points = pickNum(box, ['points', 'pts']);
  const pointsInPaint = pickNum(box, ['pointsInPaint', 'paintPoints']);
  const fastBreakPoints = pickNum(box, ['fastBreakPoints']);
  const turnoverPoints = pickNum(box, ['turnoverPoints', 'pointsOffTurnovers']);
  const largestLead = pickNum(box, ['largestLead']);
  const leadChanges = pickNum(box, ['leadChanges']);
  const minutes = pickNum(box, ['minutes', 'min']);

  const fg2m = fgm !== null && fg3m !== null ? Math.max(0, fgm - fg3m) : null;
  const fg2a = fga !== null && fg3a !== null ? Math.max(0, fga - fg3a) : null;

  return {
    points,
    fgm,
    fga,
    fg2m,
    fg2a,
    fg3m,
    fg3a,
    ftm,
    fta,
    orb,
    drb,
    reb,
    ast,
    tov,
    stl,
    blk,
    pf,
    pointsInPaint,
    fastBreakPoints,
    turnoverPoints,
    largestLead,
    leadChanges,
    minutes,
  };
}

/**
 * Estimate single-team possessions: 0.96 * (FGA - ORB + TOV + 0.44 * FTA)
 * or raw Dean Oliver term: FGA - ORB + TOV + 0.44 * FTA
 */
export function estimateTeamPossessions(box, { raw = false } = {}) {
  if (!box || box.fga === null) return null;
  const base = box.fga - num(box.orb, 0) + num(box.tov, 0) + 0.44 * num(box.fta, 0);
  if (base <= 0) return null;
  return raw ? base : 0.96 * base;
}

/**
 * Estimate game possessions using both teams' box scores when available (Dean Oliver two-team average),
 * falling back to single-team 0.96 formula if opponent box is missing.
 */
export function estimateGamePossessions(usdBox, oppBox) {
  const uRaw = estimateTeamPossessions(usdBox, { raw: true });
  const oRaw = estimateTeamPossessions(oppBox, { raw: true });
  if (uRaw !== null && oRaw !== null) {
    return round(0.5 * (uRaw + oRaw), 2);
  }
  const uSingle = estimateTeamPossessions(usdBox, { raw: false });
  if (uSingle !== null) return round(uSingle, 2);
  const oSingle = estimateTeamPossessions(oppBox, { raw: false });
  return oSingle !== null ? round(oSingle, 2) : null;
}

/**
 * Estimate game length in minutes (40 regulation + 5 per OT period).
 */
export function inferBasketballGameMinutes(game, regulationPeriods = 2) {
  const teamMin = pickNum(game?.teamStats, ['minutes', 'min']);
  if (teamMin !== null && teamMin >= 180) {
    // Team player-minutes sum (~200 for regulation, ~225 for 1OT)
    return Math.max(40, Math.round(teamMin / 5));
  }
  if (teamMin !== null && teamMin >= 40 && teamMin <= 70) {
    return teamMin;
  }
  const periods = game?.lineScores?.periods;
  if (Array.isArray(periods) && periods.length > regulationPeriods) {
    return 40 + (periods.length - regulationPeriods) * 5;
  }
  return 40;
}

/**
 * Hollinger Game Score:
 * PTS + 0.4*FGM - 0.7*FGA - 0.4*(FTA - FTM) + 0.7*ORB + 0.3*DRB + STL + 0.7*AST + 0.7*BLK - 0.4*PF - TOV
 */
export function computeHollingerGameScore(stats) {
  if (!stats) return null;
  const pts = numOrNull(stats.points ?? stats.pts);
  if (pts === null) return null;
  const fgm = num(stats.fgm, 0);
  const fga = num(stats.fga, 0);
  const ftm = num(stats.ftm, 0);
  const fta = num(stats.fta, 0);
  const orb = num(stats.orb, 0);
  const drb = num(stats.drb, 0);
  const stl = num(stats.stl, 0);
  const ast = num(stats.ast, 0);
  const blk = num(stats.blk, 0);
  const pf = num(stats.pf, 0);
  const tov = num(stats.tov, 0);

  const gs = pts + 0.4 * fgm - 0.7 * fga - 0.4 * Math.max(0, fta - ftm) + 0.7 * orb + 0.3 * drb + stl + 0.7 * ast + 0.7 * blk - 0.4 * pf - tov;
  return round(gs, 1);
}

/**
 * Compute Dean Oliver's Four Factors for a box-score aggregate (or single game).
 */
export function computeFourFactors(offBox, defBox = null) {
  const fga = numOrNull(offBox?.fga);
  const fgm = numOrNull(offBox?.fgm);
  const fg3m = num(offBox?.fg3m, 0);
  const fta = num(offBox?.fta, 0);
  const ftm = num(offBox?.ftm, 0);
  const tov = numOrNull(offBox?.tov);
  const orb = numOrNull(offBox?.orb);
  const oppDrb = numOrNull(defBox?.drb);

  const efgPct = fga && fgm !== null ? pctNull(fgm + 0.5 * fg3m, fga, 1) : null;
  const tovDenom = fga !== null && tov !== null ? fga + 0.44 * fta + tov : null;
  const tovPct = tovDenom && tovDenom > 0 ? pctNull(tov, tovDenom, 1) : null;
  const orbPct = orb !== null && oppDrb !== null && orb + oppDrb > 0 ? pctNull(orb, orb + oppDrb, 1) : null;
  const ftr = fga && fga > 0 ? pctNull(fta, fga, 1) : null;
  const ftFactor = fga && fga > 0 ? pctNull(ftm, fga, 1) : null;

  return { efgPct, tovPct, orbPct, ftr, ftFactor };
}

/**
 * Summarize an array of enriched MBB games (used for season totals and splits).
 */
function summarizeMbbGames(enrichedGames) {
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
      oppTovPct: null,
      orbPct: null,
      drbPct: null,
      ftr: null,
      oppFtr: null,
      tsPct: null,
      threePointRate: null,
      threePointPct: null,
      twoPointPct: null,
      ftPct: null,
      astToTov: null,
      avgGameScore: null,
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
    reb: sum(enrichedGames, (g) => g[key].reb),
    ast: sum(enrichedGames, (g) => g[key].ast),
    tov: sum(enrichedGames, (g) => g[key].tov),
    stl: sum(enrichedGames, (g) => g[key].stl),
    blk: sum(enrichedGames, (g) => g[key].blk),
    pf: sum(enrichedGames, (g) => g[key].pf),
  });

  const u = aggBox('usd');
  const o = aggBox('opp');

  const possGames = enrichedGames.filter((g) => g.metrics.possessions !== null);
  const totPoss = sum(possGames, (g) => g.metrics.possessions);
  const totUsdPtsWithPoss = sum(possGames, (g) => g.usdScore);
  const totOppPtsWithPoss = sum(possGames, (g) => g.oppScore);
  const totMinsWithPoss = sum(possGames, (g) => g.gameMinutes);

  const ortg = totPoss > 0 ? round((totUsdPtsWithPoss / totPoss) * 100, 1) : null;
  const drtg = totPoss > 0 ? round((totOppPtsWithPoss / totPoss) * 100, 1) : null;
  const netRtg = ortg !== null && drtg !== null ? round(ortg - drtg, 1) : null;
  const pace = totMinsWithPoss > 0 ? round((totPoss / totMinsWithPoss) * 40, 1) : null;

  const offFF = computeFourFactors(u, o);
  const defFF = computeFourFactors(o, u);
  const drbPct = u.drb + o.orb > 0 ? pctNull(u.drb, u.drb + o.orb, 1) : null;
  const tsa = u.fga + 0.44 * u.fta;
  const tsPct = tsa > 0 ? pctNull(u.points, 2 * tsa, 1) : null;

  return {
    ortg,
    drtg,
    netRtg,
    pace,
    efgPct: offFF.efgPct,
    oppEfgPct: defFF.efgPct,
    tovPct: offFF.tovPct,
    oppTovPct: defFF.tovPct,
    orbPct: offFF.orbPct,
    drbPct,
    ftr: offFF.ftr,
    oppFtr: defFF.ftr,
    tsPct,
    threePointRate: pctNull(u.fg3a, u.fga, 1),
    threePointPct: pctNull(u.fg3m, u.fg3a, 1),
    twoPointPct: pctNull(u.fg2m, u.fg2a, 1),
    ftPct: pctNull(u.ftm, u.fta, 1),
    astToTov: u.tov > 0 ? round(u.ast / u.tov, 2) : null,
    avgGameScore: round(mean(enrichedGames, (g) => g.metrics.gameScore), 1),
  };
}

/**
 * Normalize and enrich an MBB player with advanced efficiency, usage, rate, and quadrant metrics.
 */
function normalizeMbbPlayer(raw, teamContext) {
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

  // Per-40 minute rates (require >= 10 minutes to prevent wild noise)
  const validMin = min >= 10;
  const ptsPer40 = validMin ? round((pts / min) * 40, 1) : null;
  const rebPer40 = validMin ? round((reb / min) * 40, 1) : null;
  const orbPer40 = validMin ? round((orb / min) * 40, 1) : null;
  const drbPer40 = validMin ? round((drb / min) * 40, 1) : null;
  const astPer40 = validMin ? round((ast / min) * 40, 1) : null;
  const stlPer40 = validMin ? round((stl / min) * 40, 1) : null;
  const blkPer40 = validMin ? round((blk / min) * 40, 1) : null;
  const stocksPer40 = validMin ? round(((stl + blk) / min) * 40, 1) : null;
  const tovPer40 = validMin ? round((tov / min) * 40, 1) : null;
  const pfPer40 = validMin ? round((pf / min) * 40, 1) : null;

  // Dean Oliver team-relative Usage%, AST%, TRB%
  const teamMin5 = teamContext.totalPlayerMin / 5;
  const playerPossUsed = fga + 0.44 * fta + tov;
  const teamPossUsed = teamContext.fga + 0.44 * teamContext.fta + teamContext.tov;
  const usgPct =
    validMin && teamMin5 > 0 && teamPossUsed > 0
      ? round(clamp((100 * playerPossUsed * teamMin5) / (min * teamPossUsed), 0, 50), 1)
      : null;

  const teamFgmOnFloor = validMin && teamMin5 > 0 ? (min / teamMin5) * teamContext.fgm - fgm : 0;
  const astPct = validMin && teamFgmOnFloor > 0 ? round(clamp((100 * ast) / teamFgmOnFloor, 0, 65), 1) : null;

  const totalRebAvailable = teamContext.reb + teamContext.oppReb;
  const trbPct =
    validMin && teamMin5 > 0 && totalRebAvailable > 0
      ? round(clamp((100 * reb * teamMin5) / (min * totalRebAvailable), 0, 35), 1)
      : null;

  // Hollinger Game Score per game, per 40 & Win Share proxy
  const totalGameScore = computeHollingerGameScore({ pts, fgm, fga, ftm, fta, orb, drb, stl, ast, blk, pf, tov });
  const gameScoreAvg = gp > 0 && totalGameScore !== null ? round(totalGameScore / gp, 1) : 0;
  const gameScorePer40 = validMin && totalGameScore !== null ? round((totalGameScore / min) * 40, 1) : null;

  // Consistency score from per-game logs if available
  let consistencyScore = null;
  if (Array.isArray(raw?.gameLogs) && raw.gameLogs.length >= 3) {
    const logScores = raw.gameLogs.map((l) => computeHollingerGameScore(l)).filter((v) => v !== null);
    if (logScores.length >= 3) {
      const sd = stdDev(logScores);
      const avg = mean(logScores);
      if (sd !== null && avg !== null) {
        consistencyScore = avg > 0 ? round(clamp(100 - (sd / Math.max(4, avg)) * 45, 10, 99), 1) : 50;
      }
    }
  }

  // Win Share Proxy: scales total value created (Game Score adjusted for efficiency) to approximate team wins
  const effBonus = tsPct !== null ? (tsPct - 53) * 0.015 * gp : 0;
  const winShareProxy = round(Math.max(0, (num(totalGameScore, 0) + effBonus) / 28), 2);

  // Usage vs Efficiency Quadrant classification
  let quadrant = 'Limited Minutes';
  if (validMin && usgPct !== null && tsPct !== null) {
    const highUsg = usgPct >= 20;
    const highTs = tsPct >= 55;
    if (highUsg && highTs) quadrant = 'High-Efficiency Scorer';
    else if (highUsg && !highTs) quadrant = 'High-Volume Scorer';
    else if (!highUsg && highTs) quadrant = 'Efficient Finisher';
    else quadrant = 'Role Contributor';
  }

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
    min: round(min, 0),
    mpg,
    pts,
    ppg,
    reb,
    rpg,
    orb,
    drb,
    ast,
    apg,
    stl,
    spg,
    blk,
    bpg,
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
    consistencyScore,
    winShareProxy,
    quadrant,
  };
}

/**
 * Infer basketball role group ('Guard' | 'Wing' | 'Frontcourt') from position and statistical footprint.
 */
function inferBasketballRoleGroup(player) {
  const pos = String(player?.position || '').toUpperCase().trim();
  if (pos === 'C' || pos.includes('CENTER') || pos === 'PF' || pos === 'F/C' || pos === 'C/F') {
    return 'Frontcourt';
  }
  if (pos === 'SF' || pos === 'G/F' || pos === 'F/G' || pos === 'W' || pos.includes('WING')) {
    return 'Wing';
  }
  if (pos === 'F' || pos.includes('FORWARD')) {
    const threeRate = num(player?.threeRate, 0);
    const reb40 = num(player?.rebPer40, 0);
    return threeRate >= 36 && reb40 < 9.0 ? 'Wing' : 'Frontcourt';
  }
  if (pos === 'PG' || pos === 'SG' || pos === 'G' || pos.includes('GUARD')) {
    return 'Guard';
  }
  const reb40 = num(player?.rebPer40, 0);
  const ast40 = num(player?.astPer40, 0);
  if (reb40 >= 9.5 && ast40 < 3.0) return 'Frontcourt';
  if (ast40 >= 3.2) return 'Guard';
  return 'Wing';
}

function blendScores(items) {
  let wSum = 0;
  let total = 0;
  for (const [val, weight] of items) {
    if (val !== null && val !== undefined && Number.isFinite(val) && weight > 0) {
      total += val * weight;
      wSum += weight;
    }
  }
  return wSum > 0 ? clamp(total / wSum, 5, 99) : 50;
}

function shrinkScore(score, reliability) {
  return round(clamp(46 + (score - 46) * reliability, 5, 99), 1);
}

/**
 * Attach full-spectrum 6-pillar role-aware evaluation objects to every MBB or WBB player.
 * Captures Scoring Efficiency, Playmaking & Ball Security, Rebounding & Glass,
 * Defensive Disruption, Shot Creation & Pressure, and Workload & Reliability.
 */
export function attachBasketballEvaluations(players, { sport = 'mbb' } = {}) {
  if (!Array.isArray(players) || players.length === 0) return players;

  const isWbb = sport === 'wbb';
  const baseTs = isWbb ? 50.5 : 53.5;
  const baseEfg = isWbb ? 46.5 : 50.0;
  const basePts40 = isWbb ? 14.5 : 15.5;
  const baseAst40 = isWbb ? 3.2 : 3.0;
  const baseTov40 = isWbb ? 3.4 : 2.8;
  const baseStocks40 = isWbb ? 2.4 : 2.1;

  const ROLE_WEIGHTS = {
    Guard: { scoring: 0.20, playmaking: 0.25, rebounding: 0.08, defense: 0.17, creation: 0.16, reliability: 0.14 },
    Wing: { scoring: 0.21, playmaking: 0.14, rebounding: 0.16, defense: 0.20, creation: 0.15, reliability: 0.14 },
    Frontcourt: { scoring: 0.20, playmaking: 0.09, rebounding: 0.27, defense: 0.21, creation: 0.10, reliability: 0.13 },
  };

  // Pass 1: Compute individual pillar scores for each player
  const evaluated = players.map((p) => {
    const roleGroup = inferBasketballRoleGroup(p);
    const min = num(p.min, 0);
    const gp = num(p.gp, 0);
    const gs = num(p.gs, 0);
    const mpg = num(p.mpg, 0);
    const limitedSample = min < 40 || gp < 3;
    const rel = clamp(min / 95, 0.28, 1.0);

    const ts = numOrNull(p.tsPct);
    const efg = numOrNull(p.efgPct);
    const pts40 = numOrNull(p.ptsPer40);
    const ast40 = numOrNull(p.astPer40);
    const astPct = numOrNull(p.astPct);
    const astToTov = numOrNull(p.astToTov);
    const tov40 = numOrNull(p.tovPer40) ?? (min >= 10 ? round((num(p.tov, 0) / min) * 40, 1) : null);
    const orb40 = numOrNull(p.orbPer40) ?? (min >= 10 ? round((num(p.orb, 0) / min) * 40, 1) : null);
    const drb40 = numOrNull(p.drbPer40) ?? (min >= 10 ? round((num(p.drb, 0) / min) * 40, 1) : null);
    const reb40 = numOrNull(p.rebPer40);
    const trbPct = numOrNull(p.trbPct);
    const stl40 = numOrNull(p.stlPer40) ?? (min >= 10 ? round((num(p.stl, 0) / min) * 40, 1) : null);
    const blk40 = numOrNull(p.blkPer40) ?? (min >= 10 ? round((num(p.blk, 0) / min) * 40, 1) : null);
    const stocks40 = numOrNull(p.stocksPer40);
    const pf40 = numOrNull(p.pfPer40) ?? (min >= 10 ? round((num(p.pf, 0) / min) * 40, 1) : null);
    const usg = numOrNull(p.usgPct);
    const ftr = numOrNull(p.ftr);
    const threePct = numOrNull(p.threePct);
    const threeRate = numOrNull(p.threeRate);
    const gsPct = gp > 0 ? pctNull(gs, gp, 0) : 0;
    const gmSc40 =
      numOrNull(p.gameScorePer40) ??
      (min >= 10 && gp > 0 ? round((num(p.gameScoreAvg, 0) * gp / min) * 40, 1) : null);
    const consistency = numOrNull(p.consistencyScore);

    // 1. Scoring Efficiency
    const scoringRaw = blendScores([
      [ts !== null ? clamp(52 + (ts - baseTs) * 2.7, 8, 98) : null, 0.46],
      [efg !== null ? clamp(52 + (efg - baseEfg) * 2.4, 8, 98) : null, 0.24],
      [pts40 !== null ? clamp(48 + (pts40 - basePts40) * 2.6, 10, 98) : null, 0.30],
    ]);
    const scoringScore = shrinkScore(scoringRaw, rel);

    // 2. Playmaking & Ball Security (role-adjusted assist expectations)
    const roleAstBase = roleGroup === 'Guard' ? baseAst40 : roleGroup === 'Wing' ? baseAst40 * 0.75 : baseAst40 * 0.52;
    const playmakingRaw = blendScores([
      [ast40 !== null ? clamp(50 + (ast40 - roleAstBase) * 9.5, 10, 98) : null, 0.36],
      [astPct !== null ? clamp(50 + (astPct - (roleGroup === 'Guard' ? 14 : 9)) * 2.2, 10, 98) : null, 0.24],
      [astToTov !== null ? clamp(52 + (astToTov - 1.1) * 24, 8, 98) : null, 0.24],
      [tov40 !== null ? clamp(58 + (baseTov40 - tov40) * 10, 12, 95) : null, 0.16],
    ]);
    const playmakingScore = shrinkScore(playmakingRaw, rel);

    // 3. Rebounding & Glass (role-adjusted board expectations)
    const roleRebBase = roleGroup === 'Frontcourt' ? 8.2 : roleGroup === 'Wing' ? 6.2 : 4.6;
    const roleOrbBase = roleGroup === 'Frontcourt' ? 2.4 : roleGroup === 'Wing' ? 1.5 : 1.0;
    const reboundingRaw = blendScores([
      [reb40 !== null ? clamp(52 + (reb40 - roleRebBase) * 6.8, 10, 98) : null, 0.38],
      [orb40 !== null ? clamp(50 + (orb40 - roleOrbBase) * 11.5, 12, 98) : null, 0.24],
      [drb40 !== null ? clamp(50 + (drb40 - (roleRebBase - roleOrbBase)) * 8.0, 12, 98) : null, 0.18],
      [trbPct !== null ? clamp(52 + (trbPct - (roleGroup === 'Frontcourt' ? 12.5 : 8.2)) * 4.5, 10, 98) : null, 0.20],
    ]);
    const reboundingScore = shrinkScore(reboundingRaw, rel);

    // 4. Defensive Disruption & Discipline
    const defenseRaw = blendScores([
      [stocks40 !== null ? clamp(52 + (stocks40 - (baseStocks40 - 0.25)) * 15.0, 10, 98) : null, 0.42],
      [stl40 !== null ? clamp(52 + (stl40 - 1.2) * 17, 12, 98) : null, 0.22],
      [blk40 !== null ? clamp(50 + (blk40 - (roleGroup === 'Frontcourt' ? 0.9 : 0.35)) * 18, 15, 98) : null, 0.18],
      [pf40 !== null ? clamp(60 + (3.6 - pf40) * 9.5, 14, 94) : null, 0.18],
    ]);
    const defenseScore = shrinkScore(defenseRaw, rel);

    // 5. Shot Creation & Pressure (USG%, FTr, 3PT gravity)
    const threeGravity =
      threePct !== null && threeRate !== null && num(p.fg3a, 0) >= 8
        ? clamp(50 + (threePct - 32) * 2.2 + (threeRate - 25) * 0.45, 15, 98)
        : threeRate !== null && threeRate < 12 && ftr !== null
          ? clamp(52 + (ftr - 26) * 1.1, 20, 94) // rim-pressure bigs not penalized for not shooting 3s
          : null;
    const creationRaw = blendScores([
      [usg !== null ? clamp(52 + (usg - 17.5) * 2.9, 12, 98) : null, 0.42],
      [ftr !== null ? clamp(52 + (ftr - 24) * 1.15, 12, 98) : null, 0.30],
      [threeGravity, 0.28],
    ]);
    const creationScore = shrinkScore(creationRaw, rel);

    // 6. Workload & Reliability
    const reliabilityRaw = blendScores([
      [clamp(32 + mpg * 2.15, 10, 96), 0.36],
      [clamp(38 + num(gsPct, 0) * 0.56, 20, 94), 0.18],
      [gmSc40 !== null ? clamp(52 + (gmSc40 - 10.5) * 3.3, 8, 98) : null, 0.30],
      [consistency !== null ? clamp(consistency, 15, 96) : null, 0.16],
    ]);
    const reliabilityScore = round(clamp(reliabilityRaw, 5, 99), 1);

    const pillars = [
      {
        key: 'scoring',
        label: 'Scoring Eff.',
        score: scoringScore,
        teamAvg: 50,
        rawDisplay: ts !== null ? `${ts}% TS · ${pts40 ?? '—'}/40` : `${p.ppg} PPG`,
        detail: `True Shooting ${ts ?? '—'}%, eFG ${efg ?? '—'}%, ${pts40 ?? '—'} pts/40 min`,
      },
      {
        key: 'playmaking',
        label: 'Playmaking',
        score: playmakingScore,
        teamAvg: 50,
        rawDisplay: ast40 !== null ? `${ast40} A/40 · ${astToTov ?? '—'} A:TO` : `${p.apg} APG`,
        detail: `${ast40 ?? '—'} AST/40, ${astPct !== null ? `${astPct}% AST%, ` : ''}${astToTov ?? '—'} AST/TOV, ${tov40 ?? '—'} TOV/40`,
      },
      {
        key: 'rebounding',
        label: 'Rebounding',
        score: reboundingScore,
        teamAvg: 50,
        rawDisplay: reb40 !== null ? `${reb40} R/40${trbPct !== null ? ` · ${trbPct}%` : ''}` : `${p.rpg} RPG`,
        detail: `${orb40 ?? '—'} ORB/40, ${drb40 ?? '—'} DRB/40 (${reb40 ?? '—'} TRB/40${trbPct !== null ? `, ${trbPct}% TRB%` : ''})`,
      },
      {
        key: 'defense',
        label: 'Defense',
        score: defenseScore,
        teamAvg: 50,
        rawDisplay: stocks40 !== null ? `${stocks40} STK/40 · ${pf40 ?? '—'} PF` : `${p.spg}S/${p.bpg}B`,
        detail: `${stl40 ?? '—'} STL/40, ${blk40 ?? '—'} BLK/40 (${stocks40 ?? '—'} stocks/40), ${pf40 ?? '—'} PF/40 discipline`,
      },
      {
        key: 'creation',
        label: 'Shot Pressure',
        score: creationScore,
        teamAvg: 50,
        rawDisplay: usg !== null ? `${usg}% USG · ${ftr ?? '—'}% FTr` : `${ftr ?? '—'}% FTr`,
        detail: `${usg ?? '—'}% Usage, ${ftr ?? '—'}% FT rate, ${threePct !== null ? `${threePct}% 3PT (${threeRate ?? '—'}% 3PA rate)` : 'interior shot profile'}`,
      },
      {
        key: 'reliability',
        label: 'Workload',
        score: reliabilityScore,
        teamAvg: 50,
        rawDisplay: `${mpg} MPG · ${gmSc40 ?? p.gameScoreAvg} GmSc`,
        detail: `${mpg} MPG (${gs}/${gp} starts), ${gmSc40 ?? '—'} Game Score/40${consistency !== null ? `, ${consistency} consistency` : ''}`,
      },
    ];

    const weights = ROLE_WEIGHTS[roleGroup] || ROLE_WEIGHTS.Wing;
    let overallRaw = 0;
    for (const pil of pillars) {
      overallRaw += pil.score * (weights[pil.key] || 0);
    }
    // Preserve multi-pillar variance so true multi-facet starters separate cleanly from average rotation players
    const scaledOverall = 52 + (overallRaw - 52) * 1.32;
    const overallIndex = round(clamp(limitedSample ? Math.min(scaledOverall, 58) : scaledOverall, 5, 99), 1);

    const tier = limitedSample
      ? 'Limited Sample'
      : overallIndex >= 76
        ? 'Elite'
        : overallIndex >= 64
          ? 'High Impact'
          : overallIndex >= 52
            ? 'Solid Contributor'
            : 'Developing';

    const byScoreDesc = [...pillars].sort((a, b) => b.score - a.score);
    const strengthPillars = byScoreDesc.filter((x) => x.score >= 60).slice(0, 2);
    if (strengthPillars.length === 0 && byScoreDesc[0]) {
      strengthPillars.push(byScoreDesc[0]);
    }
    const strengths = strengthPillars.map((x) => ({
      label: x.label,
      value: `${Math.round(x.score)}/100 · ${x.rawDisplay}`,
      detail: x.detail,
    }));

    const strengthKeys = new Set(strengthPillars.map((x) => x.key));
    const secondaryImpacts = pillars
      .filter((x) => x.key !== 'scoring' && !strengthKeys.has(x.key) && x.score >= 54)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .map((x) => ({ label: x.label, value: `${Math.round(x.score)}/100 · ${x.rawDisplay}`, detail: x.detail }));

    const growthAreas = pillars
      .filter((x) => (weights[x.key] || 0) >= 0.10 && x.score < 56)
      .sort((a, b) => a.score - b.score)
      .slice(0, 2)
      .map((x) => ({ label: x.label, value: `${Math.round(x.score)}/100 · ${x.rawDisplay}`, detail: x.detail }));

    const lensScores = {
      allAround: overallIndex,
      scoring: round(0.65 * scoringScore + 0.35 * creationScore, 1),
      playmaking: playmakingScore,
      defenseGlass: round(0.54 * defenseScore + 0.46 * reboundingScore, 1),
      per40: round((scoringScore + playmakingScore + reboundingScore + defenseScore) / 4, 1),
    };

    p.evaluation = {
      roleGroup,
      overallIndex,
      tier,
      pillars,
      strengths,
      secondaryImpacts,
      growthAreas,
      lensScores,
    };
    return p;
  });

  // Pass 2: Compute qualified team averages for every pillar so RadarChart has an honest benchmark
  const qualified = evaluated.filter((p) => num(p.min, 0) >= 40);
  const benchPool = qualified.length >= 3 ? qualified : evaluated;
  const pillarKeys = ['scoring', 'playmaking', 'rebounding', 'defense', 'creation', 'reliability'];
  const teamAvgs = {};
  for (const key of pillarKeys) {
    const vals = benchPool
      .map((p) => p.evaluation.pillars.find((pl) => pl.key === key)?.score)
      .filter((v) => v !== undefined && v !== null);
    teamAvgs[key] = vals.length > 0 ? round(mean(vals), 1) : 50;
  }
  for (const p of evaluated) {
    for (const pil of p.evaluation.pillars) {
      pil.teamAvg = teamAvgs[pil.key] ?? 50;
    }
  }

  return evaluated;
}

/**
 * Generate 3–6 sharp, data-backed Men's Basketball coaching insights.
 */
function generateMbbInsights(summary, fourFactors, shotDiet, splits, momentum, players) {
  const insights = [];

  if (summary.record.games === 0) {
    return [
      createInsight({
        id: 'mbb-no-games',
        category: 'Overview',
        severity: 'neutral',
        title: 'Season Not Yet Underway',
        summary: 'No completed games are available for this season filter yet.',
      }),
    ];
  }

  // 1. Efficiency Rating & Tempo Profile
  if (summary.efficiency.ortg !== null && summary.efficiency.drtg !== null) {
    const net = summary.efficiency.netRtg;
    const pace = summary.efficiency.pace;
    const tempoLabel = pace >= 72 ? 'up-tempo' : pace <= 65 ? 'deliberate half-court' : 'balanced-tempo';
    insights.push(
      createInsight({
        id: 'mbb-efficiency-tempo',
        category: 'Tempo & Efficiency',
        severity: net >= 5 ? 'strength' : net <= -4 ? 'warning' : 'neutral',
        title: net >= 5 ? 'Positive Net Efficiency Margin' : net <= -4 ? 'Defensive Rating Holding Back Margin' : 'Even Efficiency Margin',
        metric: 'Net Rating',
        value: `${net >= 0 ? '+' : ''}${net.toFixed(1)}`,
        summary: `South Dakota plays at a ${tempoLabel} pace (${pace ?? '—'} poss/40), scoring ${summary.efficiency.ortg} pts/100 poss while allowing ${summary.efficiency.drtg} pts/100 poss.`,
        detail: `Pythagorean model projects ${summary.pythagorean.expectedWins} wins vs ${summary.record.wins} actual (${summary.pythagorean.luckDelta >= 0 ? '+' : ''}${summary.pythagorean.luckDelta} diff).`,
        action:
          summary.efficiency.drtg > 106
            ? 'Prioritize transition defense and closing out on weak-side 3-point shooters to pull DRtg below 104.'
            : 'Push tempo off defensive rebounds to create early-clock scoring chances.',
      })
    );
  }

  // 2. Top Four Factors Driver
  const factors = [
    { name: 'Effective FG%', diff: fourFactors.diff.efgPct, weight: 0.4, off: fourFactors.offense.efgPct, def: fourFactors.defense.efgPct, unit: '%', higherBetter: true },
    { name: 'Turnover Rate', diff: fourFactors.diff.tovPct !== null ? -fourFactors.diff.tovPct : null, weight: 0.25, off: fourFactors.offense.tovPct, def: fourFactors.defense.tovPct, unit: '%', higherBetter: false },
    { name: 'Offensive Glass', diff: fourFactors.diff.orbPct, weight: 0.2, off: fourFactors.offense.orbPct, def: fourFactors.defense.orbPct, unit: '%', higherBetter: true },
    { name: 'Free Throw Rate', diff: fourFactors.diff.ftr, weight: 0.15, off: fourFactors.offense.ftr, def: fourFactors.defense.ftr, unit: '%', higherBetter: true },
  ].filter((f) => f.diff !== null);

  if (factors.length > 0) {
    const strongest = [...factors].sort((a, b) => b.diff * b.weight - a.diff * a.weight)[0];
    const weakest = [...factors].sort((a, b) => a.diff * a.weight - b.diff * b.weight)[0];
    insights.push(
      createInsight({
        id: 'mbb-four-factors',
        category: 'Four Factors',
        severity: strongest.diff > 2 ? 'strength' : 'opportunity',
        title: `${strongest.name} Leads Four Factors Margin`,
        metric: strongest.name,
        value: `${strongest.diff >= 0 ? '+' : ''}${strongest.diff.toFixed(1)} pts`,
        summary: `Across Dean Oliver's Four Factors, USD's largest edge is ${strongest.name} (Off ${strongest.off}% vs Opp ${strongest.def}%), while ${weakest.name} is the main gap (Off ${weakest.off}% vs Opp ${weakest.def}%).`,
        detail: `Wins vs Losses eFG% split: ${splits.wins.efgPct ?? '—'}% in wins vs ${splits.losses.efgPct ?? '—'}% in losses.`,
        action:
          weakest.name === 'Offensive Glass'
            ? 'Send weak-side wing crashers selectively while protecting transition defense.'
            : weakest.name === 'Turnover Rate'
              ? 'Trim high-risk skip passes against Summit League switching pressure.'
              : `Protect the ${strongest.name} advantage while tightening ${weakest.name} margin.`,
      })
    );
  }

  // 3. Shot Selection & Free Throw / 3PT Profile
  if (shotDiet.threePointRate !== null && shotDiet.twoPointPct !== null) {
    const high3 = shotDiet.threePointRate >= 38;
    const efficient3 = (shotDiet.threePointPct ?? 0) >= 35;
    insights.push(
      createInsight({
        id: 'mbb-shot-diet',
        category: 'Shot Selection',
        severity: efficient3 || shotDiet.twoPointPct >= 52 ? 'strength' : 'opportunity',
        title: high3 ? 'Perimeter-Focused Shot Selection' : 'Interior-Focused Shot Selection',
        metric: '3PA Rate',
        value: `${shotDiet.threePointRate}%`,
        summary: `${shotDiet.threePointRate}% of USD's field goals come from three (${shotDiet.threePointPct ?? '—'}% 3P%), paired with ${shotDiet.twoPointPct}% on 2-pointers and ${shotDiet.ftRate ?? '—'}% FT rate (${shotDiet.pointsPerShot ?? '—'} pts/shot).`,
        detail: `Scoring mix: ${shotDiet.scoringMix.twoPtPct}% from 2PT, ${shotDiet.scoringMix.threePtPct}% from 3PT, ${shotDiet.scoringMix.ftPct}% from free throws.`,
        action:
          shotDiet.ftRate !== null && shotDiet.ftRate < 28
            ? 'Attack downhill off ball screens to draw more fouls and earn free throws.'
            : !efficient3 && high3
              ? 'Trade contested pull-up threes for drive-and-kick corner looks and paint touches.'
              : 'Keep focusing on high-percentage rim finishes and open catch-and-shoot threes.',
      })
    );
  }

  // 4. Lead Offensive Producer Spotlight
  const rotation = players.filter((p) => p.min >= 40);
  const topEngine = [...rotation].sort((a, b) => (b.winShareProxy ?? 0) - (a.winShareProxy ?? 0))[0];
  if (topEngine) {
    insights.push(
      createInsight({
        id: 'mbb-player-engine',
        category: 'Lineup & Usage',
        severity: (topEngine.tsPct ?? 0) >= 56 ? 'strength' : 'neutral',
        title: `${topEngine.name} Leads Offensive Production`,
        metric: 'TS% / USG%',
        value: `${topEngine.tsPct ?? '—'}% / ${topEngine.usgPct ?? '—'}%`,
        summary: `${topEngine.name} leads South Dakota at ${topEngine.ppg} PPG, ${topEngine.rpg} RPG, and ${topEngine.apg} APG (${topEngine.tsPct ?? '—'}% TS%, ${topEngine.usgPct ?? '—'}% USG%, ${topEngine.gameScoreAvg} Avg GmSc).`,
        detail: `Categorized as "${topEngine.quadrant}" with ${topEngine.ptsPer40 ?? '—'} pts/40 min.`,
        action: 'Stagger secondary ball-handlers alongside the lead scorer to keep bench lineups steady.',
      })
    );
  }

  // 5. Home vs Away or Recent Form
  if (splits.home.games >= 2 && splits.away.games >= 2 && splits.home.netRtg !== null && splits.away.netRtg !== null) {
    const gap = round(splits.home.netRtg - splits.away.netRtg, 1);
    if (Math.abs(gap) >= 6) {
      insights.push(
        createInsight({
          id: 'mbb-home-away',
          category: 'Home vs. Road',
          severity: gap > 0 ? 'opportunity' : 'strength',
          title: gap > 0 ? 'Stronger Home Net Rating at SCSC' : 'Road Efficiency Holding Strong',
          metric: 'Home/Away NetRtg',
          value: `${gap >= 0 ? '+' : ''}${gap.toFixed(1)}`,
          summary: `USD posts a ${splits.home.netRtg >= 0 ? '+' : ''}${splits.home.netRtg} Net Rating at home (${splits.home.label}) vs ${splits.away.netRtg >= 0 ? '+' : ''}${splits.away.netRtg} on the road (${splits.away.label}).`,
          detail: `Home shooting eFG% is ${splits.home.efgPct ?? '—'}% vs ${splits.away.efgPct ?? '—'}% away.`,
          action: gap > 0 ? 'Lean on half-court sets and offensive rebounding on the road when outside shots cool.' : 'Keep the current road preparation routine intact for conference travel.',
        })
      );
    }
  } else if (momentum.netRtgTrend.n >= 5 && Math.abs(momentum.netRtgTrend.slope) >= 0.4) {
    const up = momentum.netRtgTrend.slope > 0;
    insights.push(
      createInsight({
        id: 'mbb-momentum',
        category: 'Form Trend',
        severity: up ? 'strength' : 'warning',
        title: up ? 'Net Rating Trending Upward' : 'Recent Net Rating Dip',
        metric: 'NetRtg Slope',
        value: `${up ? '+' : ''}${momentum.netRtgTrend.slope.toFixed(2)}/gm`,
        summary: `USD's game-by-game Net Rating trend is moving ${up ? 'upward' : 'downward'} by ${Math.abs(momentum.netRtgTrend.slope).toFixed(2)} pts/100 poss per game.`,
        action: up ? 'Keep rotation continuity and defensive coverages consistent.' : 'Review last-5 game defensive rebounding and turnover totals.',
      })
    );
  }

  return insights.slice(0, 6);
}

/**
 * Main Men's Basketball Analytics Entry Point.
 *
 * @param {object} dataset - Raw mbb.json dataset.
 * @param {object} [options]
 * @param {string|null} [options.season]
 * @param {string} [options.split='all'] - 'all' | 'conference' | 'home' | 'away'
 */
export function analyzeMensBasketball(dataset, { season = null, split = 'all' } = {}) {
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

  // Enrich each game
  const enrichedGames = completedRaw.map((game, idx) => {
    const scores = getGameScores(game);
    const result = getGameResult(game);
    const oppInfo = getOpponentInfo(game);
    const usd = extractBasketballBox(game, 'usd');
    const opp = extractBasketballBox(game, 'opp');
    const gameMinutes = inferBasketballGameMinutes(game, 2);

    const possessions = estimateGamePossessions(usd, opp);
    const pace = possessions !== null && gameMinutes > 0 ? round((possessions / gameMinutes) * 40, 1) : null;
    const ortg = possessions && scores.usd !== null ? round((scores.usd / possessions) * 100, 1) : null;
    const drtg = possessions && scores.opp !== null ? round((scores.opp / possessions) * 100, 1) : null;
    const netRtg = ortg !== null && drtg !== null ? round(ortg - drtg, 1) : null;

    const offFF = computeFourFactors(usd, opp);
    const defFF = computeFourFactors(opp, usd);
    const tsa = usd.fga !== null ? usd.fga + 0.44 * num(usd.fta, 0) : null;
    const tsPct = tsa && tsa > 0 && scores.usd !== null ? pctNull(scores.usd, 2 * tsa, 1) : null;
    const gameScore = computeHollingerGameScore({ ...usd, points: scores.usd ?? usd.points });

    const pointDiff = scores.usd !== null && scores.opp !== null ? scores.usd - scores.opp : null;
    const isOvertime = gameMinutes > 40;
    const isClutch = pointDiff !== null && (Math.abs(pointDiff) <= 5 || isOvertime);

    // Half-by-half extraction from lineScores
    const ls = game.lineScores;
    const h1Usd = Array.isArray(ls?.usd) && ls.usd.length >= 1 ? numOrNull(ls.usd[0]) : null;
    const h2Usd = Array.isArray(ls?.usd) && ls.usd.length >= 2 ? numOrNull(ls.usd[1]) : null;
    const h1Opp = Array.isArray(ls?.opp) && ls.opp.length >= 1 ? numOrNull(ls.opp[0]) : null;
    const h2Opp = Array.isArray(ls?.opp) && ls.opp.length >= 2 ? numOrNull(ls.opp[1]) : null;

    return {
      index: idx,
      id: game.id ?? `mbb-${idx}`,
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
      lineScores: ls || null,
      halves: {
        h1Usd,
        h1Opp,
        h1Diff: h1Usd !== null && h1Opp !== null ? h1Usd - h1Opp : null,
        h2Usd,
        h2Opp,
        h2Diff: h2Usd !== null && h2Opp !== null ? h2Usd - h2Opp : null,
      },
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
        oppTovPct: defFF.tovPct,
        orbPct: offFF.orbPct,
        ftr: offFF.ftr,
        tsPct,
        threePointRate: pctNull(usd.fg3a, usd.fga, 1),
        threePointPct: pctNull(usd.fg3m, usd.fg3a, 1),
        astToTov: usd.tov ? round(safeDiv(usd.ast, usd.tov), 2) : null,
        gameScore,
      },
      raw: game,
    };
  });

  // Rolling 5-game trends
  const rollOrtg = rollingAverage(enrichedGames, 5, (g) => g.metrics.ortg);
  const rollDrtg = rollingAverage(enrichedGames, 5, (g) => g.metrics.drtg);
  const rollNet = rollingAverage(enrichedGames, 5, (g) => g.metrics.netRtg);
  const rollEfg = rollingAverage(enrichedGames, 5, (g) => g.metrics.efgPct);
  const rollPace = rollingAverage(enrichedGames, 5, (g) => g.metrics.pace);
  const rollGmSc = rollingAverage(enrichedGames, 5, (g) => g.metrics.gameScore);

  const gameLog = enrichedGames.map((g, i) => ({
    ...g,
    rolling: {
      ortg5: rollOrtg[i] !== null ? round(rollOrtg[i], 1) : null,
      drtg5: rollDrtg[i] !== null ? round(rollDrtg[i], 1) : null,
      netRtg5: rollNet[i] !== null ? round(rollNet[i], 1) : null,
      efg5: rollEfg[i] !== null ? round(rollEfg[i], 1) : null,
      pace5: rollPace[i] !== null ? round(rollPace[i], 1) : null,
      gameScore5: rollGmSc[i] !== null ? round(rollGmSc[i], 1) : null,
    },
  }));

  // Season aggregates
  const record = computeRecord(completedRaw);
  const confRecord = computeRecord(completedRaw.filter(isConferenceGame));
  const agg = summarizeMbbGames(enrichedGames);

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
    pf: sum(enrichedGames, (g) => g.usd.pf),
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
    pf: sum(enrichedGames, (g) => g.opp.pf),
  };

  const offFF = computeFourFactors(totU, totO);
  const defFF = computeFourFactors(totO, totU);
  const fourFactors = {
    offense: { ...offFF, eFgPct: offFF.efgPct },
    defense: { ...defFF, eFgPct: defFF.efgPct },
    diff: {
      efgPct: offFF.efgPct !== null && defFF.efgPct !== null ? round(offFF.efgPct - defFF.efgPct, 1) : null,
      tovPct: offFF.tovPct !== null && defFF.tovPct !== null ? round(offFF.tovPct - defFF.tovPct, 1) : null,
      orbPct: offFF.orbPct !== null && defFF.orbPct !== null ? round(offFF.orbPct - defFF.orbPct, 1) : null,
      ftr: offFF.ftr !== null && defFF.ftr !== null ? round(offFF.ftr - defFF.ftr, 1) : null,
      ftFactor: offFF.ftFactor !== null && defFF.ftFactor !== null ? round(offFF.ftFactor - defFF.ftFactor, 1) : null,
    },
    weights: { efgPct: 0.4, tovPct: 0.25, orbPct: 0.2, ftr: 0.15 },
  };

  // KenPom-style Pythagorean expectation (exponent 11.5)
  const pythInputFor = agg.ortg !== null && agg.drtg !== null ? agg.ortg : record.pf;
  const pythInputAgainst = agg.ortg !== null && agg.drtg !== null ? agg.drtg : record.pa;
  const expectedWinPct = pythagoreanWinPct(pythInputFor, pythInputAgainst, PYTHAGOREAN_EXP);
  const expectedWins = round(expectedWinPct * record.games, 2);
  const luckDelta = round(record.wins - expectedWins, 2);

  // Shot Diet & Ball Movement
  const pts2 = totU.fg2m * 2;
  const pts3 = totU.fg3m * 3;
  const ptsFt = totU.ftm;
  const totalScoredBreakdown = pts2 + pts3 + ptsFt;
  const totPoss = sum(enrichedGames, (g) => g.metrics.possessions);

  const shotDiet = {
    fgPct: pctNull(totU.fgm, totU.fga, 1),
    twoPointPct: pctNull(totU.fg2m, totU.fg2a, 1),
    threePointPct: pctNull(totU.fg3m, totU.fg3a, 1),
    ftPct: pctNull(totU.ftm, totU.fta, 1),
    twoPointRate: pctNull(totU.fg2a, totU.fga, 1),
    threePointRate: pctNull(totU.fg3a, totU.fga, 1),
    ftRate: pctNull(totU.fta, totU.fga, 1),
    tsPct: agg.tsPct,
    efgPct: offFF.efgPct,
    pointsPerShot: totU.fga + 0.44 * totU.fta > 0 ? round(totU.points / (totU.fga + 0.44 * totU.fta), 2) : null,
    pointsPerFga: totU.fga > 0 ? round(totU.points / totU.fga, 2) : null,
    assistRatio: pctNull(totU.ast, totU.fgm, 1),
    astToTov: totU.tov > 0 ? round(totU.ast / totU.tov, 2) : null,
    stealRate: totPoss > 0 ? pctNull(totU.stl, totPoss, 1) : null,
    blockRate: totO.fg2a > 0 ? pctNull(totU.blk, totO.fg2a, 1) : null,
    pointsInPaintPerGame: round(mean(enrichedGames, (g) => g.usd.pointsInPaint), 1),
    oppPointsInPaintPerGame: round(mean(enrichedGames, (g) => g.opp.pointsInPaint), 1),
    fastBreakPerGame: round(mean(enrichedGames, (g) => g.usd.fastBreakPoints), 1),
    turnoverPointsPerGame: round(mean(enrichedGames, (g) => g.usd.turnoverPoints), 1),
    scoringMix: {
      twoPtPct: pctNull(pts2, totalScoredBreakdown, 1) ?? 0,
      threePtPct: pctNull(pts3, totalScoredBreakdown, 1) ?? 0,
      ftPct: pctNull(ptsFt, totalScoredBreakdown, 1) ?? 0,
    },
  };

  // Half splits
  const halves = {
    h1AvgUsd: round(mean(enrichedGames, (g) => g.halves.h1Usd), 1),
    h1AvgOpp: round(mean(enrichedGames, (g) => g.halves.h1Opp), 1),
    h1AvgDiff: round(mean(enrichedGames, (g) => g.halves.h1Diff), 1),
    h2AvgUsd: round(mean(enrichedGames, (g) => g.halves.h2Usd), 1),
    h2AvgOpp: round(mean(enrichedGames, (g) => g.halves.h2Opp), 1),
    h2AvgDiff: round(mean(enrichedGames, (g) => g.halves.h2Diff), 1),
  };

  // Situational Splits + Clutch
  const enrichedByRaw = new Map(enrichedGames.map((eg) => [eg.raw, eg]));
  const splits = computeSplits(completedRaw, (subset) => {
    const subEnriched = subset.map((g) => enrichedByRaw.get(g)).filter(Boolean);
    return summarizeMbbGames(subEnriched);
  });
  const clutchEnriched = enrichedGames.filter((g) => g.isClutch);
  splits.clutch = {
    ...computeRecord(clutchEnriched.map((g) => g.raw)),
    ...summarizeMbbGames(clutchEnriched),
  };

  // Momentum
  const momentum = {
    ortgTrend: linearRegression(enrichedGames.map((g) => g.metrics.ortg)),
    drtgTrend: linearRegression(enrichedGames.map((g) => g.metrics.drtg)),
    netRtgTrend: linearRegression(enrichedGames.map((g) => g.metrics.netRtg)),
    efgTrend: linearRegression(enrichedGames.map((g) => g.metrics.efgPct)),
  };

  // Players
  const totalGameTeamMin = sum(enrichedGames, (g) => g.gameMinutes * 5);
  const totalPlayerMin = Math.max(sum(slice.players, (p) => num(p?.min, 0)), totalGameTeamMin);
  const teamContext = {
    totalPlayerMin,
    fgm: totU.fgm || sum(slice.players, (p) => num(p?.fgm, 0)),
    fga: totU.fga || sum(slice.players, (p) => num(p?.fga, 0)),
    fta: totU.fta || sum(slice.players, (p) => num(p?.fta, 0)),
    tov: totU.tov || sum(slice.players, (p) => num(p?.tov, 0)),
    reb: totU.reb || sum(slice.players, (p) => num(p?.reb, 0)),
    oppReb: totO.reb || totU.reb || sum(slice.players, (p) => num(p?.reb, 0)),
  };

  const players = attachBasketballEvaluations(
    slice.players.map((p) => normalizeMbbPlayer(p, teamContext)),
    { sport: 'mbb' }
  ).sort((a, b) => b.ppg - a.ppg || b.mpg - a.mpg);

  const quadrantCounts = {
    'High-Efficiency Scorer': 0,
    'High-Volume Scorer': 0,
    'Efficient Finisher': 0,
    'Role Contributor': 0,
    'Limited Minutes': 0,
  };
  for (const p of players) {
    quadrantCounts[p.quadrant] = (quadrantCounts[p.quadrant] || 0) + 1;
  }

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
      avgGameScore: agg.avgGameScore,
      totalPossessions: round(totPoss, 0),
    },
    pythagorean: {
      exponent: PYTHAGOREAN_EXP,
      expectedWinPct: round(expectedWinPct, 3),
      expectedWins,
      actualWins: record.wins,
      luckDelta,
    },
    halves,
    quadrantCounts,
  };

  const insights = generateMbbInsights(summary, fourFactors, shotDiet, splits, momentum, players);

  return {
    sport: 'mbb',
    season: slice.season,
    label: slice.label,
    availableSeasons: slice.availableSeasons,
    split,
    meta: slice.meta,
    summary,
    fourFactors,
    shotDiet,
    splits,
    momentum,
    gameLog,
    upcomingGames,
    players,
    insights,
  };
}
