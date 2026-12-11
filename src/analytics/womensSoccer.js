/**
 * USD Coyotes Women's Soccer (Summit League) Analytics Engine.
 *
 * Implements soccer-native performance intelligence:
 *  - Record & Summit League Points Table (W-L-D, 3 pts/W, 1 pt/D, PPG)
 *  - Expected Goals (xG) Proxy Model, Finishing Delta (G - xG), Goals Prevented (xGA - GA)
 *  - Field Tilt & Territorial Control (Shot Share%, SOG Accuracy%, Conversion%, Corner Share%, Field Tilt Index)
 *  - Goalkeeping Unit Efficiency (Save%, GAA, Clean Sheets, Clean Sheet%, Shots Faced, Goals Prevented)
 *  - Half-by-Half Cadence (1H/2H/OT scoring splits) & Situational Records
 *    (Scoring First, Conceding First, Leading/Tied/Trailing at Half, 1-Goal Matches)
 *  - Discipline & Physicality (Fouls/G, Foul Diff, Yellow/Red Cards)
 *  - Rolling 5-match momentum trends (Net xG, Goals/G, Shot Share%)
 *  - Role-Aware Multi-Dimensional Player Evaluation (FWD / MID / DEF 6-pillar & GK 5-pillar)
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
  sortGamesChronologically,
  sum,
} from './common.js';

const WSOC_PYTHAGOREAN_EXP = 1.35;

/**
 * Format soccer W-L-D record label cleanly (always showing draws when > 0, or W-L-D if requested).
 */
function formatSoccerRecord(rec, alwaysShowDraws = true) {
  if (!rec) return '0-0-0';
  if (alwaysShowDraws || rec.ties > 0) {
    return `${rec.wins}-${rec.losses}-${rec.ties}`;
  }
  return `${rec.wins}-${rec.losses}`;
}

/**
 * Transparent NCAA D1 Women's Soccer Expected Goals (xG) proxy model.
 * Uses shots on goal, off-target shots, penalty attempts, and corner pressure.
 * Calibrated to NCAA D1 Women's Soccer conversion rates (~0.185/non-PK SOG, ~0.025/off-target, ~0.76/PK).
 */
export function estimateSoccerXg({ shots = null, shotsOnGoal = null, penaltyAtt = 0, penaltyGoals = 0, corners = 0 } = {}) {
  const sh = numOrNull(shots);
  const sog = numOrNull(shotsOnGoal);
  const pkA = Math.max(num(penaltyAtt, 0), num(penaltyGoals, 0));
  const cor = Math.max(0, num(corners, 0));

  if (sh === null && sog === null) return null;

  if (sog !== null) {
    const totalShots = sh !== null ? Math.max(sh, sog) : Math.round(sog * 2.2);
    const nonPkSog = Math.max(0, sog - pkA);
    const offTarget = Math.max(0, totalShots - sog);
    const xg = nonPkSog * 0.185 + offTarget * 0.025 + pkA * 0.76 + Math.min(cor, 12) * 0.008;
    return round(Math.max(0, xg), 2);
  }

  // Only total shots available
  const nonPkShots = Math.max(0, sh - pkA);
  const xg = nonPkShots * 0.092 + pkA * 0.76 + Math.min(cor, 12) * 0.008;
  return round(Math.max(0, xg), 2);
}

/**
 * Extract normalized Women's Soccer box-score stats for one side (USD or Opponent).
 */
export function extractSoccerBox(game, side = 'usd') {
  const box = side === 'usd' ? game?.teamStats || {} : game?.oppStats || {};
  const goals = pickNum(box, ['goals', 'g', 'score', 'pts']);
  const assists = pickNum(box, ['assists', 'a']);
  const shots = pickNum(box, ['shots', 'sh']);
  const shotsOnGoal = pickNum(box, ['shotsOnGoal', 'sog', 'shotsOnTarget']);
  const sogPct =
    shots !== null && shots > 0 && shotsOnGoal !== null
      ? pctNull(shotsOnGoal, shots, 1)
      : pickNum(box, ['sogPct']);
  const saves = pickNum(box, ['saves', 'sv']);
  const corners = pickNum(box, ['corners', 'ck', 'cornerKicks']);
  const fouls = pickNum(box, ['fouls', 'f']);
  const offsides = pickNum(box, ['offsides', 'off']);
  const yellowCards = pickNum(box, ['yellowCards', 'yc']);
  const redCards = pickNum(box, ['redCards', 'rc']);
  const penaltyGoals = pickNum(box, ['penaltyGoals', 'pkGoals', 'pkm'], 0);
  const penaltyAtt = pickNum(box, ['penaltyAtt', 'pkAtt', 'pka'], penaltyGoals);
  const explicitShutout = pickNum(box, ['shutout', 'sho']);

  return {
    goals,
    assists,
    shots,
    shotsOnGoal,
    sogPct,
    saves,
    corners,
    fouls,
    offsides,
    yellowCards,
    redCards,
    penaltyGoals,
    penaltyAtt,
    shutout: explicitShutout,
  };
}

/**
 * Extract 1H / 2H / OT goal splits from game.lineScores.
 */
function extractSoccerHalves(game) {
  const ls = game?.lineScores;
  if (!ls || !Array.isArray(ls.usd) || !Array.isArray(ls.opp) || ls.usd.length < 2 || ls.opp.length < 2) {
    return null;
  }
  const u = ls.usd.map((v) => numOrNull(v));
  const o = ls.opp.map((v) => numOrNull(v));
  if (u[0] === null || u[1] === null || o[0] === null || o[1] === null) return null;

  const hasOt = u.length > 2 && o.length > 2;
  const otUsd = hasOt ? sum(u.slice(2)) : 0;
  const otOpp = hasOt ? sum(o.slice(2)) : 0;

  return {
    h1Usd: u[0],
    h1Opp: o[0],
    h1Diff: u[0] - o[0],
    h2Usd: u[1],
    h2Opp: o[1],
    h2Diff: u[1] - o[1],
    otUsd: hasOt ? otUsd : null,
    otOpp: hasOt ? otOpp : null,
    otDiff: hasOt ? otUsd - otOpp : null,
    hasOt,
  };
}

/**
 * Infer soccer role group ('FWD' | 'MID' | 'DEF' | 'GK') from position and goalkeeper flag.
 */
export function inferSoccerRoleGroup(raw) {
  if (raw?.isGoalkeeper) return 'GK';
  if (raw?.gk && (num(raw.gk.minutes, 0) > 0 || num(raw.gk.saves, 0) > 0 || num(raw.gk.gp, 0) > 0)) {
    return 'GK';
  }
  const pos = String(raw?.position || '').toUpperCase().trim();
  if (pos === 'GK' || pos.includes('GOAL') || pos.includes('KEEPER')) return 'GK';
  if (pos === 'F' || pos === 'FW' || pos === 'FWD' || pos === 'ST' || pos.includes('FORW') || pos.includes('STRIK')) return 'FWD';
  if (pos === 'M' || pos === 'MF' || pos === 'MID' || pos.includes('MID')) return 'MID';
  if (pos === 'D' || pos === 'DF' || pos === 'DEF' || pos === 'CB' || pos === 'FB' || pos.includes('DEF') || pos.includes('BACK')) return 'DEF';
  if (pos.includes('F') && pos.includes('M')) return 'FWD';
  if (pos.includes('M') && pos.includes('D')) return 'MID';
  // Statistical fallback if position string is missing
  if (num(raw?.goals, 0) >= 3 || num(raw?.shots, 0) >= 20) return 'FWD';
  if (num(raw?.assists, 0) >= 2) return 'MID';
  return 'DEF';
}

function wsBlend(items) {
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

function wsShrink(score, rel) {
  return round(clamp(46 + (score - 46) * rel, 5, 99), 1);
}

/**
 * Normalize a Women's Soccer player (outfield or goalkeeper) with per-90 rates and efficiency stats.
 */
export function normalizeWsocPlayer(raw, teamContext = {}) {
  const gp = Math.max(0, num(raw?.gp, 0));
  const gs = Math.max(0, num(raw?.gs, 0));
  const minutes = Math.max(0, num(raw?.minutes ?? raw?.min, 0));
  const goals = Math.max(0, num(raw?.goals, 0));
  const assists = Math.max(0, num(raw?.assists, 0));
  const points = Math.max(0, num(raw?.points, goals * 2 + assists));
  const shots = Math.max(0, num(raw?.shots, 0));
  const shotsOnGoal = Math.max(0, num(raw?.shotsOnGoal ?? raw?.sog, 0));
  const gwg = Math.max(0, num(raw?.gwg, 0));
  const yellowCards = Math.max(0, num(raw?.yellowCards ?? raw?.yc, 0));
  const redCards = Math.max(0, num(raw?.redCards ?? raw?.rc, 0));
  const pkGoals = Math.max(0, num(raw?.pkGoals, 0));
  const pkAtt = Math.max(pkGoals, num(raw?.pkAtt, pkGoals));

  const gkRaw = raw?.gk && typeof raw.gk === 'object' ? raw.gk : null;
  const roleGroup = inferSoccerRoleGroup(raw);
  const isGoalkeeper = roleGroup === 'GK';

  const effectiveMin = isGoalkeeper ? Math.max(minutes, num(gkRaw?.minutes, 0)) : minutes;
  const effectiveGp = isGoalkeeper ? Math.max(gp, num(gkRaw?.gp, 0)) : gp;
  const effectiveGs = isGoalkeeper ? Math.max(gs, num(gkRaw?.gs, 0)) : gs;
  const validMin = effectiveMin >= 90;
  const per90Factor = validMin ? 90 / effectiveMin : null;

  const minPerGame = effectiveGp > 0 ? round(effectiveMin / effectiveGp, 1) : 0;
  const startRate = effectiveGp > 0 ? pctNull(effectiveGs, effectiveGp, 1) : 0;
  const minutesSharePct = teamContext.totalTeamMinutes > 0 ? pctNull(effectiveMin, teamContext.totalTeamMinutes, 1) : null;

  const sogPct = shots > 0 ? pctNull(shotsOnGoal, shots, 1) : numOrNull(raw?.sogPct);
  const shotConversionPct = shots > 0 ? pctNull(goals, shots, 1) : null;

  const goalsPer90 = per90Factor !== null ? round(goals * per90Factor, 2) : null;
  const assistsPer90 = per90Factor !== null ? round(assists * per90Factor, 2) : null;
  const goalContribPer90 = per90Factor !== null ? round((goals + assists) * per90Factor, 2) : null;
  const pointsPer90 = per90Factor !== null ? round(points * per90Factor, 2) : null;
  const shotsPer90 = per90Factor !== null ? round(shots * per90Factor, 2) : null;
  const sogPer90 = per90Factor !== null ? round(shotsOnGoal * per90Factor, 2) : null;
  const cardsPer90 = per90Factor !== null ? round((yellowCards + redCards * 2.5) * per90Factor, 2) : null;

  const estXg = estimateSoccerXg({ shots, shotsOnGoal, penaltyAtt: pkAtt, penaltyGoals: pkGoals });
  const finishingDelta = estXg !== null ? round(goals - estXg, 2) : null;

  // Goalkeeper-specific stats
  let gk = null;
  if (isGoalkeeper || gkRaw) {
    const gkGp = Math.max(0, num(gkRaw?.gp, gp));
    const gkGs = Math.max(0, num(gkRaw?.gs, gs));
    const gkMin = Math.max(0, num(gkRaw?.minutes, minutes));
    const goalsAllowed = Math.max(0, num(gkRaw?.goalsAllowed ?? gkRaw?.ga, 0));
    const saves = Math.max(0, num(gkRaw?.saves, 0));
    const shutouts = Math.max(0, num(gkRaw?.shutouts ?? gkRaw?.sho, 0));
    const shotsFaced = Math.max(saves + goalsAllowed, num(gkRaw?.shotsFaced, saves + goalsAllowed));
    const gaa =
      numOrNull(gkRaw?.gaa) ??
      (gkMin > 0 ? round((goalsAllowed * 90) / gkMin, 2) : gkGp > 0 ? round(goalsAllowed / gkGp, 2) : null);
    const savePctRaw = numOrNull(gkRaw?.savePct);
    const savePct =
      saves + goalsAllowed > 0
        ? pctNull(saves, saves + goalsAllowed, 1)
        : savePctRaw !== null
          ? round(savePctRaw <= 1 ? savePctRaw * 100 : savePctRaw, 1)
          : null;
    const shutoutPct = gkGp > 0 ? pctNull(shutouts, gkGp, 1) : null;
    const savesPer90 = gkMin >= 90 ? round((saves * 90) / gkMin, 2) : gkGp > 0 ? round(saves / gkGp, 2) : null;
    const estXga = estimateSoccerXg({ shots: shotsFaced, shotsOnGoal: saves + goalsAllowed });
    const goalsPrevented = estXga !== null ? round(estXga - goalsAllowed, 2) : null;

    gk = {
      gp: gkGp,
      gs: gkGs,
      minutes: round(gkMin, 0),
      goalsAllowed,
      gaa,
      saves,
      savePct,
      wins: num(gkRaw?.wins, 0),
      losses: num(gkRaw?.losses, 0),
      ties: num(gkRaw?.ties, 0),
      shutouts,
      shutoutPct,
      shotsFaced,
      savesPer90,
      estXga,
      goalsPrevented,
    };
  }

  let archetype = 'Roster Contributor';
  if (isGoalkeeper) {
    archetype = (gk?.minutes ?? 0) >= 270 || (gk?.gs ?? 0) >= 3 ? 'Starting Goalkeeper' : 'Goalkeeper';
  } else if (!validMin) {
    archetype = 'Depth Reserve';
  } else if (goals >= 5 && (shotConversionPct ?? 0) >= 16) {
    archetype = 'Primary Scorer';
  } else if (assists >= 4 || (assistsPer90 ?? 0) >= 0.35) {
    archetype = 'Playmaker';
  } else if (roleGroup === 'FWD' && (shotsPer90 ?? 0) >= 2.5) {
    archetype = 'Lead Striker';
  } else if (roleGroup === 'DEF' && minPerGame >= 65) {
    archetype = 'Starting Defender';
  } else if (roleGroup === 'MID' && minPerGame >= 60) {
    archetype = 'Central Midfielder';
  }

  return {
    id: raw?.id ?? raw?.playerId ?? raw?.name,
    name: raw?.name || 'Unknown',
    jersey: raw?.jersey ?? raw?.number ?? null,
    position: raw?.position || roleGroup,
    roleGroup,
    isGoalkeeper,
    year: raw?.year || null,
    height: raw?.height || null,
    hometown: raw?.hometown || null,
    headshot: raw?.headshot ?? null,
    gp: effectiveGp,
    gs: effectiveGs,
    minutes: round(effectiveMin, 0),
    minPerGame,
    startRate,
    minutesSharePct,
    goals,
    assists,
    points,
    shots,
    shotsOnGoal,
    sogPct,
    shotConversionPct,
    gwg,
    yellowCards,
    redCards,
    pkGoals,
    pkAtt,
    estXg,
    finishingDelta,
    goalsPer90,
    assistsPer90,
    goalContribPer90,
    pointsPer90,
    shotsPer90,
    sogPer90,
    cardsPer90,
    gk,
    archetype,
  };
}

/**
 * Attach multi-dimensional role-aware evaluations to every Women's Soccer player:
 *  - Outfield (`FWD` | `MID` | `DEF`): 6 pillars (Finishing, Shot Threat, Playmaking, Clutch Impact, Durability, Discipline)
 *  - Goalkeeper (`GK`): 5 pillars (Shot-Stopping, Goals Against, Clean Sheets, GK Workload, Goals Prevented)
 */
export function attachWomensSoccerEvaluations(players) {
  if (!Array.isArray(players) || players.length === 0) return players;

  const OUTFIELD_WEIGHTS = {
    FWD: { finishing: 0.30, shotCreation: 0.24, playmaking: 0.16, clutch: 0.14, workload: 0.10, discipline: 0.06 },
    MID: { finishing: 0.16, shotCreation: 0.18, playmaking: 0.26, clutch: 0.12, workload: 0.18, discipline: 0.10 },
    DEF: { finishing: 0.06, shotCreation: 0.10, playmaking: 0.14, clutch: 0.10, workload: 0.38, discipline: 0.22 },
  };
  const GK_WEIGHTS = {
    shotStopping: 0.30,
    gaa: 0.24,
    cleanSheets: 0.18,
    workload: 0.12,
    goalsPrevented: 0.16,
  };

  const evaluated = players.map((p) => {
    const roleGroup = p.roleGroup || inferSoccerRoleGroup(p);

    if (roleGroup === 'GK') {
      const gk = p.gk || {};
      const gkMin = num(gk.minutes ?? p.minutes, 0);
      const gkGp = num(gk.gp ?? p.gp, 0);
      const limitedSample = gkMin < 180 || gkGp < 2;
      const rel = clamp(gkMin / 540, 0.32, 1.0);

      const savePct = numOrNull(gk.savePct);
      const gaa = numOrNull(gk.gaa);
      const shoPct = numOrNull(gk.shutoutPct);
      const saves90 = numOrNull(gk.savesPer90);
      const goalsPrev = numOrNull(gk.goalsPrevented);
      const gpPer90 = gkMin >= 90 && goalsPrev !== null ? (goalsPrev / gkMin) * 90 : goalsPrev;

      const shotStopping = wsShrink(
        savePct !== null ? clamp(54 + (savePct - 76.0) * 3.8, 12, 99) : 48,
        rel
      );
      const gaaScore = wsShrink(
        gaa !== null ? clamp(56 + (1.28 - gaa) * 36, 12, 99) : 48,
        rel
      );
      const cleanSheets = wsShrink(
        wsBlend([
          [shoPct !== null ? clamp(44 + shoPct * 0.95, 16, 98) : null, 0.65],
          [clamp(36 + num(gk.shutouts, 0) * 9.5, 18, 98), 0.35],
        ]),
        rel
      );
      const workload = round(
        wsBlend([
          [clamp(28 + gkMin / 24, 14, 96), 0.55],
          [saves90 !== null ? clamp(44 + saves90 * 7.5, 18, 96) : null, 0.45],
        ]),
        1
      );
      const goalsPreventedScore = wsShrink(
        gpPer90 !== null ? clamp(54 + gpPer90 * 48, 12, 98) : 50,
        rel
      );

      const pillars = [
        { key: 'shotStopping', label: 'Shot-Stopping', score: shotStopping, teamAvg: 50, rawDisplay: savePct !== null ? `${savePct}% SV` : '—', detail: `${num(gk.saves, 0)} saves on ${num(gk.shotsFaced, 0)} shots faced (${savePct ?? '—'}% save%)` },
        { key: 'gaa', label: 'Goals Against', score: gaaScore, teamAvg: 50, rawDisplay: gaa !== null ? `${gaa.toFixed(2)} GAA` : '—', detail: `${num(gk.goalsAllowed, 0)} goals allowed across ${gkMin} min (${gaa !== null ? gaa.toFixed(2) : '—'} GAA)` },
        { key: 'cleanSheets', label: 'Clean Sheets', score: cleanSheets, teamAvg: 50, rawDisplay: `${num(gk.shutouts, 0)} SHO${shoPct !== null ? ` (${shoPct}%)` : ''}`, detail: `${num(gk.shutouts, 0)} shutouts in ${gkGp} appearances` },
        { key: 'workload', label: 'GK Workload', score: workload, teamAvg: 50, rawDisplay: `${saves90 ?? '—'} SV/90 · ${gkMin}'`, detail: `${gkMin} minutes played (${num(gk.gs, 0)} starts), ${saves90 ?? '—'} saves/90` },
        { key: 'goalsPrevented', label: 'Goals Prev.', score: goalsPreventedScore, teamAvg: 50, rawDisplay: goalsPrev !== null ? `${goalsPrev >= 0 ? '+' : ''}${goalsPrev.toFixed(1)} vs xGA` : '—', detail: `Modeled xGA ${gk.estXga ?? '—'} vs ${num(gk.goalsAllowed, 0)} actual goals allowed` },
      ];

      let overallRaw = 0;
      for (const pil of pillars) overallRaw += pil.score * (GK_WEIGHTS[pil.key] || 0);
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
        .filter((x) => !strengthKeys.has(x.key) && x.score >= 54)
        .sort((a, b) => b.score - a.score)
        .slice(0, 2)
        .map((x) => ({ label: x.label, value: `${Math.round(x.score)}/100 · ${x.rawDisplay}`, detail: x.detail }));
      const growthAreas = pillars
        .filter((x) => x.score < 56)
        .sort((a, b) => a.score - b.score)
        .slice(0, 2)
        .map((x) => ({ label: x.label, value: `${Math.round(x.score)}/100 · ${x.rawDisplay}`, detail: x.detail }));

      p.evaluation = {
        roleGroup: 'GK',
        overallIndex,
        tier,
        pillars,
        strengths,
        secondaryImpacts,
        growthAreas,
        lensScores: {
          allAround: overallIndex,
          shotStopping,
          cleanSheets,
          prevention: goalsPreventedScore,
          durability: workload,
        },
      };
      return p;
    }

    // Outfield (FWD / MID / DEF)
    const min = num(p.minutes, 0);
    const gp = num(p.gp, 0);
    const limitedSample = min < 180 || gp < 3;
    const rel = clamp(min / 480, 0.30, 1.0);

    const g90 = numOrNull(p.goalsPer90) ?? 0;
    const a90 = numOrNull(p.assistsPer90) ?? 0;
    const ga90 = numOrNull(p.goalContribPer90) ?? 0;
    const pts90 = numOrNull(p.pointsPer90) ?? 0;
    const sh90 = numOrNull(p.shotsPer90) ?? 0;
    const sogPct = numOrNull(p.sogPct);
    const convPct = numOrNull(p.shotConversionPct);
    const cards90 = numOrNull(p.cardsPer90) ?? 0;

    // 1. Finishing & Goals
    const gBase = roleGroup === 'FWD' ? 0.24 : roleGroup === 'MID' ? 0.14 : 0.05;
    const finishing = wsShrink(
      wsBlend([
        [clamp(54 + (g90 - gBase) * 105, 16, 98), 0.48],
        [convPct !== null && p.shots >= 5 ? clamp(52 + (convPct - 11.0) * 3.1, 16, 98) : null, 0.24],
        [clamp(42 + p.goals * 10.5, 22, 98), 0.28],
      ]),
      rel
    );

    // 2. Shot Generation & Accuracy
    const shBase = roleGroup === 'FWD' ? 1.85 : roleGroup === 'MID' ? 1.15 : 0.45;
    const shotCreation = wsShrink(
      wsBlend([
        [clamp(52 + (sh90 - shBase) * 21, 16, 98), 0.50],
        [sogPct !== null && p.shots >= 4 ? clamp(52 + (sogPct - 42) * 1.4, 16, 98) : null, 0.35],
        [clamp(42 + p.shotsOnGoal * 3.5, 20, 96), 0.15],
      ]),
      rel
    );

    // 3. Playmaking & Creation
    const aBase = roleGroup === 'MID' ? 0.16 : roleGroup === 'FWD' ? 0.14 : 0.07;
    const playmaking = wsShrink(
      wsBlend([
        [clamp(52 + (a90 - aBase) * 110, 18, 98), 0.48],
        [clamp(50 + (ga90 - (gBase + aBase)) * 72, 18, 98), 0.30],
        [clamp(42 + p.assists * 11.5, 22, 98), 0.22],
      ]),
      rel
    );

    // 4. Clutch & Match Impact
    const clutch = wsShrink(
      wsBlend([
        [clamp(44 + p.gwg * 24, 24, 98), 0.45],
        [clamp(48 + pts90 * 36, 18, 98), 0.40],
        [clamp(42 + p.points * 3.8, 20, 96), 0.15],
      ]),
      rel
    );

    // 5. Workload & Durability
    const workload = round(
      wsBlend([
        [clamp(28 + num(p.minPerGame, 0) * 0.78, 12, 92), 0.48],
        [clamp(34 + num(p.startRate, 0) * 0.54, 18, 90), 0.28],
        [clamp(30 + min / 26, 14, 92), 0.24],
      ]),
      1
    );

    // 6. Discipline (clean card rate rewarded across high minutes without eclipsing attacking pillars)
    const discipline = round(
      clamp(66 - cards90 * 110 - p.redCards * 24 + (min >= 600 && p.yellowCards === 0 && p.redCards === 0 ? 8 : 0), 15, 76),
      1
    );

    const pillars = [
      { key: 'finishing', label: 'Finishing', score: finishing, teamAvg: 50, rawDisplay: `${p.goals}G · ${g90.toFixed(2)}/90`, detail: `${p.goals} goals (${g90.toFixed(2)} G/90)${convPct !== null ? `, ${convPct}% shot conversion` : ''}` },
      { key: 'shotCreation', label: 'Shot Threat', score: shotCreation, teamAvg: 50, rawDisplay: `${sh90.toFixed(1)} SH/90${sogPct !== null ? ` · ${sogPct}%` : ''}`, detail: `${p.shots} shots (${sh90.toFixed(2)}/90), ${p.shotsOnGoal} SOG (${sogPct ?? '—'}% accuracy)` },
      { key: 'playmaking', label: 'Playmaking', score: playmaking, teamAvg: 50, rawDisplay: `${p.assists}A · ${ga90.toFixed(2)} G+A/90`, detail: `${p.assists} assists (${a90.toFixed(2)} A/90), ${ga90.toFixed(2)} goal contributions/90` },
      { key: 'clutch', label: 'Clutch Impact', score: clutch, teamAvg: 50, rawDisplay: `${p.gwg} GWG · ${p.points} Pts`, detail: `${p.gwg} game-winning goals, ${p.points} pts (${pts90.toFixed(2)} pts/90)` },
      { key: 'workload', label: 'Durability', score: workload, teamAvg: 50, rawDisplay: `${p.minPerGame}'/G · ${p.gs}/${p.gp} GS`, detail: `${min} total minutes (${p.minPerGame} min/match, ${p.startRate ?? 0}% start rate)` },
      { key: 'discipline', label: 'Discipline', score: discipline, teamAvg: 50, rawDisplay: `${p.yellowCards} YC · ${p.redCards} RC`, detail: `${p.yellowCards} yellow, ${p.redCards} red cards (${cards90.toFixed(2)} card pts/90)` },
    ];

    const weights = OUTFIELD_WEIGHTS[roleGroup] || OUTFIELD_WEIGHTS.MID;
    let overallRaw = 0;
    for (const pil of pillars) overallRaw += pil.score * (weights[pil.key] || 0);
    const scaledOverall = 54 + (overallRaw - 54) * 1.28;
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
      .filter((x) => !strengthKeys.has(x.key) && x.score >= 54 && (weights[x.key] || 0) >= 0.08)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .map((x) => ({ label: x.label, value: `${Math.round(x.score)}/100 · ${x.rawDisplay}`, detail: x.detail }));

    const growthAreas = pillars
      .filter((x) => (weights[x.key] || 0) >= 0.10 && x.score < 56)
      .sort((a, b) => a.score - b.score)
      .slice(0, 2)
      .map((x) => ({ label: x.label, value: `${Math.round(x.score)}/100 · ${x.rawDisplay}`, detail: x.detail }));

    p.evaluation = {
      roleGroup,
      overallIndex,
      tier,
      pillars,
      strengths,
      secondaryImpacts,
      growthAreas,
      lensScores: {
        allAround: overallIndex,
        finishing: round(0.6 * finishing + 0.4 * shotCreation, 1),
        creation: round(0.65 * playmaking + 0.35 * shotCreation, 1),
        clutch,
        durability: round(0.7 * workload + 0.3 * discipline, 1),
      },
    };
    return p;
  });

  // Pass 2: Compute separate qualified teamAvg pools for Outfield vs Goalkeepers
  const outfield = evaluated.filter((p) => p.evaluation.roleGroup !== 'GK');
  const gks = evaluated.filter((p) => p.evaluation.roleGroup === 'GK');

  const fillPoolAvg = (group) => {
    if (group.length === 0) return;
    const qual = group.filter((p) => p.evaluation.tier !== 'Limited Sample');
    const pool = qual.length >= 2 ? qual : group;
    const keys = group[0].evaluation.pillars.map((pl) => pl.key);
    const avgMap = {};
    for (const key of keys) {
      const vals = pool
        .map((p) => p.evaluation.pillars.find((pl) => pl.key === key)?.score)
        .filter((v) => v !== undefined && v !== null);
      avgMap[key] = vals.length > 0 ? round(mean(vals), 1) : 50;
    }
    for (const p of group) {
      for (const pil of p.evaluation.pillars) {
        pil.teamAvg = avgMap[pil.key] ?? 50;
      }
    }
  };
  fillPoolAvg(outfield);
  fillPoolAvg(gks);

  return evaluated;
}

/**
 * Summarize a subset of enriched Women's Soccer matches for situational splits.
 */
function summarizeWsocMatches(enrichedMatches) {
  const n = enrichedMatches.length;
  if (n === 0) {
    return {
      points: 0,
      pointsPerMatch: null,
      goalsPerMatch: null,
      gaa: null,
      xgForPerMatch: null,
      xgAgainstPerMatch: null,
      netXgPerMatch: null,
      shotSharePct: null,
      sogAccuracyPct: null,
      savePct: null,
      cleanSheets: 0,
      cleanSheetPct: null,
    };
  }
  const rec = computeRecord(enrichedMatches.map((m) => m.raw));
  const pts = rec.wins * 3 + rec.ties;
  const gf = sum(enrichedMatches, (m) => m.usdScore);
  const ga = sum(enrichedMatches, (m) => m.oppScore);
  const xgFor = sum(enrichedMatches, (m) => m.metrics.xgFor);
  const xgAgainst = sum(enrichedMatches, (m) => m.metrics.xgAgainst);
  const xgCount = enrichedMatches.filter((m) => m.metrics.xgFor !== null).length;
  const shots = sum(enrichedMatches, (m) => m.usd.shots);
  const oppShots = sum(enrichedMatches, (m) => m.opp.shots);
  const sog = sum(enrichedMatches, (m) => m.usd.shotsOnGoal);
  const saves = sum(enrichedMatches, (m) => m.usd.saves);
  const cleanSheets = enrichedMatches.filter((m) => m.isCleanSheet).length;

  return {
    points: pts,
    pointsPerMatch: round(pts / n, 2),
    goalsPerMatch: round(gf / n, 2),
    gaa: round(ga / n, 2),
    xgForPerMatch: xgCount > 0 ? round(xgFor / xgCount, 2) : null,
    xgAgainstPerMatch: xgCount > 0 ? round(xgAgainst / xgCount, 2) : null,
    netXgPerMatch: xgCount > 0 ? round((xgFor - xgAgainst) / xgCount, 2) : null,
    shotSharePct: shots + oppShots > 0 ? pctNull(shots, shots + oppShots, 1) : null,
    sogAccuracyPct: shots > 0 ? pctNull(sog, shots, 1) : null,
    savePct: saves + ga > 0 ? pctNull(saves, saves + ga, 1) : null,
    cleanSheets,
    cleanSheetPct: pctNull(cleanSheets, n, 1),
  };
}

/**
 * Build Half-by-Half scoring cadence & situational match-state records.
 */
function buildHalfCadence(enrichedMatches) {
  const withH = enrichedMatches.filter((m) => m.halves !== null);
  const h1GoalsFor = sum(withH, (m) => m.halves.h1Usd);
  const h1GoalsAgainst = sum(withH, (m) => m.halves.h1Opp);
  const h2GoalsFor = sum(withH, (m) => m.halves.h2Usd);
  const h2GoalsAgainst = sum(withH, (m) => m.halves.h2Opp);
  const otGoalsFor = sum(withH, (m) => m.halves.otUsd);
  const otGoalsAgainst = sum(withH, (m) => m.halves.otOpp);
  const totalRegFor = h1GoalsFor + h2GoalsFor;

  const bucketSummary = (subset) => {
    const rec = computeRecord(subset.map((m) => m.raw));
    const pts = rec.wins * 3 + rec.ties;
    return {
      wins: rec.wins,
      losses: rec.losses,
      ties: rec.ties,
      games: rec.games,
      points: pts,
      winPct: rec.games > 0 ? pctNull(rec.wins + 0.5 * rec.ties, rec.games, 1) : null,
      label: formatSoccerRecord(rec, true),
    };
  };

  const firstScorerTeam = (m) => {
    const plays = m.raw?.gameDetails?.scoringPlays;
    if (Array.isArray(plays) && plays.length > 0) {
      const first = plays[0]?.team;
      if (first === 'usd' || first === 'opp') return first;
    }
    if (m.usdScore > 0 && m.oppScore === 0) return 'usd';
    if (m.oppScore > 0 && m.usdScore === 0) return 'opp';
    return null;
  };

  return {
    matchesTracked: withH.length,
    h1GoalsFor,
    h1GoalsAgainst,
    h1Diff: h1GoalsFor - h1GoalsAgainst,
    h2GoalsFor,
    h2GoalsAgainst,
    h2Diff: h2GoalsFor - h2GoalsAgainst,
    otGoalsFor,
    otGoalsAgainst,
    otDiff: otGoalsFor - otGoalsAgainst,
    firstHalfSharePct: totalRegFor > 0 ? pctNull(h1GoalsFor, totalRegFor, 1) : null,
    secondHalfSharePct: totalRegFor > 0 ? pctNull(h2GoalsFor, totalRegFor, 1) : null,
    situational: {
      scoringFirst: bucketSummary(enrichedMatches.filter((m) => firstScorerTeam(m) === 'usd')),
      concedingFirst: bucketSummary(enrichedMatches.filter((m) => firstScorerTeam(m) === 'opp')),
      leadingAtHalf: bucketSummary(withH.filter((m) => m.halves.h1Diff > 0)),
      tiedAtHalf: bucketSummary(withH.filter((m) => m.halves.h1Diff === 0)),
      trailingAtHalf: bucketSummary(withH.filter((m) => m.halves.h1Diff < 0)),
      oneGoalMatches: bucketSummary(
        enrichedMatches.filter((m) => m.pointDiff !== null && Math.abs(m.pointDiff) === 1)
      ),
    },
  };
}

/**
 * Generate 4–6 sharp, data-backed Women's Soccer coaching insights (<InsightCard /> compatible).
 */
function generateWsocInsights(summary, attackAndControl, goalkeeping, halfCadence, discipline, players) {
  const insights = [];

  if (summary.record.games === 0) {
    return [
      createInsight({
        id: 'wsoc-no-games',
        category: 'Overview',
        severity: 'neutral',
        title: 'Season Not Yet Underway',
        summary: 'No completed matches are available for this season filter yet.',
      }),
    ];
  }

  // 1. Expected Goals & Finishing Efficiency
  if (summary.netXgPerMatch !== null) {
    const netXg = summary.netXgPerMatch;
    const fin = summary.finishingDelta ?? 0;
    insights.push(
      createInsight({
        id: 'wsoc-xg-profile',
        category: 'Expected Goals (xG)',
        severity: netXg >= 0.3 ? 'strength' : netXg <= -0.3 ? 'warning' : 'neutral',
        title:
          netXg >= 0.3
            ? 'Positive Expected Goals Margin'
            : netXg <= -0.3
              ? 'Opponents Leading Chance Quality'
              : 'Even Expected-Goal Margins',
        metric: 'Net xG / Match',
        value: `${netXg >= 0 ? '+' : ''}${netXg.toFixed(2)}`,
        summary: `South Dakota generates ${summary.xgForPerMatch} xG/match while allowing ${summary.xgAgainstPerMatch} xGA/match (${summary.goalsPerMatch} actual G/M, ${summary.gaa} GAA).`,
        detail: `Goals above expected (G − xG) stands at ${fin >= 0 ? '+' : ''}${fin.toFixed(1)} across ${summary.record.games} matches.`,
        action:
          fin < -2.0
            ? 'Focus on cutbacks into the penalty area and composed finishing to close the G − xG gap.'
            : netXg < 0
              ? 'Tighten central midfield passing lanes to limit close-range shots on goal.'
              : 'Keep building sustained attacking possession in the final third.',
      })
    );
  }

  // 2. Field Tilt & Shot Share
  if (attackAndControl.fieldTiltIndex !== null) {
    const ft = attackAndControl.fieldTiltIndex;
    insights.push(
      createInsight({
        id: 'wsoc-field-tilt',
        category: 'Shot & Corner Share',
        severity: ft >= 54 ? 'strength' : ft < 45 ? 'opportunity' : 'neutral',
        title: ft >= 54 ? 'Strong Shot & Corner Share' : ft < 45 ? 'Counter-Attacking Shot Profile' : 'Balanced Shot & Corner Share',
        metric: 'Shot Share',
        value: `${ft}%`,
        summary: `USD owns ${attackAndControl.shotSharePct ?? '—'}% of match shots (${attackAndControl.shotsPerMatch} vs ${attackAndControl.oppShotsPerMatch}/match) and ${attackAndControl.cornerSharePct ?? '—'}% of corners (${attackAndControl.cornersPerMatch}/match).`,
        detail: `Places ${attackAndControl.sogAccuracyPct ?? '—'}% of shots on target with a ${attackAndControl.shotConversionPct ?? '—'}% goal conversion rate.`,
        action:
          (attackAndControl.sogAccuracyPct ?? 50) < 42
            ? 'Work for closer shots inside the box to raise on-target accuracy above 48%.'
            : 'Make the most of corner-kick deliveries to convert territorial pressure into goals.',
      })
    );
  }

  // 3. Goalkeeping & Clean Sheets
  if (goalkeeping.savePct !== null) {
    const sv = goalkeeping.savePct;
    const prev = goalkeeping.goalsPrevented;
    insights.push(
      createInsight({
        id: 'wsoc-goalkeeping',
        category: 'Goalkeeping & Defense',
        severity: sv >= 79 || (goalkeeping.cleanSheetPct ?? 0) >= 35 ? 'strength' : sv < 70 ? 'warning' : 'neutral',
        title:
          sv >= 79
            ? 'Strong Goalkeeper Save Rate'
            : (goalkeeping.cleanSheetPct ?? 0) >= 35
              ? 'Consistent Clean-Sheet Defense'
              : 'Room to Tighten Backline Shot Defense',
        metric: 'Save% / Clean Sheets',
        value: `${sv}% / ${goalkeeping.cleanSheets}`,
        summary: `South Dakota goalkeepers post a ${sv}% save percentage (${goalkeeping.savesPerMatch} saves/match, ${goalkeeping.gaa} GAA) with ${goalkeeping.cleanSheets} clean sheets (${goalkeeping.cleanSheetPct ?? '—'}% of matches).`,
        detail:
          prev !== null
            ? `Estimated Goals Prevented stands at ${prev >= 0 ? '+' : ''}${prev.toFixed(1)} vs. expected goals allowed.`
            : '',
        action:
          sv < 73
            ? 'Tighten back-post marking on crosses to cut down close-range shots on goal.'
            : 'Continue building cleanly out of the back to relieve opponent pressing.',
      })
    );
  }

  // 4. Half-by-Half Splits & First-Goal Record
  if (halfCadence.matchesTracked >= 3) {
    const sf = halfCadence.situational.scoringFirst;
    const h2Stronger = halfCadence.h2Diff > halfCadence.h1Diff;
    insights.push(
      createInsight({
        id: 'wsoc-half-cadence',
        category: 'Match Halves',
        severity: (sf.winPct ?? 50) >= 70 ? 'strength' : halfCadence.h2Diff < -3 ? 'warning' : 'neutral',
        title: h2Stronger ? 'Stronger Second-Half Goal Margin' : 'Strong First-Half Scoring Starts',
        metric: '1H / 2H Diff',
        value: `${halfCadence.h1Diff >= 0 ? '+' : ''}${halfCadence.h1Diff} / ${halfCadence.h2Diff >= 0 ? '+' : ''}${halfCadence.h2Diff}`,
        summary: `USD holds a ${halfCadence.h1Diff >= 0 ? '+' : ''}${halfCadence.h1Diff} goal diff in 1H (${halfCadence.h1GoalsFor}-${halfCadence.h1GoalsAgainst}) and ${halfCadence.h2Diff >= 0 ? '+' : ''}${halfCadence.h2Diff} in 2H (${halfCadence.h2GoalsFor}-${halfCadence.h2GoalsAgainst}).`,
        detail:
          sf.games > 0
            ? `South Dakota is ${sf.label} when scoring first and ${halfCadence.situational.leadingAtHalf.label} when leading at halftime.`
            : `One-goal match record stands at ${halfCadence.situational.oneGoalMatches.label}.`,
        action:
          halfCadence.h1Diff < 0
            ? 'Start faster in the opening 15 minutes to grab the first goal more often.'
            : 'Use fresh wide-midfield substitutions around the 60th minute to close out tight second halves.',
      })
    );
  }

  // 5. Top Role Impact Player Spotlight
  const topPlayer = [...players.all]
    .filter((p) => p.evaluation && p.evaluation.tier !== 'Limited Sample')
    .sort((a, b) => b.evaluation.overallIndex - a.evaluation.overallIndex)[0];
  if (topPlayer) {
    const topPillar = topPlayer.evaluation.strengths[0];
    insights.push(
      createInsight({
        id: 'wsoc-player-anchor',
        category: 'Roster Impact',
        severity: topPlayer.evaluation.overallIndex >= 72 ? 'strength' : 'neutral',
        title: `${topPlayer.name} Leads Team Impact Rating`,
        metric: `${topPlayer.evaluation.roleGroup} Index`,
        value: `${topPlayer.evaluation.overallIndex}/100`,
        summary: `${topPlayer.name} (${topPlayer.position}) posts a ${topPlayer.evaluation.overallIndex} impact rating (${topPlayer.evaluation.tier})${topPlayer.isGoalkeeper ? ` with ${topPlayer.gk?.savePct ?? '—'}% SV% and ${topPlayer.gk?.shutouts ?? 0} shutouts` : ` with ${topPlayer.goals}G, ${topPlayer.assists}A across ${topPlayer.minutes} min`}.`,
        detail: topPillar ? `Top strength: ${topPillar.label} (${topPillar.value}).` : '',
        action: 'Manage heavy-minute workloads across Summit League weekend stretches.',
      })
    );
  }

  return insights.slice(0, 6);
}

/**
 * Main Women's Soccer Analytics Entry Point.
 *
 * @param {object} dataset - Raw wsoc.json dataset.
 * @param {object} [options]
 * @param {string|null} [options.season]
 * @param {string} [options.split='all'] - 'all' | 'conference' | 'home' | 'away'
 */
export function analyzeWomensSoccer(dataset, { season = null, split = 'all' } = {}) {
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
  const upcomingGames = filteredMatches.filter((g) => !isCompletedGame(g));

  // Enrich each completed match
  const enrichedMatches = completedRaw.map((match, idx) => {
    const scores = getGameScores(match);
    const result = getGameResult(match);
    const oppInfo = getOpponentInfo(match);
    const usd = extractSoccerBox(match, 'usd');
    const opp = extractSoccerBox(match, 'opp');
    const halves = extractSoccerHalves(match);

    const usdGoals = scores.usd ?? usd.goals;
    const oppGoals = scores.opp ?? opp.goals;
    const pointDiff = usdGoals !== null && oppGoals !== null ? usdGoals - oppGoals : null;
    const isCleanSheet = oppGoals !== null ? oppGoals === 0 : usd.shutout === 1;

    const xgFor = estimateSoccerXg({
      shots: usd.shots,
      shotsOnGoal: usd.shotsOnGoal,
      penaltyAtt: usd.penaltyAtt,
      penaltyGoals: usd.penaltyGoals,
      corners: usd.corners,
    });
    const xgAgainst = estimateSoccerXg({
      shots: opp.shots,
      shotsOnGoal: opp.shotsOnGoal,
      penaltyAtt: opp.penaltyAtt,
      penaltyGoals: opp.penaltyGoals,
      corners: opp.corners,
    });
    const netXg = xgFor !== null && xgAgainst !== null ? round(xgFor - xgAgainst, 2) : null;

    const totalShots = usd.shots !== null && opp.shots !== null ? usd.shots + opp.shots : null;
    const shotSharePct = totalShots && totalShots > 0 ? pctNull(usd.shots, totalShots, 1) : null;
    const sogPct = usd.shots && usd.shotsOnGoal !== null ? pctNull(usd.shotsOnGoal, usd.shots, 1) : usd.sogPct;
    const savePct =
      usd.saves !== null && oppGoals !== null && usd.saves + oppGoals > 0
        ? pctNull(usd.saves, usd.saves + oppGoals, 1)
        : null;

    return {
      index: idx,
      id: match.id ?? `wsoc-${idx}`,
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
      usdScore: usdGoals,
      oppScore: oppGoals,
      pointDiff,
      isCleanSheet,
      lineScores: match.lineScores || null,
      halves,
      usd,
      opp,
      xgFor,
      xgAgainst,
      netXg,
      shotSharePct,
      sogPct,
      savePct,
      corners: usd.corners,
      oppCorners: opp.corners,
      metrics: {
        xgFor,
        xgAgainst,
        netXg,
        shotSharePct,
        sogPct,
        savePct,
        corners: usd.corners,
        oppCorners: opp.corners,
        shots: usd.shots,
        oppShots: opp.shots,
        saves: usd.saves,
      },
      raw: match,
    };
  });

  // Rolling 5-match momentum
  const rollNetXg = rollingAverage(enrichedMatches, 5, (m) => m.metrics.netXg);
  const rollGoalsFor = rollingAverage(enrichedMatches, 5, (m) => m.usdScore);
  const rollShotShare = rollingAverage(enrichedMatches, 5, (m) => m.metrics.shotSharePct);

  const gameLog = enrichedMatches.map((m, i) => ({
    ...m,
    rolling: {
      netXg5: rollNetXg[i] !== null ? round(rollNetXg[i], 2) : null,
      goalsFor5: rollGoalsFor[i] !== null ? round(rollGoalsFor[i], 2) : null,
      shotShare5: rollShotShare[i] !== null ? round(rollShotShare[i], 1) : null,
    },
  }));

  // Season aggregates
  const recordRaw = computeRecord(completedRaw);
  const record = { ...recordRaw, label: formatSoccerRecord(recordRaw, true) };
  const confRaw = computeRecord(completedRaw.filter(isConferenceGame));
  const conferenceRecord = { ...confRaw, label: formatSoccerRecord(confRaw, true) };

  const matchesPlayed = record.games;
  const conferencePoints = conferenceRecord.wins * 3 + conferenceRecord.ties;
  const totalPoints = record.wins * 3 + record.ties;
  const pointsPerMatch = matchesPlayed > 0 ? round(totalPoints / matchesPlayed, 2) : 0;

  const seasonUsd = slice.teamStats?.usd || {};
  const seasonOpp = slice.teamStats?.opp || {};

  const goalsFor = matchesPlayed > 0 ? round(record.pf, 0) : num(seasonUsd.goals, 0);
  const goalsAgainst = matchesPlayed > 0 ? round(record.pa, 0) : num(seasonOpp.goals, 0);
  const goalDiff = goalsFor - goalsAgainst;
  const goalsPerMatch = matchesPlayed > 0 ? round(goalsFor / matchesPlayed, 2) : 0;
  const gaa = matchesPlayed > 0 ? round(goalsAgainst / matchesPlayed, 2) : 0;

  const totShots = sum(enrichedMatches, (m) => m.usd.shots) || num(seasonUsd.shots, 0);
  const totOppShots = sum(enrichedMatches, (m) => m.opp.shots) || num(seasonOpp.shots, 0);
  const totSog = sum(enrichedMatches, (m) => m.usd.shotsOnGoal) || num(seasonUsd.shotsOnGoal, 0);
  const totOppSog = sum(enrichedMatches, (m) => m.opp.shotsOnGoal) || num(seasonOpp.shotsOnGoal, 0);
  const totCorners = sum(enrichedMatches, (m) => m.usd.corners) || num(seasonUsd.corners, 0);
  const totOppCorners = sum(enrichedMatches, (m) => m.opp.corners) || num(seasonOpp.corners, 0);
  const totAssists = sum(enrichedMatches, (m) => m.usd.assists) || num(seasonUsd.assists, 0);
  const totSaves = sum(enrichedMatches, (m) => m.usd.saves) || num(seasonUsd.saves, 0);
  const totFouls = sum(enrichedMatches, (m) => m.usd.fouls) || num(seasonUsd.fouls, 0);
  const totOppFouls = sum(enrichedMatches, (m) => m.opp.fouls) || num(seasonOpp.fouls, 0);
  const totOffsides = sum(enrichedMatches, (m) => m.usd.offsides) || num(seasonUsd.offsides, 0);
  const totYc = sum(enrichedMatches, (m) => m.usd.yellowCards) || num(seasonUsd.yellowCards, 0);
  const totRc = sum(enrichedMatches, (m) => m.usd.redCards) || num(seasonUsd.redCards, 0);
  const totOppYc = sum(enrichedMatches, (m) => m.opp.yellowCards) || num(seasonOpp.yellowCards, 0);
  const totOppRc = sum(enrichedMatches, (m) => m.opp.redCards) || num(seasonOpp.redCards, 0);
  const totPkGoals = sum(enrichedMatches, (m) => m.usd.penaltyGoals) || num(seasonUsd.penaltyGoals, 0);
  const totPkAtt = sum(enrichedMatches, (m) => m.usd.penaltyAtt) || num(seasonUsd.penaltyAtt, totPkGoals);

  const xgMatches = enrichedMatches.filter((m) => m.xgFor !== null && m.xgAgainst !== null);
  const xgFor =
    xgMatches.length > 0
      ? round(sum(xgMatches, (m) => m.xgFor), 2)
      : estimateSoccerXg({ shots: totShots, shotsOnGoal: totSog, penaltyAtt: totPkAtt, corners: totCorners });
  const xgAgainst =
    xgMatches.length > 0
      ? round(sum(xgMatches, (m) => m.xgAgainst), 2)
      : estimateSoccerXg({ shots: totOppShots, shotsOnGoal: totOppSog, corners: totOppCorners });

  const xgDenom = xgMatches.length > 0 ? xgMatches.length : matchesPlayed;
  const xgForPerMatch = xgFor !== null && xgDenom > 0 ? round(xgFor / xgDenom, 2) : null;
  const xgAgainstPerMatch = xgAgainst !== null && xgDenom > 0 ? round(xgAgainst / xgDenom, 2) : null;
  const netXg = xgFor !== null && xgAgainst !== null ? round(xgFor - xgAgainst, 2) : null;
  const netXgPerMatch = xgForPerMatch !== null && xgAgainstPerMatch !== null ? round(xgForPerMatch - xgAgainstPerMatch, 2) : null;
  const finishingDelta = xgFor !== null ? round(goalsFor - xgFor, 2) : null;
  const goalsPrevented = xgAgainst !== null ? round(xgAgainst - goalsAgainst, 2) : null;

  const cleanSheets = enrichedMatches.filter((m) => m.isCleanSheet).length;
  const cleanSheetPct = matchesPlayed > 0 ? pctNull(cleanSheets, matchesPlayed, 1) : null;
  const savePct = totSaves + goalsAgainst > 0 ? pctNull(totSaves, totSaves + goalsAgainst, 1) : null;

  // Attack & Control (Field Tilt)
  const shotSharePct = totShots + totOppShots > 0 ? pctNull(totShots, totShots + totOppShots, 1) : null;
  const cornerSharePct = totCorners + totOppCorners > 0 ? pctNull(totCorners, totCorners + totOppCorners, 1) : null;
  const fieldTiltIndex =
    shotSharePct !== null && cornerSharePct !== null
      ? round(0.6 * shotSharePct + 0.4 * cornerSharePct, 1)
      : shotSharePct ?? cornerSharePct;

  const attackAndControl = {
    shots: totShots,
    oppShots: totOppShots,
    shotsPerMatch: matchesPlayed > 0 ? round(totShots / matchesPlayed, 1) : null,
    oppShotsPerMatch: matchesPlayed > 0 ? round(totOppShots / matchesPlayed, 1) : null,
    shotSharePct,
    sog: totSog,
    oppSog: totOppSog,
    sogPerMatch: matchesPlayed > 0 ? round(totSog / matchesPlayed, 1) : null,
    oppSogPerMatch: matchesPlayed > 0 ? round(totOppSog / matchesPlayed, 1) : null,
    sogAccuracyPct: totShots > 0 ? pctNull(totSog, totShots, 1) : null,
    oppSogAccuracyPct: totOppShots > 0 ? pctNull(totOppSog, totOppShots, 1) : null,
    shotConversionPct: totShots > 0 ? pctNull(goalsFor, totShots, 1) : null,
    corners: totCorners,
    oppCorners: totOppCorners,
    cornersPerMatch: matchesPlayed > 0 ? round(totCorners / matchesPlayed, 1) : null,
    oppCornersPerMatch: matchesPlayed > 0 ? round(totOppCorners / matchesPlayed, 1) : null,
    cornerSharePct,
    fieldTiltIndex,
    assists: totAssists,
    assistsPerMatch: matchesPlayed > 0 ? round(totAssists / matchesPlayed, 2) : null,
    assistToGoalRatio: goalsFor > 0 ? pctNull(totAssists, goalsFor, 1) : null,
    penaltyGoals: totPkGoals,
    penaltyAtt: totPkAtt,
    offsidesPerMatch: matchesPlayed > 0 ? round(totOffsides / matchesPlayed, 1) : null,
  };

  // Goalkeeping
  const goalkeeping = {
    saves: totSaves,
    savesPerMatch: matchesPlayed > 0 ? round(totSaves / matchesPlayed, 2) : null,
    savePct,
    goalsAllowed: goalsAgainst,
    gaa,
    cleanSheets,
    cleanSheetPct,
    shotsFaced: Math.max(totOppShots, totSaves + goalsAgainst),
    sogFaced: totSaves + goalsAgainst,
    goalsPrevented,
  };

  // Half Cadence & Situational
  const halfCadence = buildHalfCadence(enrichedMatches);

  // Discipline
  const discipline = {
    fouls: totFouls,
    oppFouls: totOppFouls,
    foulsPerMatch: matchesPlayed > 0 ? round(totFouls / matchesPlayed, 1) : null,
    oppFoulsPerMatch: matchesPlayed > 0 ? round(totOppFouls / matchesPlayed, 1) : null,
    foulDiff: matchesPlayed > 0 ? round((totFouls - totOppFouls) / matchesPlayed, 1) : null,
    yellowCards: totYc,
    redCards: totRc,
    oppYellowCards: totOppYc,
    oppRedCards: totOppRc,
    cardsPerMatch: matchesPlayed > 0 ? round((totYc + totRc) / matchesPlayed, 2) : null,
  };

  // Pythagorean over goals (+0.5 Laplace smooth for zero-goal edge cases)
  const expectedWinPct = pythagoreanWinPct(goalsFor + 0.5, goalsAgainst + 0.5, WSOC_PYTHAGOREAN_EXP);
  const expectedWins = round(expectedWinPct * matchesPlayed, 2);
  const actualWinEquiv = record.wins + 0.5 * record.ties;
  const luckDelta = round(actualWinEquiv - expectedWins, 2);

  // Situational splits
  const enrichedByRaw = new Map(enrichedMatches.map((em) => [em.raw, em]));
  const splits = computeSplits(completedRaw, (subset) => {
    const subEnriched = subset.map((m) => enrichedByRaw.get(m)).filter(Boolean);
    return summarizeWsocMatches(subEnriched);
  });
  const drawMatches = enrichedMatches.filter((m) => m.result === 'T');
  splits.draws = {
    ...computeRecord(drawMatches.map((m) => m.raw)),
    ...summarizeWsocMatches(drawMatches),
  };

  // Momentum
  const momentum = {
    netXgTrend: linearRegression(enrichedMatches.map((m) => m.netXg)),
    goalDiffTrend: linearRegression(enrichedMatches.map((m) => m.pointDiff)),
    shotShareTrend: linearRegression(enrichedMatches.map((m) => m.shotSharePct)),
  };

  // Players (enriched with full multi-dimensional role-aware evaluation!)
  const totalTeamMinutes = Math.max(matchesPlayed * 90, 90);
  const normalizedAll = attachWomensSoccerEvaluations(
    slice.players.map((p) => normalizeWsocPlayer(p, { totalTeamMinutes }))
  );
  const outfield = normalizedAll
    .filter((p) => !p.isGoalkeeper)
    .sort((a, b) => (b.evaluation?.overallIndex ?? 0) - (a.evaluation?.overallIndex ?? 0) || b.points - a.points || b.minutes - a.minutes);
  const goalkeepers = normalizedAll
    .filter((p) => p.isGoalkeeper)
    .sort((a, b) => num(b.gk?.minutes, 0) - num(a.gk?.minutes, 0));

  const players = {
    all: [...normalizedAll].sort(
      (a, b) => (b.evaluation?.overallIndex ?? 0) - (a.evaluation?.overallIndex ?? 0) || b.minutes - a.minutes
    ),
    outfield,
    goalkeepers,
  };

  const summary = {
    record,
    conferenceRecord,
    conferencePoints,
    totalPoints,
    pointsPerMatch,
    goalsFor,
    goalsAgainst,
    goalDiff,
    goalsPerMatch,
    gaa,
    xgFor,
    xgAgainst,
    xgForPerMatch,
    xgAgainstPerMatch,
    netXg,
    netXgPerMatch,
    finishingDelta,
    goalsPrevented,
    savePct,
    cleanSheets,
    cleanSheetPct,
    pythagorean: {
      exponent: WSOC_PYTHAGOREAN_EXP,
      expectedWinPct: round(expectedWinPct, 3),
      expectedWins,
      actualWins: round(actualWinEquiv, 2),
      luckDelta,
    },
  };

  const insights = generateWsocInsights(summary, attackAndControl, goalkeeping, halfCadence, discipline, players);

  return {
    sport: 'wsoc',
    season: slice.season,
    label: slice.label,
    availableSeasons: slice.availableSeasons,
    split,
    meta: slice.meta,
    summary,
    attackAndControl,
    goalkeeping,
    halfCadence,
    discipline,
    splits,
    momentum,
    gameLog,
    upcomingGames,
    players,
    insights,
  };
}
