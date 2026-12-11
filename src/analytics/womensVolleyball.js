/**
 * USD Coyotes Women's Volleyball (Summit League) Analytics Engine.
 *
 * Volleyball-native advanced analytics:
 *  - Team & Player Hitting Efficiency (K - E) / TA, Kill%, Error%, Efficiency Differential
 *  - Sideout % & Break-Point (Point-Scoring) % rally model + Earned Point %
 *  - Serve-Pass-Attack Chain (Aces/Set, SE/Set, Ace:SE, Service Pressure Index, Digs/Set, Reception%)
 *  - Net Defense / Wall Index (Total Blocks = BS + 0.5*BA, Blocks/Set, Block-to-Dig balance)
 *  - Set-by-Set Dominance (Set 1–5 win rates & point diff, 3-0 sweep rate, 5-set clutch, Set 1 impact, deuce sets)
 *  - Offensive Distribution & Setter Unpredictability (Shannon Entropy & HHI over attack attempts)
 *  - Player Points Per Set (K + Aces + BS + 0.5*BA)/Sets & positional archetypes (OH/MB/OPP/S/L)
 *  - Automated Tactical Coaching Insights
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
  pickNum,
  pythagoreanWinPct,
  rateNull,
  rollingAverage,
  round,
  safeDiv,
  shannonEntropy,
  sortGamesChronologically,
  sum,
} from './common.js';

const WVB_PYTHAGOREAN_EXP = 5.0;

/**
 * Extract normalized volleyball box-score stats for one side (USD or Opponent).
 */
function extractWvbBox(game, side = 'usd') {
  const box = side === 'usd' ? game?.teamStats || {} : game?.oppStats || {};
  const kills = pickNum(box, ['kills', 'k']);
  const errors = pickNum(box, ['errors', 'e', 'attackErrors']);
  const ta = pickNum(box, ['ta', 'attempts', 'totalAttempts']);
  const hitPctRaw = pickNum(box, ['hitPct', 'hittingPct']);
  const hitPct = ta && ta > 0 && kills !== null && errors !== null ? round((kills - errors) / ta, 3) : hitPctRaw !== null ? round(hitPctRaw, 3) : null;

  const assists = pickNum(box, ['assists', 'ast', 'a']);
  const aces = pickNum(box, ['aces', 'sa', 'serviceAces']);
  const se = pickNum(box, ['se', 'serviceErrors']);
  const re = pickNum(box, ['re', 'receptionErrors']);
  const digs = pickNum(box, ['digs', 'd']);
  const bs = pickNum(box, ['bs', 'blockSolo', 'soloBlocks']);
  const ba = pickNum(box, ['ba', 'blockAssists']);
  const be = pickNum(box, ['be', 'blockErrors']);
  const bhe = pickNum(box, ['bhe', 'ballHandlingErrors']);
  const totalBlocks =
    pickNum(box, ['totalBlocks', 'tb', 'blocks']) ??
    (bs !== null || ba !== null ? round(num(bs, 0) + 0.5 * num(ba, 0), 1) : null);

  const setsWon = pickNum(box, ['setsWon']);
  const setsLost = pickNum(box, ['setsLost']);
  const setsPlayed = pickNum(box, ['setsPlayed', 'sp']);
  const totalPointsScored = pickNum(box, ['totalPointsScored', 'ptsFor']);
  const totalPointsAllowed = pickNum(box, ['totalPointsAllowed', 'ptsAgainst']);
  const points =
    pickNum(box, ['points', 'pts']) ??
    (kills !== null ? round(kills + num(aces, 0) + num(totalBlocks, 0), 1) : null);

  return {
    kills,
    errors,
    ta,
    hitPct,
    assists,
    aces,
    se,
    re,
    digs,
    bs,
    ba,
    be,
    bhe,
    totalBlocks,
    setsWon,
    setsLost,
    setsPlayed,
    totalPointsScored,
    totalPointsAllowed,
    points,
  };
}

/**
 * Extract set-by-set point scores from game.lineScores.
 */
function extractSetScores(game) {
  const ls = game?.lineScores;
  if (!ls || !Array.isArray(ls.usd) || !Array.isArray(ls.opp) || ls.usd.length === 0) {
    return [];
  }
  const len = Math.min(ls.usd.length, ls.opp.length);
  const sets = [];
  for (let i = 0; i < len; i++) {
    const u = numOrNull(ls.usd[i]);
    const o = numOrNull(ls.opp[i]);
    if (u === null || o === null) continue;
    const setNum = i + 1;
    const target = setNum === 5 ? 15 : 25;
    const isDeuce = u >= target - 1 && o >= target - 1 && (u > target || o > target || Math.abs(u - o) === 2);
    sets.push({
      setNumber: setNum,
      label: `S${setNum}`,
      usd: u,
      opp: o,
      diff: u - o,
      won: u > o,
      isDeuce,
    });
  }
  return sets;
}

/**
 * Rally-scoring Sideout % & Break-Point (Point-Scoring) % model.
 * Uses earned serve-side points (aces, blocks, opponent attack errors, transition kills)
 * constrained by the rally-scoring alternation identity (S_U <= P_O, S_U + B_U = P_U).
 */
export function computeSideoutBreakModel({ ptsFor, ptsAgainst, sets, kills, aces, totalBlocks, oppErrors }) {
  const pf = numOrNull(ptsFor);
  const pa = numOrNull(ptsAgainst);
  if (pf === null || pa === null || pf <= 0 || pa <= 0) {
    return {
      sideoutPct: null,
      breakPointPct: null,
      oppSideoutPct: null,
      oppBreakPointPct: null,
      earnedPointPct: null,
      estSideouts: null,
      estBreakPoints: null,
    };
  }

  const s = Math.max(1, num(sets, 3));
  const k = num(kills, 0);
  const sa = num(aces, 0);
  const blk = num(totalBlocks, 0);
  const oErr = num(oppErrors, 0);

  const earnedPts = k + sa + blk;
  const earnedPointPct = earnedPts > 0 ? round(clamp((earnedPts / pf) * 100, 0, 100), 1) : null;

  // Estimate USD break points scored on USD serve:
  // Direct serve-side generators (aces + ~60% of blocks + ~45% of opp attack errors + ~26% transition kills)
  // If box score is missing (k=0, sa=0, blk=0), use calibrated rally-scoring baseline (0.38 * pf adjusted by margin)
  let rawBreakPts;
  if (earnedPts > 0) {
    rawBreakPts = sa + 0.65 * blk + 0.45 * oErr + 0.26 * k;
  } else {
    const share = pf / (pf + pa);
    rawBreakPts = pf * clamp(0.38 + (share - 0.5) * 0.7, 0.22, 0.56);
  }

  // Rally-scoring alternation bounds:
  // USD sideouts S_U = pf - B_U must satisfy 0 <= S_U <= pa (cannot sideout more times than receiving serve!)
  // Therefore B_U >= max(0, pf - pa)
  const minBreak = Math.max(sa, pf - pa + 0.08 * pa);
  const maxBreak = Math.min(pf * 0.68, pf - 0.15 * pa);
  const estBreakPoints = clamp(rawBreakPts, Math.min(minBreak, pf), Math.max(minBreak, maxBreak));
  const estSideouts = clamp(pf - estBreakPoints, 0, pa);

  const estServeRallies = pf + 0.5 * s;
  const estReceiveRallies = pa + 0.5 * s;

  const breakPointPct = round(clamp((estBreakPoints / estServeRallies) * 100, 0, 100), 1);
  const sideoutPct = round(clamp((estSideouts / estReceiveRallies) * 100, 0, 100), 1);
  const oppSideoutPct = round(clamp(100 - breakPointPct, 0, 100), 1);
  const oppBreakPointPct = round(clamp(100 - sideoutPct, 0, 100), 1);

  return {
    sideoutPct,
    breakPointPct,
    oppSideoutPct,
    oppBreakPointPct,
    earnedPointPct,
    estSideouts: round(estSideouts, 1),
    estBreakPoints: round(estBreakPoints, 1),
  };
}

/**
 * Compute Service Pressure Index (0..100, D1 WVB avg ~50).
 */
function computeServicePressureIndex({ acesPerSet, aceToError, oppHitPct }) {
  const parts = [];
  const weights = [];
  if (acesPerSet !== null) {
    // D1 avg ~1.40 aces/set, elite ~2.0+
    parts.push(clamp(50 + (acesPerSet - 1.4) * 36, 5, 98));
    weights.push(0.45);
  }
  if (aceToError !== null) {
    // D1 avg ~0.72 ace:SE, elite ~1.1+
    parts.push(clamp(50 + (aceToError - 0.72) * 55, 5, 98));
    weights.push(0.35);
  }
  if (oppHitPct !== null) {
    // Lower opp hitting pct reflects out-of-system serving (D1 avg ~.205)
    parts.push(clamp(50 + (0.205 - oppHitPct) * 260, 5, 98));
    weights.push(0.20);
  }
  if (parts.length === 0) return null;
  const wSum = sum(weights);
  let score = 0;
  for (let i = 0; i < parts.length; i++) score += parts[i] * (weights[i] / wSum);
  return round(score, 1);
}

/**
 * Compute Net Defense / Wall Index (0..100, D1 WVB avg ~50).
 */
function computeWallIndex({ blocksPerSet, oppHitPct }) {
  const parts = [];
  const weights = [];
  if (blocksPerSet !== null) {
    // D1 avg ~2.15 blocks/set, elite ~2.75+
    parts.push(clamp(50 + (blocksPerSet - 2.15) * 42, 5, 98));
    weights.push(0.6);
  }
  if (oppHitPct !== null) {
    parts.push(clamp(50 + (0.205 - oppHitPct) * 280, 5, 98));
    weights.push(0.4);
  }
  if (parts.length === 0) return null;
  const wSum = sum(weights);
  let score = 0;
  for (let i = 0; i < parts.length; i++) score += parts[i] * (weights[i] / wSum);
  return round(score, 1);
}

/**
 * Summarize a subset of enriched WVB matches.
 */
function summarizeWvbMatches(enrichedMatches) {
  const n = enrichedMatches.length;
  if (n === 0) {
    return {
      setsPlayed: 0,
      setsWon: 0,
      setsLost: 0,
      setWinPct: null,
      hitPct: null,
      oppHitPct: null,
      hitPctDiff: null,
      killPct: null,
      errorPct: null,
      killsPerSet: null,
      acesPerSet: null,
      blocksPerSet: null,
      digsPerSet: null,
      sideoutPct: null,
      breakPointPct: null,
    };
  }

  const setsPlayed = sum(enrichedMatches, (m) => m.setsPlayed);
  const setsWon = sum(enrichedMatches, (m) => m.usdScore);
  const setsLost = sum(enrichedMatches, (m) => m.oppScore);
  const kills = sum(enrichedMatches, (m) => m.usd.kills);
  const errors = sum(enrichedMatches, (m) => m.usd.errors);
  const ta = sum(enrichedMatches, (m) => m.usd.ta);
  const oppKills = sum(enrichedMatches, (m) => m.opp.kills);
  const oppErrors = sum(enrichedMatches, (m) => m.opp.errors);
  const oppTa = sum(enrichedMatches, (m) => m.opp.ta);
  const aces = sum(enrichedMatches, (m) => m.usd.aces);
  const blocks = sum(enrichedMatches, (m) => m.usd.totalBlocks);
  const digs = sum(enrichedMatches, (m) => m.usd.digs);

  const ptsFor = sum(enrichedMatches, (m) => m.totalPointsFor);
  const ptsAgainst = sum(enrichedMatches, (m) => m.totalPointsAgainst);

  const hitPct = ta > 0 ? round((kills - errors) / ta, 3) : round(mean(enrichedMatches, (m) => m.usd.hitPct), 3);
  const oppHitPct = oppTa > 0 ? round((oppKills - oppErrors) / oppTa, 3) : round(mean(enrichedMatches, (m) => m.opp.hitPct), 3);
  const hitPctDiff = hitPct !== null && oppHitPct !== null ? round(hitPct - oppHitPct, 3) : null;

  const rally = computeSideoutBreakModel({
    ptsFor,
    ptsAgainst,
    sets: setsPlayed,
    kills,
    aces,
    totalBlocks: blocks,
    oppErrors,
  });

  return {
    setsPlayed,
    setsWon,
    setsLost,
    setWinPct: setsPlayed > 0 ? pctNull(setsWon, setsPlayed, 1) : null,
    hitPct,
    oppHitPct,
    hitPctDiff,
    killPct: ta > 0 ? pctNull(kills, ta, 1) : null,
    errorPct: ta > 0 ? pctNull(errors, ta, 1) : null,
    killsPerSet: setsPlayed > 0 && kills > 0 ? round(kills / setsPlayed, 2) : null,
    acesPerSet: setsPlayed > 0 ? round(aces / setsPlayed, 2) : null,
    blocksPerSet: setsPlayed > 0 ? round(blocks / setsPlayed, 2) : null,
    digsPerSet: setsPlayed > 0 ? round(digs / setsPlayed, 2) : null,
    sideoutPct: rally.sideoutPct,
    breakPointPct: rally.breakPointPct,
  };
}

/**
 * Build Set-by-Set Dominance matrix (Sets 1..5), match-length breakdown, sweep & 5-set clutch rates.
 */
function buildSetDominance(enrichedMatches) {
  const bySet = [];
  let deuceWins = 0;
  let deuceLosses = 0;

  for (let sNum = 1; sNum <= 5; sNum++) {
    const entries = [];
    for (const m of enrichedMatches) {
      const found = m.sets.find((st) => st.setNumber === sNum);
      if (found) {
        entries.push(found);
        if (found.isDeuce) {
          if (found.won) deuceWins++;
          else deuceLosses++;
        }
      }
    }
    const played = entries.length;
    const wins = entries.filter((e) => e.won).length;
    const losses = played - wins;
    bySet.push({
      setNumber: sNum,
      label: `Set ${sNum}`,
      played,
      wins,
      losses,
      winPct: played > 0 ? pctNull(wins, played, 1) : null,
      avgUsd: played > 0 ? round(mean(entries, (e) => e.usd), 1) : null,
      avgOpp: played > 0 ? round(mean(entries, (e) => e.opp), 1) : null,
      avgDiff: played > 0 ? round(mean(entries, (e) => e.diff), 1) : null,
    });
  }

  // Match-length distribution (3-0, 3-1, 3-2, 2-3, 1-3, 0-3)
  const scorelines = { '3-0': 0, '3-1': 0, '3-2': 0, '2-3': 0, '1-3': 0, '0-3': 0 };
  for (const m of enrichedMatches) {
    const key = `${m.usdScore}-${m.oppScore}`;
    if (Object.prototype.hasOwnProperty.call(scorelines, key)) {
      scorelines[key]++;
    }
  }

  const totalMatches = enrichedMatches.length;
  const totalWins = enrichedMatches.filter((m) => m.result === 'W').length;
  const sweepsWon = scorelines['3-0'];
  const sweepsLost = scorelines['0-3'];
  const fiveSetWins = scorelines['3-2'];
  const fiveSetLosses = scorelines['2-3'];
  const fiveSetTotal = fiveSetWins + fiveSetLosses;

  // Set 1 impact
  const withSet1 = enrichedMatches.filter((m) => m.sets.length >= 1);
  const wonSet1 = withSet1.filter((m) => m.sets[0].won);
  const lostSet1 = withSet1.filter((m) => !m.sets[0].won);
  const wonMatchAfterSet1Win = wonSet1.filter((m) => m.result === 'W').length;
  const wonMatchAfterSet1Loss = lostSet1.filter((m) => m.result === 'W').length;

  return {
    bySet,
    scorelines,
    sweepsWon,
    sweepsLost,
    sweepRateOfMatches: totalMatches > 0 ? pctNull(sweepsWon, totalMatches, 1) : null,
    sweepRateOfWins: totalWins > 0 ? pctNull(sweepsWon, totalWins, 1) : null,
    fiveSet: {
      wins: fiveSetWins,
      losses: fiveSetLosses,
      played: fiveSetTotal,
      winPct: fiveSetTotal > 0 ? pctNull(fiveSetWins, fiveSetTotal, 1) : null,
      label: `${fiveSetWins}-${fiveSetLosses}`,
    },
    deuceSets: {
      wins: deuceWins,
      losses: deuceLosses,
      played: deuceWins + deuceLosses,
      winPct: deuceWins + deuceLosses > 0 ? pctNull(deuceWins, deuceWins + deuceLosses, 1) : null,
      label: `${deuceWins}-${deuceLosses}`,
    },
    set1Impact: {
      whenWinningSet1: {
        wins: wonMatchAfterSet1Win,
        losses: wonSet1.length - wonMatchAfterSet1Win,
        winPct: wonSet1.length > 0 ? pctNull(wonMatchAfterSet1Win, wonSet1.length, 1) : null,
        label: `${wonMatchAfterSet1Win}-${wonSet1.length - wonMatchAfterSet1Win}`,
      },
      whenLosingSet1: {
        wins: wonMatchAfterSet1Loss,
        losses: lostSet1.length - wonMatchAfterSet1Loss,
        winPct: lostSet1.length > 0 ? pctNull(wonMatchAfterSet1Loss, lostSet1.length, 1) : null,
        label: `${wonMatchAfterSet1Loss}-${lostSet1.length - wonMatchAfterSet1Loss}`,
      },
    },
  };
}

/**
 * Infer or normalize volleyball positional archetype (OH / MB / OPP / S / L-DS).
 */
function resolveVolleyballArchetype(rawPos, stats) {
  const pos = String(rawPos || '').toUpperCase().trim();
  if (pos === 'S' || pos.includes('SETTER')) return 'S';
  if (pos === 'L' || pos === 'DS' || pos === 'L/DS' || pos === 'DS/L' || pos.includes('LIBERO')) return 'L/DS';
  if (pos === 'MB' || pos === 'MH' || pos.includes('MIDDLE')) return 'MB';
  if (pos === 'OPP' || pos === 'RS' || pos.includes('OPPOSITE') || pos.includes('RIGHT')) return 'OPP';
  if (pos === 'OH' || pos.includes('OUTSIDE')) return 'OH';

  // Infer from statistical signature when position string is ambiguous
  if (stats.assistsPerSet >= 4.0) return 'S';
  if (stats.digsPerSet >= 2.8 && stats.killsPerSet < 1.0) return 'L/DS';
  if (stats.blocksPerSet >= 0.75 && stats.ta > 0) return 'MB';
  if (stats.killsPerSet >= 1.5 && stats.blocksPerSet >= 0.55) return 'OPP';
  if (stats.killsPerSet >= 1.0) return 'OH';
  return pos || 'UTIL';
}

/**
 * Normalize and enrich a WVB player with Points/Set, Hitting Efficiency, and positional archetype.
 */
function normalizeWvbPlayer(raw, teamContext) {
  const mp = Math.max(0, num(raw?.mp ?? raw?.gp, 0));
  const ms = Math.max(0, num(raw?.ms ?? raw?.gs, 0));
  const sp = Math.max(0, num(raw?.sp ?? raw?.setsPlayed, 0));
  const kills = Math.max(0, num(raw?.kills, 0));
  const errors = Math.max(0, num(raw?.errors, 0));
  const ta = Math.max(0, num(raw?.ta, 0));
  const assists = Math.max(0, num(raw?.assists, 0));
  const aces = Math.max(0, num(raw?.aces, 0));
  const se = Math.max(0, num(raw?.se, 0));
  const re = Math.max(0, num(raw?.re, 0));
  const recAtt = pickNum(raw, ['recAtt']);
  const recPctRaw = pickNum(raw, ['recPct']);
  const digs = Math.max(0, num(raw?.digs, 0));
  const bs = Math.max(0, num(raw?.bs, 0));
  const ba = Math.max(0, num(raw?.ba, 0));
  const be = Math.max(0, num(raw?.be, 0));
  const bhe = Math.max(0, num(raw?.bhe, 0));
  const totalBlocks = pickNum(raw, ['totalBlocks']) ?? round(bs + 0.5 * ba, 1);

  const hitPct = ta > 0 ? round((kills - errors) / ta, 3) : null;
  const killPct = ta > 0 ? pctNull(kills, ta, 1) : null;
  const errorPct = ta > 0 ? pctNull(errors, ta, 1) : null;

  const points = round(kills + aces + bs + 0.5 * ba, 1);
  const denomS = sp > 0 ? sp : 1;

  const killsPerSet = sp > 0 ? round(kills / denomS, 2) : 0;
  const assistsPerSet = sp > 0 ? round(assists / denomS, 2) : 0;
  const acesPerSet = sp > 0 ? round(aces / denomS, 2) : 0;
  const digsPerSet = sp > 0 ? round(digs / denomS, 2) : 0;
  const blocksPerSet = sp > 0 ? round(totalBlocks / denomS, 2) : 0;
  const pointsPerSet = sp > 0 ? round(points / denomS, 2) : 0;
  const aceToError = se > 0 ? round(aces / se, 2) : aces > 0 ? round(aces, 2) : null;

  const recPct =
    recPctRaw !== null
      ? round(recPctRaw <= 1 ? recPctRaw * 100 : recPctRaw, 1)
      : recAtt && recAtt > 0
        ? pctNull(Math.max(0, recAtt - re), recAtt, 1)
        : null;

  const attackSharePct = teamContext.ta > 0 ? pctNull(ta, teamContext.ta, 1) : null;
  const killSharePct = teamContext.kills > 0 ? pctNull(kills, teamContext.kills, 1) : null;

  const positionalArchetype = resolveVolleyballArchetype(raw?.position, {
    assistsPerSet,
    digsPerSet,
    killsPerSet,
    blocksPerSet,
    ta,
  });

  return {
    id: raw?.id ?? raw?.name,
    name: raw?.name || 'Unknown',
    jersey: raw?.jersey ?? raw?.number ?? null,
    position: raw?.position || positionalArchetype,
    positionalArchetype,
    year: raw?.year || null,
    height: raw?.height || null,
    hometown: raw?.hometown || null,
    headshot: raw?.headshot ?? null,
    mp,
    ms,
    sp,
    kills,
    errors,
    ta,
    hitPct,
    killPct,
    errorPct,
    killsPerSet,
    attackSharePct,
    killSharePct,
    assists,
    assistsPerSet,
    aces,
    se,
    acesPerSet,
    aceToError,
    re,
    recAtt,
    recPct,
    digs,
    digsPerSet,
    bs,
    ba,
    be,
    bhe,
    totalBlocks: round(totalBlocks, 1),
    blocksPerSet,
    points,
    pointsPerSet,
  };
}

function vbBlend(items) {
  let wSum = 0;
  let total = 0;
  for (const [val, w] of items) {
    if (val !== null && val !== undefined && Number.isFinite(val) && w > 0) {
      total += val * w;
      wSum += w;
    }
  }
  return wSum > 0 ? clamp(total / wSum, 5, 99) : 48;
}

function vbShrink(score, rel) {
  return round(clamp(46 + (score - 46) * rel, 5, 99), 1);
}

function fmtHitShort(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (v >= 0 && v < 1) return `.${String(Math.round(v * 1000)).padStart(3, '0')}`;
  if (v < 0 && v > -1) return `-.${String(Math.round(Math.abs(v) * 1000)).padStart(3, '0')}`;
  return v.toFixed(3);
}

/**
 * Attach multi-dimensional 6-pillar role-aware evaluations to every Women's Volleyball player.
 * Weights Terminal Attack, Error Control, Serve Pressure, First Contact / Floor D, Net Wall,
 * and Orchestration specifically for OH, MB, OPP, S, and L/DS roles.
 */
export function attachVolleyballEvaluations(players) {
  if (!Array.isArray(players) || players.length === 0) return players;

  const ROLE_WEIGHTS = {
    OH: { attack: 0.28, errorControl: 0.14, serve: 0.14, floorDefense: 0.22, netWall: 0.10, orchestration: 0.12 },
    OPP: { attack: 0.32, errorControl: 0.15, serve: 0.12, floorDefense: 0.13, netWall: 0.18, orchestration: 0.10 },
    MB: { attack: 0.32, errorControl: 0.16, serve: 0.08, floorDefense: 0.06, netWall: 0.30, orchestration: 0.08 },
    S: { attack: 0.08, errorControl: 0.18, serve: 0.15, floorDefense: 0.18, netWall: 0.10, orchestration: 0.31 },
    'L/DS': { attack: 0.02, errorControl: 0.22, serve: 0.20, floorDefense: 0.44, netWall: 0.02, orchestration: 0.10 },
  };

  const evaluated = players.map((p) => {
    const rawArch = p.positionalArchetype || 'OH';
    const roleGroup = ['OH', 'MB', 'OPP', 'S', 'L/DS'].includes(rawArch) ? rawArch : 'OH';
    const sp = num(p.sp, 0);
    const limitedSample = sp < 10;
    const rel = clamp(sp / 28, 0.30, 1.0);
    const denomS = Math.max(1, sp);

    const hitPct = numOrNull(p.hitPct);
    const kps = num(p.killsPerSet, 0);
    const killPct = numOrNull(p.killPct);
    const errPct = numOrNull(p.errorPct);
    const acesPs = num(p.acesPerSet, 0);
    const aceToErr = numOrNull(p.aceToError);
    const sePs = round(num(p.se, 0) / denomS, 2);
    const rePs = round(num(p.re, 0) / denomS, 2);
    const bhePs = round(num(p.bhe, 0) / denomS, 2);
    const digsPs = num(p.digsPerSet, 0);
    const recPct = numOrNull(p.recPct);
    const bps = num(p.blocksPerSet, 0);
    const bsPs = round(num(p.bs, 0) / denomS, 2);
    const aps = num(p.assistsPerSet, 0);
    const pps = num(p.pointsPerSet, 0);

    // 1. Terminal Attack (calibrated to D1 positional benchmarks)
    const hitBase = roleGroup === 'MB' ? 0.245 : roleGroup === 'OPP' ? 0.200 : roleGroup === 'S' ? 0.160 : 0.185;
    const kpsBase = roleGroup === 'MB' ? 1.65 : roleGroup === 'S' ? 0.50 : 2.30;
    const attackScore = vbShrink(
      vbBlend([
        [hitPct !== null && num(p.ta, 0) >= 12 ? clamp(55 + (hitPct - hitBase) * 235, 10, 98) : null, 0.46],
        [clamp(52 + (kps - kpsBase) * 17.5, 12, 98), 0.36],
        [killPct !== null && num(p.ta, 0) >= 12 ? clamp(52 + (killPct - 33) * 2.1, 10, 98) : null, 0.18],
      ]),
      rel
    );

    // 2. Error Control (low attack error%, low reception errors, low BHE)
    const errorControlScore = vbShrink(
      vbBlend([
        [errPct !== null && num(p.ta, 0) >= 15 ? clamp(62 + (14.5 - errPct) * 3.8, 12, 96) : null, roleGroup === 'L/DS' || roleGroup === 'S' ? 0.25 : 0.55],
        [clamp(68 - rePs * 62, 16, 95), roleGroup === 'L/DS' ? 0.55 : 0.25],
        [clamp(74 - bhePs * 140, 20, 94), roleGroup === 'S' ? 0.45 : 0.20],
      ]),
      rel
    );

    // 3. Serve Pressure
    const serveScore = vbShrink(
      vbBlend([
        [clamp(48 + (acesPs - 0.18) * 120, 16, 98), 0.50],
        [aceToErr !== null ? clamp(52 + (aceToErr - 0.70) * 38, 14, 96) : null, 0.30],
        [clamp(60 + (acesPs - sePs) * 55, 16, 95), 0.20],
      ]),
      rel
    );

    // 4. First Contact / Floor Defense
    const digBase = roleGroup === 'L/DS' ? 3.10 : roleGroup === 'S' ? 2.00 : roleGroup === 'OH' ? 1.85 : roleGroup === 'OPP' ? 1.15 : 0.50;
    const floorDefenseScore = vbShrink(
      vbBlend([
        [clamp(54 + (digsPs - digBase) * 19.5, 14, 98), 0.52],
        [recPct !== null ? clamp(54 + (recPct - 92.5) * 7.5, 14, 98) : null, 0.32],
        [clamp(64 - rePs * 48, 18, 95), 0.16],
      ]),
      rel
    );

    // 5. Net Wall
    const blkBase = roleGroup === 'MB' ? 0.78 : roleGroup === 'OPP' ? 0.50 : 0.35;
    const netWallScore = vbShrink(
      vbBlend([
        [clamp(54 + (bps - blkBase) * 62, 14, 98), 0.74],
        [clamp(48 + bsPs * 135, 22, 97), 0.26],
      ]),
      rel
    );

    // 6. Orchestration & All-Around Scoring
    const orchestrationScore = vbShrink(
      roleGroup === 'S'
        ? vbBlend([
            [clamp(56 + (aps - 7.5) * 11.5, 14, 99), 0.72],
            [clamp(50 + pps * 18, 18, 95), 0.28],
          ])
        : roleGroup === 'L/DS'
          ? vbBlend([
              [clamp(52 + (aps - 0.50) * 42, 18, 96), 0.55],
              [clamp(54 + (digsPs - 3.0) * 18, 18, 96), 0.45],
            ])
          : vbBlend([
              [clamp(50 + (pps - 2.45) * 16.5, 14, 98), 0.75],
              [clamp(44 + aps * 32, 22, 92), 0.25],
            ]),
      rel
    );

    const pillars = [
      {
        key: 'attack',
        label: 'Terminal Attack',
        score: attackScore,
        teamAvg: 50,
        rawDisplay: num(p.ta, 0) > 0 ? `${fmtHitShort(hitPct)} · ${kps} K/S` : 'Non-Attacker',
        detail: `${p.kills} kills (${kps} K/S), ${fmtHitShort(hitPct)} hitting %${killPct !== null ? `, ${killPct}% kill rate` : ''}`,
      },
      {
        key: 'errorControl',
        label: 'Error Control',
        score: errorControlScore,
        teamAvg: 50,
        rawDisplay: errPct !== null && num(p.ta, 0) >= 15 ? `${errPct}% Err` : `${rePs} RE/S`,
        detail: `${errPct !== null ? `${errPct}% attack err, ` : ''}${p.re} rec err (${rePs}/S), ${p.bhe} BHE`,
      },
      {
        key: 'serve',
        label: 'Serve Pressure',
        score: serveScore,
        teamAvg: 50,
        rawDisplay: `${acesPs} Ace/S${aceToErr !== null ? ` · ${aceToErr} A:E` : ''}`,
        detail: `${p.aces} aces (${acesPs}/S) vs ${p.se} service errors (${aceToErr ?? '—'} Ace:SE)`,
      },
      {
        key: 'floorDefense',
        label: 'Floor Defense',
        score: floorDefenseScore,
        teamAvg: 50,
        rawDisplay: recPct !== null ? `${digsPs} D/S · ${recPct}%` : `${digsPs} Digs/S`,
        detail: `${p.digs} digs (${digsPs}/S)${recPct !== null ? `, ${recPct}% serve receive (${p.recAtt ?? '—'} att)` : ''}`,
      },
      {
        key: 'netWall',
        label: 'Net Blocking',
        score: netWallScore,
        teamAvg: 50,
        rawDisplay: `${bps} Blk/S`,
        detail: `${p.totalBlocks} total blocks (${p.bs} BS, ${p.ba} BA · ${bps}/S)`,
      },
      {
        key: 'orchestration',
        label: roleGroup === 'S' ? 'Setting Tempo' : roleGroup === 'L/DS' ? 'Out-of-Sys Play' : 'All-Around',
        score: orchestrationScore,
        teamAvg: 50,
        rawDisplay: roleGroup === 'S' ? `${aps} Ast/S` : roleGroup === 'L/DS' ? `${aps} A/S · ${digsPs} D/S` : `${pps} Pts/S`,
        detail:
          roleGroup === 'S'
            ? `${p.assists} assists (${aps}/S) directing offense, ${pps} pts/S`
            : roleGroup === 'L/DS'
              ? `${p.assists} out-of-system assists (${aps}/S) and ${digsPs} digs/set across ${sp} sets`
              : `${pps} pts/set (${p.points} pts), ${aps} ast/S across ${sp} sets`,
      },
    ];

    const weights = ROLE_WEIGHTS[roleGroup] || ROLE_WEIGHTS.OH;
    let overallRaw = 0;
    for (const pil of pillars) {
      overallRaw += pil.score * (weights[pil.key] || 0);
    }
    const scaledOverall = 54 + (overallRaw - 54) * 1.25;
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
      .filter((x) => !strengthKeys.has(x.key) && x.score >= 54 && (weights[x.key] || 0) >= 0.06)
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
      attack: round(0.68 * attackScore + 0.32 * errorControlScore, 1),
      defense: round(0.55 * floorDefenseScore + 0.45 * netWallScore, 1),
      servePass: round(0.45 * serveScore + 0.55 * floorDefenseScore, 1),
      netWall: netWallScore,
      setting: orchestrationScore,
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

  // Pass 2: Qualified team averages per pillar
  const qualified = evaluated.filter((p) => num(p.sp, 0) >= 10);
  const pool = qualified.length >= 3 ? qualified : evaluated;
  const pillarKeys = ['attack', 'errorControl', 'serve', 'floorDefense', 'netWall', 'orchestration'];
  const avgMap = {};
  for (const key of pillarKeys) {
    const vals = pool
      .map((p) => p.evaluation.pillars.find((pl) => pl.key === key)?.score)
      .filter((v) => v !== undefined && v !== null);
    avgMap[key] = vals.length > 0 ? round(mean(vals), 1) : 50;
  }
  for (const p of evaluated) {
    for (const pil of p.evaluation.pillars) {
      pil.teamAvg = avgMap[pil.key] ?? 50;
    }
  }

  return evaluated;
}

/**
 * Generate 3–6 sharp Women's Volleyball coaching insights.
 */
function generateWvbInsights(summary, attack, rallyModel, servePass, netDefense, setDominance, distribution) {
  const insights = [];

  if (summary.record.games === 0) {
    return [
      createInsight({
        id: 'wvb-no-games',
        category: 'Overview',
        severity: 'neutral',
        title: 'Season Not Yet Underway',
        summary: 'No completed matches are available for this season filter yet.',
      }),
    ];
  }

  // 1. Hitting Efficiency Differential
  if (attack.hitPct !== null) {
    const diff = attack.hitPctDiff;
    const fmt = (v) => (v === null ? '—' : v >= 0 ? `.${String(Math.round(v * 1000)).padStart(3, '0')}` : v.toFixed(3));
    const severity = (diff !== null && diff >= 0.045) || attack.hitPct >= 0.24 ? 'strength' : diff !== null && diff <= -0.025 ? 'warning' : 'neutral';
    insights.push(
      createInsight({
        id: 'wvb-hitting-eff',
        category: 'Attack Efficiency',
        severity,
        title: attack.hitPct >= 0.24 ? 'Strong Hitting Efficiency' : attack.hitPct < 0.18 ? 'Attack Error Reduction Needed' : 'Solid Summit League Hitting Efficiency',
        metric: 'Hit% / Diff',
        value: `${fmt(attack.hitPct)}${diff !== null ? ` (${diff >= 0 ? '+' : ''}${diff.toFixed(3)})` : ''}`,
        summary: `South Dakota hits ${fmt(attack.hitPct)} (${attack.killPct ?? '—'}% kill rate, ${attack.errorPct ?? '—'}% error rate) while holding opponents to ${fmt(attack.oppHitPct)}.`,
        detail: `Produces ${attack.killsPerSet ?? '—'} kills/set with an assist-to-kill ratio of ${servePass.assistToKillRatio ?? '—'}%.`,
        action:
          (attack.errorPct ?? 0) >= 16
            ? 'Use smart off-speed and high-hands shots on out-of-system swings to trim attack errors below 14%.'
            : 'Keep feeding high-percentage middle attacks when passing is in system.',
      })
    );
  }

  // 2. Sideout & Break-Point Efficiency
  if (rallyModel.sideoutPct !== null && rallyModel.breakPointPct !== null) {
    const so = rallyModel.sideoutPct;
    const bp = rallyModel.breakPointPct;
    insights.push(
      createInsight({
        id: 'wvb-sideout-bp',
        category: 'Sideout & Break Points',
        severity: so >= 62 || bp >= 42 ? 'strength' : so < 55 ? 'warning' : 'neutral',
        title: so >= 62 ? 'Strong Sideout Efficiency' : bp >= 42 ? 'Strong Break-Point Scoring' : 'Balanced Sideout & Break-Point Profile',
        metric: 'Sideout% / BP%',
        value: `${so}% / ${bp}%`,
        summary: `USD posts an estimated ${so}% Sideout rate and ${bp}% Break-Point scoring rate across ${summary.setsPlayed} sets (${rallyModel.earnedPointPct ?? '—'}% earned-point share).`,
        detail: `Point differential sits at ${summary.pointsDiff >= 0 ? '+' : ''}${summary.pointsDiff} total rally points (${summary.avgPointDiffPerSet >= 0 ? '+' : ''}${summary.avgPointDiffPerSet}/set).`,
        action:
          so < 58
            ? 'Sharpen first-ball sideout passing in rotations where opponents build serving runs.'
            : 'Keep serving aggressively to push Break-Point % above 42%.',
      })
    );
  }

  // 3. Net & Floor Defense
  if (netDefense.blocksPerSet !== null && servePass.digsPerSet !== null) {
    insights.push(
      createInsight({
        id: 'wvb-net-defense',
        category: 'Net & Floor Defense',
        severity: (netDefense.wallIndex ?? 50) >= 58 ? 'strength' : (netDefense.wallIndex ?? 50) < 42 ? 'opportunity' : 'neutral',
        title: `${netDefense.defensiveIdentity}`,
        metric: 'Blocks / Digs per Set',
        value: `${netDefense.blocksPerSet} / ${servePass.digsPerSet}`,
        summary: `South Dakota averages ${netDefense.blocksPerSet} blocks/set (${netDefense.totalBlocks} total: ${netDefense.soloBlocks} BS, ${netDefense.blockAssists} BA) paired with ${servePass.digsPerSet} digs/set (Net Defense Index: ${netDefense.wallIndex ?? '—'}/100).`,
        detail: `Service Pressure Index is ${servePass.servicePressureIndex ?? '—'}/100 (${servePass.acesPerSet ?? '—'} aces/set, ${servePass.aceToErrorRatio ?? '—'} Ace:SE ratio).`,
        action:
          netDefense.blocksPerSet < 2.0
            ? 'Close seams between pin and middle blockers to funnel opponent swings toward back-row defenders.'
            : 'Turn block touches into clean transition counter-attacks.',
      })
    );
  }

  // 4. Offensive Distribution & Balance
  if (distribution.effectiveAttackers > 0) {
    const normEnt = distribution.normalizedEntropy;
    insights.push(
      createInsight({
        id: 'wvb-distribution',
        category: 'Offensive Balance',
        severity: normEnt >= 0.78 ? 'strength' : normEnt < 0.62 ? 'opportunity' : 'neutral',
        title: `${distribution.distributionProfile} Attack Spread`,
        metric: 'Attack Balance',
        value: `${normEnt.toFixed(2)} (${distribution.effectiveAttackers} eff.)`,
        summary: `Setter distribution shows ${distribution.effectiveAttackers} effective attackers (normalized balance ${normEnt}). Top hitter takes ${distribution.topAttackerShare}% of swings; top 3 take ${distribution.top3AttackerShare}%.`,
        action:
          distribution.topAttackerShare >= 32
            ? 'Involve the middle and right-side hitters earlier in Set 1 to keep opposing blockers from keying on one pin.'
            : 'Maintain balanced distribution across all three front-row options.',
      })
    );
  }

  // 5. Set-by-Set Performance, Sweeps & 5-Set Matches
  if (setDominance.bySet[0].played >= 3) {
    const s1 = setDominance.bySet[0];
    const whenS1W = setDominance.set1Impact.whenWinningSet1;
    insights.push(
      createInsight({
        id: 'wvb-set-dominance',
        category: 'Set Results',
        severity: (s1.winPct ?? 50) >= 62 ? 'strength' : (s1.winPct ?? 50) < 42 ? 'warning' : 'neutral',
        title:
          (setDominance.sweepRateOfWins ?? 0) >= 50
            ? 'High 3–0 Sweep Rate'
            : `Opening-Set Wins Convert at ${whenS1W.winPct ?? '—'}%`,
        metric: 'Set 1 / 5-Set',
        value: `${s1.winPct ?? '—'}% / ${setDominance.fiveSet.label}`,
        summary: `USD wins ${s1.winPct ?? '—'}% of opening sets (${s1.wins}-${s1.losses}, ${s1.avgDiff >= 0 ? '+' : ''}${s1.avgDiff} avg pts) and goes ${whenS1W.label} in matches after taking Set 1.`,
        detail: `Match length breakdown: ${setDominance.sweepsWon} sweeps (3-0), ${setDominance.fiveSet.label} in 5-set matches, and ${setDominance.deuceSets.label} in extended deuce sets.`,
        action:
          (s1.winPct ?? 50) < 50
            ? 'Sharpen early serve-receive passing to avoid starting matches down 0-1.'
            : 'Keep Set 3 focus high to close out 2-0 leads in straight sets.',
      })
    );
  }

  return insights.slice(0, 6);
}

/**
 * Main Women's Volleyball Analytics Entry Point.
 *
 * @param {object} dataset - Raw wvb.json dataset.
 * @param {object} [options]
 * @param {string|null} [options.season]
 * @param {string} [options.split='all'] - 'all' | 'conference' | 'home' | 'away'
 */
export function analyzeWomensVolleyball(dataset, { season = null, split = 'all' } = {}) {
  const slice = extractSeasonSlice(dataset, season);
  const allMatchesSorted = sortGamesChronologically(slice.games);

  const filterFn = (g) => {
    if (split === 'conference') return isConferenceGame(g);
    if (split === 'home') return getGameLocation(g) === 'home';
    if (split === 'away') return getGameLocation(g) === 'away';
    return true;
  };

  const filteredMatches = allMatchesSorted.filter(filterFn);
  const completedRaw = filteredMatches.filter(isCompletedGame);
  const upcomingMatches = filteredMatches.filter((g) => !isCompletedGame(g));

  // Enrich each match
  const enrichedMatches = completedRaw.map((match, idx) => {
    const scores = getGameScores(match);
    const result = getGameResult(match);
    const oppInfo = getOpponentInfo(match);
    const usd = extractWvbBox(match, 'usd');
    const opp = extractWvbBox(match, 'opp');
    const sets = extractSetScores(match);

    const setsPlayed =
      usd.setsPlayed ??
      (sets.length > 0 ? sets.length : scores.usd !== null && scores.opp !== null ? scores.usd + scores.opp : 3);
    const totalPointsFor =
      usd.totalPointsScored ?? (sets.length > 0 ? sum(sets, (s) => s.usd) : null);
    const totalPointsAgainst =
      usd.totalPointsAllowed ?? opp.totalPointsScored ?? (sets.length > 0 ? sum(sets, (s) => s.opp) : null);

    const hitPctDiff = usd.hitPct !== null && opp.hitPct !== null ? round(usd.hitPct - opp.hitPct, 3) : null;
    const rally = computeSideoutBreakModel({
      ptsFor: totalPointsFor,
      ptsAgainst: totalPointsAgainst,
      sets: setsPlayed,
      kills: usd.kills,
      aces: usd.aces,
      totalBlocks: usd.totalBlocks,
      oppErrors: opp.errors,
    });

    return {
      index: idx,
      id: match.id ?? `wvb-${idx}`,
      date: match.date || null,
      dateDisplay: match.dateDisplay || (match.date ? String(match.date).slice(0, 10) : null),
      opponent: oppInfo.name,
      opponentShort: oppInfo.shortName,
      opponentAbbr: oppInfo.abbreviation,
      opponentLogo: oppInfo.logo,
      opponentRank: oppInfo.rank,
      venue: match.venue || null,
      location: getGameLocation(match),
      conference: isConferenceGame(match),
      isPostseason: Boolean(match.isPostseason),
      result,
      usdScore: scores.usd,
      oppScore: scores.opp,
      setsPlayed,
      totalPointsFor,
      totalPointsAgainst,
      pointDiff: totalPointsFor !== null && totalPointsAgainst !== null ? totalPointsFor - totalPointsAgainst : null,
      lineScores: match.lineScores || null,
      sets,
      usd,
      opp,
      metrics: {
        hitPct: usd.hitPct,
        oppHitPct: opp.hitPct,
        hitPctDiff,
        killPct: usd.ta ? pctNull(usd.kills, usd.ta, 1) : null,
        errorPct: usd.ta ? pctNull(usd.errors, usd.ta, 1) : null,
        killsPerSet: setsPlayed > 0 && usd.kills !== null ? round(usd.kills / setsPlayed, 2) : null,
        acesPerSet: setsPlayed > 0 && usd.aces !== null ? round(usd.aces / setsPlayed, 2) : null,
        blocksPerSet: setsPlayed > 0 && usd.totalBlocks !== null ? round(usd.totalBlocks / setsPlayed, 2) : null,
        digsPerSet: setsPlayed > 0 && usd.digs !== null ? round(usd.digs / setsPlayed, 2) : null,
        sideoutPct: rally.sideoutPct,
        breakPointPct: rally.breakPointPct,
      },
      raw: match,
    };
  });

  // Rolling 5-match momentum
  const rollHit = rollingAverage(enrichedMatches, 5, (m) => m.metrics.hitPct);
  const rollHitDiff = rollingAverage(enrichedMatches, 5, (m) => m.metrics.hitPctDiff);
  const rollSideout = rollingAverage(enrichedMatches, 5, (m) => m.metrics.sideoutPct);
  const rollBlocks = rollingAverage(enrichedMatches, 5, (m) => m.metrics.blocksPerSet);

  const gameLog = enrichedMatches.map((m, i) => ({
    ...m,
    rolling: {
      hitPct5: rollHit[i] !== null ? round(rollHit[i], 3) : null,
      hitPctDiff5: rollHitDiff[i] !== null ? round(rollHitDiff[i], 3) : null,
      sideout5: rollSideout[i] !== null ? round(rollSideout[i], 1) : null,
      blocksPerSet5: rollBlocks[i] !== null ? round(rollBlocks[i], 2) : null,
    },
  }));

  // Season aggregates (prefer summing match boxes; fallback to season-level teamStats if game boxes omitted)
  const record = computeRecord(completedRaw);
  const confRecord = computeRecord(completedRaw.filter(isConferenceGame));
  const agg = summarizeWvbMatches(enrichedMatches);

  const seasonUsd = slice.teamStats?.usd || {};
  const seasonOpp = slice.teamStats?.opp || {};

  const totSets = agg.setsPlayed || num(seasonUsd.setsPlayed, 0);
  const totPtsFor = sum(enrichedMatches, (m) => m.totalPointsFor) || num(seasonUsd.totalPointsScored, 0);
  const totPtsAgainst = sum(enrichedMatches, (m) => m.totalPointsAgainst) || num(seasonUsd.totalPointsAllowed, 0);

  const totK = sum(enrichedMatches, (m) => m.usd.kills) || num(seasonUsd.kills, 0);
  const totE = sum(enrichedMatches, (m) => m.usd.errors) || num(seasonUsd.errors, 0);
  const totTa = sum(enrichedMatches, (m) => m.usd.ta) || num(seasonUsd.ta, 0);
  const totAst = sum(enrichedMatches, (m) => m.usd.assists) || num(seasonUsd.assists, 0);
  const totAces = sum(enrichedMatches, (m) => m.usd.aces) || num(seasonUsd.aces, 0);
  const totSe = sum(enrichedMatches, (m) => m.usd.se) || num(seasonUsd.se, 0);
  const totRe = sum(enrichedMatches, (m) => m.usd.re) || num(seasonUsd.re, 0);
  const totDigs = sum(enrichedMatches, (m) => m.usd.digs) || num(seasonUsd.digs, 0);
  const totBs = sum(enrichedMatches, (m) => m.usd.bs) || num(seasonUsd.bs, 0);
  const totBa = sum(enrichedMatches, (m) => m.usd.ba) || num(seasonUsd.ba, 0);
  const totBe = sum(enrichedMatches, (m) => m.usd.be) || num(seasonUsd.be, 0);
  const totBlocks = sum(enrichedMatches, (m) => m.usd.totalBlocks) || num(seasonUsd.totalBlocks, round(totBs + 0.5 * totBa, 1));

  const oppK = sum(enrichedMatches, (m) => m.opp.kills) || num(seasonOpp.kills, 0);
  const oppE = sum(enrichedMatches, (m) => m.opp.errors) || num(seasonOpp.errors, 0);
  const oppTa = sum(enrichedMatches, (m) => m.opp.ta) || num(seasonOpp.ta, 0);
  const oppAces = sum(enrichedMatches, (m) => m.opp.aces) || num(seasonOpp.aces, 0);
  const oppBlocks = sum(enrichedMatches, (m) => m.opp.totalBlocks) || num(seasonOpp.totalBlocks, 0);

  const hitPct = totTa > 0 ? round((totK - totE) / totTa, 3) : agg.hitPct;
  const oppHitPct = oppTa > 0 ? round((oppK - oppE) / oppTa, 3) : agg.oppHitPct;
  const hitPctDiff = hitPct !== null && oppHitPct !== null ? round(hitPct - oppHitPct, 3) : null;

  const attack = {
    kills: totK,
    errors: totE,
    ta: totTa,
    hitPct,
    oppHitPct,
    hitPctDiff,
    killPct: pctNull(totK, totTa, 1),
    errorPct: pctNull(totE, totTa, 1),
    oppKillPct: pctNull(oppK, oppTa, 1),
    oppErrorPct: pctNull(oppE, oppTa, 1),
    killsPerSet: totSets > 0 ? round(totK / totSets, 2) : null,
    errorsPerSet: totSets > 0 ? round(totE / totSets, 2) : null,
    taPerSet: totSets > 0 ? round(totTa / totSets, 1) : null,
    oppKillsPerSet: totSets > 0 && oppK > 0 ? round(oppK / totSets, 2) : null,
  };

  const rallyModel = computeSideoutBreakModel({
    ptsFor: totPtsFor,
    ptsAgainst: totPtsAgainst,
    sets: totSets,
    kills: totK,
    aces: totAces,
    totalBlocks: totBlocks,
    oppErrors: oppE,
  });

  // Players
  const playerTaSum = sum(slice.players, (p) => num(p?.ta, 0));
  const playerKillsSum = sum(slice.players, (p) => num(p?.kills, 0));
  const teamContext = {
    ta: totTa || playerTaSum,
    kills: totK || playerKillsSum,
  };
  const players = attachVolleyballEvaluations(
    slice.players.map((p) => normalizeWvbPlayer(p, teamContext))
  ).sort((a, b) => b.pointsPerSet - a.pointsPerSet || b.kills - a.kills);

  // Reception % aggregated from player recAtt when available
  const totRecAtt = sum(players, (p) => p.recAtt);
  const totPlayerRe = sum(players, (p) => (p.recAtt ? p.re : null));
  const teamReceptionPct = totRecAtt > 0 ? pctNull(Math.max(0, totRecAtt - totPlayerRe), totRecAtt, 1) : null;

  // Serve-Pass-Attack Chain
  const acesPerSet = totSets > 0 ? round(totAces / totSets, 2) : null;
  const sePerSet = totSets > 0 ? round(totSe / totSets, 2) : null;
  const aceToErrorRatio = totSe > 0 ? round(totAces / totSe, 2) : null;
  const digsPerSet = totSets > 0 ? round(totDigs / totSets, 2) : null;
  const assistsPerSet = totSets > 0 ? round(totAst / totSets, 2) : null;
  const assistToKillRatio = pctNull(totAst, totK, 1);
  const servicePressureIndex = computeServicePressureIndex({ acesPerSet, aceToError: aceToErrorRatio, oppHitPct });

  const servePass = {
    aces: totAces,
    se: totSe,
    re: totRe,
    digs: totDigs,
    assists: totAst,
    acesPerSet,
    serviceErrorsPerSet: sePerSet,
    aceToErrorRatio,
    netServeImpactPerSet: totSets > 0 ? round((totAces - totSe) / totSets, 2) : null,
    oppAcesPerSet: totSets > 0 && oppAces > 0 ? round(oppAces / totSets, 2) : null,
    receptionErrorsPerSet: totSets > 0 ? round(totRe / totSets, 2) : null,
    teamReceptionPct,
    digsPerSet,
    assistsPerSet,
    assistToKillRatio,
    servicePressureIndex,
  };

  // Net Defense / Wall Index
  const blocksPerSet = totSets > 0 ? round(totBlocks / totSets, 2) : null;
  const oppBlocksPerSet = totSets > 0 && oppBlocks > 0 ? round(oppBlocks / totSets, 2) : null;
  const wallIndex = computeWallIndex({ blocksPerSet, oppHitPct });
  const blockToDigRatio = digsPerSet && digsPerSet > 0 && blocksPerSet !== null ? round(blocksPerSet / digsPerSet, 3) : null;
  let defensiveIdentity = 'Balanced Net & Floor Defense';
  if (blocksPerSet !== null && digsPerSet !== null) {
    if (blocksPerSet >= 2.35 && digsPerSet < 14.5) defensiveIdentity = 'Front-Row Blocking Defense';
    else if (digsPerSet >= 15.8 && blocksPerSet < 2.15) defensiveIdentity = 'Back-Row Floor Defense';
    else if (blocksPerSet >= 2.35 && digsPerSet >= 15.5) defensiveIdentity = 'Strong Net & Floor Defense';
  }

  const netDefense = {
    soloBlocks: totBs,
    blockAssists: totBa,
    blockErrors: totBe,
    totalBlocks: round(totBlocks, 1),
    blocksPerSet,
    oppBlocksPerSet,
    blockMarginPerSet: blocksPerSet !== null && oppBlocksPerSet !== null ? round(blocksPerSet - oppBlocksPerSet, 2) : null,
    blockToDigRatio,
    wallIndex,
    defensiveIdentity,
  };

  // Set-by-Set Dominance
  const setDominance = buildSetDominance(enrichedMatches);

  // Offensive Distribution & Entropy across active attackers (TA >= 15 or top attackers)
  const attackers = players.filter((p) => p.ta > 0).sort((a, b) => b.ta - a.ta);
  const taEntropy = shannonEntropy(attackers.map((p) => p.ta));
  const taHhi = herfindahlIndex(attackers.map((p) => p.ta));
  const killEntropy = shannonEntropy(attackers.map((p) => p.kills));

  let distributionProfile = 'Balanced Attack';
  if (taEntropy.normalized >= 0.84) distributionProfile = 'Highly Balanced';
  else if (taEntropy.normalized >= 0.72) distributionProfile = 'Balanced Attack';
  else if (taHhi.topShare >= 34) distributionProfile = 'Lead-Hitter Heavy';
  else distributionProfile = 'Two-Hitter Focused';

  const offensiveDistribution = {
    entropy: taEntropy.entropy,
    maxEntropy: taEntropy.maxEntropy,
    normalizedEntropy: taEntropy.normalized,
    effectiveAttackers: taEntropy.effectiveCount,
    hhi: taHhi.hhi,
    topAttackerShare: taHhi.topShare,
    top3AttackerShare: taHhi.top3Share,
    killNormalizedEntropy: killEntropy.normalized,
    activeAttackersCount: attackers.length,
    distributionProfile,
    attackerShares: attackers.slice(0, 8).map((p) => ({
      id: p.id,
      name: p.name,
      position: p.positionalArchetype,
      ta: p.ta,
      kills: p.kills,
      hitPct: p.hitPct,
      attackSharePct: p.attackSharePct,
      pointsPerSet: p.pointsPerSet,
    })),
  };

  // Situational splits + match-length splits
  const enrichedByRaw = new Map(enrichedMatches.map((em) => [em.raw, em]));
  const splits = computeSplits(completedRaw, (subset) => {
    const subEnriched = subset.map((m) => enrichedByRaw.get(m)).filter(Boolean);
    return summarizeWvbMatches(subEnriched);
  });

  // Pythagorean over rally points
  const expectedWinPct = pythagoreanWinPct(totPtsFor, totPtsAgainst, WVB_PYTHAGOREAN_EXP);
  const expectedWins = round(expectedWinPct * record.games, 2);

  // Momentum
  const momentum = {
    hitPctTrend: linearRegression(enrichedMatches.map((m) => m.metrics.hitPct)),
    hitPctDiffTrend: linearRegression(enrichedMatches.map((m) => m.metrics.hitPctDiff)),
    sideoutTrend: linearRegression(enrichedMatches.map((m) => m.metrics.sideoutPct)),
  };

  const summary = {
    record,
    conferenceRecord: confRecord,
    hitPct: attack.hitPct,
    oppHitPct: attack.oppHitPct,
    hitPctDiff: attack.hitPctDiff,
    setsPlayed: totSets,
    setsWon: agg.setsWon,
    setsLost: agg.setsLost,
    setWinPct: agg.setWinPct,
    totalPointsFor: totPtsFor,
    totalPointsAgainst: totPtsAgainst,
    pointsDiff: totPtsFor - totPtsAgainst,
    avgPointDiffPerSet: totSets > 0 ? round((totPtsFor - totPtsAgainst) / totSets, 2) : null,
    pythagorean: {
      exponent: WVB_PYTHAGOREAN_EXP,
      expectedWinPct: round(expectedWinPct, 3),
      expectedWins,
      actualWins: record.wins,
      luckDelta: round(record.wins - expectedWins, 2),
    },
  };

  const insights = generateWvbInsights(
    summary,
    attack,
    rallyModel,
    servePass,
    netDefense,
    setDominance,
    offensiveDistribution
  );

  return {
    sport: 'wvb',
    season: slice.season,
    label: slice.label,
    availableSeasons: slice.availableSeasons,
    split,
    meta: slice.meta,
    summary,
    attack,
    rallyModel,
    servePass,
    netDefense,
    setDominance,
    offensiveDistribution,
    splits,
    momentum,
    gameLog,
    upcomingGames: upcomingMatches,
    players,
    insights,
  };
}
