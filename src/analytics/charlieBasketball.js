/**
 * Team splits and storylines derived from a Charlie season file
 * (goyotes.com schedule, box scores, and cumulative stats).
 * Nothing here is typed in by hand: every figure is reduced from that JSON.
 */

import { pythonRound } from './charlieTrends.js';

function finalsWithBox(season) {
  return (season?.games || []).filter((game) => game?.status === 'final' && game.box && game.result);
}

function recordLabel(games) {
  const wins = games.filter((game) => game.result === 'W').length;
  const losses = games.filter((game) => game.result === 'L').length;
  return { wins, losses, label: `${wins}-${losses}`, games: games.length };
}

function splitBlock(games) {
  if (!games.length) return null;
  const rec = recordLabel(games);
  const ppg = pythonRound(games.reduce((sum, game) => sum + Number(game.usd || 0), 0) / games.length, 1);
  const opp = pythonRound(games.reduce((sum, game) => sum + Number(game.opp || 0), 0) / games.length, 1);
  const margin = pythonRound(games.reduce((sum, game) => sum + Number(game.margin || 0), 0) / games.length, 1);
  return { ...rec, ppg, opp, margin };
}

function rolling3(games) {
  return games.map((game, index) => {
    const window = games.slice(Math.max(0, index - 2), index + 1);
    return {
      ...game,
      roll3For: pythonRound(window.reduce((sum, row) => sum + Number(row.usd || 0), 0) / window.length, 1),
      roll3Against: pythonRound(window.reduce((sum, row) => sum + Number(row.opp || 0), 0) / window.length, 1),
    };
  });
}

function boardRecord(games) {
  const decided = games.filter((game) => game.reb != null && game.oppReb != null);
  const won = decided.filter((game) => game.reb > game.oppReb);
  const lost = decided.filter((game) => game.reb < game.oppReb);
  const tied = decided.filter((game) => game.reb === game.oppReb);
  const notWon = decided.filter((game) => game.reb <= game.oppReb);
  return {
    decided: decided.length,
    won: recordLabel(won),
    lost: recordLabel(lost),
    notWon: recordLabel(notWon),
    tied: tied.length ? recordLabel(tied) : null,
    lostGames: lost.map((game) => ({
      opponent: game.opponent,
      reb: game.reb,
      oppReb: game.oppReb,
    })),
  };
}

function teamValue(team, key) {
  const pair = team?.[key];
  if (!Array.isArray(pair)) return null;
  return pair[0] ?? null;
}

/**
 * @param {object} season mbb-2026-27.json or wbb-2026-27.json
 * @param {{ side?: 'men' | 'women' }} [opts]
 */
export function deriveSeasonDesk(season, opts = {}) {
  const side = opts.side === 'women' ? 'women' : 'men';
  const boxed = finalsWithBox(season).map((game) => {
    const usd = game.box?.usd_totals || {};
    const opp = game.box?.opp_totals || {};
    return {
      n: game.n,
      date: game.date,
      label: game.label,
      dow: game.dow,
      opponent: game.opponent,
      short: game.short,
      site: game.site,
      conference: Boolean(game.conference),
      result: game.result,
      usd: game.usd,
      opp: game.opp,
      margin: game.margin,
      reb: usd.reb ?? null,
      oppReb: opp.reb ?? null,
      oppFgm: opp.fgm ?? null,
      oppFga: opp.fga ?? null,
    };
  });
  const games = rolling3(boxed);
  const confFinals = games.filter((game) => game.conference);
  const confStarted = confFinals.length > 0;
  const opener = (season?.games || []).find((game) => game.conference) || null;

  const boards = boardRecord(games);
  const under60 = games.filter((game) => Number(game.opp) < 60);
  const reach60 = games.filter((game) => Number(game.opp) >= 60);

  const team = season?.cumulative?.team || {};
  const margins = {
    scoring: teamValue(team, 'Scoring: Scoring Margin Margin'),
    rebounding: teamValue(team, 'Rebounding: Margin'),
    turnover: teamValue(team, 'Turnovers: Margin'),
  };

  return {
    updated: season?.meta?.updated_ct || null,
    sources: season?.meta?.sources || {},
    record: season?.record || null,
    games,
    splits: {
      home: splitBlock(games.filter((game) => game.site === 'home')),
      away: splitBlock(games.filter((game) => game.site === 'away')),
      neutral: splitBlock(games.filter((game) => game.site === 'neutral')),
      nonconference: splitBlock(games.filter((game) => !game.conference)),
      summit: confStarted ? splitBlock(confFinals) : null,
    },
    confStarted,
    confPlayed: confFinals.length,
    confOpener: opener
      ? { date: opener.date, dow: opener.dow, opponent: opener.opponent, label: opener.label }
      : null,
    boards,
    under60: {
      held: recordLabel(under60),
      reached: recordLabel(reach60),
    },
    margins,
    stories: side === 'women' ? womensStories(games, boards, margins) : mensStories(games),
    standings: Array.isArray(season?.standings) ? season.standings : [],
    notes: season?.notes || {},
  };
}

function oppFgPct(game) {
  if (!game.oppFga) return null;
  return (100 * Number(game.oppFgm || 0)) / Number(game.oppFga);
}

function womensStories(games, boards, margins) {
  const stories = [];
  const withPct = games.filter((game) => oppFgPct(game) != null);
  let openRun = 0;
  for (const game of withPct) {
    if (oppFgPct(game) < 45) openRun += 1;
    else break;
  }
  if (openRun && openRun === withPct.length) {
    stories.push({
      lead: 'Defense',
      title: `Every opponent held under 45% shooting (${openRun} straight games to open the season)`,
      detail: 'Computed from goyotes.com box scores.',
    });
  } else if (openRun) {
    const ended = withPct[openRun];
    const pct = oppFgPct(ended);
    stories.push({
      lead: 'Defense',
      title: `Held the first ${openRun} opponents under 45% shooting`,
      detail: ended
        ? `${ended.opponent} ended it on ${ended.label}, shooting ${pct.toFixed(1)}% (${ended.oppFgm}-${ended.oppFga}).`
        : 'Computed from goyotes.com box scores.',
    });
  }

  const marginBit = margins.rebounding != null ? `${String(margins.rebounding).startsWith('-') ? '' : '+'}${margins.rebounding} rebounds per game. ` : '';
  const lostBit = boards.lost.games
    ? `Outrebounded ${boards.lost.games} time${boards.lost.games === 1 ? '' : 's'}: ${boards.lostGames
        .map((game) => `${game.opponent} ${game.oppReb}-${game.reb}`)
        .join(', ')} (${boards.lost.label}).`
    : 'Never outrebounded.';
  stories.push({
    lead: 'Boards',
    title: `${marginBit}Won the glass in ${boards.won.games} of ${boards.decided} games (${boards.won.label}).`,
    detail: `${lostBit}${boards.tied ? ` Even on the boards ${boards.tied.games} time${boards.tied.games === 1 ? '' : 's'} (${boards.tied.label}).` : ''} Computed from goyotes.com box scores.`,
  });
  return stories;
}

function mensStories(games) {
  const byPlayer = new Map();
  // Scoring runs are read from the season file's boxes by the caller via game logs.
  // This helper only flags team-level facts that live on the game rows.
  void byPlayer;
  void games;
  return [];
}

/**
 * Latest run of 20-point games for the player who has one, from the game log.
 * Used for the men's "Summers" storyline without hardcoding the points.
 */
export function scoringRun(gamelogs, { minPoints = 20, minRun = 3 } = {}) {
  const players = gamelogs?.players;
  if (!players || typeof players !== 'object') return null;
  let best = null;
  for (const [name, entry] of Object.entries(players)) {
    const games = Array.isArray(entry?.games) ? entry.games.slice().sort((a, b) => Number(a.n) - Number(b.n)) : [];
    let run = [];
    let bestRun = [];
    for (const game of games) {
      if (Number(game.pts) >= minPoints) {
        run.push(game);
        if (run.length >= bestRun.length) bestRun = run.slice();
      } else {
        run = [];
      }
    }
    if (bestRun.length >= minRun && (!best || bestRun.length > best.games.length)) {
      const before = games.filter((game) => Number(game.n) < Number(bestRun[0].n)).slice(-5);
      const cold =
        before.length >= 3 && before.every((game) => Number(game.pts) < 10) ? before : null;
      best = { name, games: bestRun, cold };
    }
  }
  if (!best) return null;
  const points = best.games.map((game) => Number(game.pts));
  const start = best.games[0];
  const end = best.games[best.games.length - 1];
  return {
    name: best.name,
    title: `${best.games.length} straight ${minPoints}-point games from ${start.label || start.date} to ${end.label || end.date} (${points.join(', ')})`,
    detail: best.cold
      ? `It came right after a ${best.cold.length}-game stretch in single digits, ${best.cold[0].label || best.cold[0].date} to ${best.cold[best.cold.length - 1].label || best.cold[best.cold.length - 1].date}.`
      : 'Computed from goyotes.com box scores.',
  };
}
