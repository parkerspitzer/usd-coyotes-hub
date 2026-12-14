/**
 * Calendar dates and clock times for the Coyotes hub.
 * ESPN stores instants in UTC. Evening games in Vermillion fall on the next
 * UTC date, so a date sliced from the timestamp is one day late.
 * Date-only strings (YYYY-MM-DD) are already calendar dates and are kept.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CHICAGO = 'America/Chicago';

function hasClock(value) {
  return typeof value === 'string' && value.includes('T');
}

function parseInstant(value) {
  if (!hasClock(value)) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function partsInChicago(date) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: CHICAGO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h12',
  });
  const bag = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== 'literal') bag[part.type] = part.value;
  }
  return bag;
}

/**
 * YYYY-MM-DD in America/Chicago.
 * A date-only input is returned unchanged.
 */
export function centralDateKey(value) {
  if (value == null || value === '') return null;
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const instant = parseInstant(s);
  if (!instant) {
    const head = s.match(/^(\d{4}-\d{2}-\d{2})/);
    return head ? head[1] : null;
  }
  const p = partsInChicago(instant);
  if (!p.year || !p.month || !p.day) return null;
  return `${p.year}-${p.month}-${p.day}`;
}

/**
 * Prefer an ISO instant over a pre-sliced dateDisplay so UTC dates do not win.
 */
export function gameCentralDateKey(game) {
  if (!game) return null;
  if (hasClock(game.date)) return centralDateKey(game.date);
  return centralDateKey(game.dateDisplay || game.date);
}

export function formatCentralDate(primary, fallback) {
  const key =
    hasClock(primary) ? centralDateKey(primary) : centralDateKey(primary || fallback);
  if (!key) return 'TBD';
  const month = Number(key.slice(5, 7)) - 1;
  const day = Number(key.slice(8, 10));
  if (month < 0 || month > 11 || !Number.isFinite(day)) return key;
  return `${MONTHS[month]} ${day}`;
}

export function formatCentralWeekday(primary, fallback) {
  const instant = parseInstant(hasClock(primary) ? primary : null);
  if (instant) {
    const p = partsInChicago(instant);
    const month = Number(p.month) - 1;
    const day = Number(p.day);
    if (p.weekday && month >= 0 && month < 12) {
      return `${p.weekday} ${MONTHS[month]} ${day}`;
    }
  }
  const key = centralDateKey(hasClock(primary) ? primary : primary || fallback);
  if (!key) return 'TBD';
  const [y, m, d] = key.split('-').map(Number);
  const utcNoon = new Date(Date.UTC(y, m - 1, d, 18, 0, 0));
  const weekday = WEEKDAYS[utcNoon.getUTCDay()];
  return `${weekday} ${MONTHS[m - 1]} ${d}`;
}

/**
 * Clock time in Central, labeled CT (not CST/CDT).
 * Midnight-UTC placeholders with no real tip time return null.
 */
export function formatCentralTime(value) {
  if (!hasClock(value)) return null;
  const s = String(value).trim();
  if (/T00:00(?::00)?(?:\.0+)?Z$/.test(s)) return null;
  const instant = parseInstant(s);
  if (!instant) return null;
  const p = partsInChicago(instant);
  if (!p.hour || !p.minute || !p.dayPeriod) return null;
  return `${p.hour}:${p.minute} ${p.dayPeriod} CT`;
}

export function formatCentralStamp(value) {
  const instant = parseInstant(value);
  if (!instant) return null;
  const p = partsInChicago(instant);
  const month = Number(p.month) - 1;
  if (!p.year || month < 0) return null;
  const time = formatCentralTime(value);
  return `${MONTHS[month]} ${Number(p.day)}, ${p.year}${time ? ` · ${time}` : ''}`;
}
