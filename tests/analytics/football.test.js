import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeFootball, computeAnyA, computeNcaaPassEfficiency } from '../../src/analytics/football.js';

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

test('football passing formulas match NCAA Passing Efficiency and ANY/A', () => {
  // 20/30 for 280 yds, 3 TD, 1 INT => (8.4*280 + 330*3 + 100*20 - 200*1)/30 = 5142/30 = 171.4
  const eff = computeNcaaPassEfficiency({ comp: 20, att: 30, yards: 280, td: 3, int: 1 });
  assert.equal(eff, 171.4);
  assert.equal(computeNcaaPassEfficiency({ comp: 0, att: 0, yards: 0, td: 0, int: 0 }), null);

  // ANY/A = (280 + 20*3 - 45*1 - 15) / (30 + 2) = 280 / 32 = 8.75
  const anya = computeAnyA({ att: 30, yards: 280, td: 3, int: 1, sacks: 2, sackYds: 15 });
  assert.equal(anya, 8.75);
  assert.equal(computeAnyA({ att: 0, yards: 0, td: 0, int: 0, sacks: 0, sackYds: 0 }), null);
});

test('football engine handles empty, upcoming-only, and partial null box-score edge cases without NaN', () => {
  const empty = analyzeFootball({ seasons: { '2026': { games: [], players: [] } } });
  assert.equal(empty.summary.record.games, 0);
  assert.equal(empty.summary.efficiency.netYpp, null);
  assertNoBadNumbers(empty, 'football-empty');

  const partial = analyzeFootball({
    defaultSeason: '2026',
    seasons: {
      '2026': {
        games: [
          {
            id: 'g1',
            date: '2026-09-05',
            opponent: { name: 'Test State', abbreviation: 'TST' },
            location: 'home',
            isConference: true,
            completed: true,
            result: 'W',
            usdScore: 31,
            oppScore: 14,
            teamStats: { plays: 65, totalYards: 420, passComp: 18, passAtt: 25, passYards: 240, passTD: 3, interceptionsThrown: 0, rushAtt: 40, rushYards: 180, rushTD: 1, thirdDownConv: 7, thirdDownAtt: 13, redZoneScores: 4, redZoneAtt: 4, redZoneTDs: 3, turnovers: 0, sacks: 3, tfl: 7, defInt: 2, forcedFumbles: 1, passesDefended: 5, possessionSeconds: 2040 },
            oppStats: { plays: 60, totalYards: 280, passComp: 14, passAtt: 28, passYards: 170, passTD: 1, interceptionsThrown: 2, rushAtt: 32, rushYards: 110, rushTD: 1, thirdDownConv: 4, thirdDownAtt: 14, redZoneScores: 2, redZoneAtt: 3, redZoneTDs: 2, turnovers: 3, sacks: 1, tfl: 3, possessionSeconds: 1560 },
          },
          {
            id: 'g2',
            date: '2026-09-12',
            opponent: { name: 'Null Box Tech', abbreviation: 'NBT' },
            location: 'away',
            isConference: false,
            completed: true,
            result: 'L',
            usdScore: 17,
            oppScore: 21,
            teamStats: null,
            oppStats: null,
          },
          {
            id: 'g3',
            date: '2026-12-20',
            opponent: { name: 'Future Opponent' },
            location: 'neutral',
            completed: false,
            result: null,
            usdScore: null,
            oppScore: null,
          },
        ],
        players: [
          { id: 'p1', name: 'QB One', position: 'QB', side: 'OFF', gp: 2, passing: { comp: 18, att: 25, yards: 240, td: 3, int: 0 }, rushing: { att: 5, yards: 22, td: 0 } },
          { id: 'p2', name: 'EDGE One', position: 'DE', side: 'DEF', gp: 2, defense: { tackles: 10, solo: 7, ast: 3, tfl: 4, sacks: 2, int: 0, pbu: 1, ff: 1 } },
        ],
      },
    },
  });

  assert.equal(partial.summary.record.label, '1-1');
  assert.equal(partial.upcomingGames.length, 1);
  assert.equal(partial.gameLog[0].metrics.defHavocPlays, 18); // 7 tfl + 3 sacks + 2 int + 1 ff + 5 pbu
  assert.equal(partial.gameLog[0].metrics.defHavocRate, 30); // 18 / 60 = 30.0%
  assert.equal(partial.gameLog[1].metrics.offYpp, null);
  assert.equal(partial.summary.redZone.usdTdPct, 75);
  assert.ok(partial.summary.redZone.pointsPerScoringOpp <= 7.0);
  assert.equal(partial.players.havocLeaders[0].havocPlays, 8); // 4+2+0+1+1
  assertNoBadNumbers(partial, 'football-partial');
});

test('football engine validates against real public/data/football.json across all seasons and splits', () => {
  const filePath = path.join(DATA_DIR, 'football.json');
  assert.ok(fs.existsSync(filePath), 'public/data/football.json must exist');
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));

  for (const seasonKey of Object.keys(raw.seasons)) {
    for (const split of ['all', 'conference', 'home', 'away']) {
      const res = analyzeFootball(raw, { season: seasonKey, split });
      assertNoBadNumbers(res, `football-${seasonKey}-${split}`);
      assert.equal(res.sport, 'football');
      assert.equal(res.season, seasonKey);
      if (split === 'all') {
        assert.ok(res.summary.record.games >= 10, `Expected >=10 completed games in ${seasonKey}`);
        assert.ok(res.summary.efficiency.offYpp > 3 && res.summary.efficiency.offYpp < 12);
        assert.ok(res.summary.efficiency.defYpp > 2 && res.summary.efficiency.defYpp < 12);
        assert.ok(res.summary.efficiency.offEpaPerPlay > -0.5 && res.summary.efficiency.offEpaPerPlay < 0.6);
        assert.ok(res.summary.havoc.defHavocRate > 0 && res.summary.havoc.defHavocRate < 45);
        assert.ok(res.summary.redZone.pointsPerScoringOpp > 0 && res.summary.redZone.pointsPerScoringOpp <= 7.0);
        assert.ok(res.players.quarterbacks.length >= 1);
        assert.ok(res.players.rushers.length >= 3);
        assert.ok(res.players.receivers.length >= 3);
        assert.ok(res.players.havocLeaders.length >= 5);
        assert.ok(res.insights.length >= 3 && res.insights.length <= 6);
      }
    }
  }
});
