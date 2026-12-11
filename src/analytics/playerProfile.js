/**
 * USD Coyotes Granular Player Profile, Multi-Dimensional Evaluation & Game-Log Engine.
 *
 * Supports all 5 sports ('football' | 'mbb' | 'wbb' | 'wvb' | 'wsoc') with zero-NaN guards,
 * resolving any player by ID or object, enriching bio & official headshots from raw
 * datasets, attaching role-aware 5–6 pillar multi-dimensional evaluations (RadarChart-ready),
 * sport- and role-native headline metrics, situational splits (Home/Away, Wins/Losses,
 * Last 3 vs. Season form trend), chronological game logs with impact scores, peak outing,
 * and scouting notes.
 */

import {
  extractSeasonSlice,
  getGameLocation,
  getGameResult,
  getGameScores,
  getOpponentInfo,
  isConferenceGame,
  mean,
  num,
  numOrNull,
  pctNull,
  pickNum,
  round,
  safeDiv,
  sum,
} from './common.js';
import { analyzeFootball, computeAnyA, computeNcaaPassEfficiency } from './football.js';
import { analyzeMensBasketball, computeHollingerGameScore } from './mensBasketball.js';
import { analyzeWomensBasketball } from './womensBasketball.js';
import { analyzeWomensVolleyball } from './womensVolleyball.js';
import { analyzeWomensSoccer, inferSoccerRoleGroup } from './womensSoccer.js';

function normName(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function fmtHitPct(val) {
  const n = numOrNull(val);
  if (n === null) return '—';
  if (n >= 0 && n < 1) return `.${String(Math.round(n * 1000)).padStart(3, '0')}`;
  if (n < 0 && n > -1) return `-.${String(Math.round(Math.abs(n) * 1000)).padStart(3, '0')}`;
  return n.toFixed(3);
}

function fmtSigned(val, decimals = 1, suffix = '') {
  const n = numOrNull(val);
  if (n === null) return '—';
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(decimals)}${suffix}`;
}

function fmtDateShort(dateStr) {
  if (!dateStr) return '—';
  const s = String(dateStr);
  const iso = s.slice(0, 10);
  const parts = iso.split('-');
  if (parts.length === 3) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mIdx = Number(parts[1]) - 1;
    const day = Number(parts[2]);
    if (mIdx >= 0 && mIdx < 12 && Number.isFinite(day)) {
      return `${months[mIdx]} ${day}`;
    }
  }
  return iso;
}

/**
 * Determine a football player's primary unit ('QB' | 'RB' | 'WR/TE' | 'DEF' | 'ST' | 'OTHER').
 */
function inferFootballUnit(normPlayer, rawPlayer) {
  if (normPlayer?.unit) return normPlayer.unit;
  const pos = String(rawPlayer?.position || normPlayer?.position || '').toUpperCase().trim();
  const passAtt = num(rawPlayer?.passing?.att ?? normPlayer?.passAtt, 0);
  const rushAtt = num(rawPlayer?.rushing?.att ?? normPlayer?.rushAtt, 0);
  const rec = num(rawPlayer?.receiving?.rec ?? normPlayer?.receptions, 0);
  const tackles = num(rawPlayer?.defense?.tackles ?? normPlayer?.tackles, 0);
  const fga = num(rawPlayer?.kicking?.fga ?? normPlayer?.fga, 0);

  if (passAtt >= 10 || pos === 'QB') return 'QB';
  if (['RB', 'FB', 'TB', 'HB'].includes(pos) || (rushAtt >= 15 && rushAtt >= rec)) return 'RB';
  if (['WR', 'TE', 'SB'].includes(pos) || rec >= 5) return 'WR/TE';
  if (
    rawPlayer?.side === 'DEF' ||
    ['DL', 'DE', 'DT', 'NT', 'LB', 'ILB', 'OLB', 'MLB', 'DB', 'CB', 'S', 'FS', 'SS', 'SAF', 'EDGE'].includes(pos) ||
    tackles >= 5
  ) {
    return 'DEF';
  }
  if (rawPlayer?.side === 'ST' || ['K', 'PK', 'P', 'LS'].includes(pos) || fga > 0) return 'ST';
  return 'OTHER';
}

function inferFootballArchetype(unit, norm) {
  if (unit === 'QB') {
    const rushYpg = num(norm?.rushYdsPerGame, 0);
    const passEff = numOrNull(norm?.passEff);
    if (rushYpg >= 25) return 'Dual-Threat Quarterback';
    if ((passEff ?? 0) >= 145) return 'Efficient Pocket Passer';
    return 'Quarterback';
  }
  if (unit === 'RB') {
    const ypc = numOrNull(norm?.ypc);
    const rec = num(norm?.receptions, 0);
    if (rec >= 15 && (ypc ?? 0) >= 4.5) return 'All-Purpose Running Back';
    if ((ypc ?? 0) >= 5.2) return 'Primary Running Back';
    return 'Running Back';
  }
  if (unit === 'WR/TE') {
    const ypr = numOrNull(norm?.ypr);
    const pos = String(norm?.position || '').toUpperCase();
    if (pos === 'TE') return 'Tight End';
    if ((ypr ?? 0) >= 15.5) return 'Deep Receiver';
    if (num(norm?.receptions, 0) >= 30) return 'Primary Receiver';
    return 'Wide Receiver';
  }
  if (unit === 'DEF') {
    const sacks = num(norm?.sacks, 0);
    const defInt = num(norm?.defInt, 0);
    const pbu = num(norm?.pbu, 0);
    const tackles = num(norm?.tackles, 0);
    if (sacks >= 4) return 'Pass Rusher';
    if (defInt >= 2 || pbu >= 6) return 'Coverage Defender';
    if (tackles >= 50) return 'Lead Tackler';
    return 'Defensive Contributor';
  }
  if (unit === 'ST') return 'Special Teams';
  return 'Roster Contributor';
}

function inferWvbArchetype(norm, raw) {
  const arch = norm?.positionalArchetype;
  if (arch === 'S') return 'Primary Setter';
  if (arch === 'L/DS') return 'Defensive Specialist / Libero';
  if (arch === 'MB') return 'Middle Blocker';
  if (arch === 'OPP') return 'Right-Side Hitter';
  if (arch === 'OH') return 'Outside Hitter';
  const pos = String(raw?.position || norm?.position || '').toUpperCase();
  if (pos.includes('S') && !pos.includes('DS')) return 'Primary Setter';
  if (pos.includes('L') || pos.includes('DS')) return 'Defensive Specialist / Libero';
  if (pos.includes('MB') || pos.includes('MH')) return 'Middle Blocker';
  return 'Outside Hitter';
}

function inferWsocArchetype(norm, raw, unit) {
  if (norm?.archetype) return norm.archetype;
  if (unit === 'GK') return 'Goalkeeper';
  if (unit === 'FWD') return 'Forward';
  if (unit === 'MID') return 'Midfielder';
  if (unit === 'DEF') return 'Defender';
  return 'Roster Contributor';
}

/**
 * Resolve both raw dataset player and analytics-normalized player by ID or player object.
 */
function resolvePlayerRecords(sportKey, playerOrId, slice, sportAnalytics) {
  const rawList = Array.isArray(slice?.players) ? slice.players : [];
  const normList =
    sportKey === 'football' || sportKey === 'wsoc'
      ? Array.isArray(sportAnalytics?.players?.all)
        ? sportAnalytics.players.all
        : []
      : Array.isArray(sportAnalytics?.players)
        ? sportAnalytics.players
        : [];

  if (playerOrId === null || playerOrId === undefined || playerOrId === '') {
    return { raw: null, norm: null };
  }

  const isObj = typeof playerOrId === 'object';
  const targetId = isObj ? playerOrId.id ?? playerOrId.playerId ?? null : String(playerOrId);
  const targetName = isObj ? playerOrId.name ?? playerOrId.fullName ?? null : String(playerOrId);
  const targetNormName = normName(targetName);
  const targetJersey = isObj && playerOrId.jersey !== undefined && playerOrId.jersey !== null ? String(playerOrId.jersey) : null;

  const findIn = (list) => {
    if (!Array.isArray(list) || list.length === 0) return null;
    if (targetId !== null && targetId !== undefined && String(targetId) !== '') {
      const byId = list.find((p) => String(p?.id ?? p?.playerId ?? '') === String(targetId));
      if (byId) return byId;
    }
    if (targetNormName) {
      const byName = list.find((p) => normName(p?.name ?? p?.fullName) === targetNormName);
      if (byName) return byName;
    }
    if (targetJersey && targetNormName) {
      const byJersey = list.find(
        (p) => String(p?.jersey ?? p?.number ?? '') === targetJersey && normName(p?.name).includes(targetNormName.slice(-4))
      );
      if (byJersey) return byJersey;
    }
    return null;
  };

  let raw = findIn(rawList);
  let norm = findIn(normList);

  if (!raw && isObj) raw = playerOrId;
  if (!norm && isObj) norm = playerOrId;

  // Cross-match if one was found and the other wasn't
  if (raw && !norm && normList.length > 0) {
    const rId = String(raw.id ?? raw.playerId ?? '');
    const rName = normName(raw.name ?? raw.fullName);
    norm = normList.find((p) => (rId && String(p?.id ?? '') === rId) || (rName && normName(p?.name) === rName)) || null;
  }
  if (norm && !raw && rawList.length > 0) {
    const nId = String(norm.id ?? norm.playerId ?? '');
    const nName = normName(norm.name ?? norm.fullName);
    raw = rawList.find((p) => (nId && String(p?.id ?? '') === nId) || (nName && normName(p?.name) === nName)) || null;
  }

  return { raw, norm };
}

/**
 * Extract raw game logs for a player, falling back to scanning games[].playerStats[] if absent.
 */
function gatherRawGameLogs(rawPlayer, normPlayer, games) {
  const direct = Array.isArray(rawPlayer?.gameLogs) && rawPlayer.gameLogs.length > 0 ? rawPlayer.gameLogs : null;
  if (direct) return direct;

  if (!Array.isArray(games) || games.length === 0) return [];
  const pId = String(rawPlayer?.id ?? normPlayer?.id ?? '');
  const pName = normName(rawPlayer?.name ?? normPlayer?.name);
  const found = [];

  for (const g of games) {
    if (!Array.isArray(g?.playerStats)) continue;
    const entry = g.playerStats.find(
      (ps) =>
        (pId && String(ps?.playerId ?? ps?.id ?? '') === pId) ||
        (pName && normName(ps?.name) === pName)
    );
    if (entry) {
      found.push({
        ...entry,
        gameId: entry.gameId ?? g.id,
        date: entry.date ?? g.date,
        opponent: entry.opponent ?? getOpponentInfo(g).shortName,
      });
    }
  }
  return found;
}

/**
 * Normalize a single per-game log entry with granular sport stats & impact score.
 */
function normalizeGameLogEntry(sportKey, entry, gameObj, unit) {
  const oppInfo = gameObj ? getOpponentInfo(gameObj) : null;
  const scores = gameObj ? getGameScores(gameObj) : { usd: numOrNull(entry?.usdScore), opp: numOrNull(entry?.oppScore) };
  const result = (gameObj ? getGameResult(gameObj) : null) || (entry?.result ? String(entry.result).toUpperCase().slice(0, 1) : null);
  const location = gameObj ? getGameLocation(gameObj) : String(entry?.location || 'home').toLowerCase();
  const date = gameObj?.date || entry?.date || null;
  const dateDisplay = gameObj?.dateDisplay || fmtDateShort(date);
  const opponent = oppInfo?.shortName || oppInfo?.name || (typeof entry?.opponent === 'string' ? entry.opponent : 'Opponent');
  const opponentAbbr = oppInfo?.abbreviation || entry?.opponentAbbr || null;
  const opponentLogo = oppInfo?.logo || null;
  const scoreDisplay =
    result && scores.usd !== null && scores.opp !== null ? `${result} ${scores.usd}-${scores.opp}` : result || '—';

  const base = {
    gameId: String(entry?.gameId ?? gameObj?.id ?? ''),
    date,
    dateDisplay,
    opponent,
    opponentShort: oppInfo?.shortName || opponent,
    opponentAbbr,
    opponentLogo,
    location,
    result,
    usdScore: scores.usd,
    oppScore: scores.opp,
    scoreDisplay,
    isConference: gameObj ? isConferenceGame(gameObj) : Boolean(entry?.isConference),
    starter: Boolean(entry?.starter),
  };

  if (sportKey === 'football') {
    const p = entry?.passing || {};
    const r = entry?.rushing || {};
    const rc = entry?.receiving || {};
    const d = entry?.defense || {};
    const k = entry?.kicking || {};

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
    const solo = pickNum(d, ['solo'], 0);
    const sacks = pickNum(d, ['sacks'], 0);
    const tfl = pickNum(d, ['tfl'], 0);
    const defInt = pickNum(d, ['int', 'ints'], 0);
    const pbu = pickNum(d, ['pbu', 'pd'], 0);
    const ff = pickNum(d, ['ff'], 0);
    const qbh = pickNum(d, ['qbh'], 0);

    const fgm = pickNum(k, ['fgm'], 0);
    const fga = pickNum(k, ['fga'], 0);
    const xpm = pickNum(k, ['xpm'], 0);
    const xpa = pickNum(k, ['xpa'], 0);

    const scrimmageYds = rushYds + recYds;
    const havocPlays = round(tfl + sacks + defInt + ff + pbu, 1);
    let gameImpact = 0;
    let statLine = '';

    if (unit === 'QB') {
      gameImpact = round(passYds * 0.04 + passTd * 4 - passInt * 2.5 + rushYds * 0.1 + rushTd * 6, 1);
      const parts = [`${passComp}/${passAtt}`, `${passYds} pass yds`];
      if (passTd > 0 || passInt > 0) parts.push(`${passTd} TD/${passInt} INT`);
      if (rushYds !== 0 || rushTd > 0) parts.push(`${rushYds} rush yds${rushTd > 0 ? `, ${rushTd} TD` : ''}`);
      statLine = parts.join(' · ');
    } else if (unit === 'RB') {
      gameImpact = round(scrimmageYds * 0.1 + (rushTd + recTd) * 6 + rec * 0.6, 1);
      const parts = [`${rushAtt} car, ${rushYds} yds`];
      if (rushTd > 0) parts.push(`${rushTd} rush TD`);
      if (rec > 0) parts.push(`${rec} rec, ${recYds} yds${recTd > 0 ? `, ${recTd} TD` : ''}`);
      statLine = parts.join(' · ');
    } else if (unit === 'WR/TE') {
      gameImpact = round(scrimmageYds * 0.1 + (recTd + rushTd) * 6 + rec * 0.6, 1);
      const parts = [`${rec} rec, ${recYds} yds`];
      if (recTd > 0) parts.push(`${recTd} TD`);
      if (rushYds !== 0) parts.push(`${rushYds} rush yds`);
      statLine = parts.join(' · ');
    } else if (unit === 'DEF') {
      gameImpact = round(tackles * 1.0 + tfl * 2.0 + sacks * 3.5 + defInt * 5.0 + ff * 3.0 + pbu * 1.5 + qbh * 0.8, 1);
      const parts = [`${tackles} TKL`];
      if (tfl > 0) parts.push(`${tfl} TFL`);
      if (sacks > 0) parts.push(`${sacks} SCK`);
      if (defInt > 0) parts.push(`${defInt} INT`);
      if (pbu > 0) parts.push(`${pbu} PBU`);
      if (ff > 0) parts.push(`${ff} FF`);
      statLine = parts.join(' · ');
    } else if (unit === 'ST') {
      gameImpact = round(fgm * 3 + xpm - Math.max(0, fga - fgm) * 1.5, 1);
      statLine = `${fgm}/${fga} FG · ${xpm}/${xpa} XP`;
    } else {
      gameImpact = round(scrimmageYds * 0.1 + (rushTd + recTd + passTd) * 6 + tackles, 1);
      statLine = scrimmageYds > 0 ? `${scrimmageYds} yds` : tackles > 0 ? `${tackles} TKL` : 'Played';
    }

    return {
      ...base,
      gameImpact,
      impactLabel: 'Impact Score',
      statLine,
      stats: {
        passComp,
        passAtt,
        passYds,
        passTd,
        passInt,
        rushAtt,
        rushYds,
        rushTd,
        rec,
        recYds,
        recTd,
        scrimmageYds,
        tackles,
        solo,
        tfl,
        sacks,
        defInt,
        pbu,
        ff,
        qbh,
        havocPlays,
        fgm,
        fga,
        xpm,
        xpa,
      },
    };
  }

  if (sportKey === 'mbb' || sportKey === 'wbb') {
    const min = num(entry?.min, 0);
    const pts = num(entry?.pts ?? entry?.points, 0);
    const fgm = num(entry?.fgm, 0);
    const fga = num(entry?.fga, 0);
    const fg3m = num(entry?.fg3m, 0);
    const fg3a = num(entry?.fg3a, 0);
    const ftm = num(entry?.ftm, 0);
    const fta = num(entry?.fta, 0);
    const orb = num(entry?.orb, 0);
    const drb = num(entry?.drb, 0);
    const reb = num(entry?.reb, orb + drb);
    const ast = num(entry?.ast, 0);
    const stl = num(entry?.stl, 0);
    const blk = num(entry?.blk, 0);
    const tov = num(entry?.tov, 0);
    const pf = num(entry?.pf, 0);
    const gmSc = computeHollingerGameScore({ pts, fgm, fga, ftm, fta, orb, drb, stl, ast, blk, pf, tov });
    const gameImpact = gmSc !== null ? round(gmSc, 1) : 0;

    const parts = [`${pts} PTS`, `${reb} REB`, `${ast} AST`];
    if (stl + blk >= 2) parts.push(`${stl} STL/${blk} BLK`);
    parts.push(`${fgm}-${fga} FG`);

    return {
      ...base,
      gameImpact,
      impactLabel: 'Game Score',
      statLine: parts.join(' · '),
      stats: { min, pts, fgm, fga, fg3m, fg3a, ftm, fta, orb, drb, reb, ast, stl, blk, tov, pf, stocks: stl + blk },
    };
  }

  if (sportKey === 'wsoc') {
    const minutes = num(entry?.minutes ?? entry?.min, 0);
    const goals = num(entry?.goals, 0);
    const assists = num(entry?.assists, 0);
    const points = num(entry?.points, goals * 2 + assists);
    const shots = num(entry?.shots, 0);
    const shotsOnGoal = num(entry?.shotsOnGoal ?? entry?.sog, 0);
    const yellowCards = num(entry?.yellowCards ?? entry?.yc, 0);
    const redCards = num(entry?.redCards ?? entry?.rc, 0);
    const gwg = num(entry?.gwg, 0);
    const saves = num(entry?.saves, 0);
    const goalsAllowed = num(entry?.goalsAllowed ?? entry?.ga, 0);
    const shutout = num(entry?.shutout ?? entry?.sho, 0);
    const savePct = saves + goalsAllowed > 0 ? pctNull(saves, saves + goalsAllowed, 1) : null;

    let gameImpact = 0;
    let statLine = '';
    if (unit === 'GK' || entry?.isGoalkeeper) {
      gameImpact = round(saves * 1.4 + (shutout > 0 || (minutes >= 45 && goalsAllowed === 0) ? 4.0 : 0) - goalsAllowed * 2.2 + minutes * 0.02, 1);
      statLine = `${minutes}' · ${saves} SV · ${goalsAllowed} GA${savePct !== null ? ` (${savePct}%)` : ''}${shutout > 0 ? ' · SHO' : ''}`;
    } else {
      gameImpact = round(goals * 5.0 + assists * 3.0 + gwg * 2.0 + shotsOnGoal * 0.8 + shots * 0.25 + minutes * 0.025 - yellowCards * 1.0 - redCards * 4.0, 1);
      const parts = [`${minutes}'`];
      if (goals > 0) parts.push(`${goals} G`);
      if (assists > 0) parts.push(`${assists} A`);
      parts.push(`${shots} SH (${shotsOnGoal} SOG)`);
      if (yellowCards > 0) parts.push(`${yellowCards} YC`);
      if (redCards > 0) parts.push(`${redCards} RC`);
      statLine = parts.join(' · ');
    }

    return {
      ...base,
      gameImpact,
      impactLabel: 'Match Impact',
      statLine,
      stats: {
        min: minutes,
        minutes,
        goals,
        assists,
        points,
        shots,
        shotsOnGoal,
        yellowCards,
        redCards,
        gwg,
        saves,
        goalsAllowed,
        savePct,
        shutout,
      },
    };
  }

  // WVB
  const sp = num(entry?.sp, 0);
  const kills = num(entry?.kills, 0);
  const errors = num(entry?.errors, 0);
  const ta = num(entry?.ta, 0);
  const hitPct = ta > 0 ? round((kills - errors) / ta, 3) : numOrNull(entry?.hitPct);
  const assists = num(entry?.assists, 0);
  const aces = num(entry?.aces, 0);
  const se = num(entry?.se, 0);
  const digs = num(entry?.digs, 0);
  const bs = num(entry?.bs, 0);
  const ba = num(entry?.ba, 0);
  const re = num(entry?.re, 0);
  const totalBlocks = pickNum(entry, ['totalBlocks']) ?? round(bs + 0.5 * ba, 1);
  const points = pickNum(entry, ['points']) ?? round(kills + aces + totalBlocks, 1);

  let gameImpact = 0;
  let statLine = '';
  if (unit === 'S') {
    gameImpact = round(assists * 0.45 + digs * 0.35 + points * 1.0 - errors * 0.4, 1);
    statLine = `${assists} AST · ${digs} DIG · ${kills} K · ${aces} ACE`;
  } else if (unit === 'L/DS') {
    gameImpact = round(digs * 0.65 + aces * 1.5 + assists * 0.25 - re * 1.0, 1);
    statLine = `${digs} DIG · ${assists} AST · ${aces} ACE`;
  } else {
    gameImpact = round(points + digs * 0.25 + assists * 0.2 - errors * 0.4 - se * 0.2, 1);
    statLine = `${kills} K (${fmtHitPct(hitPct)}) · ${totalBlocks} BLK · ${digs} DIG · ${points} PTS`;
  }

  return {
    ...base,
    gameImpact,
    impactLabel: 'Match Impact',
    statLine,
    stats: { sp, kills, errors, ta, hitPct, assists, aces, se, digs, bs, ba, re, totalBlocks, points },
  };
}

/**
 * Summarize a subset of normalized gameLogs into a split bucket.
 */
function summarizeLogSplit(sportKey, logs, label, unit) {
  const n = logs.length;
  if (n === 0) {
    return {
      games: 0,
      label,
      primaryValue: null,
      primaryLabel: '',
      summary: 'No games in split',
      avgImpact: null,
      stats: {},
    };
  }

  const avgImpact = round(mean(logs, (l) => l.gameImpact), 1);

  if (sportKey === 'football') {
    if (unit === 'QB') {
      const comp = sum(logs, (l) => l.stats.passComp);
      const att = sum(logs, (l) => l.stats.passAtt);
      const yds = sum(logs, (l) => l.stats.passYds);
      const td = sum(logs, (l) => l.stats.passTd);
      const ints = sum(logs, (l) => l.stats.passInt);
      const ypg = round(yds / n, 1);
      const cp = pctNull(comp, att, 1);
      return {
        games: n,
        label,
        primaryValue: ypg,
        primaryLabel: 'Pass YPG',
        summary: `${ypg} YPG · ${cp ?? '—'}% Cmp · ${td} TD / ${ints} INT`,
        avgImpact,
        stats: { passYpg: ypg, compPct: cp, passTd: td, passInt: ints },
      };
    }
    if (unit === 'RB') {
      const rushYds = sum(logs, (l) => l.stats.rushYds);
      const rushAtt = sum(logs, (l) => l.stats.rushAtt);
      const tds = sum(logs, (l) => l.stats.rushTd + l.stats.recTd);
      const ypg = round(rushYds / n, 1);
      const ypc = rushAtt > 0 ? round(rushYds / rushAtt, 2) : null;
      return {
        games: n,
        label,
        primaryValue: ypg,
        primaryLabel: 'Rush YPG',
        summary: `${ypg} Rush YPG · ${ypc ?? '—'} YPC · ${tds} TD`,
        avgImpact,
        stats: { rushYpg: ypg, ypc, totalTd: tds },
      };
    }
    if (unit === 'WR/TE') {
      const rec = sum(logs, (l) => l.stats.rec);
      const recYds = sum(logs, (l) => l.stats.recYds);
      const recTd = sum(logs, (l) => l.stats.recTd);
      const ypg = round(recYds / n, 1);
      return {
        games: n,
        label,
        primaryValue: ypg,
        primaryLabel: 'Rec YPG',
        summary: `${ypg} Rec YPG · ${round(rec / n, 1)} Rec/G · ${recTd} TD`,
        avgImpact,
        stats: { recYpg: ypg, recPerGame: round(rec / n, 1), recTd },
      };
    }
    if (unit === 'DEF') {
      const tkl = sum(logs, (l) => l.stats.tackles);
      const havoc = sum(logs, (l) => l.stats.havocPlays);
      const sacks = sum(logs, (l) => l.stats.sacks);
      const tpg = round(tkl / n, 1);
      return {
        games: n,
        label,
        primaryValue: tpg,
        primaryLabel: 'Tkl/G',
        summary: `${tpg} Tkl/G · ${round(havoc, 1)} Havoc · ${round(sacks, 1)} Sacks`,
        avgImpact,
        stats: { tacklesPerGame: tpg, havocPlays: round(havoc, 1), sacks: round(sacks, 1) },
      };
    }
    const pts = sum(logs, (l) => l.stats.fgm * 3 + l.stats.xpm);
    return {
      games: n,
      label,
      primaryValue: round(pts / n, 1),
      primaryLabel: 'Pts/G',
      summary: `${round(pts / n, 1)} Pts/G · Impact ${avgImpact}`,
      avgImpact,
      stats: { ptsPerGame: round(pts / n, 1) },
    };
  }

  if (sportKey === 'mbb' || sportKey === 'wbb') {
    const pts = sum(logs, (l) => l.stats.pts);
    const reb = sum(logs, (l) => l.stats.reb);
    const ast = sum(logs, (l) => l.stats.ast);
    const fgm = sum(logs, (l) => l.stats.fgm);
    const fga = sum(logs, (l) => l.stats.fga);
    const ppg = round(pts / n, 1);
    const rpg = round(reb / n, 1);
    const apg = round(ast / n, 1);
    const fgPct = pctNull(fgm, fga, 1);
    return {
      games: n,
      label,
      primaryValue: ppg,
      primaryLabel: 'PPG',
      summary: `${ppg} PPG · ${rpg} RPG · ${apg} APG${fgPct !== null ? ` · ${fgPct}% FG` : ''}`,
      avgImpact,
      stats: { ppg, rpg, apg, fgPct },
    };
  }

  if (sportKey === 'wsoc') {
    const mins = sum(logs, (l) => l.stats.minutes);
    const avgMin = round(mins / n, 0);
    if (unit === 'GK') {
      const saves = sum(logs, (l) => l.stats.saves);
      const ga = sum(logs, (l) => l.stats.goalsAllowed);
      const sho = logs.filter((l) => l.stats.shutout > 0 || (l.stats.minutes >= 45 && l.stats.goalsAllowed === 0)).length;
      const svPct = saves + ga > 0 ? pctNull(saves, saves + ga, 1) : null;
      const gaa = mins > 0 ? round((ga * 90) / mins, 2) : round(ga / n, 2);
      return {
        games: n,
        label,
        primaryValue: svPct ?? round(saves / n, 1),
        primaryLabel: svPct !== null ? 'Save %' : 'Saves/G',
        summary: `${svPct !== null ? `${svPct}% SV` : `${round(saves / n, 1)} SV/G`} · ${gaa} GAA · ${sho} SHO`,
        avgImpact,
        stats: { saves, goalsAllowed: ga, savePct: svPct, gaa, shutouts: sho },
      };
    }
    const goals = sum(logs, (l) => l.stats.goals);
    const assists = sum(logs, (l) => l.stats.assists);
    const shots = sum(logs, (l) => l.stats.shots);
    const pts = goals * 2 + assists;
    const ptsPg = round(pts / n, 2);
    return {
      games: n,
      label,
      primaryValue: ptsPg,
      primaryLabel: 'Pts/G',
      summary: `${goals}G · ${assists}A · ${round(shots / n, 1)} SH/G · ${avgMin}'/G`,
      avgImpact,
      stats: { goals, assists, points: pts, shots, avgMin },
    };
  }

  // WVB
  const sp = Math.max(1, sum(logs, (l) => l.stats.sp));
  const kills = sum(logs, (l) => l.stats.kills);
  const errors = sum(logs, (l) => l.stats.errors);
  const ta = sum(logs, (l) => l.stats.ta);
  const assists = sum(logs, (l) => l.stats.assists);
  const digs = sum(logs, (l) => l.stats.digs);
  const blocks = sum(logs, (l) => l.stats.totalBlocks);
  const hitPct = ta > 0 ? round((kills - errors) / ta, 3) : null;

  if (unit === 'S') {
    const aps = round(assists / sp, 2);
    const dps = round(digs / sp, 2);
    return {
      games: n,
      label,
      primaryValue: aps,
      primaryLabel: 'Ast/S',
      summary: `${aps} Ast/S · ${dps} Digs/S · ${round(blocks / sp, 2)} Blk/S`,
      avgImpact,
      stats: { assistsPerSet: aps, digsPerSet: dps, hitPct },
    };
  }
  if (unit === 'L/DS') {
    const dps = round(digs / sp, 2);
    const aps = round(assists / sp, 2);
    return {
      games: n,
      label,
      primaryValue: dps,
      primaryLabel: 'Digs/S',
      summary: `${dps} Digs/S · ${aps} Ast/S`,
      avgImpact,
      stats: { digsPerSet: dps, assistsPerSet: aps },
    };
  }
  const kps = round(kills / sp, 2);
  const bps = round(blocks / sp, 2);
  return {
    games: n,
    label,
    primaryValue: kps,
    primaryLabel: 'K/S',
    summary: `${kps} K/S · ${fmtHitPct(hitPct)} Hit% · ${bps} Blk/S`,
    avgImpact,
    stats: { killsPerSet: kps, hitPct, blocksPerSet: bps },
  };
}

/**
 * Build 4-6 sport- & role-native headline metrics for the player dossier.
 */
function buildHeadlineMetrics(sportKey, norm, raw, unit) {
  if (sportKey === 'football') {
    if (unit === 'QB') {
      const passComp = num(norm?.passComp ?? raw?.passing?.comp, 0);
      const passAtt = num(norm?.passAtt ?? raw?.passing?.att, 0);
      const passYds = num(norm?.passYds ?? raw?.passing?.yards, 0);
      const passTd = num(norm?.passTd ?? raw?.passing?.td, 0);
      const passInt = num(norm?.passInt ?? raw?.passing?.int, 0);
      const passEff =
        numOrNull(norm?.passEff) ??
        computeNcaaPassEfficiency({ comp: passComp, att: passAtt, yards: passYds, td: passTd, int: passInt });
      const anya =
        numOrNull(norm?.anya) ??
        computeAnyA({ att: passAtt, yards: passYds, td: passTd, int: passInt, sacks: 0, sackYds: 0 });
      const compPct = numOrNull(norm?.compPct) ?? pctNull(passComp, passAtt, 1);
      const ypa = numOrNull(norm?.ypa) ?? (passAtt > 0 ? round(passYds / passAtt, 2) : null);
      return [
        { id: 'pass-eff', label: 'Pass Eff.', value: passEff, formatted: passEff !== null ? passEff.toFixed(1) : '—', sublabel: 'NCAA Rating', highlight: true },
        { id: 'anya', label: 'ANY/A', value: anya, formatted: anya !== null ? anya.toFixed(2) : '—', sublabel: 'Adj. Net Yds/Att', highlight: false },
        { id: 'comp-pct', label: 'Comp %', value: compPct, formatted: compPct !== null ? `${compPct}%` : '—', sublabel: `${passComp}/${passAtt}`, highlight: false },
        { id: 'pass-yds', label: 'Pass Yards', value: passYds, formatted: passYds.toLocaleString(), sublabel: `${num(norm?.passYdsPerGame, 0)} YPG`, highlight: false },
        { id: 'td-int', label: 'TD / INT', value: passTd, formatted: `${passTd} / ${passInt}`, sublabel: `${ypa !== null ? `${ypa} YPA` : 'Passing'}`, highlight: false },
        { id: 'rush-yds', label: 'Rush Yards', value: num(norm?.rushYds, 0), formatted: `${num(norm?.rushYds, 0)}`, sublabel: `${num(norm?.rushTd, 0)} Rush TD`, highlight: false },
      ];
    }
    if (unit === 'RB') {
      const rushYds = num(norm?.rushYds ?? raw?.rushing?.yards, 0);
      const rushAtt = num(norm?.rushAtt ?? raw?.rushing?.att, 0);
      const ypc = numOrNull(norm?.ypc) ?? (rushAtt > 0 ? round(rushYds / rushAtt, 2) : null);
      const rushTd = num(norm?.rushTd ?? raw?.rushing?.td, 0);
      const scrim = num(norm?.scrimmageYds, rushYds + num(norm?.recYds ?? raw?.receiving?.yards, 0));
      const share = numOrNull(norm?.rushSharePct);
      const rec = num(norm?.receptions ?? raw?.receiving?.rec, 0);
      return [
        { id: 'rush-yds', label: 'Rush Yards', value: rushYds, formatted: rushYds.toLocaleString(), sublabel: `${rushAtt} carries`, highlight: true },
        { id: 'ypc', label: 'Yards / Carry', value: ypc, formatted: ypc !== null ? ypc.toFixed(2) : '—', sublabel: `${num(norm?.rushYdsPerGame, 0)} YPG`, highlight: false },
        { id: 'rush-td', label: 'Rush TDs', value: rushTd, formatted: String(rushTd), sublabel: `${num(norm?.totalTds, rushTd)} Total TDs`, highlight: false },
        { id: 'scrimmage', label: 'Scrimmage Yds', value: scrim, formatted: scrim.toLocaleString(), sublabel: `${num(norm?.totalTouches, rushAtt + rec)} touches`, highlight: false },
        { id: 'rush-share', label: 'Rush Share', value: share, formatted: share !== null ? `${share}%` : '—', sublabel: 'of Team Carries', highlight: false },
        { id: 'rec', label: 'Receptions', value: rec, formatted: String(rec), sublabel: `${num(norm?.recYds, 0)} Rec Yds`, highlight: false },
      ];
    }
    if (unit === 'WR/TE') {
      const recYds = num(norm?.recYds ?? raw?.receiving?.yards, 0);
      const rec = num(norm?.receptions ?? raw?.receiving?.rec, 0);
      const ypr = numOrNull(norm?.ypr) ?? (rec > 0 ? round(recYds / rec, 1) : null);
      const recTd = num(norm?.recTd ?? raw?.receiving?.td, 0);
      const share = numOrNull(norm?.recYardSharePct ?? norm?.recSharePct);
      const lng = numOrNull(norm?.recLong ?? raw?.receiving?.long);
      return [
        { id: 'rec-yds', label: 'Rec Yards', value: recYds, formatted: recYds.toLocaleString(), sublabel: `${num(norm?.recYdsPerGame, 0)} YPG`, highlight: true },
        { id: 'receptions', label: 'Receptions', value: rec, formatted: String(rec), sublabel: 'Catches', highlight: false },
        { id: 'ypr', label: 'Yards / Rec', value: ypr, formatted: ypr !== null ? ypr.toFixed(1) : '—', sublabel: 'Explosiveness', highlight: false },
        { id: 'rec-td', label: 'Rec TDs', value: recTd, formatted: String(recTd), sublabel: 'Scoring', highlight: false },
        { id: 'rec-share', label: 'Air Yard Share', value: share, formatted: share !== null ? `${share}%` : '—', sublabel: 'of Team Pass Yds', highlight: false },
        { id: 'long', label: 'Longest Rec', value: lng, formatted: lng !== null ? `${lng} yds` : '—', sublabel: 'Peak Play', highlight: false },
      ];
    }
    if (unit === 'DEF') {
      const tackles = num(norm?.tackles ?? raw?.defense?.tackles, 0);
      const solo = num(norm?.solo ?? raw?.defense?.solo, 0);
      const havoc = num(norm?.havocPlays, 0);
      const tfl = num(norm?.tfl ?? raw?.defense?.tfl, 0);
      const sacks = num(norm?.sacks ?? raw?.defense?.sacks, 0);
      const defInt = num(norm?.defInt ?? raw?.defense?.int, 0);
      const pbu = num(norm?.pbu ?? raw?.defense?.pbu, 0);
      const share = numOrNull(norm?.havocSharePct);
      return [
        { id: 'havoc', label: 'Havoc Plays', value: havoc, formatted: String(havoc), sublabel: 'TFL+SCK+INT+FF+PBU', highlight: true },
        { id: 'tackles', label: 'Total Tackles', value: tackles, formatted: String(tackles), sublabel: `${solo} Solo`, highlight: false },
        { id: 'tfl', label: 'TFL', value: tfl, formatted: String(tfl), sublabel: 'Tackles for Loss', highlight: false },
        { id: 'sacks', label: 'Sacks', value: sacks, formatted: String(sacks), sublabel: 'QB Takedowns', highlight: false },
        { id: 'int-pbu', label: 'INT / PBU', value: defInt + pbu, formatted: `${defInt} / ${pbu}`, sublabel: 'Pass Disruption', highlight: false },
        { id: 'havoc-share', label: 'Havoc Share', value: share, formatted: share !== null ? `${share}%` : '—', sublabel: 'of Team Havoc', highlight: false },
      ];
    }
    const punts = num(norm?.punts ?? raw?.punting?.punts, 0);
    const fgm = num(norm?.fgm ?? raw?.kicking?.fgm, 0);
    const fga = num(norm?.fga ?? raw?.kicking?.fga, 0);
    if (punts >= 5 && fga === 0) {
      const avg = numOrNull(norm?.puntAvg ?? raw?.punting?.avg);
      const in20 = num(norm?.puntsIn20 ?? raw?.punting?.in20, 0);
      const lng = num(norm?.puntLong ?? raw?.punting?.long, 0);
      return [
        { id: 'punt-avg', label: 'Punt Avg', value: avg, formatted: avg !== null ? `${avg.toFixed(1)} yds` : '—', sublabel: `${punts} Punts`, highlight: true },
        { id: 'in20', label: 'Inside 20', value: in20, formatted: String(in20), sublabel: `${pctNull(in20, punts, 1) ?? 0}% Pin Rate`, highlight: false },
        { id: 'punt-long', label: 'Long Punt', value: lng, formatted: `${lng} yds`, sublabel: 'Peak Distance', highlight: false },
        { id: 'gp', label: 'Games Played', value: num(norm?.gp ?? raw?.gp, 0), formatted: String(num(norm?.gp ?? raw?.gp, 0)), sublabel: 'Appearances', highlight: false },
      ];
    }
    const xpm = num(norm?.xpm ?? raw?.kicking?.xpm, 0);
    const xpa = num(norm?.xpa ?? raw?.kicking?.xpa, 0);
    const fgPct = pctNull(fgm, fga, 1);
    return [
      { id: 'fg', label: 'Field Goals', value: fgm, formatted: `${fgm}/${fga}`, sublabel: fgPct !== null ? `${fgPct}%` : 'FG', highlight: true },
      { id: 'xp', label: 'Extra Points', value: xpm, formatted: `${xpm}/${xpa}`, sublabel: 'PAT', highlight: false },
      { id: 'kick-pts', label: 'Kicking Pts', value: fgm * 3 + xpm, formatted: String(fgm * 3 + xpm), sublabel: 'Total Points', highlight: false },
      { id: 'gp', label: 'Games Played', value: num(norm?.gp ?? raw?.gp, 0), formatted: String(num(norm?.gp ?? raw?.gp, 0)), sublabel: 'Appearances', highlight: false },
    ];
  }

  if (sportKey === 'mbb' || sportKey === 'wbb') {
    const gp = Math.max(1, num(norm?.gp ?? raw?.gp, 0));
    const ppg = numOrNull(norm?.ppg) ?? round(num(raw?.pts, 0) / gp, 1);
    const rpg = numOrNull(norm?.rpg) ?? round(num(raw?.reb, 0) / gp, 1);
    const apg = numOrNull(norm?.apg) ?? round(num(raw?.ast, 0) / gp, 1);
    const tsPct = numOrNull(norm?.tsPct);
    const usgPct = numOrNull(norm?.usgPct);
    const stocksPer40 = numOrNull(norm?.stocksPer40);
    const fgPct = numOrNull(norm?.fgPct);
    const threePct = numOrNull(norm?.threePct);

    return [
      { id: 'ppg', label: 'PPG', value: ppg, formatted: ppg !== null ? ppg.toFixed(1) : '—', sublabel: `${num(norm?.mpg, 0)} MPG`, highlight: true },
      { id: 'ts-pct', label: 'True Shooting', value: tsPct, formatted: tsPct !== null ? `${tsPct}%` : '—', sublabel: fgPct !== null ? `${fgPct}% FG` : 'Efficiency', highlight: false },
      { id: 'usg-pct', label: 'Usage %', value: usgPct, formatted: usgPct !== null ? `${usgPct}%` : '—', sublabel: 'Possession Load', highlight: false },
      { id: 'rpg', label: 'RPG', value: rpg, formatted: rpg !== null ? rpg.toFixed(1) : '—', sublabel: `${num(norm?.reb, 0)} Total Reb`, highlight: false },
      { id: 'apg', label: 'APG', value: apg, formatted: apg !== null ? apg.toFixed(1) : '—', sublabel: norm?.astToTov !== null && norm?.astToTov !== undefined ? `${norm.astToTov} AST/TO` : 'Playmaking', highlight: false },
      {
        id: 'stocks40',
        label: 'Stocks / 40',
        value: stocksPer40,
        formatted: stocksPer40 !== null ? stocksPer40.toFixed(1) : '—',
        sublabel: threePct !== null ? `${threePct}% 3PT` : `${num(norm?.spg, 0)} STL · ${num(norm?.bpg, 0)} BLK`,
        highlight: false,
      },
    ];
  }

  if (sportKey === 'wsoc') {
    if (unit === 'GK') {
      const gk = norm?.gk || raw?.gk || {};
      const svPct = numOrNull(gk.savePct);
      const gaa = numOrNull(gk.gaa);
      const sho = num(gk.shutouts, 0);
      const saves = num(gk.saves, 0);
      const saves90 = numOrNull(gk.savesPer90);
      const gPrev = numOrNull(gk.goalsPrevented);
      const gkMin = num(gk.minutes ?? norm?.minutes, 0);
      return [
        { id: 'sv-pct', label: 'Save %', value: svPct, formatted: svPct !== null ? `${svPct}%` : '—', sublabel: `${saves} Saves`, highlight: true },
        { id: 'gaa', label: 'GAA', value: gaa, formatted: gaa !== null ? gaa.toFixed(2) : '—', sublabel: `${num(gk.goalsAllowed, 0)} Goals Allowed`, highlight: false },
        { id: 'shutouts', label: 'Clean Sheets', value: sho, formatted: String(sho), sublabel: gk.shutoutPct != null ? `${gk.shutoutPct}% SHO%` : 'Shutouts', highlight: false },
        { id: 'saves-90', label: 'Saves / 90', value: saves90, formatted: saves90 !== null ? saves90.toFixed(2) : '—', sublabel: `${num(gk.shotsFaced, 0)} Shots Faced`, highlight: false },
        { id: 'goals-prev', label: 'Goals Prev.', value: gPrev, formatted: gPrev !== null ? fmtSigned(gPrev, 1) : '—', sublabel: 'vs. Modeled xGA', highlight: false },
        { id: 'gk-min', label: 'Minutes', value: gkMin, formatted: `${gkMin}'`, sublabel: `${num(gk.gs, 0)}/${num(gk.gp, 0)} Starts`, highlight: false },
      ];
    }
    const goals = num(norm?.goals ?? raw?.goals, 0);
    const assists = num(norm?.assists ?? raw?.assists, 0);
    const points = num(norm?.points ?? raw?.points, goals * 2 + assists);
    const shots = num(norm?.shots ?? raw?.shots, 0);
    const sog = num(norm?.shotsOnGoal ?? raw?.shotsOnGoal, 0);
    const sogPct = numOrNull(norm?.sogPct) ?? (shots > 0 ? pctNull(sog, shots, 1) : null);
    const minutes = num(norm?.minutes ?? raw?.minutes, 0);
    const gwg = num(norm?.gwg ?? raw?.gwg, 0);
    const pts90 = numOrNull(norm?.pointsPer90);
    return [
      { id: 'goals', label: 'Goals', value: goals, formatted: String(goals), sublabel: norm?.goalsPer90 != null ? `${norm.goalsPer90} G/90` : 'Season Goals', highlight: true },
      { id: 'assists', label: 'Assists', value: assists, formatted: String(assists), sublabel: norm?.assistsPer90 != null ? `${norm.assistsPer90} A/90` : 'Playmaking', highlight: false },
      { id: 'points', label: 'Points', value: points, formatted: String(points), sublabel: pts90 !== null ? `${pts90} Pts/90` : '2G + 1A', highlight: false },
      { id: 'shots', label: 'Shots / SOG%', value: shots, formatted: `${shots} (${sogPct !== null ? `${sogPct}%` : '—'})`, sublabel: `${sog} On Target`, highlight: false },
      { id: 'minutes', label: 'Minutes', value: minutes, formatted: `${minutes}'`, sublabel: `${num(norm?.minPerGame, 0)} min/G`, highlight: false },
      { id: 'gwg', label: 'GWG / Cards', value: gwg, formatted: `${gwg} GWG`, sublabel: `${num(norm?.yellowCards, 0)} YC · ${num(norm?.redCards, 0)} RC`, highlight: false },
    ];
  }

  // WVB
  const sp = Math.max(1, num(norm?.sp ?? raw?.sp, 0));
  const hitPct = numOrNull(norm?.hitPct);
  const kps = numOrNull(norm?.killsPerSet) ?? round(num(raw?.kills, 0) / sp, 2);
  const pps = numOrNull(norm?.pointsPerSet) ?? round(num(raw?.points, 0) / sp, 2);
  const bps = numOrNull(norm?.blocksPerSet) ?? round(num(raw?.totalBlocks, 0) / sp, 2);
  const dps = numOrNull(norm?.digsPerSet) ?? round(num(raw?.digs, 0) / sp, 2);
  const aps = numOrNull(norm?.assistsPerSet) ?? round(num(raw?.assists, 0) / sp, 2);
  const acesPs = numOrNull(norm?.acesPerSet) ?? round(num(raw?.aces, 0) / sp, 2);
  const recPct = numOrNull(norm?.recPct);

  if (unit === 'S') {
    return [
      { id: 'ast-s', label: 'Assists / Set', value: aps, formatted: aps !== null ? aps.toFixed(2) : '—', sublabel: `${num(norm?.assists, 0)} Total Ast`, highlight: true },
      { id: 'digs-s', label: 'Digs / Set', value: dps, formatted: dps !== null ? dps.toFixed(2) : '—', sublabel: `${num(norm?.digs, 0)} Total Digs`, highlight: false },
      { id: 'hit-pct', label: 'Hit %', value: hitPct, formatted: fmtHitPct(hitPct), sublabel: `${num(norm?.kills, 0)} Kills`, highlight: false },
      { id: 'blk-s', label: 'Blocks / Set', value: bps, formatted: bps !== null ? bps.toFixed(2) : '—', sublabel: `${num(norm?.totalBlocks, 0)} Total Blk`, highlight: false },
      { id: 'aces-s', label: 'Aces / Set', value: acesPs, formatted: acesPs !== null ? acesPs.toFixed(2) : '—', sublabel: `${num(norm?.aces, 0)} Aces`, highlight: false },
      { id: 'pts-s', label: 'Points / Set', value: pps, formatted: pps !== null ? pps.toFixed(2) : '—', sublabel: `${num(norm?.sp, 0)} Sets`, highlight: false },
    ];
  }
  if (unit === 'L/DS') {
    return [
      { id: 'digs-s', label: 'Digs / Set', value: dps, formatted: dps !== null ? dps.toFixed(2) : '—', sublabel: `${num(norm?.digs, 0)} Total Digs`, highlight: true },
      { id: 'rec-pct', label: 'Reception %', value: recPct, formatted: recPct !== null ? `${recPct}%` : '—', sublabel: `${num(norm?.re, 0)} Rec Err`, highlight: false },
      { id: 'aces-s', label: 'Aces / Set', value: acesPs, formatted: acesPs !== null ? acesPs.toFixed(2) : '—', sublabel: `${num(norm?.aces, 0)} Aces`, highlight: false },
      { id: 'ast-s', label: 'Assists / Set', value: aps, formatted: aps !== null ? aps.toFixed(2) : '—', sublabel: `${num(norm?.assists, 0)} Out-of-Sys`, highlight: false },
      { id: 'sp', label: 'Sets Played', value: num(norm?.sp, 0), formatted: String(num(norm?.sp, 0)), sublabel: `${num(norm?.mp, 0)} Matches`, highlight: false },
    ];
  }
  return [
    { id: 'hit-pct', label: 'Hitting %', value: hitPct, formatted: fmtHitPct(hitPct), sublabel: `${num(norm?.kills, 0)}K-${num(norm?.errors, 0)}E/${num(norm?.ta, 0)}TA`, highlight: true },
    { id: 'kills-s', label: 'Kills / Set', value: kps, formatted: kps !== null ? kps.toFixed(2) : '—', sublabel: `${num(norm?.kills, 0)} Total Kills`, highlight: false },
    { id: 'pts-s', label: 'Points / Set', value: pps, formatted: pps !== null ? pps.toFixed(2) : '—', sublabel: `${num(norm?.points, 0)} Total Pts`, highlight: false },
    { id: 'blk-s', label: 'Blocks / Set', value: bps, formatted: bps !== null ? bps.toFixed(2) : '—', sublabel: `${num(norm?.totalBlocks, 0)} Total Blk`, highlight: false },
    { id: 'digs-s', label: 'Digs / Set', value: dps, formatted: dps !== null ? dps.toFixed(2) : '—', sublabel: `${num(norm?.digs, 0)} Digs`, highlight: false },
    { id: 'aces-s', label: 'Aces / Set', value: acesPs, formatted: acesPs !== null ? acesPs.toFixed(2) : '—', sublabel: `${num(norm?.aces, 0)} Aces`, highlight: false },
  ];
}

/**
 * Generate 2-3 concise data-backed scouting notes for a player.
 */
function buildScoutingNotes(sportKey, bio, norm, splits, bestGame, gameLogs, evaluation = null) {
  const notes = [];
  const firstName = String(bio.name || 'Player').split(' ')[0];

  // Note 1: Role Profile Highlight
  if (evaluation && evaluation.pillars?.length > 0 && evaluation.strengths?.length > 0) {
    const topStr = evaluation.strengths[0];
    const secStr = evaluation.secondaryImpacts?.[0] || evaluation.strengths[1] || null;
    notes.push({
      id: 'player-multidim-footprint',
      category: `${evaluation.roleGroup} Role`,
      tone: evaluation.overallIndex >= 65 ? 'positive' : 'brand',
      title: `${evaluation.tier} (${evaluation.overallIndex}/100) · Led by ${topStr.label}`,
      metric: `${evaluation.overallIndex}`,
      metricLabel: 'Role Index',
      summary: `${firstName} grades out as ${evaluation.tier} among ${evaluation.roleGroup} contributors, led by ${topStr.label} (${topStr.detail})${secStr ? ` with added value in ${secStr.label} (${secStr.detail})` : ''}.`,
    });
  }

  // Note 2: Form Trend (Last 3 vs Season)
  if (splits?.last3 && splits.last3.games >= 2 && splits.last3.primaryValue !== null && splits.last3.seasonAvg !== null) {
    const { formTrend, primaryValue, primaryLabel, seasonAvg, deltaFormatted } = splits.last3;
    const tone = formTrend === 'rising' ? 'positive' : formTrend === 'cooling' ? 'caution' : 'neutral';
    const title =
      formTrend === 'rising'
        ? 'Trending Up Over Last 3 Games'
        : formTrend === 'cooling'
          ? 'Recent Dip Below Season Baseline'
          : 'Consistent Recent Production';
    notes.push({
      id: 'player-form-trend',
      category: 'Recent Form',
      tone,
      title,
      metric: `${primaryValue}`,
      metricLabel: `Last ${splits.last3.games} ${primaryLabel}`,
      summary: `${firstName} is averaging ${primaryValue} ${primaryLabel} over the last ${splits.last3.games} games compared to ${seasonAvg} across the season (${deltaFormatted}).`,
    });
  }

  // Note 3: Win vs Loss or Home vs Away impact split
  const wSplit = splits?.wins;
  const lSplit = splits?.losses;
  const hSplit = splits?.home;
  const aSplit = splits?.away;
  if (wSplit?.games >= 2 && lSplit?.games >= 2 && wSplit.primaryValue !== null && lSplit.primaryValue !== null) {
    const diff = round(wSplit.primaryValue - lSplit.primaryValue, 1);
    if (Math.abs(diff) >= 0.3) {
      notes.push({
        id: 'player-win-correlation',
        category: 'Winning Impact',
        tone: diff > 0 ? 'positive' : 'neutral',
        title: diff > 0 ? 'Higher Output in USD Wins' : 'Steady Output Regardless of Result',
        metric: fmtSigned(diff, 1),
        metricLabel: `Win vs. Loss ${wSplit.primaryLabel}`,
        summary: `Produces ${wSplit.primaryValue} ${wSplit.primaryLabel} in USD wins (${wSplit.games} GP) vs. ${lSplit.primaryValue} in losses (${lSplit.games} GP).`,
      });
    }
  } else if (hSplit?.games >= 2 && aSplit?.games >= 2 && hSplit.primaryValue !== null && aSplit.primaryValue !== null) {
    const diff = round(hSplit.primaryValue - aSplit.primaryValue, 1);
    notes.push({
      id: 'player-venue-split',
      category: 'Venue Split',
      tone: 'neutral',
      title: diff >= 0 ? 'Stronger Home Output' : 'Stronger Road Output',
      metric: `${hSplit.primaryValue} / ${aSplit.primaryValue}`,
      metricLabel: `Home / Away ${hSplit.primaryLabel}`,
      summary: `Logs ${hSplit.summary} at home (${hSplit.games} GP) vs. ${aSplit.summary} away (${aSplit.games} GP).`,
    });
  }

  // Note 4: Peak Outing
  if (bestGame) {
    notes.push({
      id: 'player-peak-game',
      category: 'Peak Performance',
      tone: 'brand',
      title: `Season-Best vs. ${bestGame.opponent}`,
      metric: `${bestGame.gameImpact}`,
      metricLabel: bestGame.impactLabel || 'Impact',
      summary: `Delivered a season-high outing on ${bestGame.dateDisplay} (${bestGame.scoreDisplay}): ${bestGame.statLine}.`,
    });
  } else if (gameLogs.length === 0) {
    notes.push({
      id: 'player-role-note',
      category: 'Profile',
      tone: 'neutral',
      title: bio.archetype || 'Roster Contributor',
      metric: bio.gp ? `${bio.gp} GP` : '—',
      metricLabel: 'Season',
      summary: `${bio.name} (${bio.position}${bio.year ? ` · ${bio.year}` : ''}) has season totals recorded with no individual game logs yet.`,
    });
  }

  return notes.slice(0, 3);
}

/**
 * Lazily compute sportAnalytics if caller omitted it so evaluation & teamAvg are always 100% consistent.
 */
function ensureSportAnalytics(sportKey, dataset, season, sportAnalytics) {
  if (sportAnalytics) return sportAnalytics;
  if (!dataset || typeof dataset !== 'object') return null;
  const opts = season ? { season } : {};
  if (sportKey === 'football') return analyzeFootball(dataset, opts);
  if (sportKey === 'mbb') return analyzeMensBasketball(dataset, opts);
  if (sportKey === 'wbb') return analyzeWomensBasketball(dataset, opts);
  if (sportKey === 'wvb') return analyzeWomensVolleyball(dataset, opts);
  if (sportKey === 'wsoc') return analyzeWomensSoccer(dataset, opts);
  return null;
}

/**
 * Build a complete granular player profile for any USD Coyote across all 5 sports.
 *
 * @param {'football'|'mbb'|'wbb'|'wvb'|'wsoc'} sportKey
 * @param {string|object} playerOrId - Player ID string, raw dataset player, or analytics player object
 * @param {object} dataset - Raw sport JSON dataset
 * @param {object} [sportAnalytics] - Optional output from analyzeSport(sportKey, dataset)
 * @returns {object} Enriched PlayerProfile dossier with multi-dimensional `evaluation`
 */
export function analyzePlayerProfile(sportKey, playerOrId, dataset, sportAnalytics = null) {
  const requestedSeason = sportAnalytics?.season || null;
  const effectiveAnalytics = ensureSportAnalytics(sportKey, dataset, requestedSeason, sportAnalytics);
  const slice = extractSeasonSlice(dataset, effectiveAnalytics?.season || requestedSeason);
  const { raw, norm } = resolvePlayerRecords(sportKey, playerOrId, slice, effectiveAnalytics);

  if (!raw && !norm) {
    return {
      found: false,
      sport: sportKey,
      season: slice.season,
      bio: null,
      evaluation: null,
      headlineMetrics: [],
      splits: null,
      formTrend: 'steady',
      formLabel: 'STEADY',
      gameLogs: [],
      impactSeries: [],
      bestGame: null,
      scoutingNotes: [],
    };
  }

  const unit =
    sportKey === 'football'
      ? inferFootballUnit(norm, raw)
      : sportKey === 'wvb'
        ? norm?.positionalArchetype || raw?.position || 'OH'
        : sportKey === 'wsoc'
          ? norm?.roleGroup || inferSoccerRoleGroup(raw || norm)
          : norm?.position || raw?.position || 'G';

  let archetype = 'Coyotes Contributor';
  if (sportKey === 'football') archetype = inferFootballArchetype(unit, norm || raw);
  else if (sportKey === 'mbb') archetype = norm?.quadrant || 'Rotation Guard/Forward';
  else if (sportKey === 'wbb') archetype = norm?.archetype || 'Rotation Contributor';
  else if (sportKey === 'wvb') archetype = inferWvbArchetype(norm, raw);
  else if (sportKey === 'wsoc') archetype = inferWsocArchetype(norm, raw, unit);

  const bio = {
    id: String(raw?.id ?? norm?.id ?? raw?.playerId ?? norm?.name ?? 'unknown'),
    name: raw?.name ?? norm?.name ?? raw?.fullName ?? 'Unknown Player',
    jersey: raw?.jersey ?? norm?.jersey ?? raw?.number ?? norm?.number ?? null,
    position: raw?.position ?? norm?.position ?? unit,
    unit,
    side: raw?.side ?? norm?.side ?? null,
    year: raw?.year ?? norm?.year ?? raw?.class ?? null,
    height: raw?.height ?? norm?.height ?? null,
    weight: raw?.weight ?? norm?.weight ?? null,
    hometown: raw?.hometown ?? norm?.hometown ?? null,
    previousSchool: raw?.previousSchool ?? norm?.previousSchool ?? null,
    headshot: raw?.headshot ?? norm?.headshot ?? null,
    archetype,
    gp: num(norm?.gp ?? raw?.gp ?? norm?.mp ?? raw?.mp, 0),
    gs: num(norm?.gs ?? raw?.gs ?? norm?.ms ?? raw?.ms, 0),
    sp: sportKey === 'wvb' ? num(norm?.sp ?? raw?.sp, 0) : null,
    minutes: sportKey === 'wsoc' ? num(norm?.minutes ?? raw?.minutes, 0) : null,
    isGoalkeeper: sportKey === 'wsoc' ? unit === 'GK' : false,
  };

  // Build lookup map of season games
  const gamesById = new Map();
  for (const g of slice.games) {
    if (g?.id !== undefined && g?.id !== null) gamesById.set(String(g.id), g);
  }

  const rawLogs = gatherRawGameLogs(raw, norm, slice.games);
  const normalizedLogs = rawLogs
    .map((entry) => {
      const gameObj = entry?.gameId ? gamesById.get(String(entry.gameId)) || null : null;
      return normalizeGameLogEntry(sportKey, entry, gameObj, unit);
    })
    .sort((a, b) => {
      const ta = a.date ? Date.parse(a.date) : NaN;
      const tb = b.date ? Date.parse(b.date) : NaN;
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
      return 0;
    });

  // Ensure bio.gp reflects actual gameLogs if season gp was 0
  if (bio.gp === 0 && normalizedLogs.length > 0) {
    bio.gp = normalizedLogs.length;
  }

  // Situational splits
  const homeLogs = normalizedLogs.filter((l) => l.location === 'home');
  const awayLogs = normalizedLogs.filter((l) => l.location === 'away' || l.location === 'neutral');
  const winLogs = normalizedLogs.filter((l) => l.result === 'W');
  const lossLogs = normalizedLogs.filter((l) => l.result === 'L');
  const drawLogs = normalizedLogs.filter((l) => l.result === 'T');
  const last3Logs = normalizedLogs.slice(-3);

  const seasonSplit = summarizeLogSplit(sportKey, normalizedLogs, 'Season', unit);
  const homeSplit = summarizeLogSplit(sportKey, homeLogs, 'Home', unit);
  const awaySplit = summarizeLogSplit(sportKey, awayLogs, 'Away / Neutral', unit);
  const winsSplit = summarizeLogSplit(sportKey, winLogs, 'In Wins', unit);
  const lossesSplit = summarizeLogSplit(sportKey, lossLogs, 'In Losses', unit);
  const drawsSplit = summarizeLogSplit(sportKey, drawLogs, 'In Draws', unit);
  const last3Base = summarizeLogSplit(sportKey, last3Logs, `Last ${last3Logs.length} Games`, unit);

  // Determine recent form trend comparing last 3 vs season average
  let formTrend = 'steady';
  let delta = null;
  let deltaFormatted = '—';
  if (last3Logs.length >= 2 && last3Base.primaryValue !== null && seasonSplit.primaryValue !== null) {
    const decimals = sportKey === 'wvb' || sportKey === 'wsoc' ? 2 : 1;
    delta = round(last3Base.primaryValue - seasonSplit.primaryValue, decimals);
    deltaFormatted = `${fmtSigned(delta, decimals)} vs season`;
    const ratio = safeDiv(last3Base.primaryValue, Math.max(0.5, Math.abs(seasonSplit.primaryValue)), 1);
    if (ratio >= 1.12 && delta > 0) formTrend = 'rising';
    else if (ratio <= 0.88 && delta < 0) formTrend = 'cooling';
  }

  const formLabel = formTrend.toUpperCase();
  const splits = {
    season: seasonSplit,
    home: homeSplit,
    away: awaySplit,
    wins: winsSplit,
    losses: lossesSplit,
    ...(sportKey === 'wsoc' ? { draws: drawsSplit } : {}),
    last3: {
      ...last3Base,
      seasonAvg: seasonSplit.primaryValue,
      delta,
      deltaFormatted,
      formTrend,
      formLabel,
    },
  };

  // Peak outing
  let bestGame = null;
  if (normalizedLogs.length > 0) {
    const sortedBest = [...normalizedLogs].sort((a, b) => b.gameImpact - a.gameImpact);
    const peak = sortedBest[0];
    bestGame = {
      gameId: peak.gameId,
      date: peak.date,
      dateDisplay: peak.dateDisplay,
      opponent: peak.opponent,
      opponentAbbr: peak.opponentAbbr,
      result: peak.result,
      scoreDisplay: peak.scoreDisplay,
      gameImpact: peak.gameImpact,
      impactLabel: peak.impactLabel,
      statLine: peak.statLine,
      headline: `${peak.statLine} vs. ${peak.opponent} (${peak.scoreDisplay})`,
      stats: peak.stats,
    };
  }

  const evaluation = norm?.evaluation || null;
  const headlineMetrics = buildHeadlineMetrics(sportKey, norm, raw, unit);
  const scoutingNotes = buildScoutingNotes(sportKey, bio, norm, splits, bestGame, normalizedLogs, evaluation);

  return {
    found: true,
    sport: sportKey,
    season: slice.season,
    bio,
    evaluation,
    headlineMetrics,
    splits,
    formTrend,
    formLabel,
    gameLogs: normalizedLogs,
    impactSeries: normalizedLogs.map((l) => l.gameImpact),
    bestGame,
    scoutingNotes,
  };
}
