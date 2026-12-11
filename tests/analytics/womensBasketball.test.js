import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeWomensBasketball } from '../../src/analytics/womensBasketball.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../public/data');

function assertNoBadNumbers(obj, context = 'root') {
  const json = JSON.stringify(obj, (key, value) => {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new Error(`Non-finite number ${value} at ${context}.${key}`);
    }
    return value;
  });
  assert.ok(!json.includes('NaN'), `Found NaN in ${context}`);
  assert.ok(!json.includes('Infinity'), `Found Infinity in ${context}`);
}

test('WBB quarter dominance matrix, 3rd-quarter surge, clutch <=8, and rotation depth HHI', () => {
  const synthetic = analyzeWomensBasketball({
    defaultSeason: '2026-27',
    seasons: {
      '2026-27': {
        games: [
          {
            id: 'w1',
            date: '2026-11-05',
            opponent: { name: 'Summit Foe A' },
            location: 'home',
            isConference: true,
            completed: true,
            result: 'W',
            usdScore: 76,
            oppScore: 70,
            lineScores: { periods: ['Q1', 'Q2', 'Q3', 'Q4'], usd: [16, 16, 26, 18], opp: [18, 18, 16, 18] },
            teamStats: { points: 76, fgm: 28, fga: 62, fg3m: 8, fg3a: 22, ftm: 12, fta: 15, orb: 11, drb: 25, reb: 36, ast: 19, tov: 12, stl: 11, blk: 5, pf: 16, turnoverPoints: 22, pointsInPaint: 34, minutes: 200 },
            oppStats: { points: 70, fgm: 25, fga: 60, fg3m: 6, fg3a: 20, ftm: 14, fta: 18, orb: 9, drb: 22, reb: 31, ast: 12, tov: 20, stl: 6, blk: 2, pf: 17, minutes: 200 },
          },
          {
            id: 'w2',
            date: '2026-11-12',
            opponent: { name: 'Summit Foe B' },
            location: 'away',
            isConference: true,
            completed: true,
            result: 'W',
            usdScore: 84,
            oppScore: 60,
            lineScores: { periods: ['Q1', 'Q2', 'Q3', 'Q4'], usd: [22, 20, 24, 18], opp: [15, 16, 14, 15] },
            teamStats: { points: 84, fgm: 32, fga: 66, fg3m: 10, fg3a: 24, ftm: 10, fta: 12, orb: 13, drb: 28, reb: 41, ast: 22, tov: 10, stl: 12, blk: 6, pf: 14, minutes: 200 },
            oppStats: { points: 60, fgm: 22, fga: 58, fg3m: 5, fg3a: 19, ftm: 11, fta: 14, orb: 8, drb: 20, reb: 28, ast: 11, tov: 19, stl: 5, blk: 1, pf: 13, minutes: 200 },
          },
        ],
        players: [
          { id: 'wp1', name: 'Guard A', position: 'G', gp: 2, gs: 2, min: 68, pts: 38, fgm: 14, fga: 26, fg3m: 5, fg3a: 10, ftm: 5, fta: 6, orb: 2, drb: 8, reb: 10, ast: 12, tov: 4, stl: 6, blk: 1, pf: 3 },
          { id: 'wp2', name: 'Forward B', position: 'F', gp: 2, gs: 2, min: 64, pts: 34, fgm: 13, fga: 24, fg3m: 1, fg3a: 3, ftm: 7, fta: 8, orb: 8, drb: 14, reb: 22, ast: 5, tov: 3, stl: 3, blk: 6, pf: 4 },
          { id: 'wp3', name: 'Bench Spark C', position: 'G', gp: 2, gs: 0, min: 44, pts: 24, fgm: 9, fga: 18, fg3m: 4, fg3a: 9, ftm: 2, fta: 2, orb: 1, drb: 4, reb: 5, ast: 4, tov: 2, stl: 4, blk: 0, pf: 2 },
        ],
      },
    },
  });

  // Q1 diffs: -2, +7 => avg +2.5; Q2 diffs: -2, +4 => avg +1.0 => 1H per-Q avg = 1.75
  // Q3 diffs: +10, +10 => avg +10.0 => 3Q Surge Index = 10.0 - 1.75 = +8.25 -> 8.3
  assert.equal(synthetic.quarterMatrix.byPeriod.Q3.avgMargin, 10);
  assert.ok(synthetic.quarterMatrix.thirdQuarterSurgeIndex > 8);
  assert.equal(synthetic.quarterMatrix.situational.leadingAfterQ3.label, '2-0');
  assert.equal(synthetic.clutch.record.label, '1-0'); // only game 1 was <=8 pts (6-pt margin)
  assert.ok(synthetic.defensiveDisruption.disruptionIndex > 65);
  assert.ok(synthetic.rotationDepth.benchPointsSharePct > 20);
  assertNoBadNumbers(synthetic, 'wbb-synthetic');
});

test('WBB engine handles empty dataset gracefully', () => {
  const empty = analyzeWomensBasketball({ seasons: { '2026-27': { games: [], players: [] } } });
  assert.equal(empty.summary.record.games, 0);
  assert.equal(empty.quarterMatrix.gamesTracked, 0);
  assertNoBadNumbers(empty, 'wbb-empty');
});

test('WBB engine validates against real public/data/wbb.json across all seasons and splits', () => {
  const filePath = path.join(DATA_DIR, 'wbb.json');
  assert.ok(fs.existsSync(filePath), 'public/data/wbb.json must exist');
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));

  for (const seasonKey of Object.keys(raw.seasons)) {
    for (const split of ['all', 'conference', 'home', 'away']) {
      const res = analyzeWomensBasketball(raw, { season: seasonKey, split });
      assertNoBadNumbers(res, `wbb-${seasonKey}-${split}`);
      assert.equal(res.sport, 'wbb');
      if (split === 'all') {
        assert.ok(res.summary.record.games >= 10, `Expected >=10 games in ${seasonKey}`);
        assert.ok(res.quarterMatrix.gamesTracked >= 10);
        assert.ok(res.defensiveDisruption.disruptionIndex > 0 && res.defensiveDisruption.disruptionIndex <= 100);
        assert.ok(res.synergy.assistToFgmRatio > 20 && res.synergy.assistToFgmRatio < 95);
        assert.ok(res.rotationDepth.effectiveRotationSize >= 4);
        assert.ok(res.players.length >= 8);
        assert.ok(res.insights.length >= 3 && res.insights.length <= 6);
      }
    }
  }
});
