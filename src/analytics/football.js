/**
 * USD Coyotes Men's Football (MVFC / FCS) Analytics Engine.
 *
 * Computes play-efficiency, EPA/play proxy, success rate, explosiveness,
 * defensive havoc rate, red zone & finishing drives, Pythagorean win expectancy
 * (luck & turnover adjusted), pass/run splits, time-of-possession dominance,
 * rolling momentum, situational splits, player impact profiles, and automated
 * tactical coaching insights.
 */

import {
  clamp,
  computeRecord,
  computeSplits,
  createInsight,
  extractSeasonSlice,
  formatInt,
  formatTimeOfPossession,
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
  parseMadeAttempted,
  parseTimeOfPossession,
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

const PYTHAGOREAN_EXP = 2.37;
const FCS_BASELINE_YPP = 5.45;
const FCS_BASELINE_3RD = 0.385;
const FCS_BASELINE_RZ_TD = 0.58;

/**
 * Extract normalized football box-score stats for one side (USD or Opponent) of a game.
 * Strictly supports data-engineer's finalized schema plus defensive aliases.
 */
function extractSideBox(game, side = 'usd') {
  const isUsd = side === 'usd';
  const box = isUsd
    ? game?.teamStats || game?.usdStats || game?.stats?.usd || {}
    : game?.oppStats || game?.opponentStats || game?.stats?.opp || {};

  const passCompAtt = parseMadeAttempted(
    box.passCompAtt ?? box.passingCompAtt ?? box.completionAttempts ?? box.compAtt
  );
  const passComp = pickNum(box, ['passComp', 'passingCompletions', 'completions', 'cmp']) ?? passCompAtt?.made ?? null;
  const passAtt = pickNum(box, ['passAtt', 'passingAttempts', 'passAttempts', 'att']) ?? passCompAtt?.att ?? null;
  const passYds = pickNum(box, ['passYards', 'passYds', 'passingYards', 'netPassingYards']);
  const passTd = pickNum(box, ['passTD', 'passTd', 'passingTds', 'passingTDs', 'passTds']);
  const passInt = pickNum(box, ['interceptionsThrown', 'passInt', 'intThrown', 'intsThrown']);

  const rushAtt = pickNum(box, ['rushAtt', 'rushingAttempts', 'carries', 'rushAttempts']);
  const rushYds = pickNum(box, ['rushYards', 'rushYds', 'rushingYards']);
  const rushTd = pickNum(box, ['rushTD', 'rushTd', 'rushingTds', 'rushingTDs', 'rushTds']);

  const totalYds =
    pickNum(box, ['totalYards', 'totalYds', 'totalOffense', 'yards']) ??
    (passYds !== null || rushYds !== null ? num(passYds, 0) + num(rushYds, 0) : null);

  const plays =
    pickNum(box, ['plays', 'totalPlays', 'offensivePlays']) ??
    (passAtt !== null || rushAtt !== null ? num(passAtt, 0) + num(rushAtt, 0) : null);

  const firstDowns = pickNum(box, ['firstDowns', 'first_downs', 'fd']);
  const firstDownsRush = pickNum(box, ['firstDownsRush']);
  const firstDownsPass = pickNum(box, ['firstDownsPass']);
  const firstDownsPenalty = pickNum(box, ['firstDownsPenalty']);

  const thirdRaw = parseMadeAttempted(box.thirdDown ?? box.thirdDownEff ?? box.thirdDowns);
  const thirdConv = pickNum(box, ['thirdDownConv', 'thirdDownConversions', 'thirdDownMade']) ?? thirdRaw?.made ?? null;
  const thirdAtt = pickNum(box, ['thirdDownAtt', 'thirdDownAttempts']) ?? thirdRaw?.att ?? null;

  const fourthRaw = parseMadeAttempted(box.fourthDown ?? box.fourthDownEff ?? box.fourthDowns);
  const fourthConv = pickNum(box, ['fourthDownConv', 'fourthDownConversions', 'fourthDownMade']) ?? fourthRaw?.made ?? null;
  const fourthAtt = pickNum(box, ['fourthDownAtt', 'fourthDownAttempts']) ?? fourthRaw?.att ?? null;

  const rzRaw = parseMadeAttempted(box.redZone ?? box.redZoneEff ?? box.redZoneScoresAtt);
  const redZoneAtt = pickNum(box, ['redZoneAtt', 'redZoneAttempts', 'rzAtt', 'redZoneTrips']) ?? rzRaw?.att ?? null;
  const redZoneScores = pickNum(box, ['redZoneScores', 'redZoneMade', 'rzScores', 'redZoneConv']) ?? rzRaw?.made ?? null;
  const redZoneTd = pickNum(box, ['redZoneTDs', 'redZoneTd', 'redZoneTds', 'rzTd', 'rzTD']);
  const redZoneFg = pickNum(box, ['redZoneFGs', 'redZoneFg']);

  const fumblesLost = pickNum(box, ['fumblesLost', 'fumbles_lost', 'fumLost']);
  const turnovers =
    pickNum(box, ['turnovers', 'to', 'giveaways']) ??
    (passInt !== null || fumblesLost !== null ? num(passInt, 0) + num(fumblesLost, 0) : null);

  const sacksAllowed = pickNum(box, ['sacksAllowed', 'sacked', 'timesSacked']);
  const sackYdsAllowed = pickNum(box, ['sackYdsAllowed', 'sackYardsAllowed', 'sackYdsLost']);

  // Defensive stats recorded by this side
  const sacks = pickNum(box, ['sacks', 'defSacks', 'sacksBy']);
  const sackYds = pickNum(box, ['sackYards', 'sackYds']);
  const tfl = pickNum(box, ['tfl', 'tacklesForLoss', 'tackles_for_loss']);
  const tflYds = pickNum(box, ['tflYards', 'tflYds']);
  const defInt = pickNum(box, ['defInt', 'interceptionsDef', 'intGained', 'takeawaysInt']);
  const ff = pickNum(box, ['forcedFumbles', 'ff', 'fumblesForced']);
  const fr = pickNum(box, ['fumblesRecovered', 'fr']);
  const pbu = pickNum(box, ['passesDefended', 'pbu', 'passBreakups', 'passesDeflected', 'pd']);
  const qbHurries = pickNum(box, ['qbHurries', 'qbh']);

  const penaltiesRaw = parseMadeAttempted(box.penaltiesYds ?? box.totalPenaltiesYards);
  const penalties = pickNum(box, ['penalties', 'penaltyCount']) ?? penaltiesRaw?.made ?? null;
  const penaltyYds = pickNum(box, ['penaltyYards', 'penaltyYds']) ?? penaltiesRaw?.att ?? null;

  const explicitTopSec = pickNum(box, ['possessionSeconds', 'topSeconds']);
  const topRaw = box.possessionDisplay ?? box.timeOfPossession ?? box.possessionTime ?? box.top;
  const topSeconds =
    explicitTopSec !== null
      ? explicitTopSec
      : parseTimeOfPossession(topRaw, { assumeSeconds: typeof topRaw === 'number' && topRaw > 60 });

  const punts = pickNum(box, ['punts']);
  const puntYds = pickNum(box, ['puntYards', 'puntYds']);
  const returnYds = pickNum(box, ['returnYards', 'returnYds']);

  const fgRaw = parseMadeAttempted(box.fg ?? box.fieldGoals);
  const fgMade = pickNum(box, ['fgMade', 'fieldGoalsMade', 'fgm']) ?? fgRaw?.made ?? null;
  const fgAtt = pickNum(box, ['fgAtt', 'fieldGoalsAtt', 'fga']) ?? fgRaw?.att ?? null;

  const explosivePlays = pickNum(box, ['explosivePlays', 'bigPlays', 'plays20Plus']);
  const drives = pickNum(box, ['drives', 'totalDrives', 'possessions']);

  return {
    passComp,
    passAtt,
    passYds,
    passTd,
    passInt,
    rushAtt,
    rushYds,
    rushTd,
    totalYds,
    plays,
    firstDowns,
    firstDownsRush,
    firstDownsPass,
    firstDownsPenalty,
    thirdConv,
    thirdAtt,
    fourthConv,
    fourthAtt,
    redZoneAtt,
    redZoneScores,
    redZoneTd,
    redZoneFg,
    fumblesLost,
    turnovers,
    sacksAllowed,
    sackYdsAllowed,
    sacks,
    sackYds,
    tfl,
    tflYds,
    defInt,
    ff,
    fr,
    pbu,
    qbHurries,
    penalties,
    penaltyYds,
    topSeconds,
    punts,
    puntYds,
    returnYds,
    fgMade,
    fgAtt,
    explosivePlays,
    drives,
  };
}

/**
 * NCAA College Football Passing Efficiency formula:
 * (8.4 * YDS + 330 * TD + 100 * COMP - 200 * INT) / ATT
 */
export function computeNcaaPassEfficiency({ comp, att, yards, td, int }) {
  const a = numOrNull(att);
  if (a === null || a <= 0) return null;
  const rating = (8.4 * num(yards, 0) + 330 * num(td, 0) + 100 * num(comp, 0) - 200 * num(int, 0)) / a;
  return round(rating, 1);
}

/**
 * Adjusted Net Yards per Attempt (ANY/A):
 * (PassYds + 20 * PassTD - 45 * INT - SackYds) / (PassAtt + Sacks)
 */
export function computeAnyA({ att, yards, td, int, sacks = 0, sackYds = 0 }) {
  const denom = num(att, 0) + num(sacks, 0);
  if (denom <= 0) return null;
  const anya = (num(yards, 0) + 20 * num(td, 0) - 45 * num(int, 0) - num(sackYds, 0)) / denom;
  return round(anya, 2);
}

/**
 * Compute EPA/Play proxy for one team's offensive performance given box-score stats and points.
 * Combines:
 *  - Yardage efficiency vs FCS baseline (0.068 EP per YPP above/below 5.45)
 *  - Down-conversion efficiency on 3rd & 4th downs (drive sustain value)
 *  - Scoring finish bonus (points per play relative to yardage expectation)
 *  - Turnover penalty (~ -4.2 expected points per turnover divided by plays)
 */
function computeEpaPerPlayProxy({ points, plays, totalYds, firstDowns, thirdConv, thirdAtt, fourthConv, fourthAtt, turnovers, redZoneTd, redZoneAtt }) {
  const p = numOrNull(plays);
  if (p === null || p <= 0) return null;
  const ypp = safeDivNull(totalYds, p);
  if (ypp === null) return null;

  let epa = (ypp - FCS_BASELINE_YPP) * 0.068;

  // 3rd/4th down chain-moving adjustment
  const convAtt = num(thirdAtt, 0) + num(fourthAtt, 0);
  if (convAtt > 0) {
    const convRate = (num(thirdConv, 0) + num(fourthConv, 0)) / convAtt;
    epa += (convRate - FCS_BASELINE_3RD) * 0.24;
  } else if (firstDowns !== null) {
    const fdRate = firstDowns / p;
    epa += (fdRate - 0.29) * 0.45;
  }

  // Red zone / scoring efficiency finish adjustment
  if (redZoneAtt !== null && redZoneAtt > 0 && redZoneTd !== null) {
    const rzTdRate = redZoneTd / redZoneAtt;
    epa += (rzTdRate - FCS_BASELINE_RZ_TD) * 0.08;
  } else if (points !== null) {
    // Points per play relative to expected points from yards (approx 0.068 pts/yard)
    const expectedPts = num(totalYds, 0) * 0.068;
    const finishDelta = (points - expectedPts) / p;
    epa += clamp(finishDelta * 0.35, -0.15, 0.15);
  }

  // Turnover impact (~ -4.2 EP per turnover above/below FCS avg 0.020 TO/play)
  if (turnovers !== null) {
    const toRate = turnovers / p;
    epa -= (toRate - 0.02) * 4.2;
  }

  return round(epa, 3);
}

/**
 * Compute offensive Success Rate proxy (0..100%) from chain-moving indicators:
 * blends first-down rate, 3rd/4th down conversion rate, and pass/rush efficiency.
 */
function computeSuccessRateProxy({ plays, firstDowns, thirdConv, thirdAtt, fourthConv, fourthAtt, passComp, passAtt, rushAtt, rushYds }) {
  const p = numOrNull(plays);
  if (p === null || p <= 0) return null;

  const components = [];
  const weights = [];

  if (firstDowns !== null) {
    // Typical college FD/play is ~0.29 (corresponds to ~42% success rate)
    const fdBased = clamp((firstDowns / p) * 1.42, 0.12, 0.78);
    components.push(fdBased);
    weights.push(0.45);
  }

  const downAtt = num(thirdAtt, 0) + num(fourthAtt, 0);
  if (downAtt > 0) {
    const downRate = (num(thirdConv, 0) + num(fourthConv, 0)) / downAtt;
    components.push(clamp(downRate, 0.05, 0.85));
    weights.push(0.30);
  }

  if (passAtt !== null && passAtt > 0 && passComp !== null) {
    // Completions strongly correlate with passing success (~0.75 * comp%)
    components.push(clamp((passComp / passAtt) * 0.72, 0.1, 0.75));
    weights.push(0.15);
  }

  if (rushAtt !== null && rushAtt > 0 && rushYds !== null) {
    // Rushing YPC ~4.5 maps to ~43% rushing success
    const ypc = rushYds / rushAtt;
    components.push(clamp(0.18 + ypc * 0.055, 0.1, 0.75));
    weights.push(0.10);
  }

  if (components.length === 0) return null;
  const totalW = sum(weights);
  let blended = 0;
  for (let i = 0; i < components.length; i++) blended += components[i] * (weights[i] / totalW);
  return round(blended * 100, 1);
}

/**
 * Compute Explosiveness Index (1.00 = FCS average; >1.15 = explosive big-play offense).
 */
function computeExplosivenessIndex({ passYds, passComp, passAtt, rushYds, rushAtt, totalYds, plays, explosivePlays }) {
  const parts = [];
  const weights = [];

  if (passComp !== null && passComp > 0 && passYds !== null) {
    const ydsPerComp = passYds / passComp;
    // FCS average yards/completion ~11.8
    parts.push(ydsPerComp / 11.8);
    weights.push(0.45);
  } else if (passAtt !== null && passAtt > 0 && passYds !== null) {
    parts.push(passYds / passAtt / 7.2);
    weights.push(0.35);
  }

  if (rushAtt !== null && rushAtt > 0 && rushYds !== null) {
    const ypc = rushYds / rushAtt;
    // FCS average YPC ~4.3
    parts.push(Math.max(0.2, ypc / 4.3));
    weights.push(0.35);
  }

  if (explosivePlays !== null && plays !== null && plays > 0) {
    // Typical ~10% explosive play rate
    parts.push((explosivePlays / plays) / 0.10);
    weights.push(0.20);
  } else if (totalYds !== null && plays !== null && plays > 0) {
    parts.push((totalYds / plays) / FCS_BASELINE_YPP);
    weights.push(0.20);
  }

  if (parts.length === 0) return null;
  const totalW = sum(weights);
  let val = 0;
  for (let i = 0; i < parts.length; i++) val += parts[i] * (weights[i] / totalW);
  return round(val, 2);
}

/**
 * Extract football player profile stats cleanly.
 * Supports finalized nested groups (passing/rushing/receiving/defense/kicking/punting/returns)
 * as well as flat stats objects.
 */
function normalizeFootballPlayer(raw, teamTotals, totalGames) {
  const stats = raw?.stats || raw || {};
  const passing = raw?.passing || {};
  const rushing = raw?.rushing || {};
  const receiving = raw?.receiving || {};
  const defense = raw?.defense || {};
  const kicking = raw?.kicking || {};
  const punting = raw?.punting || {};
  const returns = raw?.returns || {};

  const gp = Math.max(0, num(pickNum(raw, ['gp', 'gamesPlayed', 'games']) ?? pickNum(stats, ['gp', 'gamesPlayed', 'games']), 0));
  const pos = String(raw?.position || raw?.pos || '').toUpperCase().trim() || 'ATH';
  const side = raw?.side ? String(raw.side).toUpperCase() : null;

  const passComp = pickNum(passing, ['comp', 'completions']) ?? pickNum(stats, ['passComp', 'passingCompletions', 'completions', 'cmp'], 0);
  const passAtt = pickNum(passing, ['att', 'attempts']) ?? pickNum(stats, ['passAtt', 'passingAttempts', 'passAttempts'], 0);
  const passYds = pickNum(passing, ['yards', 'yds']) ?? pickNum(stats, ['passYards', 'passYds', 'passingYards'], 0);
  const passTd = pickNum(passing, ['td', 'tds']) ?? pickNum(stats, ['passTD', 'passTd', 'passingTds', 'passingTDs', 'passTds'], 0);
  const passInt = pickNum(passing, ['int', 'ints']) ?? pickNum(stats, ['passInt', 'interceptionsThrown', 'passingInt', 'intThrown'], 0);
  const passLong = pickNum(passing, ['long']) ?? pickNum(stats, ['passLong', 'passingLong']);
  const sacked = pickNum(passing, ['sacked', 'sacks']) ?? pickNum(stats, ['sacksAllowed', 'sacked', 'timesSacked'], 0);
  const sackYdsLost = pickNum(passing, ['sackYards', 'sackYds']) ?? pickNum(stats, ['sackYdsAllowed', 'sackYdsLost'], 0);

  const rushAtt = pickNum(rushing, ['att', 'attempts', 'carries']) ?? pickNum(stats, ['rushAtt', 'rushingAttempts', 'carries', 'rushAttempts'], 0);
  const rushYds = pickNum(rushing, ['yards', 'yds']) ?? pickNum(stats, ['rushYards', 'rushYds', 'rushingYards'], 0);
  const rushTd = pickNum(rushing, ['td', 'tds']) ?? pickNum(stats, ['rushTD', 'rushTd', 'rushingTds', 'rushingTDs', 'rushTds'], 0);
  const rushLong = pickNum(rushing, ['long']) ?? pickNum(stats, ['rushLong', 'rushingLong', 'longRush']);

  const receptions = pickNum(receiving, ['rec', 'receptions']) ?? pickNum(stats, ['receptions', 'rec', 'catches'], 0);
  const recYds = pickNum(receiving, ['yards', 'yds']) ?? pickNum(stats, ['recYards', 'recYds', 'receivingYards'], 0);
  const recTd = pickNum(receiving, ['td', 'tds']) ?? pickNum(stats, ['recTD', 'recTd', 'receivingTds', 'receivingTDs', 'recTds'], 0);
  const targets = pickNum(receiving, ['targets']) ?? pickNum(stats, ['targets', 'recTargets']);
  const recLong = pickNum(receiving, ['long']) ?? pickNum(stats, ['recLong', 'receivingLong', 'longRec']);

  const solo = pickNum(defense, ['solo']) ?? pickNum(stats, ['solo', 'soloTackles', 'tacklesSolo'], 0);
  const astTackles = pickNum(defense, ['ast']) ?? pickNum(stats, ['astTackles', 'assistedTackles', 'tacklesAst', 'assistTackles'], 0);
  const tackles = pickNum(defense, ['tackles', 'total']) ?? pickNum(stats, ['tackles', 'totalTackles', 'totTackles'], solo + astTackles);
  const tfl = pickNum(defense, ['tfl']) ?? pickNum(stats, ['tfl', 'tacklesForLoss', 'tackles_for_loss'], 0);
  const sacks = pickNum(defense, ['sacks']) ?? pickNum(stats, ['sacks', 'defSacks'], 0);
  const defIntFromNested = pickNum(defense, ['int', 'ints']);
  const defInt = defIntFromNested ?? pickNum(stats, ['defInt', 'interceptions', 'int'], 0);
  const cleanDefInt =
    defIntFromNested !== null
      ? defIntFromNested
      : passAtt > 10 && tackles < 3 && side !== 'DEF' && !['DB', 'CB', 'S', 'FS', 'SS', 'LB', 'ILB', 'OLB', 'DL', 'DE', 'DT'].includes(pos)
        ? 0
        : defInt;
  const pbu = pickNum(defense, ['pbu', 'pd']) ?? pickNum(stats, ['passesDefended', 'pbu', 'passBreakups', 'pd'], 0);
  const ff = pickNum(defense, ['ff']) ?? pickNum(stats, ['forcedFumbles', 'ff', 'fumblesForced'], 0);
  const fr = pickNum(defense, ['fr']) ?? pickNum(stats, ['fumblesRecovered', 'fr'], 0);
  const qbh = pickNum(defense, ['qbh']) ?? pickNum(stats, ['qbHurries', 'qbh'], 0);

  const fgm = pickNum(kicking, ['fgm']) ?? pickNum(stats, ['fgm', 'fgMade'], 0);
  const fga = pickNum(kicking, ['fga']) ?? pickNum(stats, ['fga', 'fgAtt'], 0);
  const fgLong = pickNum(kicking, ['fgLong', 'long']) ?? pickNum(stats, ['fgLong'], 0);
  const xpm = pickNum(kicking, ['xpm']) ?? pickNum(stats, ['xpm'], 0);
  const xpa = pickNum(kicking, ['xpa']) ?? pickNum(stats, ['xpa'], 0);
  const kickPts = pickNum(kicking, ['pts']) ?? fgm * 3 + xpm;
  const xpPct = xpa > 0 ? pctNull(xpm, xpa, 1) : null;

  const punts = pickNum(punting, ['punts', 'att']) ?? pickNum(stats, ['punts'], 0);
  const puntYds = pickNum(punting, ['yards', 'yds']) ?? pickNum(stats, ['puntYards', 'puntYds'], 0);
  const puntAvg = pickNum(punting, ['avg']) ?? (punts > 0 ? round(puntYds / punts, 1) : null);
  const puntsIn20 = pickNum(punting, ['in20']) ?? pickNum(stats, ['puntsIn20'], 0);
  const puntTb = pickNum(punting, ['tb']) ?? pickNum(stats, ['puntTb'], 0);
  const puntLong = pickNum(punting, ['long']) ?? pickNum(stats, ['puntLong'], 0);

  const kr = pickNum(returns, ['kr']) ?? pickNum(stats, ['kr'], 0);
  const krYds = pickNum(returns, ['krYards', 'krYds']) ?? pickNum(stats, ['krYards', 'krYds'], 0);
  const krTd = pickNum(returns, ['krTd']) ?? pickNum(stats, ['krTd'], 0);
  const pr = pickNum(returns, ['pr']) ?? pickNum(stats, ['pr'], 0);
  const prYds = pickNum(returns, ['prYards', 'prYds']) ?? pickNum(stats, ['prYards', 'prYds'], 0);
  const prTd = pickNum(returns, ['prTd']) ?? pickNum(stats, ['prTd'], 0);
  const returnYds = krYds + prYds;
  const kickRetAvg = kr > 0 ? round(krYds / kr, 1) : null;
  const puntRetAvg = pr > 0 ? round(prYds / pr, 1) : null;

  const havocPlays = round(tfl + sacks + cleanDefInt + ff + pbu, 1);
  const gamesDenom = gp > 0 ? gp : Math.max(1, totalGames);

  const passEff = passAtt > 0 ? computeNcaaPassEfficiency({ comp: passComp, att: passAtt, yards: passYds, td: passTd, int: passInt }) : null;
  const anya = passAtt > 0 ? computeAnyA({ att: passAtt, yards: passYds, td: passTd, int: passInt, sacks: sacked, sackYds: sackYdsLost }) : null;
  const compPct = passAtt > 0 ? pctNull(passComp, passAtt, 1) : null;
  const ypa = passAtt > 0 ? round(safeDiv(passYds, passAtt), 2) : null;

  const ypc = rushAtt > 0 ? round(safeDiv(rushYds, rushAtt), 2) : null;
  const ypr = receptions > 0 ? round(safeDiv(recYds, receptions), 1) : null;
  const totalTouches = rushAtt + receptions;
  const scrimmageYds = rushYds + recYds;
  const totalTds = passTd + rushTd + recTd + krTd + prTd;

  const rushSharePct = teamTotals.rushAtt > 0 ? pctNull(rushAtt, teamTotals.rushAtt, 1) : null;
  const rushYardSharePct = teamTotals.rushYds > 0 ? pctNull(rushYds, teamTotals.rushYds, 1) : null;
  const recSharePct = teamTotals.passComp > 0 ? pctNull(receptions, teamTotals.passComp, 1) : null;
  const recYardSharePct = teamTotals.passYds > 0 ? pctNull(recYds, teamTotals.passYds, 1) : null;
  const havocSharePct = teamTotals.defHavocPlays > 0 ? pctNull(havocPlays, teamTotals.defHavocPlays, 1) : null;

  // Determine primary unit
  let unit = 'OTHER';
  if (passAtt >= 10 || pos === 'QB') unit = 'QB';
  else if (['RB', 'FB', 'TB', 'HB'].includes(pos) || (rushAtt >= 15 && rushAtt >= receptions)) unit = 'RB';
  else if (['WR', 'TE', 'SB'].includes(pos) || receptions >= 5) unit = 'WR/TE';
  else if (side === 'DEF' || ['DL', 'DE', 'DT', 'NT', 'LB', 'ILB', 'OLB', 'MLB', 'DB', 'CB', 'S', 'FS', 'SS', 'SAF', 'EDGE'].includes(pos) || tackles >= 5 || havocPlays > 0) {
    unit = 'DEF';
  } else if (side === 'ST' || ['K', 'PK', 'P', 'LS'].includes(pos) || fga > 0 || punts > 0 || kr + pr > 0) {
    unit = 'ST';
  }

  // Consistency score from per-game logs if available
  let consistencyScore = null;
  if (Array.isArray(raw?.gameLogs) && raw.gameLogs.length >= 3) {
    const logVals = raw.gameLogs.map((l) => {
      if (unit === 'WR/TE') return num(l?.receiving?.yards, 0);
      if (unit === 'RB') return num(l?.rushing?.yards, 0) + num(l?.receiving?.yards, 0);
      if (unit === 'QB') return num(l?.passing?.yards, 0) + num(l?.rushing?.yards, 0);
      if (unit === 'DEF') return num(l?.defense?.tackles, 0) + num(l?.defense?.tfl, 0) * 2 + num(l?.defense?.sacks, 0) * 3;
      return num(l?.kicking?.pts, 0);
    });
    const avg = mean(logVals);
    const sd = stdDev(logVals);
    if (avg !== null && sd !== null && avg > 0) {
      consistencyScore = round(clamp(96 - (sd / Math.max(4, avg)) * 42, 20, 96), 1);
    }
  }

  return {
    id: raw?.id ?? raw?.playerId ?? raw?.name,
    name: raw?.name || raw?.fullName || 'Unknown',
    jersey: raw?.jersey ?? raw?.number ?? null,
    number: raw?.jersey ?? raw?.number ?? null,
    position: pos,
    side: side || (unit === 'DEF' ? 'DEF' : unit === 'ST' ? 'ST' : 'OFF'),
    unit,
    year: raw?.year || raw?.class || raw?.classYear || null,
    height: raw?.height || null,
    weight: raw?.weight || null,
    headshot: raw?.headshot ?? null,
    gp,
    // Passing
    passComp,
    passAtt,
    passYds,
    passTd,
    passInt,
    passLong,
    compPct,
    ypa,
    passEff,
    anya,
    tdIntRatio: passAtt > 0 ? round(passInt > 0 ? passTd / passInt : passTd, 2) : null,
    passYdsPerGame: passAtt > 0 ? round(passYds / gamesDenom, 1) : 0,
    // Rushing
    rushAtt,
    rushYds,
    rushTd,
    rushLong,
    ypc,
    rushYdsPerGame: round(rushYds / gamesDenom, 1),
    rushSharePct,
    rushYardSharePct,
    // Receiving
    receptions,
    recYds,
    recTd,
    targets,
    recLong,
    ypr,
    recYdsPerGame: round(recYds / gamesDenom, 1),
    recSharePct,
    recYardSharePct,
    // Scrimmage
    totalTouches,
    scrimmageYds,
    yardsPerTouch: totalTouches > 0 ? round(scrimmageYds / totalTouches, 2) : null,
    totalTds,
    // Defense
    tackles,
    solo,
    astTackles,
    tfl,
    sacks,
    defInt: cleanDefInt,
    pbu,
    ff,
    fr,
    qbh,
    havocPlays,
    havocPerGame: round(havocPlays / gamesDenom, 2),
    tacklesPerGame: round(tackles / gamesDenom, 1),
    havocSharePct,
    // Special Teams
    fgm,
    fga,
    fgLong,
    fgPct: fga > 0 ? pctNull(fgm, fga, 1) : null,
    xpm,
    xpa,
    xpPct,
    kickPts,
    punts,
    puntYds,
    puntAvg,
    puntsIn20,
    puntTb,
    puntLong,
    kr,
    krYds,
    krTd,
    pr,
    prYds,
    prTd,
    returnYds,
    kickRetAvg,
    puntRetAvg,
    consistencyScore,
  };
}

function fbBlend(items) {
  let wSum = 0;
  let total = 0;
  for (const [val, w] of items) {
    if (val !== null && val !== undefined && Number.isFinite(val) && w > 0) {
      total += val * w;
      wSum += w;
    }
  }
  return wSum > 0 ? clamp(total / wSum, 5, 99) : 45;
}

function fbShrink(score, rel) {
  return round(clamp(45 + (score - 45) * rel, 5, 99), 1);
}

/**
 * Attach multi-dimensional role-specific 5–6 pillar evaluations to every Football player
 * across QB, RB, WR/TE, DEF (with DL/LB/DB sub-role weighting), and ST (Kicker/Punter/Returner).
 */
export function attachFootballEvaluations(players) {
  if (!Array.isArray(players) || players.length === 0) return players;

  const evaluated = players.map((p) => {
    const unit = p.unit && p.unit !== 'OTHER' ? p.unit : 'DEF';
    const gp = Math.max(1, num(p.gp, 0));
    const rawGp = num(p.gp, 0);
    const pos = String(p.position || '').toUpperCase();

    let pillars = [];
    let weights = {};
    let limitedSample = false;
    let lensScores = {};

    if (unit === 'QB') {
      limitedSample = p.passAtt < 20;
      const rel = clamp(p.passAtt / 85, 0.30, 1.0);
      const intPct = p.passAtt > 0 ? pctNull(p.passInt, p.passAtt, 2) : null;
      const tdPct = p.passAtt > 0 ? pctNull(p.passTd, p.passAtt, 2) : null;
      const attPg = round(p.passAtt / gp, 1);

      const accuracy = fbShrink(
        p.compPct !== null ? clamp(50 + (p.compPct - 60) * 3.1, 10, 98) : 45,
        rel
      );
      const downfield = fbShrink(
        fbBlend([
          [p.anya !== null ? clamp(52 + (p.anya - 6.0) * 10.5, 10, 98) : null, 0.55],
          [p.ypa !== null ? clamp(52 + (p.ypa - 7.1) * 11.5, 10, 98) : null, 0.45],
        ]),
        rel
      );
      const tdProd = fbShrink(
        fbBlend([
          [clamp(44 + (p.passTd / gp) * 24, 12, 98), 0.60],
          [tdPct !== null ? clamp(48 + (tdPct - 4.8) * 8.5, 12, 98) : null, 0.40],
        ]),
        rel
      );
      const security = fbShrink(
        fbBlend([
          [intPct !== null ? clamp(62 + (2.6 - intPct) * 14.5, 12, 96) : null, 0.65],
          [p.tdIntRatio !== null ? clamp(46 + (p.tdIntRatio - 1.8) * 14, 15, 96) : null, 0.35],
        ]),
        rel
      );
      const rushing = round(
        fbBlend([
          [clamp(34 + num(p.rushYdsPerGame, 0) * 1.45, 22, 96), 0.60],
          [clamp(35 + num(p.rushTd, 0) * 11, 25, 96), 0.40],
        ]),
        1
      );
      const volume = round(
        fbBlend([
          [clamp(28 + num(p.passYdsPerGame, 0) * 0.25, 12, 96), 0.50],
          [clamp(28 + attPg * 2.1, 12, 95), 0.30],
          [clamp(30 + rawGp * 5.2, 18, 95), 0.20],
        ]),
        1
      );

      pillars = [
        { key: 'accuracy', label: 'Accuracy', score: accuracy, teamAvg: 50, rawDisplay: p.compPct !== null ? `${p.compPct}%` : '—', detail: `${p.passComp}/${p.passAtt} completions (${p.compPct ?? '—'}%)` },
        { key: 'downfield', label: 'Downfield Eff.', score: downfield, teamAvg: 50, rawDisplay: p.anya !== null ? `${p.anya} ANY/A` : `${p.ypa ?? '—'} YPA`, detail: `${p.ypa ?? '—'} YPA, ${p.anya ?? '—'} ANY/A, ${p.passEff ?? '—'} NCAA Eff.` },
        { key: 'tdProd', label: 'TD Production', score: tdProd, teamAvg: 50, rawDisplay: `${p.passTd} TD`, detail: `${p.passTd} pass TDs (${round(p.passTd / gp, 2)}/G, ${tdPct ?? '—'}% TD rate)` },
        { key: 'security', label: 'Ball Security', score: security, teamAvg: 50, rawDisplay: intPct !== null ? `${intPct}% INT` : `${p.passInt} INT`, detail: `${p.passInt} INT (${intPct ?? '—'}% INT rate, ${p.tdIntRatio ?? '—'} TD:INT)` },
        { key: 'rushing', label: 'Rush Threat', score: rushing, teamAvg: 50, rawDisplay: `${p.rushYds} yds · ${p.rushTd} TD`, detail: `${p.rushYds} rush yds (${p.rushYdsPerGame} YPG), ${p.rushTd} rush TDs` },
        { key: 'volume', label: 'Command', score: volume, teamAvg: 50, rawDisplay: `${p.passYdsPerGame} YPG`, detail: `${formatInt(p.passYds)} pass yds across ${rawGp} GP (${attPg} att/G)` },
      ];
      weights = { accuracy: 0.20, downfield: 0.24, tdProd: 0.18, security: 0.18, rushing: 0.08, volume: 0.12 };
      lensScores = {
        allAround: 0,
        passing: round((accuracy + downfield + tdProd) / 3, 1),
        efficiency: round(0.55 * downfield + 0.45 * security, 1),
        rushing,
        ballSecurity: security,
      };
    } else if (unit === 'RB') {
      limitedSample = p.totalTouches < 15;
      const rel = clamp(p.totalTouches / 55, 0.30, 1.0);
      const tdPerG = round(p.totalTds / gp, 2);
      const scrimYpg = round(p.scrimmageYds / gp, 1);

      const explosiveness = fbShrink(
        fbBlend([
          [p.ypc !== null ? clamp(48 + (p.ypc - 4.3) * 16.5, 12, 98) : null, 0.72],
          [p.rushLong !== null ? clamp(36 + p.rushLong * 0.9, 20, 96) : null, 0.28],
        ]),
        rel
      );
      const workload = round(
        fbBlend([
          [p.rushSharePct !== null ? clamp(30 + p.rushSharePct * 1.45, 14, 97) : null, 0.55],
          [clamp(28 + (p.rushAtt / gp) * 3.6, 12, 97), 0.45],
        ]),
        1
      );
      const finishing = fbShrink(
        fbBlend([
          [clamp(34 + tdPerG * 46, 16, 98), 0.65],
          [p.totalTouches > 0 ? clamp(38 + (p.totalTds / p.totalTouches) * 520, 18, 96) : null, 0.35],
        ]),
        rel
      );
      const versatility = round(
        fbBlend([
          [clamp(28 + (p.receptions / gp) * 20, 16, 96), 0.45],
          [clamp(28 + num(p.recYdsPerGame, 0) * 2.1, 16, 96), 0.35],
          [p.returnYds > 0 ? clamp(52 + p.returnYds * 0.2, 50, 92) : null, 0.20],
        ]),
        1
      );
      const production = round(
        fbBlend([
          [clamp(26 + scrimYpg * 0.68, 12, 98), 0.65],
          [p.yardsPerTouch !== null ? clamp(46 + (p.yardsPerTouch - 4.6) * 13, 15, 96) : null, 0.35],
        ]),
        1
      );

      pillars = [
        { key: 'explosiveness', label: 'Explosiveness', score: explosiveness, teamAvg: 50, rawDisplay: `${p.ypc ?? '—'} YPC`, detail: `${p.ypc ?? '—'} yds/carry${p.rushLong ? `, long of ${p.rushLong} yds` : ''}` },
        { key: 'workload', label: 'Workload', score: workload, teamAvg: 50, rawDisplay: p.rushSharePct !== null ? `${p.rushSharePct}% Share` : `${p.rushAtt} Att`, detail: `${p.rushAtt} carries (${round(p.rushAtt / gp, 1)}/G, ${p.rushSharePct ?? '—'}% of team carries)` },
        { key: 'finishing', label: 'TD Finishing', score: finishing, teamAvg: 50, rawDisplay: `${p.totalTds} TDs`, detail: `${p.rushTd} rush TD, ${p.recTd} rec TD (${tdPerG} TDs/G)` },
        { key: 'versatility', label: 'Versatility', score: versatility, teamAvg: 50, rawDisplay: `${p.receptions} rec · ${p.recYds} yds`, detail: `${p.receptions} catches for ${p.recYds} yds${p.returnYds > 0 ? ` + ${p.returnYds} ret yds` : ''}` },
        { key: 'production', label: 'Total Output', score: production, teamAvg: 50, rawDisplay: `${scrimYpg} YPG`, detail: `${formatInt(p.scrimmageYds)} scrimmage yds (${p.yardsPerTouch ?? '—'} yds/touch)` },
      ];
      weights = { explosiveness: 0.26, workload: 0.22, finishing: 0.20, versatility: 0.14, production: 0.18 };
      lensScores = {
        allAround: 0,
        rushing: round(0.55 * explosiveness + 0.45 * workload, 1),
        efficiency: explosiveness,
        versatility,
        scoring: finishing,
      };
    } else if (unit === 'WR/TE') {
      limitedSample = p.receptions < 5;
      const rel = clamp(p.receptions / 20, 0.30, 1.0);
      const recPg = round(p.receptions / gp, 1);

      const explosiveness = fbShrink(
        fbBlend([
          [p.ypr !== null ? clamp(48 + (p.ypr - 11.8) * 6.5, 14, 98) : null, 0.70],
          [p.recLong !== null ? clamp(36 + p.recLong * 0.85, 20, 96) : null, 0.30],
        ]),
        rel
      );
      const share = round(
        fbBlend([
          [p.recYardSharePct !== null ? clamp(28 + p.recYardSharePct * 2.3, 14, 97) : null, 0.60],
          [p.recSharePct !== null ? clamp(28 + p.recSharePct * 2.4, 14, 97) : null, 0.40],
        ]),
        1
      );
      const volume = round(
        fbBlend([
          [clamp(26 + recPg * 13.5, 14, 97), 0.45],
          [clamp(26 + num(p.recYdsPerGame, 0) * 0.92, 14, 97), 0.55],
        ]),
        1
      );
      const tdConv = fbShrink(
        fbBlend([
          [clamp(34 + (p.recTd / gp) * 65, 16, 98), 0.65],
          [p.receptions > 0 ? clamp(40 + (p.recTd / p.receptions) * 260, 18, 96) : null, 0.35],
        ]),
        rel
      );
      const consistency = round(
        fbBlend([
          [p.consistencyScore !== null ? p.consistencyScore : clamp(40 + rawGp * 3.8, 22, 84), 0.65],
          [p.returnYds > 0 ? clamp(58 + p.returnYds * 0.14, 52, 95) : clamp(38 + rawGp * 3.5, 25, 86), 0.35],
        ]),
        1
      );

      pillars = [
        { key: 'explosiveness', label: 'Explosiveness', score: explosiveness, teamAvg: 50, rawDisplay: `${p.ypr ?? '—'} YPR`, detail: `${p.ypr ?? '—'} yds/rec${p.recLong ? `, long of ${p.recLong} yds` : ''}` },
        { key: 'share', label: 'Target Share', score: share, teamAvg: 50, rawDisplay: p.recYardSharePct !== null ? `${p.recYardSharePct}% Yds` : `${p.receptions} Rec`, detail: `${p.recYardSharePct ?? '—'}% of pass yds, ${p.recSharePct ?? '—'}% of receptions` },
        { key: 'volume', label: 'Volume', score: volume, teamAvg: 50, rawDisplay: `${p.recYdsPerGame} YPG`, detail: `${p.receptions} catches (${recPg}/G) for ${p.recYds} yds` },
        { key: 'tdConv', label: 'TD Conversion', score: tdConv, teamAvg: 50, rawDisplay: `${p.recTd} TD`, detail: `${p.recTd} receiving TDs across ${p.receptions} receptions` },
        { key: 'consistency', label: 'Reliability', score: consistency, teamAvg: 50, rawDisplay: p.returnYds > 0 ? `${rawGp} GP · ${p.returnYds} Ret` : `${rawGp} GP`, detail: `${rawGp} games played${p.consistencyScore !== null ? `, ${p.consistencyScore} weekly steadiness` : ''}${p.returnYds > 0 ? `, +${p.returnYds} return yds` : ''}` },
      ];
      weights = { explosiveness: 0.24, share: 0.24, volume: 0.22, tdConv: 0.16, consistency: 0.14 };
      lensScores = {
        allAround: 0,
        receiving: round(0.45 * volume + 0.35 * share + 0.20 * explosiveness, 1),
        explosiveness,
        scoring: tdConv,
        consistency,
      };
    } else if (unit === 'ST') {
      const isPunter = p.punts >= 5 && p.fga === 0;
      const isReturner = p.fga === 0 && p.punts === 0 && (p.kr + p.pr) > 0;
      limitedSample = p.fga < 3 && p.punts < 5 && (p.kr + p.pr) < 3 && p.xpa < 5;

      const fgAcc = p.fga > 0 ? round(clamp(46 + (num(p.fgPct, 65) - 70) * 1.9, 15, 98), 1) : isPunter ? round(clamp(46 + (num(p.puntAvg, 40) - 40) * 5.2, 20, 98), 1) : 45;
      const range = p.fga > 0
        ? round(clamp(42 + Math.max(0, num(p.fgLong, 30) - 30) * 2.1, 20, 97), 1)
        : isPunter
          ? round(clamp(42 + Math.max(0, num(p.puntLong, 42) - 42) * 1.8, 20, 98), 1)
          : round(clamp(45 + num(p.kickRetAvg, 18) * 1.6, 25, 92), 1);
      const xpRel = p.xpa > 0
        ? round(clamp(45 + (num(p.xpPct, 90) - 88) * 4.2, 15, 98), 1)
        : isPunter
          ? round(clamp(42 + pctNull(p.puntsIn20, p.punts, 1) * 1.25, 20, 98), 1)
          : 50;
      const puntingScore = p.punts > 0
        ? round(
            fbBlend([
              [clamp(46 + (num(p.puntAvg, 40) - 40) * 5.8, 18, 99), 0.60],
              [clamp(40 + pctNull(p.puntsIn20, p.punts, 1) * 1.2, 20, 98), 0.40],
            ]),
            1
          )
        : 45;
      const returnImpact = isReturner
        ? round(clamp(42 + p.returnYds * 0.16 + (p.krTd + p.prTd) * 24, 25, 96), 1)
        : p.fga > 0
          ? round(clamp(38 + (p.kickPts / gp) * 7.2, 20, 96), 1)
          : round(clamp(45 + p.punts * 0.8, 25, 92), 1);

      pillars = [
        { key: 'fgAcc', label: isPunter ? 'Gross Avg' : 'FG Accuracy', score: fgAcc, teamAvg: 50, rawDisplay: isPunter ? `${p.puntAvg ?? '—'} avg` : p.fga > 0 ? `${p.fgm}/${p.fga} (${p.fgPct}%)` : '—', detail: isPunter ? `${p.punts} punts averaging ${p.puntAvg ?? '—'} yds` : `${p.fgm}/${p.fga} FG (${p.fgPct ?? '—'}%)` },
        { key: 'range', label: 'Range / Power', score: range, teamAvg: 50, rawDisplay: isPunter ? `${p.puntLong} yd Long` : p.fgLong > 0 ? `${p.fgLong} yd Long` : '—', detail: isPunter ? `Longest punt ${p.puntLong} yds` : `Long field goal of ${p.fgLong} yds` },
        { key: 'xpRel', label: isPunter ? 'Pin Inside 20' : 'XP Reliability', score: xpRel, teamAvg: 50, rawDisplay: isPunter ? `${p.puntsIn20} In20` : p.xpa > 0 ? `${p.xpm}/${p.xpa} (${p.xpPct}%)` : '—', detail: isPunter ? `${p.puntsIn20} of ${p.punts} punts downed inside the 20 (${pctNull(p.puntsIn20, p.punts, 1) ?? 0}%)` : `${p.xpm}/${p.xpa} extra points (${p.xpPct ?? '—'}%)` },
        { key: 'punting', label: 'Field Pos.', score: puntingScore, teamAvg: 50, rawDisplay: p.punts > 0 ? `${p.puntAvg} avg · ${p.puntsIn20} I20` : 'Kicking Role', detail: p.punts > 0 ? `${p.puntYds} punt yds, ${p.puntsIn20} In20, ${p.puntTb} TB` : 'Primary placekicking assignment' },
        { key: 'returns', label: isReturner ? 'Return Impact' : 'Scoring Vol.', score: returnImpact, teamAvg: 50, rawDisplay: isReturner ? `${p.returnYds} Ret Yds` : `${p.kickPts} Pts`, detail: isReturner ? `${p.kr} KR (${p.krYds} yds), ${p.pr} PR (${p.prYds} yds)` : `${p.kickPts} total kicking points (${round(p.kickPts / gp, 1)}/G)` },
      ];
      weights = isPunter
        ? { fgAcc: 0.30, range: 0.22, xpRel: 0.22, punting: 0.22, returns: 0.04 }
        : isReturner
          ? { fgAcc: 0.05, range: 0.25, xpRel: 0.10, punting: 0.05, returns: 0.55 }
          : { fgAcc: 0.36, range: 0.22, xpRel: 0.22, punting: 0.04, returns: 0.16 };
      lensScores = {
        allAround: 0,
        kicking: round((fgAcc + range + xpRel) / 3, 1),
        punting: puntingScore,
        returns: returnImpact,
      };
    } else {
      // DEF (sub-position aware: DL/EDGE vs LB vs DB)
      limitedSample = p.tackles < 6 && p.havocPlays < 2;
      const rel = clamp((p.tackles + p.havocPlays * 2.5) / 28, 0.32, 1.0);
      const isDl = ['DL', 'DE', 'DT', 'NT', 'EDGE'].includes(pos);
      const isDb = ['DB', 'CB', 'S', 'FS', 'SS', 'SAF'].includes(pos);
      const takeaways = p.defInt + p.ff + p.fr;
      const soloRatio = p.tackles > 0 ? pctNull(p.solo, p.tackles, 0) : 50;

      const passRush = fbShrink(
        clamp(32 + (p.sacks / gp) * 95 + (p.qbh / gp) * 32, 18, 98),
        rel
      );
      const backfield = fbShrink(
        clamp(32 + (p.tfl / gp) * 62 + p.tfl * 1.4, 18, 98),
        rel
      );
      const coverage = fbShrink(
        clamp(32 + ((p.defInt * 2 + p.pbu) / gp) * 58, 18, 98),
        rel
      );
      const turnovers = fbShrink(
        clamp(34 + takeaways * 16 + (takeaways / gp) * 40, 20, 98),
        rel
      );
      const tackling = round(
        fbBlend([
          [clamp(28 + num(p.tacklesPerGame, 0) * 9.8, 14, 98), 0.78],
          [clamp(35 + (num(soloRatio, 50) - 45) * 1.2, 20, 92), 0.22],
        ]),
        1
      );
      const havoc = round(
        fbBlend([
          [clamp(30 + num(p.havocPerGame, 0) * 42, 16, 98), 0.60],
          [p.havocSharePct !== null ? clamp(32 + p.havocSharePct * 4.5, 18, 98) : null, 0.40],
        ]),
        1
      );

      pillars = [
        { key: 'passRush', label: 'Pass Rush', score: passRush, teamAvg: 50, rawDisplay: `${p.sacks} SCK · ${p.qbh} QBH`, detail: `${p.sacks} sacks and ${p.qbh} QB hurries across ${rawGp} GP` },
        { key: 'backfield', label: 'Backfield TFL', score: backfield, teamAvg: 50, rawDisplay: `${p.tfl} TFL`, detail: `${p.tfl} tackles for loss (${round(p.tfl / gp, 2)}/G)` },
        { key: 'coverage', label: 'Coverage', score: coverage, teamAvg: 50, rawDisplay: `${p.defInt} INT · ${p.pbu} PBU`, detail: `${p.defInt} interceptions and ${p.pbu} pass breakups` },
        { key: 'turnovers', label: 'Takeaways', score: turnovers, teamAvg: 50, rawDisplay: `${takeaways} Total`, detail: `${p.defInt} INT, ${p.ff} FF, ${p.fr} FR` },
        { key: 'tackling', label: 'Tackling', score: tackling, teamAvg: 50, rawDisplay: `${p.tacklesPerGame}/G (${p.tackles})`, detail: `${p.tackles} total tackles (${p.solo} solo, ${p.astTackles} ast)` },
        { key: 'havoc', label: 'Havoc Share', score: havoc, teamAvg: 50, rawDisplay: `${p.havocPlays} (${p.havocSharePct ?? '—'}%)`, detail: `${p.havocPlays} havoc plays (${p.havocPerGame}/G, ${p.havocSharePct ?? '—'}% of team havoc)` },
      ];
      weights = isDl
        ? { passRush: 0.28, backfield: 0.26, coverage: 0.04, turnovers: 0.10, tackling: 0.12, havoc: 0.20 }
        : isDb
          ? { passRush: 0.04, backfield: 0.08, coverage: 0.30, turnovers: 0.22, tackling: 0.20, havoc: 0.16 }
          : { passRush: 0.14, backfield: 0.20, coverage: 0.14, turnovers: 0.14, tackling: 0.22, havoc: 0.16 };
      lensScores = {
        allAround: 0,
        passRush: round(0.6 * passRush + 0.4 * backfield, 1),
        runStop: round(0.55 * tackling + 0.45 * backfield, 1),
        coverage: round(0.6 * coverage + 0.4 * turnovers, 1),
        havoc,
      };
    }

    let overallRaw = 0;
    for (const pil of pillars) {
      overallRaw += pil.score * (weights[pil.key] || 0);
    }
    const overallIndex = round(clamp(limitedSample ? Math.min(overallRaw, 58) : overallRaw, 5, 99), 1);
    lensScores.allAround = overallIndex;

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
      .filter((x) => (weights[x.key] || 0) >= 0.10 && x.score < 56)
      .sort((a, b) => a.score - b.score)
      .slice(0, 2)
      .map((x) => ({ label: x.label, value: `${Math.round(x.score)}/100 · ${x.rawDisplay}`, detail: x.detail }));

    p.evaluation = {
      roleGroup: unit,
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

  // Pass 2: Compute per-unit teamAvg for each pillar
  const byUnit = new Map();
  for (const p of evaluated) {
    const u = p.evaluation.roleGroup;
    if (!byUnit.has(u)) byUnit.set(u, []);
    byUnit.get(u).push(p);
  }
  for (const [, group] of byUnit.entries()) {
    const qual = group.filter((p) => p.evaluation.tier !== 'Limited Sample');
    const pool = qual.length >= 2 ? qual : group;
    const keys = group[0]?.evaluation?.pillars.map((pl) => pl.key) || [];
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
  }

  return evaluated;
}

/**
 * Summarize a subset of enriched football games (used for season totals and situational splits).
 */
function summarizeFootballGames(enrichedGames) {
  const n = enrichedGames.length;
  if (n === 0) {
    return {
      offYpp: null,
      defYpp: null,
      netYpp: null,
      offYardsPerGame: null,
      defYardsPerGame: null,
      offEpaPerPlay: null,
      defEpaPerPlay: null,
      netEpaPerPlay: null,
      offSuccessRate: null,
      defSuccessRate: null,
      defHavocRate: null,
      turnoverMargin: 0,
      turnoverMarginPerGame: 0,
      thirdDownPct: null,
      oppThirdDownPct: null,
      redZoneTdPct: null,
      redZoneScorePct: null,
    };
  }

  const usdYds = sum(enrichedGames, (g) => g.usd.totalYds);
  const usdPlays = sum(enrichedGames, (g) => g.usd.plays);
  const oppYds = sum(enrichedGames, (g) => g.opp.totalYds);
  const oppPlays = sum(enrichedGames, (g) => g.opp.plays);

  const offYpp = safeDivNull(usdYds, usdPlays);
  const defYpp = safeDivNull(oppYds, oppPlays);
  const netYpp = offYpp !== null && defYpp !== null ? round(offYpp - defYpp, 2) : null;

  const offEpaPerPlay = mean(enrichedGames, (g) => g.metrics.offEpaPerPlay);
  const defEpaPerPlay = mean(enrichedGames, (g) => g.metrics.defEpaPerPlay);
  const netEpaPerPlay = offEpaPerPlay !== null && defEpaPerPlay !== null ? round(offEpaPerPlay - defEpaPerPlay, 3) : null;

  const offSuccessRate = mean(enrichedGames, (g) => g.metrics.offSuccessRate);
  const defSuccessRate = mean(enrichedGames, (g) => g.metrics.defSuccessRate);

  const usdThirdConv = sum(enrichedGames, (g) => g.usd.thirdConv);
  const usdThirdAtt = sum(enrichedGames, (g) => g.usd.thirdAtt);
  const oppThirdConv = sum(enrichedGames, (g) => g.opp.thirdConv);
  const oppThirdAtt = sum(enrichedGames, (g) => g.opp.thirdAtt);

  const rzTd = sum(enrichedGames, (g) => g.usd.redZoneTd);
  const rzScores = sum(enrichedGames, (g) => g.usd.redZoneScores);
  const rzAtt = sum(enrichedGames, (g) => g.usd.redZoneAtt);

  const toMargin = sum(enrichedGames, (g) => g.metrics.turnoverMargin);
  const totalHavoc = sum(enrichedGames, (g) => g.metrics.defHavocPlays);
  const havocOppPlays = sum(enrichedGames, (g) => (g.metrics.defHavocPlays !== null ? g.opp.plays : null));

  const ydsGames = enrichedGames.filter((g) => g.usd.totalYds !== null).length;
  const oppYdsGames = enrichedGames.filter((g) => g.opp.totalYds !== null).length;

  return {
    offYpp: offYpp !== null ? round(offYpp, 2) : null,
    defYpp: defYpp !== null ? round(defYpp, 2) : null,
    netYpp,
    offYardsPerGame: ydsGames > 0 ? round(usdYds / ydsGames, 1) : null,
    defYardsPerGame: oppYdsGames > 0 ? round(oppYds / oppYdsGames, 1) : null,
    offEpaPerPlay: offEpaPerPlay !== null ? round(offEpaPerPlay, 3) : null,
    defEpaPerPlay: defEpaPerPlay !== null ? round(defEpaPerPlay, 3) : null,
    netEpaPerPlay,
    offSuccessRate: offSuccessRate !== null ? round(offSuccessRate, 1) : null,
    defSuccessRate: defSuccessRate !== null ? round(defSuccessRate, 1) : null,
    defHavocRate: havocOppPlays > 0 ? pctNull(totalHavoc, havocOppPlays, 1) : null,
    turnoverMargin: round(toMargin, 0),
    turnoverMarginPerGame: round(toMargin / n, 2),
    thirdDownPct: usdThirdAtt > 0 ? pctNull(usdThirdConv, usdThirdAtt, 1) : null,
    oppThirdDownPct: oppThirdAtt > 0 ? pctNull(oppThirdConv, oppThirdAtt, 1) : null,
    redZoneTdPct: rzAtt > 0 ? pctNull(rzTd, rzAtt, 1) : null,
    redZoneScorePct: rzAtt > 0 ? pctNull(rzScores, rzAtt, 1) : null,
  };
}

/**
 * Generate 3–6 sharp, data-backed football coaching insights.
 */
function generateFootballInsights(summary, splits, passRun, momentum, playerProfiles) {
  const insights = [];

  if (summary.record.games === 0) {
    return [
      createInsight({
        id: 'fb-no-games',
        category: 'Overview',
        severity: 'neutral',
        title: 'Season Not Yet Underway',
        summary: 'No completed games are available for this season filter yet.',
      }),
    ];
  }

  // 1. Net YPP & EPA efficiency identity
  if (summary.efficiency.netYpp !== null) {
    const netYpp = summary.efficiency.netYpp;
    const severity = netYpp >= 0.8 ? 'strength' : netYpp <= -0.5 ? 'warning' : 'neutral';
    insights.push(
      createInsight({
        id: 'fb-net-ypp',
        category: 'Play Efficiency',
        severity,
        title: netYpp >= 0.8 ? 'Strong Per-Play Margin' : netYpp <= -0.5 ? 'Per-Play Efficiency Deficit' : 'Balanced Per-Play Profile',
        metric: 'Net YPP',
        value: `${netYpp >= 0 ? '+' : ''}${netYpp.toFixed(2)}`,
        summary: `South Dakota averages ${summary.efficiency.offYpp} yards/play while holding opponents to ${summary.efficiency.defYpp} YPP (${netYpp >= 0 ? '+' : ''}${netYpp.toFixed(2)} net).`,
        detail:
          summary.efficiency.netEpaPerPlay !== null
            ? `Estimated Net EPA/Play stands at ${summary.efficiency.netEpaPerPlay >= 0 ? '+' : ''}${summary.efficiency.netEpaPerPlay.toFixed(3)} with an offensive success rate of ${summary.efficiency.offSuccessRate ?? '—'}%.`
            : '',
        action:
          netYpp < 0.3
            ? 'Use early-down play-action and perimeter screens to stay ahead of the chains and raise 1st-down efficiency.'
            : 'Keep play-calling balanced so opposing MVFC fronts cannot key on one phase.',
      })
    );
  }

  // 2. Defensive Havoc Identity
  if (summary.havoc.defHavocRate !== null) {
    const hr = summary.havoc.defHavocRate;
    const severity = hr >= 14 ? 'strength' : hr < 9 ? 'opportunity' : 'neutral';
    const topHavoc = playerProfiles.havocLeaders[0];
    insights.push(
      createInsight({
        id: 'fb-havoc',
        category: 'Defensive Havoc',
        severity,
        title: hr >= 14 ? 'High Defensive Havoc Rate' : hr < 9 ? 'Havoc Rate Below MVFC Average' : 'Steady Defensive Disruption',
        metric: 'Havoc Rate',
        value: `${hr.toFixed(1)}%`,
        summary: `South Dakota's defense disrupts ${hr.toFixed(1)}% of opponent snaps (${summary.havoc.totalHavocPlays} havoc plays: ${summary.havoc.sacks} sacks, ${summary.havoc.tfl} TFL, ${summary.havoc.interceptions} INT, ${summary.havoc.pbu} PBU, ${summary.havoc.forcedFumbles} FF).`,
        detail: topHavoc
          ? `${topHavoc.name} leads the defense with ${topHavoc.havocPlays} havoc plays (${topHavoc.havocPerGame}/game).`
          : '',
        action:
          hr < 10
            ? 'Mix in simulated pressures and stunts on 2nd-and-medium to create more negative plays.'
            : 'Pair pass-rush pressure with tighter coverage on 3rd-and-long.',
      })
    );
  }

  // 3. Pass vs Run Identity & ANY/A
  if (passRun.usd.rushYpc !== null && passRun.usd.passYpa !== null) {
    const rushHeavy = (passRun.usd.rushSharePlays ?? 50) >= 54;
    const anya = passRun.usd.anya;
    const severity = (anya !== null && anya >= 7.0) || passRun.usd.rushYpc >= 4.8 ? 'strength' : 'opportunity';
    insights.push(
      createInsight({
        id: 'fb-pass-run',
        category: 'Offensive Balance',
        severity,
        title: rushHeavy ? 'Run-First Offensive Balance' : 'Pass-First Offensive Balance',
        metric: anya !== null ? 'Pass ANY/A' : 'Rush YPC',
        value: anya !== null ? `${anya.toFixed(2)}` : `${passRun.usd.rushYpc.toFixed(2)}`,
        summary: `USD runs on ${passRun.usd.rushSharePlays ?? '—'}% of snaps (${passRun.usd.rushYpc} YPC) and averages ${passRun.usd.passYpa} YPA passing${anya !== null ? ` (${anya} ANY/A, ${passRun.usd.passEfficiency} pass rating)` : ''}.`,
        detail:
          passRun.opp.rushYpc !== null
            ? `Defensively, USD allows ${passRun.opp.rushYpc} YPC on the ground and ${passRun.opp.passYpa ?? '—'} YPA passing.`
            : '',
        action:
          passRun.usd.rushYpc >= 4.6 && (passRun.usd.passYpa ?? 0) >= 7.5
            ? 'Continue pairing inside zone runs with vertical play-action throws.'
            : passRun.usd.rushYpc < 3.8
              ? 'Use quick-game throws and RPOs to lighten crowded boxes.'
              : 'Attack intermediate seams on early downs to raise yards per pass attempt.',
      })
    );
  }

  // 4. Red Zone & Finishing Drives
  if (summary.redZone.usdTdPct !== null) {
    const tdPct = summary.redZone.usdTdPct;
    const severity = tdPct >= 65 ? 'strength' : tdPct < 52 ? 'warning' : 'neutral';
    insights.push(
      createInsight({
        id: 'fb-redzone',
        category: 'Red Zone',
        severity,
        title: tdPct >= 65 ? 'Strong Red-Zone Touchdown Rate' : tdPct < 52 ? 'Red-Zone Touchdown Gap' : 'Steady Red-Zone Scoring',
        metric: 'RZ TD%',
        value: `${tdPct.toFixed(1)}%`,
        summary: `USD converts ${tdPct.toFixed(1)}% of red-zone trips into touchdowns (${summary.redZone.usdScorePct ?? '—'}% overall scoring rate${summary.redZone.pointsPerRedZoneTrip !== null ? `, ${summary.redZone.pointsPerRedZoneTrip} pts/trip` : ''}).`,
        detail:
          summary.redZone.oppTdPct !== null
            ? `Opponents convert ${summary.redZone.oppTdPct}% of red-zone trips into touchdowns against USD.`
            : '',
        action:
          tdPct < 55
            ? 'Lean on high-percentage short-yardage and tight-end concepts inside the 10-yard line.'
            : 'Keep goal-line execution clean and avoid penalties inside the 20.',
      })
    );
  }

  // 5. Turnover Margin & Pythagorean Win Expectancy
  const luck = summary.pythagorean.luckDelta;
  const toMargin = summary.turnovers.margin;
  if (summary.record.games >= 3) {
    const severity = toMargin >= 4 ? 'strength' : toMargin <= -4 ? 'warning' : Math.abs(luck) >= 1.5 ? 'opportunity' : 'neutral';
    insights.push(
      createInsight({
        id: 'fb-turnovers-pyth',
        category: 'Turnovers & Expected Wins',
        severity,
        title:
          toMargin >= 4
            ? 'Positive Turnover Margin'
            : toMargin <= -4
              ? 'Turnover Margin Deficit'
              : luck <= -1.0
                ? 'Scoring Margin Stronger Than Record'
                : 'Record Matches Scoring Margin',
        metric: 'TO Margin',
        value: `${toMargin >= 0 ? '+' : ''}${toMargin}`,
        summary: `USD sits at ${toMargin >= 0 ? '+' : ''}${toMargin} in turnovers (${summary.turnovers.takeaways} takeaways vs ${summary.turnovers.giveaways} giveaways). Pythagorean expectation projects ${summary.pythagorean.expectedWins} wins vs ${summary.record.wins} actual (${luck >= 0 ? '+' : ''}${luck} diff).`,
        detail: `Turnover-adjusted win projection is ${summary.pythagorean.luckAdjustedWins} wins across ${summary.record.games} games.`,
        action:
          toMargin < 0
            ? 'Protect the ball in traffic and take safer checkdowns on 3rd-and-long.'
            : 'Keep ball security clean while continuing to pressure opposing ball carriers.',
      })
    );
  }

  // 6. DakotaDome Home vs Road split or Momentum
  if (splits.home.games >= 2 && splits.away.games >= 2) {
    const homeMargin = splits.home.avgDiff;
    const awayMargin = splits.away.avgDiff;
    const delta = round(homeMargin - awayMargin, 1);
    if (Math.abs(delta) >= 7) {
      insights.push(
        createInsight({
          id: 'fb-home-road',
          category: 'Home vs. Road',
          severity: delta > 0 ? 'opportunity' : 'strength',
          title: delta > 0 ? 'Stronger Margin at the DakotaDome' : 'Strong Road Performance',
          metric: 'Home/Away Δ',
          value: `${delta >= 0 ? '+' : ''}${delta} ppg`,
          summary: `South Dakota posts a ${homeMargin >= 0 ? '+' : ''}${homeMargin} ppg margin at home (${splits.home.label}) compared to ${awayMargin >= 0 ? '+' : ''}${awayMargin} ppg on the road (${splits.away.label}).`,
          detail: `Home Net YPP: ${splits.home.netYpp ?? '—'} vs Road Net YPP: ${splits.away.netYpp ?? '—'}.`,
          action: delta > 0 ? 'Simplify cadence and scripted opening drives for loud MVFC road venues.' : 'Carry road execution discipline into upcoming away matchups.',
        })
      );
    }
  } else if (momentum.netYppTrend.n >= 4 && Math.abs(momentum.netYppTrend.slope) >= 0.15) {
    const rising = momentum.netYppTrend.slope > 0;
    insights.push(
      createInsight({
        id: 'fb-momentum',
        category: 'Season Trend',
        severity: rising ? 'strength' : 'warning',
        title: rising ? 'Rising Late-Season Efficiency' : 'Recent Efficiency Dip',
        metric: 'YPP Trend',
        value: `${rising ? '+' : ''}${momentum.netYppTrend.slope.toFixed(2)}/gm`,
        summary: `Net Yards/Play is trending ${rising ? 'upward' : 'downward'} at ${rising ? '+' : ''}${momentum.netYppTrend.slope.toFixed(2)} yards/play per game across ${momentum.netYppTrend.n} games.`,
        action: rising ? 'Stay consistent with recent play-calling balance.' : 'Review tendencies from the last 3 games to counter opponent adjustments.',
      })
    );
  }

  return insights.slice(0, 6);
}

/**
 * Main Football Analytics Entry Point.
 *
 * @param {object} dataset - Raw football.json dataset (single or multi-season).
 * @param {object} [options]
 * @param {string|null} [options.season] - Season key to analyze (defaults to latest).
 * @param {string} [options.split='all'] - Optional filter: 'all' | 'conference' | 'home' | 'away'.
 * @returns {object} Comprehensive football analytics report.
 */
export function analyzeFootball(dataset, { season = null, split = 'all' } = {}) {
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

  // Enrich each completed game with advanced metrics
  const enrichedGames = completedRaw.map((game, idx) => {
    const scores = getGameScores(game);
    const result = getGameResult(game);
    const usd = extractSideBox(game, 'usd');
    const opp = extractSideBox(game, 'opp');

    const offYpp = safeDivNull(usd.totalYds, usd.plays);
    const defYpp = safeDivNull(opp.totalYds, opp.plays);
    const netYpp = offYpp !== null && defYpp !== null ? round(offYpp - defYpp, 2) : null;

    const offEpaPerPlay = computeEpaPerPlayProxy({ points: scores.usd, ...usd });
    const defEpaPerPlay = computeEpaPerPlayProxy({ points: scores.opp, ...opp });
    const netEpaPerPlay = offEpaPerPlay !== null && defEpaPerPlay !== null ? round(offEpaPerPlay - defEpaPerPlay, 3) : null;

    const offSuccessRate = computeSuccessRateProxy(usd);
    const defSuccessRate = computeSuccessRateProxy(opp);

    const offExplosiveness = computeExplosivenessIndex(usd);
    const defExplosiveness = computeExplosivenessIndex(opp);

    // Defensive Havoc = TFL + Sacks + INT (taken) + FF + PBU
    // Prefer USD defensive INT if provided, else opponent interceptions thrown
    const defIntTaken = usd.defInt ?? opp.passInt ?? null;
    const defSacks = usd.sacks ?? opp.sacksAllowed ?? null;
    const hasAnyHavocField = [usd.tfl, defSacks, defIntTaken, usd.ff, usd.pbu].some((v) => v !== null);
    const defHavocPlays = hasAnyHavocField
      ? round(num(usd.tfl, 0) + num(defSacks, 0) + num(defIntTaken, 0) + num(usd.ff, 0) + num(usd.pbu, 0), 1)
      : null;
    const front7Havoc = hasAnyHavocField ? round(num(usd.tfl, 0) + num(defSacks, 0) + num(usd.ff, 0), 1) : null;
    const secondaryHavoc = hasAnyHavocField ? round(num(defIntTaken, 0) + num(usd.pbu, 0), 1) : null;
    const defHavocRate = defHavocPlays !== null && opp.plays ? pctNull(defHavocPlays, opp.plays, 1) : null;

    const oppIntTaken = opp.defInt ?? usd.passInt ?? null;
    const oppSacks = opp.sacks ?? usd.sacksAllowed ?? null;
    const hasOppHavocField = [opp.tfl, oppSacks, oppIntTaken, opp.ff, opp.pbu].some((v) => v !== null);
    const oppHavocPlays = hasOppHavocField
      ? round(num(opp.tfl, 0) + num(oppSacks, 0) + num(oppIntTaken, 0) + num(opp.ff, 0) + num(opp.pbu, 0), 1)
      : null;
    const offHavocAllowedRate = oppHavocPlays !== null && usd.plays ? pctNull(oppHavocPlays, usd.plays, 1) : null;

    const takeaways = opp.turnovers;
    const giveaways = usd.turnovers;
    const turnoverMargin = takeaways !== null && giveaways !== null ? takeaways - giveaways : null;

    const passYpa = safeDivNull(usd.passYds, usd.passAtt);
    const rushYpc = safeDivNull(usd.rushYds, usd.rushAtt);
    const thirdDownPct = pctNull(usd.thirdConv, usd.thirdAtt, 1);
    const oppThirdDownPct = pctNull(opp.thirdConv, opp.thirdAtt, 1);
    const redZoneTdPct = pctNull(usd.redZoneTd, usd.redZoneAtt, 1);
    const redZoneScorePct = pctNull(usd.redZoneScores, usd.redZoneAtt, 1);

    const pointDiff = scores.usd !== null && scores.opp !== null ? scores.usd - scores.opp : null;
    const oppInfo = getOpponentInfo(game);

    return {
      index: idx,
      id: game.id ?? `fb-${idx}`,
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
      lineScores: game.lineScores || null,
      quarterScores: game.lineScores || game.quarterScores || null,
      usd,
      opp,
      metrics: {
        offYpp: offYpp !== null ? round(offYpp, 2) : null,
        defYpp: defYpp !== null ? round(defYpp, 2) : null,
        netYpp,
        offEpaPerPlay,
        defEpaPerPlay,
        netEpaPerPlay,
        offSuccessRate,
        defSuccessRate,
        offExplosiveness,
        defExplosiveness,
        defHavocPlays,
        front7Havoc,
        secondaryHavoc,
        defHavocRate,
        offHavocAllowedRate,
        takeaways,
        giveaways,
        turnoverMargin,
        passYpa: passYpa !== null ? round(passYpa, 2) : null,
        rushYpc: rushYpc !== null ? round(rushYpc, 2) : null,
        thirdDownPct,
        oppThirdDownPct,
        redZoneTdPct,
        redZoneScorePct,
        topSeconds: usd.topSeconds,
        topFormatted: formatTimeOfPossession(usd.topSeconds),
      },
      raw: game,
    };
  });

  // Add rolling 3-game momentum windows
  const rollNetYpp = rollingAverage(enrichedGames, 3, (g) => g.metrics.netYpp);
  const rollNetEpa = rollingAverage(enrichedGames, 3, (g) => g.metrics.netEpaPerPlay);
  const rollMargin = rollingAverage(enrichedGames, 3, (g) => g.pointDiff);
  const rollHavoc = rollingAverage(enrichedGames, 3, (g) => g.metrics.defHavocRate);

  const gameLog = enrichedGames.map((g, i) => ({
    ...g,
    rolling: {
      netYpp3: rollNetYpp[i] !== null ? round(rollNetYpp[i], 2) : null,
      netEpa3: rollNetEpa[i] !== null ? round(rollNetEpa[i], 3) : null,
      pointDiff3: rollMargin[i] !== null ? round(rollMargin[i], 1) : null,
      havocRate3: rollHavoc[i] !== null ? round(rollHavoc[i], 1) : null,
    },
  }));

  // Aggregate season totals
  const record = computeRecord(completedRaw);
  const confRecord = computeRecord(completedRaw.filter(isConferenceGame));
  const agg = summarizeFootballGames(enrichedGames);

  const totUsdPlays = sum(enrichedGames, (g) => g.usd.plays);
  const totOppPlays = sum(enrichedGames, (g) => g.opp.plays);
  const totUsdYds = sum(enrichedGames, (g) => g.usd.totalYds);
  const totOppYds = sum(enrichedGames, (g) => g.opp.totalYds);

  const totPassComp = sum(enrichedGames, (g) => g.usd.passComp);
  const totPassAtt = sum(enrichedGames, (g) => g.usd.passAtt);
  const totPassYds = sum(enrichedGames, (g) => g.usd.passYds);
  const totPassTd = sum(enrichedGames, (g) => g.usd.passTd);
  const totPassInt = sum(enrichedGames, (g) => g.usd.passInt);
  const totSacksAllowed = sum(enrichedGames, (g) => g.usd.sacksAllowed ?? g.opp.sacks);
  const totSackYdsAllowed = sum(enrichedGames, (g) => g.usd.sackYdsAllowed ?? g.opp.sackYds);

  const totRushAtt = sum(enrichedGames, (g) => g.usd.rushAtt);
  const totRushYds = sum(enrichedGames, (g) => g.usd.rushYds);
  const totRushTd = sum(enrichedGames, (g) => g.usd.rushTd);

  const oppPassComp = sum(enrichedGames, (g) => g.opp.passComp);
  const oppPassAtt = sum(enrichedGames, (g) => g.opp.passAtt);
  const oppPassYds = sum(enrichedGames, (g) => g.opp.passYds);
  const oppPassTd = sum(enrichedGames, (g) => g.opp.passTd);
  const oppPassInt = sum(enrichedGames, (g) => g.opp.passInt);
  const oppRushAtt = sum(enrichedGames, (g) => g.opp.rushAtt);
  const oppRushYds = sum(enrichedGames, (g) => g.opp.rushYds);
  const oppRushTd = sum(enrichedGames, (g) => g.opp.rushTd);

  const totTakeaways = sum(enrichedGames, (g) => g.metrics.takeaways);
  const totGiveaways = sum(enrichedGames, (g) => g.metrics.giveaways);
  const toMargin = totTakeaways - totGiveaways;

  // Pythagorean & Turnover-Luck-Adjusted Win Expectancy
  const expectedWinPct = pythagoreanWinPct(record.pf, record.pa, PYTHAGOREAN_EXP);
  const expectedWins = round(expectedWinPct * record.games, 2);
  const luckDelta = round(record.wins - expectedWins, 2);
  // Adjust points for ~3.5 pts per turnover above/below 0 to isolate non-turnover performance
  const adjPf = Math.max(1, record.pf - Math.max(0, toMargin) * 3.5);
  const adjPa = Math.max(1, record.pa - Math.max(0, -toMargin) * 3.5);
  const luckAdjWinPct = pythagoreanWinPct(adjPf, adjPa, PYTHAGOREAN_EXP);
  const luckAdjustedWins = round(luckAdjWinPct * record.games, 2);

  // Havoc totals
  const totTfl = sum(enrichedGames, (g) => g.usd.tfl);
  const totSacks = sum(enrichedGames, (g) => g.usd.sacks ?? g.opp.sacksAllowed);
  const totDefInt = sum(enrichedGames, (g) => g.usd.defInt ?? g.opp.passInt);
  const totFf = sum(enrichedGames, (g) => g.usd.ff);
  const totPbu = sum(enrichedGames, (g) => g.usd.pbu);
  const totHavocPlays = sum(enrichedGames, (g) => g.metrics.defHavocPlays);
  const totFront7Havoc = sum(enrichedGames, (g) => g.metrics.front7Havoc);
  const totSecHavoc = sum(enrichedGames, (g) => g.metrics.secondaryHavoc);
  const totOppHavocPlays = sum(enrichedGames, (g) => (g.metrics.offHavocAllowedRate !== null && g.usd.plays ? (g.metrics.offHavocAllowedRate / 100) * g.usd.plays : null));

  // Red Zone & Finishing Drives
  const rzAtt = sum(enrichedGames, (g) => g.usd.redZoneAtt);
  const rzScores = sum(enrichedGames, (g) => g.usd.redZoneScores);
  const rzTd = sum(enrichedGames, (g) => g.usd.redZoneTd);
  const rzFg = Math.max(0, rzScores - rzTd);
  const oppRzAtt = sum(enrichedGames, (g) => g.opp.redZoneAtt);
  const oppRzScores = sum(enrichedGames, (g) => g.opp.redZoneScores);
  const oppRzTd = sum(enrichedGames, (g) => g.opp.redZoneTd);
  const estRzPoints = rzTd * 6.95 + rzFg * 3;
  const pointsPerRedZoneTrip = rzAtt > 0 ? round(estRzPoints / rzAtt, 2) : null;

  // Finishing Drives: scoring opportunities = red zone trips + outside-the-20 TDs + long FG drives
  const totalFirstDowns = sum(enrichedGames, (g) => g.usd.firstDowns);
  const oppFirstDowns = sum(enrichedGames, (g) => g.opp.firstDowns);
  const totalOffTds = totPassTd + totRushTd;
  const estNonRzTds = Math.max(0, totalOffTds - rzTd);
  const estScoringOpps =
    rzAtt > 0
      ? Math.max(rzAtt + estNonRzTds + Math.max(0, rzAtt * 0.2), totalFirstDowns > 0 ? totalFirstDowns / 3.1 : 0)
      : totalFirstDowns > 0
        ? totalFirstDowns / 3.1
        : null;
  const pointsPerScoringOpp = estScoringOpps && estScoringOpps > 0 ? round(Math.min(7.0, record.pf / estScoringOpps), 2) : null;

  // Fourth down
  const usd4Conv = sum(enrichedGames, (g) => g.usd.fourthConv);
  const usd4Att = sum(enrichedGames, (g) => g.usd.fourthAtt);
  const opp4Conv = sum(enrichedGames, (g) => g.opp.fourthConv);
  const opp4Att = sum(enrichedGames, (g) => g.opp.fourthAtt);

  // Time of Possession & Discipline
  const avgTopSec = mean(enrichedGames, (g) => g.usd.topSeconds);
  const avgOppTopSec = mean(enrichedGames, (g) => g.opp.topSeconds);
  const topSharePct =
    avgTopSec !== null && avgOppTopSec !== null && avgTopSec + avgOppTopSec > 0
      ? pctNull(avgTopSec, avgTopSec + avgOppTopSec, 1)
      : avgTopSec !== null
        ? pctNull(avgTopSec, 3600, 1)
        : null;
  const topDiffSeconds = avgTopSec !== null && avgOppTopSec !== null ? round(avgTopSec - avgOppTopSec, 0) : null;

  const avgPenalties = mean(enrichedGames, (g) => g.usd.penalties);
  const avgPenaltyYds = mean(enrichedGames, (g) => g.usd.penaltyYds);
  const avgOppPenaltyYds = mean(enrichedGames, (g) => g.opp.penaltyYds);

  // Explosiveness season average
  const offExplosiveness = computeExplosivenessIndex({
    passYds: totPassYds,
    passComp: totPassComp,
    passAtt: totPassAtt,
    rushYds: totRushYds,
    rushAtt: totRushAtt,
    totalYds: totUsdYds,
    plays: totUsdPlays,
    explosivePlays: null,
  });
  const defExplosiveness = computeExplosivenessIndex({
    passYds: oppPassYds,
    passComp: oppPassComp,
    passAtt: oppPassAtt,
    rushYds: oppRushYds,
    rushAtt: oppRushAtt,
    totalYds: totOppYds,
    plays: totOppPlays,
    explosivePlays: null,
  });

  // Pass vs Run Split
  const passRunPlays = totPassAtt + totRushAtt;
  const oppPassRunPlays = oppPassAtt + oppRushAtt;
  const passRun = {
    usd: {
      passComp: totPassComp,
      passAtt: totPassAtt,
      passYds: totPassYds,
      passTd: totPassTd,
      passInt: totPassInt,
      compPct: pctNull(totPassComp, totPassAtt, 1),
      passYpa: totPassAtt > 0 ? round(totPassYds / totPassAtt, 2) : null,
      passYardsPerComp: totPassComp > 0 ? round(totPassYds / totPassComp, 1) : null,
      passYardsPerGame: record.games > 0 ? round(totPassYds / record.games, 1) : null,
      anya: computeAnyA({ att: totPassAtt, yards: totPassYds, td: totPassTd, int: totPassInt, sacks: totSacksAllowed, sackYds: totSackYdsAllowed }),
      passEfficiency: computeNcaaPassEfficiency({ comp: totPassComp, att: totPassAtt, yards: totPassYds, td: totPassTd, int: totPassInt }),
      passSharePlays: pctNull(totPassAtt, passRunPlays, 1),
      passShareYards: pctNull(totPassYds, totPassYds + totRushYds, 1),
      rushAtt: totRushAtt,
      rushYds: totRushYds,
      rushTd: totRushTd,
      rushYpc: totRushAtt > 0 ? round(totRushYds / totRushAtt, 2) : null,
      rushYardsPerGame: record.games > 0 ? round(totRushYds / record.games, 1) : null,
      rushSharePlays: pctNull(totRushAtt, passRunPlays, 1),
      rushShareYards: pctNull(totRushYds, totPassYds + totRushYds, 1),
    },
    opp: {
      passComp: oppPassComp,
      passAtt: oppPassAtt,
      passYds: oppPassYds,
      passTd: oppPassTd,
      passInt: oppPassInt,
      compPct: pctNull(oppPassComp, oppPassAtt, 1),
      passYpa: oppPassAtt > 0 ? round(oppPassYds / oppPassAtt, 2) : null,
      passEfficiency: computeNcaaPassEfficiency({ comp: oppPassComp, att: oppPassAtt, yards: oppPassYds, td: oppPassTd, int: oppPassInt }),
      passSharePlays: pctNull(oppPassAtt, oppPassRunPlays, 1),
      rushAtt: oppRushAtt,
      rushYds: oppRushYds,
      rushTd: oppRushTd,
      rushYpc: oppRushAtt > 0 ? round(oppRushYds / oppRushAtt, 2) : null,
      rushYardsPerGame: record.games > 0 ? round(oppRushYds / record.games, 1) : null,
      rushSharePlays: pctNull(oppRushAtt, oppPassRunPlays, 1),
    },
  };

  // Situational splits (using raw games mapped back to enriched games)
  const enrichedByRaw = new Map(enrichedGames.map((eg) => [eg.raw, eg]));
  const splits = computeSplits(completedRaw, (subset) => {
    const subEnriched = subset.map((g) => enrichedByRaw.get(g)).filter(Boolean);
    return summarizeFootballGames(subEnriched);
  });

  // Momentum trends
  const momentum = {
    netYppTrend: linearRegression(enrichedGames.map((g) => g.metrics.netYpp)),
    netEpaTrend: linearRegression(enrichedGames.map((g) => g.metrics.netEpaPerPlay)),
    marginTrend: linearRegression(enrichedGames.map((g) => g.pointDiff)),
  };

  // Player impact profiles
  const teamTotalsForPlayers = {
    rushAtt: totRushAtt || sum(slice.players, (p) => pickNum(p?.rushing, ['att']) ?? pickNum(p?.stats || p, ['rushAtt', 'rushingAttempts', 'carries'], 0)),
    rushYds: totRushYds || sum(slice.players, (p) => pickNum(p?.rushing, ['yards']) ?? pickNum(p?.stats || p, ['rushYards', 'rushYds', 'rushingYards'], 0)),
    passComp: totPassComp || sum(slice.players, (p) => pickNum(p?.receiving, ['rec']) ?? pickNum(p?.stats || p, ['receptions', 'rec'], 0)),
    passYds: totPassYds || sum(slice.players, (p) => pickNum(p?.receiving, ['yards']) ?? pickNum(p?.stats || p, ['recYards', 'recYds', 'receivingYards'], 0)),
    defHavocPlays: totHavocPlays,
  };

  const normalizedPlayers = slice.players.map((p) => normalizeFootballPlayer(p, teamTotalsForPlayers, record.games));
  // If team havoc wasn't on game boxes, sum from players for share computation
  if (teamTotalsForPlayers.defHavocPlays === 0) {
    const playerHavocTotal = sum(normalizedPlayers, (p) => p.havocPlays);
    if (playerHavocTotal > 0) {
      for (const pl of normalizedPlayers) {
        pl.havocSharePct = pctNull(pl.havocPlays, playerHavocTotal, 1);
      }
    }
  }
  attachFootballEvaluations(normalizedPlayers);

  const playerProfiles = {
    all: normalizedPlayers,
    quarterbacks: normalizedPlayers
      .filter((p) => p.passAtt > 0 || p.unit === 'QB')
      .sort((a, b) => b.passYds - a.passYds || b.passAtt - a.passAtt),
    rushers: normalizedPlayers
      .filter((p) => p.rushAtt > 0)
      .sort((a, b) => b.rushYds - a.rushYds),
    receivers: normalizedPlayers
      .filter((p) => p.receptions > 0)
      .sort((a, b) => b.recYds - a.recYds),
    havocLeaders: normalizedPlayers
      .filter((p) => p.havocPlays > 0 || p.tackles > 0)
      .sort((a, b) => b.havocPlays - a.havocPlays || b.tackles - a.tackles),
    specialTeams: normalizedPlayers
      .filter((p) => p.unit === 'ST' || p.fga > 0 || p.punts > 0 || p.returnYds > 0)
      .sort((a, b) => (b.evaluation?.overallIndex ?? 0) - (a.evaluation?.overallIndex ?? 0)),
  };

  // If game boxes lacked defensive havoc detail, derive season havoc rate from player totals vs oppPlays
  const effectiveHavocPlays = totHavocPlays > 0 ? totHavocPlays : sum(normalizedPlayers, (p) => p.havocPlays);
  const effectiveHavocRate =
    agg.defHavocRate !== null
      ? agg.defHavocRate
      : totOppPlays > 0 && effectiveHavocPlays > 0
        ? pctNull(effectiveHavocPlays, totOppPlays, 1)
        : null;

  const summary = {
    record,
    conferenceRecord: confRecord,
    netEpaPerPlay: agg.netEpaPerPlay,
    offYpp: agg.offYpp,
    defYpp: agg.defYpp,
    netYpp: agg.netYpp,
    efficiency: {
      offYpp: agg.offYpp,
      defYpp: agg.defYpp,
      netYpp: agg.netYpp,
      offYardsPerGame: agg.offYardsPerGame,
      defYardsPerGame: agg.defYardsPerGame,
      offEpaPerPlay: agg.offEpaPerPlay,
      defEpaPerPlay: agg.defEpaPerPlay,
      netEpaPerPlay: agg.netEpaPerPlay,
      offSuccessRate: agg.offSuccessRate,
      defSuccessRate: agg.defSuccessRate,
      netSuccessRate:
        agg.offSuccessRate !== null && agg.defSuccessRate !== null ? round(agg.offSuccessRate - agg.defSuccessRate, 1) : null,
      offExplosiveness,
      defExplosiveness,
      netExplosiveness:
        offExplosiveness !== null && defExplosiveness !== null ? round(offExplosiveness - defExplosiveness, 2) : null,
    },
    havoc: {
      defHavocRate: effectiveHavocRate,
      front7HavocRate: totOppPlays > 0 && totFront7Havoc > 0 ? pctNull(totFront7Havoc, totOppPlays, 1) : null,
      secondaryHavocRate: totOppPlays > 0 && totSecHavoc > 0 ? pctNull(totSecHavoc, totOppPlays, 1) : null,
      offHavocAllowedRate: totUsdPlays > 0 && totOppHavocPlays > 0 ? pctNull(totOppHavocPlays, totUsdPlays, 1) : null,
      totalHavocPlays: round(effectiveHavocPlays, 1),
      sacks: round(totSacks || sum(normalizedPlayers, (p) => p.sacks), 1),
      tfl: round(totTfl || sum(normalizedPlayers, (p) => p.tfl), 1),
      interceptions: round(totDefInt || sum(normalizedPlayers, (p) => p.defInt), 0),
      forcedFumbles: round(totFf || sum(normalizedPlayers, (p) => p.ff), 0),
      pbu: round(totPbu || sum(normalizedPlayers, (p) => p.pbu), 0),
    },
    redZone: {
      usdAtt: rzAtt,
      usdScores: rzScores,
      usdTd: rzTd,
      usdTdPct: agg.redZoneTdPct,
      usdScorePct: agg.redZoneScorePct,
      oppAtt: oppRzAtt,
      oppScores: oppRzScores,
      oppTd: oppRzTd,
      oppTdPct: oppRzAtt > 0 ? pctNull(oppRzTd, oppRzAtt, 1) : null,
      oppScorePct: oppRzAtt > 0 ? pctNull(oppRzScores, oppRzAtt, 1) : null,
      pointsPerRedZoneTrip,
      pointsPerScoringOpp,
    },
    downs: {
      thirdDownPct: agg.thirdDownPct,
      oppThirdDownPct: agg.oppThirdDownPct,
      thirdDownDiff:
        agg.thirdDownPct !== null && agg.oppThirdDownPct !== null ? round(agg.thirdDownPct - agg.oppThirdDownPct, 1) : null,
      fourthDownPct: usd4Att > 0 ? pctNull(usd4Conv, usd4Att, 1) : null,
      oppFourthDownPct: opp4Att > 0 ? pctNull(opp4Conv, opp4Att, 1) : null,
      firstDownsPerGame: record.games > 0 && totalFirstDowns > 0 ? round(totalFirstDowns / record.games, 1) : null,
      oppFirstDownsPerGame: record.games > 0 && oppFirstDowns > 0 ? round(oppFirstDowns / record.games, 1) : null,
    },
    turnovers: {
      takeaways: totTakeaways,
      giveaways: totGiveaways,
      margin: toMargin,
      marginPerGame: record.games > 0 ? round(toMargin / record.games, 2) : 0,
    },
    pythagorean: {
      exponent: PYTHAGOREAN_EXP,
      expectedWinPct: round(expectedWinPct, 3),
      expectedWins,
      actualWins: record.wins,
      luckDelta,
      luckAdjustedWinPct: round(luckAdjWinPct, 3),
      luckAdjustedWins,
    },
    fieldControl: {
      avgTopSeconds: avgTopSec !== null ? round(avgTopSec, 0) : null,
      avgTopFormatted: formatTimeOfPossession(avgTopSec),
      avgOppTopFormatted: formatTimeOfPossession(avgOppTopSec),
      topSharePct,
      topDiffSeconds,
      penaltiesPerGame: avgPenalties !== null ? round(avgPenalties, 1) : null,
      penaltyYardsPerGame: avgPenaltyYds !== null ? round(avgPenaltyYds, 1) : null,
      oppPenaltyYardsPerGame: avgOppPenaltyYds !== null ? round(avgOppPenaltyYds, 1) : null,
    },
  };

  const insights = generateFootballInsights(summary, splits, passRun, momentum, playerProfiles);

  return {
    sport: 'football',
    season: slice.season,
    label: slice.label,
    availableSeasons: slice.availableSeasons,
    split,
    meta: slice.meta,
    summary,
    efficiency: summary.efficiency,
    defense: { ...summary.havoc, havocRate: summary.havoc.defHavocRate },
    passRun,
    splits,
    momentum,
    gameLog,
    upcomingGames,
    players: playerProfiles,
    insights,
  };
}
