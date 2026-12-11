import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeMensBasketball,
  computeFourFactors,
  computeHollingerGameScore,
  estimateGamePossessions,
  estimateTeamPossessions,
} from '../../src/analytics/mensBasketball.js';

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

test('MBB formulas match Dean Oliver possessions, Four Factors, and Hollinger Game Score', () => {
  // Single team: 0.96 * (60 - 10 + 12 + 0.44 * 20) = 0.96 * 70.8 = 67.968
  const singlePoss = estimateTeamPossessions({ fga: 60, orb: 10, tov: 12, fta: 20 });
  assert.ok(Math.abs(singlePoss - 67.968) < 0.01);

  // Two-team average: 0.5 * (70.8 + (58 - 8 + 14 + 0.44 * 15)) = 0.5 * (70.8 + 70.6) = 70.7
  const gamePoss = estimateGamePossessions(
    { fga: 60, orb: 10, tov: 12, fta: 20 },
    { fga: 58, orb: 8, tov: 14, fta: 15 }
  );
  assert.equal(gamePoss, 70.7);

  // Four Factors: FGM=28, 3PM=8, FGA=60 => eFG% = 32/60 = 53.3%
  const ff = computeFourFactors(
    { fgm: 28, fg3m: 8, fga: 60, fta: 20, ftm: 15, tov: 12, orb: 10 },
    { drb: 25 }
  );
  assert.equal(ff.efgPct, 53.3);
  assert.equal(ff.orbPct, 28.6); // 10 / (10 + 25)
  assert.equal(ff.ftr, 33.3); // 20 / 60

  // Hollinger Game Score: 22 + 0.4*8 - 0.7*14 - 0.4*(4-3) + 0.7*2 + 0.3*5 + 2 + 0.7*4 + 0.7*1 - 0.4*2 - 2
  const gs = computeHollingerGameScore({
    pts: 22,
    fgm: 8,
    fga: 14,
    ftm: 3,
    fta: 4,
    orb: 2,
    drb: 5,
    stl: 2,
    ast: 4,
    blk: 1,
    pf: 2,
    tov: 2,
  });
  assert.equal(gs, 20.6);
});

test('MBB engine handles empty, OT games, missing opponent box, and zero-minute players cleanly', () => {
  const empty = analyzeMensBasketball({ seasons: { '2026-27': { games: [], players: [] } } });
  assert.equal(empty.summary.record.games, 0);
  assert.equal(empty.summary.efficiency.netRtg, null);
  assertNoBadNumbers(empty, 'mbb-empty');

  const edge = analyzeMensBasketball({
    defaultSeason: '2026-27',
    seasons: {
      '2026-27': {
        games: [
          {
            id: 'ot1',
            date: '2026-11-10',
            opponent: { name: 'OT Rival' },
            location: 'home',
            isConference: true,
            completed: true,
            result: 'W',
            usdScore: 88,
            oppScore: 84,
            lineScores: { periods: ['H1', 'H2', 'OT'], usd: [38, 40, 10], opp: [36, 42, 6] },
            teamStats: { points: 88, fgm: 31, fga: 64, fg3m: 10, fg3a: 26, ftm: 16, fta: 20, orb: 9, drb: 28, reb: 37, ast: 16, tov: 11, stl: 7, blk: 4, pf: 18, minutes: 225 },
            oppStats: null,
          },
        ],
        players: [
          { id: 'p1', name: 'Star Guard', position: 'G', gp: 1, gs: 1, min: 38, pts: 26, fgm: 9, fga: 15, fg3m: 4, fg3a: 7, ftm: 4, fta: 4, orb: 1, drb: 4, reb: 5, ast: 6, tov: 2, stl: 2, blk: 0, pf: 2 },
          { id: 'p2', name: 'Zero Min', position: 'F', gp: 1, gs: 0, min: 0, pts: 0, fgm: 0, fga: 0, fg3m: 0, fg3a: 0, ftm: 0, fta: 0, orb: 0, drb: 0, reb: 0, ast: 0, tov: 0, stl: 0, blk: 0, pf: 0 },
        ],
      },
    },
  });

  assert.equal(edge.gameLog[0].gameMinutes, 45);
  assert.equal(edge.gameLog[0].isOvertime, true);
  assert.equal(edge.gameLog[0].isClutch, true);
  assert.equal(edge.players[0].quadrant, 'High-Efficiency Scorer');
  assert.equal(edge.players[1].quadrant, 'Limited Minutes');
  assert.equal(edge.players[1].tsPct, null);
  assertNoBadNumbers(edge, 'mbb-edge');
});

test('MBB engine validates against real public/data/mbb.json across all seasons and splits', () => {
  const filePath = path.join(DATA_DIR, 'mbb.json');
  assert.ok(fs.existsSync(filePath), 'public/data/mbb.json must exist');
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));

  for (const seasonKey of Object.keys(raw.seasons)) {
    for (const split of ['all', 'conference', 'home', 'away']) {
      const res = analyzeMensBasketball(raw, { season: seasonKey, split });
      assertNoBadNumbers(res, `mbb-${seasonKey}-${split}`);
      assert.equal(res.sport, 'mbb');
      if (split === 'all') {
        assert.ok(res.summary.record.games >= 10, `Expected >=10 games in ${seasonKey}`);
        assert.ok(res.summary.efficiency.ortg > 75 && res.summary.efficiency.ortg < 140);
        assert.ok(res.summary.efficiency.drtg > 75 && res.summary.efficiency.drtg < 140);
        assert.ok(res.summary.efficiency.pace > 55 && res.summary.efficiency.pace < 85);
        assert.ok(res.fourFactors.offense.efgPct > 35 && res.fourFactors.offense.efgPct < 70);
        assert.ok(res.players.length >= 8);
        assert.ok(res.insights.length >= 3 && res.insights.length <= 6);
      }
    }
  }
});
