/**
 * Shared statistical, mathematical, and sports-analytics primitives for the
 * USD Coyotes Stats Hub. All functions are pure ES modules and strictly guard
 * against null, undefined, NaN, and Infinity.
 */

/**
 * Coerce a value to a finite number, or return fallback.
 */
export function num(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Coerce a value to a finite number, or return null if missing/non-finite.
 */
export function numOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Pick the first finite numeric value from a list of candidate keys on an object.
 */
export function pickNum(obj, keys, fallback = null) {
  if (!obj || typeof obj !== 'object') return fallback;
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      const val = numOrNull(obj[key]);
      if (val !== null) return val;
    }
  }
  return fallback;
}

/**
 * Safe division returning fallback (default 0) when denominator is 0 or inputs non-finite.
 */
export function safeDiv(numerator, denominator, fallback = 0) {
  const n = numOrNull(numerator);
  const d = numOrNull(denominator);
  if (n === null || d === null || d === 0) return fallback;
  const res = n / d;
  return Number.isFinite(res) ? res : fallback;
}

/**
 * Safe division returning null when denominator is 0 or inputs missing/non-finite.
 */
export function safeDivNull(numerator, denominator) {
  const n = numOrNull(numerator);
  const d = numOrNull(denominator);
  if (n === null || d === null || d === 0) return null;
  const res = n / d;
  return Number.isFinite(res) ? res : null;
}

/**
 * Clamp a number between min and max.
 */
export function clamp(value, min, max) {
  const n = numOrNull(value);
  if (n === null) return min;
  return Math.min(Math.max(n, min), max);
}

/**
 * Round a finite number to fixed decimals. Returns null if input is null/non-finite.
 */
export function round(value, decimals = 2) {
  const n = numOrNull(value);
  if (n === null) return null;
  const factor = 10 ** decimals;
  const rounded = Math.round((n + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Format an integer with en-US thousands separators (locale-stable).
 * Returns fallback when value is missing/non-finite.
 */
export function formatInt(value, fallback = '—') {
  const n = numOrNull(value);
  if (n === null) return fallback;
  return Math.round(n).toLocaleString('en-US');
}

/**
 * Format a decimal with a fixed number of places (locale-stable, no grouping).
 */
export function formatDec(value, decimals = 1, fallback = '—') {
  const n = numOrNull(value);
  if (n === null) return fallback;
  return round(n, decimals).toFixed(decimals);
}

/**
 * Build a self-describing primary-stat string for scout/watch consumers
 * that may render the value without its companion label
 * (e.g. Hub Overview "Watch: Name (value)").
 *
 * @param {number|null|undefined} value
 * @param {string} unit - unit/label fragment such as "pass yds", "PPG", "goals"
 * @param {{ decimals?: number, fallback?: string }} [opts]
 */
export function formatPrimaryStat(value, unit, opts = {}) {
  const fallback = opts.fallback ?? '—';
  const n = numOrNull(value);
  if (n === null) return fallback;
  const decimals = opts.decimals;
  const formatted =
    decimals === undefined || decimals === null
      ? formatInt(n, fallback)
      : formatDec(n, decimals, fallback);
  if (formatted === fallback) return fallback;
  const unitStr = String(unit || '').trim();
  return unitStr ? `${formatted} ${unitStr}` : formatted;
}

/**
 * When a UI already shows primaryStatLabel beside the value, strip the
 * trailing unit from a self-describing formatPrimaryStat string so the
 * card does not read "Pass Yards / 3,624 pass yds".
 * Keeps bare numbers, em-dash fallbacks, and percent heads (e.g. "45.2%").
 */
export function primaryStatNumberOnly(value) {
  if (value == null) return '—';
  const s = String(value).trim();
  if (!s || s === '—') return s || '—';
  const pct = s.match(/^([+-]?\d[\d,]*\.?\d*\s*%)/);
  if (pct) return pct[1].replace(/\s+/g, '');
  const numHead = s.match(/^([+-]?\d[\d,]*\.?\d*)/);
  if (numHead && s.slice(numHead[1].length).trim()) return numHead[1];
  return s;
}

/**
 * Compute percentage (0..100) safely. Returns null when denominator <= 0 or inputs missing.
 */
export function pctNull(numerator, denominator, decimals = 1) {
  const r = safeDivNull(numerator, denominator);
  return r === null ? null : round(r * 100, decimals);
}

/**
 * Compute percentage (0..100) with fallback.
 */
export function pct(numerator, denominator, decimals = 1, fallback = 0) {
  const val = pctNull(numerator, denominator, decimals);
  return val === null ? fallback : val;
}

/**
 * Compute proportion (0..1) safely.
 */
export function rateNull(numerator, denominator, decimals = 3) {
  const r = safeDivNull(numerator, denominator);
  return r === null ? null : round(r, decimals);
}

/**
 * Extract only finite numbers from an array (with optional accessor).
 */
export function finiteValues(arr, accessor = null) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const raw = accessor ? accessor(arr[i], i) : arr[i];
    const n = numOrNull(raw);
    if (n !== null) out.push(n);
  }
  return out;
}

export function sum(arr, accessor = null) {
  const vals = finiteValues(arr, accessor);
  let total = 0;
  for (let i = 0; i < vals.length; i++) total += vals[i];
  return total;
}

export function mean(arr, accessor = null) {
  const vals = finiteValues(arr, accessor);
  if (vals.length === 0) return null;
  return sum(vals) / vals.length;
}

export function median(arr, accessor = null) {
  const vals = finiteValues(arr, accessor).sort((a, b) => a - b);
  if (vals.length === 0) return null;
  const mid = Math.floor(vals.length / 2);
  return vals.length % 2 === 0 ? (vals[mid - 1] + vals[mid]) / 2 : vals[mid];
}

export function stdDev(arr, { sample = false, accessor = null } = {}) {
  const vals = finiteValues(arr, accessor);
  const n = vals.length;
  if (n === 0 || (sample && n < 2)) return null;
  const avg = sum(vals) / n;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const diff = vals[i] - avg;
    sq += diff * diff;
  }
  const denom = sample ? n - 1 : n;
  return Math.sqrt(sq / denom);
}

export function zScore(value, arr, accessor = null) {
  const v = numOrNull(value);
  if (v === null) return null;
  const vals = finiteValues(arr, accessor);
  if (vals.length < 2) return 0;
  const avg = mean(vals);
  const sd = stdDev(vals);
  if (sd === null || sd === 0) return 0;
  return (v - avg) / sd;
}

export function percentileRank(value, arr, { higherIsBetter = true, accessor = null } = {}) {
  const v = numOrNull(value);
  if (v === null) return null;
  const vals = finiteValues(arr, accessor);
  if (vals.length === 0) return null;
  if (vals.length === 1) return 50;
  let below = 0;
  let equal = 0;
  for (let i = 0; i < vals.length; i++) {
    const cur = vals[i];
    if (cur === v) equal++;
    else if (higherIsBetter ? cur < v : cur > v) below++;
  }
  return round(((below + 0.5 * equal) / vals.length) * 100, 1);
}

/**
 * Simple ordinary least squares linear regression.
 * Accepts an array of y-values (x = 0, 1, ..., n-1) or array of { x, y }.
 */
export function linearRegression(points) {
  if (!Array.isArray(points) || points.length === 0) {
    return { slope: 0, intercept: 0, r2: 0, n: 0 };
  }
  const clean = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (typeof p === 'object' && p !== null) {
      const x = numOrNull(p.x);
      const y = numOrNull(p.y);
      if (x !== null && y !== null) clean.push({ x, y });
    } else {
      const y = numOrNull(p);
      if (y !== null) clean.push({ x: i, y });
    }
  }
  const n = clean.length;
  if (n < 2) {
    return { slope: 0, intercept: n === 1 ? clean[0].y : 0, r2: 0, n };
  }
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumX2 = 0;
  let sumY2 = 0;
  for (const { x, y } of clean) {
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumX2 += x * x;
    sumY2 += y * y;
  }
  const denom = n * sumX2 - sumX * sumX;
  if (denom === 0) {
    return { slope: 0, intercept: round(sumY / n, 4), r2: 0, n };
  }
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  const ssTot = sumY2 - (sumY * sumY) / n;
  let ssRes = 0;
  for (const { x, y } of clean) {
    const pred = slope * x + intercept;
    ssRes += (y - pred) ** 2;
  }
  const r2 = ssTot > 0 ? clamp(1 - ssRes / ssTot, 0, 1) : 0;
  return {
    slope: round(slope, 4),
    intercept: round(intercept, 4),
    r2: round(r2, 4),
    n,
  };
}

/**
 * Rolling window average over an array. Ignores null/missing entries inside each window.
 */
export function rollingAverage(arr, windowSize = 5, accessor = null) {
  if (!Array.isArray(arr) || windowSize <= 0) return [];
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const start = Math.max(0, i - windowSize + 1);
    const slice = arr.slice(start, i + 1);
    const avg = mean(slice, accessor);
    out.push(avg === null ? null : round(avg, 3));
  }
  return out;
}

/**
 * Pythagorean win expectation: PF^exp / (PF^exp + PA^exp).
 */
export function pythagoreanWinPct(pointsFor, pointsAgainst, exponent = 2.37) {
  const pf = Math.max(0, num(pointsFor, 0));
  const pa = Math.max(0, num(pointsAgainst, 0));
  if (pf === 0 && pa === 0) return 0.5;
  if (pa === 0) return 1;
  if (pf === 0) return 0;
  // Use log-space ratio to avoid overflow for large exponents (e.g., 11.5 in basketball)
  const logRatio = exponent * Math.log(pa / pf);
  if (logRatio > 50) return 0;
  if (logRatio < -50) return 1;
  return 1 / (1 + Math.exp(logRatio));
}

/**
 * Shannon entropy (base 2) and normalized entropy (0..1) for a vector of non-negative weights.
 * Higher normalized entropy = more balanced/unpredictable distribution.
 */
export function shannonEntropy(weights) {
  const vals = finiteValues(weights).filter((w) => w > 0);
  const total = sum(vals);
  if (vals.length === 0 || total <= 0) {
    return { entropy: 0, maxEntropy: 0, normalized: 0, effectiveCount: 0, n: 0 };
  }
  let h = 0;
  for (const w of vals) {
    const p = w / total;
    h -= p * Math.log2(p);
  }
  const maxEntropy = vals.length > 1 ? Math.log2(vals.length) : 0;
  const normalized = maxEntropy > 0 ? clamp(h / maxEntropy, 0, 1) : 0;
  return {
    entropy: round(h, 3),
    maxEntropy: round(maxEntropy, 3),
    normalized: round(normalized, 3),
    effectiveCount: round(2 ** h, 2),
    n: vals.length,
  };
}

/**
 * Herfindahl-Hirschman Index (HHI) measuring concentration (0..1).
 * 1.0 = single entity has 100% share; 1/N = perfectly uniform.
 * effectiveN = 1 / HHI represents the effective number of contributors.
 */
export function herfindahlIndex(weights) {
  const vals = finiteValues(weights).filter((w) => w > 0);
  const total = sum(vals);
  if (vals.length === 0 || total <= 0) {
    return { hhi: 0, normalizedHhi: 0, effectiveN: 0, topShare: 0, top3Share: 0, n: 0 };
  }
  const shares = vals.map((w) => w / total).sort((a, b) => b - a);
  let hhi = 0;
  for (const s of shares) hhi += s * s;
  const n = shares.length;
  const normalizedHhi = n > 1 ? clamp((hhi - 1 / n) / (1 - 1 / n), 0, 1) : 1;
  const topShare = shares[0] ?? 0;
  const top3Share = sum(shares.slice(0, 3));
  return {
    hhi: round(hhi, 4),
    normalizedHhi: round(normalizedHhi, 4),
    effectiveN: hhi > 0 ? round(1 / hhi, 2) : 0,
    topShare: round(topShare * 100, 1),
    top3Share: round(top3Share * 100, 1),
    n,
  };
}

/**
 * Parse time-of-possession strings like "31:45" or numeric seconds/minutes into seconds.
 * If numeric and <= 60, assumes minutes unless assumeSeconds is true.
 */
export function parseTimeOfPossession(value, { assumeSeconds = true } = {}) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    return assumeSeconds ? value : value * 60;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.includes(':')) {
      const parts = trimmed.split(':').map((p) => Number(p));
      if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
        return parts[0] * 60 + parts[1];
      }
      if (parts.length === 3 && parts.every(Number.isFinite)) {
        return parts[0] * 3600 + parts[1] * 60 + parts[2];
      }
      return null;
    }
    const n = Number(trimmed);
    if (Number.isFinite(n) && n >= 0) return assumeSeconds ? n : n * 60;
  }
  return null;
}

export function formatTimeOfPossession(seconds) {
  const s = numOrNull(seconds);
  if (s === null || s < 0) return '—';
  const totalSec = Math.round(s);
  const mins = Math.floor(totalSec / 60);
  const rem = totalSec % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

/**
 * Parse "made-attempted" or "made/attempted" strings or objects into { made, att }.
 */
export function parseMadeAttempted(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'object') {
    if (Array.isArray(value) && value.length >= 2) {
      const made = numOrNull(value[0]);
      const att = numOrNull(value[1]);
      return made !== null && att !== null ? { made, att } : null;
    }
    const made = pickNum(value, ['made', 'comp', 'completions', 'conv', 'conversions', 'scores', 'm']);
    const att = pickNum(value, ['att', 'attempts', 'a']);
    if (made !== null && att !== null) return { made, att };
    return null;
  }
  if (typeof value === 'string') {
    const match = value.trim().match(/^(\d+)\s*[-/]\s*(\d+)/);
    if (match) {
      return { made: Number(match[1]), att: Number(match[2]) };
    }
  }
  return null;
}

/**
 * Determine whether a game object represents a completed/final game.
 */
export function isCompletedGame(game) {
  if (!game || typeof game !== 'object') return false;
  if (game.completed === true || game.isCompleted === true) return true;
  if (game.completed === false || game.isCompleted === false) return false;
  const status = String(game.status || '').toLowerCase();
  if (status.includes('final') || status === 'completed' || status === 'post') return true;
  if (status.includes('sched') || status.includes('pre') || status === 'upcoming' || status === 'canceled' || status === 'postponed') {
    return false;
  }
  const res = String(game.result || '').toUpperCase();
  if (res === 'W' || res === 'L' || res === 'T') return true;
  const usdScore = pickNum(game, ['usdScore', 'teamScore', 'scoreFor', 'pointsFor']);
  const oppScore = pickNum(game, ['oppScore', 'opponentScore', 'scoreAgainst', 'pointsAgainst']);
  return usdScore !== null && oppScore !== null;
}

/**
 * Get USD and Opponent final scores from a game object.
 */
export function getGameScores(game) {
  if (!game || typeof game !== 'object') return { usd: null, opp: null };
  const usd = pickNum(game, ['usdScore', 'teamScore', 'scoreFor', 'pointsFor', 'usdSets', 'setsWon']);
  const opp = pickNum(game, ['oppScore', 'opponentScore', 'scoreAgainst', 'pointsAgainst', 'oppSets', 'setsLost']);
  return { usd, opp };
}

/**
 * Get 'W', 'L', 'T', or null for a completed game.
 */
export function getGameResult(game) {
  if (!isCompletedGame(game)) return null;
  const explicit = String(game.result || '').trim().toUpperCase();
  if (explicit.startsWith('W')) return 'W';
  if (explicit.startsWith('L')) return 'L';
  if (explicit.startsWith('T')) return 'T';
  const { usd, opp } = getGameScores(game);
  if (usd === null || opp === null) return null;
  if (usd > opp) return 'W';
  if (usd < opp) return 'L';
  return 'T';
}

/**
 * Normalize game location to 'home' | 'away' | 'neutral'.
 */
export function getGameLocation(game) {
  if (!game || typeof game !== 'object') return 'neutral';
  if (game.neutral === true || game.isNeutral === true) return 'neutral';
  if (game.home === true || game.isHome === true) return 'home';
  if (game.home === false || game.isHome === false) return 'away';
  const raw = String(game.location || game.homeAway || game.site || '').toLowerCase();
  if (raw === 'h' || raw === 'home') return 'home';
  if (raw === 'a' || raw === 'away' || raw === 'road') return 'away';
  if (raw === 'n' || raw === 'neutral') return 'neutral';
  return 'home';
}

/**
 * Determine whether a game is a conference matchup.
 */
export function isConferenceGame(game) {
  if (!game || typeof game !== 'object') return false;
  return Boolean(game.conference ?? game.isConference ?? game.isConferenceGame ?? game.conf);
}

/**
 * Compute record & scoring summary for an array of games.
 */
export function computeRecord(games) {
  const completed = (Array.isArray(games) ? games : []).filter(isCompletedGame);
  let wins = 0;
  let losses = 0;
  let ties = 0;
  let pf = 0;
  let pa = 0;
  let scoredGames = 0;
  const results = [];

  for (const g of completed) {
    const r = getGameResult(g);
    if (r === 'W') wins++;
    else if (r === 'L') losses++;
    else if (r === 'T') ties++;
    if (r) results.push(r);

    const { usd, opp } = getGameScores(g);
    if (usd !== null && opp !== null) {
      pf += usd;
      pa += opp;
      scoredGames++;
    }
  }

  const total = wins + losses + ties;
  const winPct = total > 0 ? round((wins + 0.5 * ties) / total, 3) : 0;

  // Current streak
  let streakType = null;
  let streakLen = 0;
  for (let i = results.length - 1; i >= 0; i--) {
    if (streakType === null) {
      streakType = results[i];
      streakLen = 1;
    } else if (results[i] === streakType) {
      streakLen++;
    } else {
      break;
    }
  }
  const streak = streakType ? `${streakType}${streakLen}` : '—';

  const sliceSummary = (n) => {
    const sub = results.slice(-n);
    const w = sub.filter((r) => r === 'W').length;
    const l = sub.filter((r) => r === 'L').length;
    const t = sub.filter((r) => r === 'T').length;
    return { wins: w, losses: l, ties: t, label: t > 0 ? `${w}-${l}-${t}` : `${w}-${l}` };
  };

  const label = ties > 0 ? `${wins}-${losses}-${ties}` : `${wins}-${losses}`;
  return {
    wins,
    losses,
    ties,
    games: total,
    winPct,
    pf: round(pf, 1),
    pa: round(pa, 1),
    diff: round(pf - pa, 1),
    avgPf: scoredGames > 0 ? round(pf / scoredGames, 1) : 0,
    avgPa: scoredGames > 0 ? round(pa / scoredGames, 1) : 0,
    avgDiff: scoredGames > 0 ? round((pf - pa) / scoredGames, 1) : 0,
    streak,
    last5: sliceSummary(5),
    last10: sliceSummary(10),
    label,
  };
}

/**
 * Partition completed games into standard situational splits and run summarizeFn on each.
 */
export function computeSplits(games, summarizeFn) {
  const completed = (Array.isArray(games) ? games : []).filter(isCompletedGame);
  const buckets = {
    overall: completed,
    home: completed.filter((g) => getGameLocation(g) === 'home'),
    away: completed.filter((g) => getGameLocation(g) === 'away'),
    neutral: completed.filter((g) => getGameLocation(g) === 'neutral'),
    conference: completed.filter((g) => isConferenceGame(g)),
    nonConference: completed.filter((g) => !isConferenceGame(g)),
    wins: completed.filter((g) => getGameResult(g) === 'W'),
    losses: completed.filter((g) => getGameResult(g) === 'L'),
  };

  const out = {};
  for (const [key, list] of Object.entries(buckets)) {
    const rec = computeRecord(list);
    out[key] = summarizeFn ? { ...rec, ...summarizeFn(list) } : rec;
  }
  return out;
}

/**
 * Extract normalized opponent metadata from a game object (supports object or string).
 */
export function getOpponentInfo(game) {
  const opp = game?.opponent;
  if (opp && typeof opp === 'object') {
    return {
      id: opp.id ?? null,
      name: opp.name || opp.shortName || 'Opponent',
      shortName: opp.shortName || opp.name || 'Opp',
      abbreviation: opp.abbreviation || opp.abbr || null,
      logo: opp.logo || null,
      rank: numOrNull(opp.rank),
    };
  }
  const name = typeof opp === 'string' && opp.trim() ? opp.trim() : game?.opponentName || 'Opponent';
  return {
    id: game?.opponentId ?? null,
    name,
    shortName: name,
    abbreviation: game?.opponentAbbr || null,
    logo: game?.opponentLogo || null,
    rank: numOrNull(game?.opponentRank),
  };
}

/**
 * Extract games, players, and metadata for a requested season from the finalized
 * data-engineer JSON envelope (and gracefully supports array or flat fallback shapes).
 */
export function extractSeasonSlice(dataset, requestedSeason = null) {
  if (!dataset || typeof dataset !== 'object') {
    return {
      season: requestedSeason || null,
      label: requestedSeason || null,
      availableSeasons: [],
      games: [],
      players: [],
      teamStats: null,
      seasonRecord: null,
      meta: {},
    };
  }

  const teamInfo =
    dataset.team && typeof dataset.team === 'object'
      ? dataset.team
      : { name: dataset.team || 'South Dakota Coyotes', shortName: 'South Dakota', abbreviation: 'SDAK' };

  // Case 1: dataset.seasons is an object keyed by season string (canonical schema)
  if (dataset.seasons && !Array.isArray(dataset.seasons) && typeof dataset.seasons === 'object') {
    const keys = Object.keys(dataset.seasons).sort().reverse();
    const chosenKey =
      (requestedSeason && dataset.seasons[requestedSeason] ? requestedSeason : null) ||
      (dataset.defaultSeason && dataset.seasons[dataset.defaultSeason] ? dataset.defaultSeason : null) ||
      (dataset.currentSeason && dataset.seasons[dataset.currentSeason] ? dataset.currentSeason : null) ||
      keys[0] ||
      null;
    const slice = chosenKey ? dataset.seasons[chosenKey] : {};
    return {
      season: chosenKey,
      label: slice?.label || chosenKey,
      availableSeasons: keys,
      games: Array.isArray(slice?.games) ? slice.games : [],
      players: Array.isArray(slice?.players) ? slice.players : Array.isArray(slice?.roster) ? slice.roster : [],
      teamStats: slice?.teamStats || slice?.teamTotals || null,
      seasonRecord: slice?.record || null,
      meta: {
        sport: dataset.sport || null,
        sportName: dataset.sportName || null,
        conference: teamInfo.conference || dataset.conference || slice?.conference || null,
        division: teamInfo.division || null,
        team: teamInfo,
        sources: Array.isArray(dataset.sources) ? dataset.sources : [],
        lastUpdated: dataset.lastUpdated || dataset.updatedAt || null,
        standing: slice?.record?.standing ?? null,
      },
    };
  }

  // Case 2: dataset.seasons is an array of season objects
  if (Array.isArray(dataset.seasons) && dataset.seasons.length > 0) {
    const seasonIds = dataset.seasons.map((s) => String(s.season ?? s.year ?? s.id ?? ''));
    let chosen = null;
    if (requestedSeason) {
      chosen = dataset.seasons.find((s) => String(s.season ?? s.year ?? s.id) === String(requestedSeason));
    }
    if (!chosen && (dataset.defaultSeason || dataset.currentSeason)) {
      const def = String(dataset.defaultSeason || dataset.currentSeason);
      chosen = dataset.seasons.find((s) => String(s.season ?? s.year ?? s.id) === def);
    }
    if (!chosen) chosen = dataset.seasons[0];
    const seasonKey = String(chosen.season ?? chosen.year ?? chosen.id ?? '');
    return {
      season: seasonKey,
      label: chosen.label || seasonKey,
      availableSeasons: seasonIds,
      games: Array.isArray(chosen.games) ? chosen.games : [],
      players: Array.isArray(chosen.players) ? chosen.players : Array.isArray(chosen.roster) ? chosen.roster : [],
      teamStats: chosen.teamStats || chosen.teamTotals || null,
      seasonRecord: chosen.record || null,
      meta: {
        sport: dataset.sport || null,
        sportName: dataset.sportName || null,
        conference: teamInfo.conference || dataset.conference || chosen.conference || null,
        division: teamInfo.division || null,
        team: teamInfo,
        sources: Array.isArray(dataset.sources) ? dataset.sources : [],
        lastUpdated: dataset.lastUpdated || dataset.updatedAt || null,
        standing: chosen.record?.standing ?? null,
      },
    };
  }

  // Case 3: flat single-season object { season, games, players }
  const season = dataset.season ? String(dataset.season) : requestedSeason ? String(requestedSeason) : null;
  return {
    season,
    label: dataset.label || season,
    availableSeasons: season ? [season] : [],
    games: Array.isArray(dataset.games) ? dataset.games : [],
    players: Array.isArray(dataset.players) ? dataset.players : Array.isArray(dataset.roster) ? dataset.roster : [],
    teamStats: dataset.teamStats || dataset.teamTotals || null,
    seasonRecord: dataset.record || null,
    meta: {
      sport: dataset.sport || null,
      sportName: dataset.sportName || null,
      conference: teamInfo.conference || dataset.conference || null,
      division: teamInfo.division || null,
      team: teamInfo,
      sources: Array.isArray(dataset.sources) ? dataset.sources : [],
      lastUpdated: dataset.lastUpdated || dataset.updatedAt || null,
      standing: dataset.record?.standing ?? null,
    },
  };
}

/**
 * Standardized tactical insight object for UI rendering.
 * Compatible with InsightCard.jsx (`metric`, `metricLabel`, `tone`, `body`, `evidence`)
 * as well as structured analytics consumers (`severity`, `value`, `summary`, `detail`, `action`).
 */
export function createInsight({
  id,
  category,
  severity = 'neutral', // 'strength' | 'opportunity' | 'warning' | 'neutral'
  title,
  metric = null,
  value = null,
  summary,
  detail = '',
  action = '',
}) {
  const toneMap = {
    strength: 'positive',
    opportunity: 'caution',
    warning: 'negative',
    neutral: 'neutral',
  };
  const displayValue = value !== null && value !== undefined ? value : metric;
  const displayLabel = value !== null && value !== undefined && metric ? metric : '';
  const combinedEvidence = detail && action ? `${detail} ${action}` : detail || action || '';
  return {
    id,
    category,
    severity,
    tone: toneMap[severity] || 'neutral',
    title,
    metric: displayValue,
    metricLabel: displayLabel,
    value: displayValue,
    summary,
    body: summary,
    detail,
    evidence: combinedEvidence,
    action,
  };
}

/**
 * Sort games chronologically by date (ascending), preserving original order on ties/missing dates.
 */
export function sortGamesChronologically(games) {
  if (!Array.isArray(games)) return [];
  return games
    .map((g, idx) => ({ g, idx, ts: g?.date ? Date.parse(g.date) : NaN }))
    .sort((a, b) => {
      const aValid = Number.isFinite(a.ts);
      const bValid = Number.isFinite(b.ts);
      if (aValid && bValid && a.ts !== b.ts) return a.ts - b.ts;
      return a.idx - b.idx;
    })
    .map((x) => x.g);
}
