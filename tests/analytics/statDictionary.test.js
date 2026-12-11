import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STAT_DICTIONARY,
  STAT_BY_ID,
  STAT_CATEGORIES,
  STAT_SPORTS,
  findStatEntry,
  getStatsBySport,
  searchStats,
} from '../../src/data/statDictionary.js';

test('STAT_DICTIONARY covers all 5 sports + general with clean schema and tooltip lengths', () => {
  assert.ok(STAT_DICTIONARY.length >= 95, `Expected >=95 entries, got ${STAT_DICTIONARY.length}`);
  assert.ok(STAT_CATEGORIES.length >= 10);
  assert.ok(STAT_SPORTS.length === 7);

  const seenIds = new Set();
  const coveredSports = new Set();

  for (const entry of STAT_DICTIONARY) {
    assert.ok(entry.id && typeof entry.id === 'string');
    assert.ok(!seenIds.has(entry.id), `Duplicate stat id: ${entry.id}`);
    seenIds.add(entry.id);
    assert.equal(STAT_BY_ID[entry.id], entry);

    assert.ok(entry.abbr && typeof entry.abbr === 'string', `${entry.id}: missing abbr`);
    assert.ok(Array.isArray(entry.aliases), `${entry.id}: aliases must be an array`);
    assert.ok(entry.name && typeof entry.name === 'string', `${entry.id}: missing name`);
    assert.ok(Array.isArray(entry.sports) && entry.sports.length > 0, `${entry.id}: sports must be non-empty`);
    assert.ok(entry.category && STAT_CATEGORIES.includes(entry.category), `${entry.id}: unknown category "${entry.category}"`);
    assert.ok(entry.short && entry.short.length <= 140, `${entry.id}: short exceeds 140 chars (${entry.short?.length})`);
    assert.ok(entry.plainEnglish && entry.plainEnglish.length >= 40, `${entry.id}: plainEnglish too short`);
    assert.ok(entry.benchmark && typeof entry.benchmark === 'string', `${entry.id}: missing benchmark`);

    for (const sp of entry.sports) coveredSports.add(sp);
  }

  for (const required of ['general', 'football', 'mbb', 'wbb', 'wvb', 'wsoc']) {
    assert.ok(coveredSports.has(required), `Missing coverage for sport "${required}"`);
  }
});

test('findStatEntry resolves IDs, abbreviations, aliases, punctuation variants, and sport disambiguation', () => {
  // Direct ID
  assert.equal(findStatEntry('epaPerPlay')?.id, 'epaPerPlay');
  assert.equal(findStatEntry('sideoutPct')?.id, 'sideoutPct');
  assert.equal(findStatEntry('finishingDelta')?.id, 'finishingDelta');

  // Sport-aware disambiguation
  assert.equal(findStatEntry('FG%', 'football')?.id, 'fgKickPct');
  assert.equal(findStatEntry('FG%', 'mbb')?.id, 'fgPct');
  assert.equal(findStatEntry('FG%', 'wbb')?.id, 'fgPct');
  assert.equal(findStatEntry('Pts', 'wsoc')?.id, 'soccerPoints');
  assert.equal(findStatEntry('PPG', 'mbb')?.id, 'ppg');
  assert.equal(findStatEntry('SO%', 'wvb')?.id, 'sideoutPct');
  assert.equal(findStatEntry('SHO', 'wsoc')?.id, 'cleanSheet');

  // Unicode minus / parenthetical / punctuation tolerance
  assert.equal(findStatEntry('G − xG', 'wsoc')?.id, 'finishingDelta');
  assert.equal(findStatEntry('G - xG', 'wsoc')?.id, 'finishingDelta');
  assert.equal(findStatEntry('eFG% (40%)', 'mbb')?.id, 'efgPct');
  assert.equal(findStatEntry('TOV% (25%)', 'wbb')?.id, 'tovPct');
  assert.equal(findStatEntry('Impact Idx', 'wsoc')?.id, 'impactIndex');
  assert.equal(findStatEntry('Goals Prev.', 'wsoc')?.id, 'goalsPrevented');
  assert.equal(findStatEntry('In-20', 'football')?.id, 'in20');
  assert.equal(findStatEntry('Stocks/40', 'mbb')?.id, 'stocks');
  assert.equal(findStatEntry('Hit%', 'wvb')?.id, 'hitPct');

  // Unknown gracefully returns null
  assert.equal(findStatEntry('definitely-not-a-stat', 'mbb'), null);
  assert.equal(findStatEntry(''), null);
  assert.equal(findStatEntry(null), null);
});

test('getStatsBySport and searchStats filter and rank results cleanly', () => {
  assert.equal(getStatsBySport('all').length, STAT_DICTIONARY.length);
  assert.ok(getStatsBySport('football').length >= 30);
  assert.ok(getStatsBySport('mbb').length >= 25);
  assert.ok(getStatsBySport('wbb').length >= 25);
  assert.ok(getStatsBySport('wvb').length >= 20);
  assert.ok(getStatsBySport('wsoc').length >= 18);

  const xgHits = searchStats('expected goals', 'wsoc');
  assert.ok(xgHits.length >= 2);
  assert.equal(xgHits[0].id, 'xg');

  const efgHits = searchStats('efg%');
  assert.equal(efgHits[0].id, 'efgPct');
});
