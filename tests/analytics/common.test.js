import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clamp,
  computeRecord,
  createInsight,
  extractSeasonSlice,
  formatDec,
  formatInt,
  formatPrimaryStat,
  formatTimeOfPossession,
  primaryStatNumberOnly,
  herfindahlIndex,
  linearRegression,
  mean,
  median,
  num,
  numOrNull,
  parseMadeAttempted,
  parseTimeOfPossession,
  pctNull,
  percentileRank,
  pythagoreanWinPct,
  rollingAverage,
  round,
  safeDiv,
  safeDivNull,
  shannonEntropy,
  stdDev,
  zScore,
} from '../../src/analytics/common.js';

test('formatInt / formatPrimaryStat keep en-US grouping and unit labels for bare consumers', () => {
  assert.equal(formatInt(3624), '3,624');
  assert.equal(formatInt(null), '—');
  assert.equal(formatDec(278.76, 1), '278.8');
  assert.equal(formatPrimaryStat(3624, 'pass yds'), '3,624 pass yds');
  assert.equal(formatPrimaryStat(11.6, 'PPG', { decimals: 1 }), '11.6 PPG');
  assert.equal(formatPrimaryStat(null, 'pass yds'), '—');
  assert.equal(formatPrimaryStat(10, 'goals'), '10 goals');
  assert.equal(primaryStatNumberOnly('3,624 pass yds'), '3,624');
  assert.equal(primaryStatNumberOnly('11.6 PPG'), '11.6');
  assert.equal(primaryStatNumberOnly('45.2% save'), '45.2%');
  assert.equal(primaryStatNumberOnly('—'), '—');
  assert.equal(primaryStatNumberOnly(null), '—');
});

test('safe number coercion and division guard against null, NaN, and Infinity', () => {
  assert.equal(num(null, 5), 5);
  assert.equal(num(undefined, 3), 3);
  assert.equal(num('', 7), 7);
  assert.equal(num(NaN, 0), 0);
  assert.equal(num(Infinity, 0), 0);
  assert.equal(num('42.5', 0), 42.5);

  assert.equal(numOrNull(null), null);
  assert.equal(numOrNull(''), null);
  assert.equal(numOrNull(NaN), null);
  assert.equal(numOrNull(0), 0);

  assert.equal(safeDiv(10, 0, -1), -1);
  assert.equal(safeDivNull(10, 0), null);
  assert.equal(safeDivNull(null, 5), null);
  assert.equal(safeDiv(15, 3), 5);
  assert.equal(pctNull(3, 4, 1), 75);
  assert.equal(pctNull(3, 0, 1), null);
  assert.equal(round(-0, 2), 0);
  assert.equal(round(null, 2), null);
  assert.equal(clamp(150, 0, 100), 100);
});

test('descriptive stats, regression, z-score, percentile, and rolling averages', () => {
  assert.equal(mean([10, null, 20, undefined, 30]), 20);
  assert.equal(mean([null, undefined]), null);
  assert.equal(median([5, 1, 9, 3]), 4);
  assert.equal(round(stdDev([2, 4, 4, 4, 5, 5, 7, 9]), 2), 2);
  assert.equal(round(zScore(9, [2, 4, 4, 4, 5, 5, 7, 9]), 2), 2);
  assert.equal(percentileRank(10, [1, 5, 10, 20]), 62.5);

  const reg = linearRegression([2, 4, 6, 8, 10]);
  assert.equal(reg.slope, 2);
  assert.equal(reg.intercept, 2);
  assert.equal(reg.r2, 1);
  assert.equal(reg.n, 5);

  const roll = rollingAverage([10, 20, null, 40, 50], 3);
  assert.deepEqual(roll, [10, 15, 15, 30, 45]);
});

test('Pythagorean win expectation handles extreme and standard cases', () => {
  assert.equal(pythagoreanWinPct(0, 0, 2.37), 0.5);
  assert.equal(pythagoreanWinPct(100, 0, 11.5), 1);
  assert.equal(pythagoreanWinPct(0, 100, 11.5), 0);
  assert.equal(round(pythagoreanWinPct(300, 300, 2.37), 4), 0.5);
  assert.ok(pythagoreanWinPct(400, 250, 2.37) > 0.7 && pythagoreanWinPct(400, 250, 2.37) < 0.8);
  assert.ok(pythagoreanWinPct(112, 103.7, 11.5) > 0.65 && pythagoreanWinPct(112, 103.7, 11.5) < 0.75);
});

test('Shannon entropy and HHI measure distribution balance accurately', () => {
  const uniform = shannonEntropy([25, 25, 25, 25]);
  assert.equal(uniform.entropy, 2);
  assert.equal(uniform.normalized, 1);
  assert.equal(uniform.effectiveCount, 4);

  const single = shannonEntropy([100]);
  assert.equal(single.entropy, 0);
  assert.equal(single.normalized, 0);

  const hhiUniform = herfindahlIndex([25, 25, 25, 25]);
  assert.equal(hhiUniform.hhi, 0.25);
  assert.equal(hhiUniform.effectiveN, 4);
  assert.equal(hhiUniform.topShare, 25);

  const hhiMono = herfindahlIndex([100, 0, 0]);
  assert.equal(hhiMono.hhi, 1);
  assert.equal(hhiMono.effectiveN, 1);
});

test('time of possession, made-attempted parsers, records, and insight builder', () => {
  assert.equal(parseTimeOfPossession('31:45'), 1905);
  assert.equal(formatTimeOfPossession(1905), '31:45');
  assert.equal(formatTimeOfPossession(null), '—');
  assert.deepEqual(parseMadeAttempted('7-14'), { made: 7, att: 14 });
  assert.deepEqual(parseMadeAttempted('5/10'), { made: 5, att: 10 });
  assert.equal(parseMadeAttempted('bad'), null);

  const rec = computeRecord([
    { completed: true, result: 'W', usdScore: 31, oppScore: 14 },
    { completed: true, result: 'L', usdScore: 17, oppScore: 24 },
    { completed: true, result: 'W', usdScore: 28, oppScore: 10 },
    { completed: false, result: null, usdScore: null, oppScore: null },
  ]);
  assert.equal(rec.label, '2-1');
  assert.equal(rec.streak, 'W1');
  assert.equal(rec.pf, 76);
  assert.equal(rec.pa, 48);

  const ins = createInsight({
    id: 'test-1',
    category: 'Efficiency',
    severity: 'opportunity',
    title: 'Test Title',
    metric: 'Net YPP',
    value: '+0.97',
    summary: 'Summary text',
    detail: 'Detail text',
  });
  assert.equal(ins.tone, 'caution');
  assert.equal(ins.metric, '+0.97');
  assert.equal(ins.metricLabel, 'Net YPP');
  assert.equal(ins.body, 'Summary text');

  const slice = extractSeasonSlice({ defaultSeason: '2026', seasons: { '2026': { games: [], players: [] } } });
  assert.equal(slice.season, '2026');
});
