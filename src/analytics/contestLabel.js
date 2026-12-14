import { formatCentralDate, gameCentralDateKey } from './centralTime.js';

function normName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function opponentName(game) {
  const opp = game?.opponent;
  if (opp && typeof opp === 'object') return opp.name || opp.shortName || '';
  return game?.opponent || game?.opponentShort || '';
}

/**
 * Match a site game to a playoff-path node from public/data/charlie/football-2026.json.
 * The calendar date must match in Central Time so the October MVFC meeting
 * with South Dakota State is not labeled as the December semifinal.
 */
export function matchPlayoffRound(game, footballCharlie) {
  const path = footballCharlie?.playoff?.path;
  if (!Array.isArray(path) || !game) return null;
  const dateKey = gameCentralDateKey(game);
  const opp = normName(opponentName(game));
  if (!dateKey || !opp) return null;
  for (const node of path) {
    if (!node?.round || !node?.date || !node?.opponent) continue;
    if (node.date !== dateKey) continue;
    const needle = normName(node.opponent);
    if (!needle) continue;
    if (opp.includes(needle) || needle.includes(opp)) return node.round;
  }
  return null;
}

/**
 * Short contest tag for schedule rows.
 * Playoff games read as "FCS Playoffs: Semifinal", never as non-conference.
 */
export function contestTag(game, sport, footballCharlie) {
  const round = sport === 'football' ? matchPlayoffRound(game, footballCharlie) : null;
  const postseason = Boolean(game?.isPostseason) || Boolean(round);
  if (postseason && sport === 'football') {
    return round ? `FCS Playoffs: ${round}` : 'FCS Playoffs';
  }
  if (postseason) return 'Postseason';
  if (game?.isConference) return 'CONF';
  return 'NON-CONF';
}

/**
 * Hide a league rank until that season has a conference game.
 * Returns the opener sentence when the caller supplies one.
 */
export function conferenceStandingText(record, openerText) {
  if (!record) return openerText || null;
  const played =
    Number(record.conferenceWins || 0) +
    Number(record.conferenceLosses || 0) +
    Number(record.conferenceTies || 0);
  if (played > 0) return record.standing || null;
  return openerText || null;
}

function firstSiteConferenceGame(games) {
  const rows = (Array.isArray(games) ? games : [])
    .filter((g) => g && (g.isConference || g.conference))
    .slice()
    .sort((a, b) => String(a.date || a.dateDisplay || '').localeCompare(String(b.date || b.dateDisplay || '')));
  return rows[0] || null;
}

function firstCharlieConferenceGame(games) {
  const rows = (Array.isArray(games) ? games : [])
    .filter((g) => g && g.conference)
    .slice()
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  return rows[0] || null;
}

/**
 * "Summit play opens Jan 7".
 * Prefer the goyotes calendar date from the Charlie season file when it is present.
 */
export function leagueOpenerText(siteGames, charlieGames, league = 'Summit') {
  const charlie = firstCharlieConferenceGame(charlieGames);
  const site = firstSiteConferenceGame(siteGames);
  let label = null;
  if (charlie?.date && /^\d{4}-\d{2}-\d{2}$/.test(charlie.date)) {
    const month = Number(charlie.date.slice(5, 7)) - 1;
    const day = Number(charlie.date.slice(8, 10));
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (month >= 0 && month < 12) label = `${months[month]} ${day}`;
  }
  if (!label && site) {
    label = formatCentralDate(site.date, site.dateDisplay);
    if (label === 'TBD') label = null;
  }
  if (!label) return null;
  return `${league} play opens ${label}`;
}
