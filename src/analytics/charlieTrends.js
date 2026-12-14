/**
 * Risers & Fallers, ported from the nightly graphics pipeline (trends.py).
 * Input is the game-log file: one line per player per game, from goyotes box scores.
 *
 * Eligibility: at least 10 MPG and at least 8 games.
 * Signals: points, rebounds, and assists per 40, plus TS%.
 * A per-40 signal counts at 10% AND 1.0 per 40. TS% counts at 3 percentage points.
 * Rising or Cooling needs a net of 2 or more signals. Otherwise Steady.
 */

export const TREND_RULE = {
  minMpg: 10,
  minGp: 8,
  window: 5,
  relMove: 0.1,
  absMove: 1,
  tsMove: 3,
  netFlag: 2,
};

const STAT_KEYS = ['min', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'orb', 'drb', 'reb', 'ast', 'to', 'stl', 'blk', 'pf'];

/**
 * Python 3 round(): half ties to even. Needed so borderline rates match trends.py.
 */
export function pythonRound(value, decimals = 0) {
  if (!Number.isFinite(value)) return null;
  const sign = value < 0 ? -1 : 1;
  const factor = 10 ** decimals;
  const scaled = Math.abs(value) * factor;
  const floor = Math.floor(scaled + 1e-10);
  const diff = scaled - floor;
  let rounded = floor;
  if (diff > 0.5 + 1e-8) rounded = floor + 1;
  else if (Math.abs(diff - 0.5) <= 1e-8) rounded = floor % 2 === 0 ? floor : floor + 1;
  const out = (sign * rounded) / factor;
  return Object.is(out, -0) ? 0 : out;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function trueShootingPct(pts, fga, fta) {
  const denom = 2 * (fga + 0.44 * fta);
  if (!denom) return null;
  return pythonRound((100 * pts) / denom, 1);
}

function per40(total, minutes) {
  if (!minutes) return null;
  return pythonRound((40 * total) / minutes, 1);
}

function aggregate(lines) {
  const totals = {};
  for (const key of STAT_KEYS) {
    totals[key] = lines.reduce((sum, line) => sum + num(line[key]), 0);
  }
  const games = lines.length;
  return {
    gp: games,
    mpg: games ? pythonRound(totals.min / games, 1) : 0,
    ppg: games ? pythonRound(totals.pts / games, 1) : 0,
    rpg: games ? pythonRound(totals.reb / games, 1) : 0,
    apg: games ? pythonRound(totals.ast / games, 1) : 0,
    ts: trueShootingPct(totals.pts, totals.fga, totals.fta),
    pts40: per40(totals.pts, totals.min),
    reb40: per40(totals.reb, totals.min),
    ast40: per40(totals.ast, totals.min),
  };
}

function signalDirection(seasonRate, recentRate) {
  if (seasonRate == null || recentRate == null || seasonRate === 0) return 0;
  if (recentRate >= seasonRate * (1 + TREND_RULE.relMove) && recentRate - seasonRate >= TREND_RULE.absMove) {
    return 1;
  }
  if (recentRate <= seasonRate * (1 - TREND_RULE.relMove) && seasonRate - recentRate >= TREND_RULE.absMove) {
    return -1;
  }
  return 0;
}

export function classifyTrend(season, recent) {
  const signals = {
    pts40: signalDirection(season.pts40, recent.pts40),
    reb40: signalDirection(season.reb40, recent.reb40),
    ast40: signalDirection(season.ast40, recent.ast40),
    ts: 0,
  };
  if (season.ts != null && recent.ts != null) {
    if (recent.ts - season.ts >= TREND_RULE.tsMove) signals.ts = 1;
    else if (season.ts - recent.ts >= TREND_RULE.tsMove) signals.ts = -1;
  }
  const net = signals.pts40 + signals.reb40 + signals.ast40 + signals.ts;
  const status = net >= TREND_RULE.netFlag ? 'Rising' : net <= -TREND_RULE.netFlag ? 'Cooling' : 'Steady';
  return { status, net, signals };
}

function playerEntries(gamelogs) {
  const players = gamelogs?.players;
  if (!players || typeof players !== 'object' || Array.isArray(players)) return [];
  return Object.entries(players).map(([name, entry]) => ({
    name,
    num: entry?.num || '',
    games: Array.isArray(entry?.games) ? entry.games.slice().sort((a, b) => num(a.n) - num(b.n)) : [],
  }));
}

/**
 * @param {object} gamelogs public/data/charlie/*-gamelogs.json
 */
export function buildRisers(gamelogs) {
  const { window, minMpg, minGp } = TREND_RULE;
  const rows = [];
  for (const player of playerEntries(gamelogs)) {
    const games = player.games;
    const season = aggregate(games);
    const recentLines = games.slice(-window);
    const recent = aggregate(recentLines);
    const eligible = season.mpg >= minMpg && season.gp >= minGp && games.length >= window;
    const trend = eligible ? classifyTrend(season, recent) : { status: null, net: null, signals: null };
    const roll = games.map((game, index) => {
      const slice = games.slice(Math.max(0, index - window + 1), index + 1);
      const rates = aggregate(slice);
      return {
        short: game.short || '',
        label: game.label || game.date || '',
        pts: num(game.pts),
        roll5: rates.ppg,
        full: slice.length === window,
      };
    });
    rows.push({
      name: player.name,
      num: player.num,
      eligible,
      status: trend.status,
      net: trend.net,
      signals: trend.signals,
      season,
      last5: recent,
      lastGames: recentLines.map((game) => `${game.short || game.opp || ''} ${num(game.pts)}`.trim()),
      roll,
    });
  }

  const order = { Rising: 0, Steady: 1, Cooling: 2 };
  rows.sort((a, b) => {
    const ao = a.status == null ? 3 : order[a.status];
    const bo = b.status == null ? 3 : order[b.status];
    if (ao !== bo) return ao - bo;
    if (a.status === 'Cooling' || b.status === 'Cooling') {
      return (a.net || 0) - (b.net || 0);
    }
    if ((b.net || 0) !== (a.net || 0)) return (b.net || 0) - (a.net || 0);
    return (b.season.mpg || 0) - (a.season.mpg || 0);
  });

  const check = gamelogs?.crosscheck_vs_cumulative;
  const checkOk = check == null || check === '' || (typeof check === 'string' && /all players match/i.test(check));
  return {
    rule: TREND_RULE,
    players: rows,
    labeled: rows.filter((row) => row.eligible),
    check,
    checkOk,
    sampleCaveat: `${window}-game samples are small: one hot or cold night moves them a lot.`,
    updated: gamelogs?.updated_ct || null,
    source: gamelogs?.source || 'goyotes.com box scores',
  };
}
