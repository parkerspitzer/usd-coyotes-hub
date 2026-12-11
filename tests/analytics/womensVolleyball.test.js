import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeWomensVolleyball, computeSideoutBreakModel } from '../../src/analytics/womensVolleyball.js';
import { analyzeSport, buildHubSummary } from '../../src/analytics/index.js';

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

test('WVB rally model and hitting efficiency produce mathematically bounded results', () => {
  const rally = computeSideoutBreakModel({
    ptsFor: 75,
    ptsAgainst: 58,
    sets: 3,
    kills: 44,
    aces: 6,
    totalBlocks: 8,
    oppErrors: 15,
  });
  assert.ok(rally.sideoutPct >= 50 && rally.sideoutPct <= 85);
  assert.ok(rally.breakPointPct >= 25 && rally.breakPointPct <= 65);
  assert.equal(Math.round(rally.sideoutPct + rally.oppBreakPointPct), 100);
  assert.equal(Math.round(rally.breakPointPct + rally.oppSideoutPct), 100);
  assert.ok(rally.earnedPointPct > 70 && rally.earnedPointPct <= 100);

  const nullRally = computeSideoutBreakModel({ ptsFor: 0, ptsAgainst: 0, sets: 0 });
  assert.equal(nullRally.sideoutPct, null);
});

test('WVB engine handles set dominance, entropy, points/set, and edge cases', () => {
  const empty = analyzeWomensVolleyball({ seasons: { '2026': { games: [], players: [] } } });
  assert.equal(empty.summary.record.games, 0);
  assert.equal(empty.attack.hitPct, null);
  assertNoBadNumbers(empty, 'wvb-empty');

  const synth = analyzeWomensVolleyball({
    defaultSeason: '2026',
    seasons: {
      '2026': {
        games: [
          {
            id: 'v1',
            date: '2026-09-01',
            opponent: { name: 'Sweep Foe' },
            location: 'home',
            isConference: true,
            completed: true,
            result: 'W',
            usdScore: 3,
            oppScore: 0,
            lineScores: { periods: ['S1', 'S2', 'S3'], usd: [25, 27, 25], opp: [18, 25, 20] },
            teamStats: { setsWon: 3, setsLost: 0, setsPlayed: 3, totalPointsScored: 77, totalPointsAllowed: 63, kills: 45, errors: 12, ta: 110, assists: 41, aces: 7, se: 5, re: 3, digs: 48, bs: 3, ba: 12, be: 2, totalBlocks: 9 },
            oppStats: { setsWon: 0, setsLost: 3, setsPlayed: 3, totalPointsScored: 63, totalPointsAllowed: 77, kills: 34, errors: 18, ta: 108, assists: 32, aces: 3, se: 8, re: 7, digs: 42, bs: 1, ba: 6, be: 3, totalBlocks: 4 },
          },
          {
            id: 'v2',
            date: '2026-09-05',
            opponent: { name: 'Five Set Foe' },
            location: 'away',
            isConference: true,
            completed: true,
            result: 'W',
            usdScore: 3,
            oppScore: 2,
            lineScores: { periods: ['S1', 'S2', 'S3', 'S4', 'S5'], usd: [25, 22, 25, 23, 15], opp: [20, 25, 21, 25, 11] },
            teamStats: { setsWon: 3, setsLost: 2, setsPlayed: 5, totalPointsScored: 110, totalPointsAllowed: 102, kills: 62, errors: 22, ta: 170, assists: 58, aces: 8, se: 9, re: 5, digs: 76, bs: 2, ba: 16, be: 2, totalBlocks: 10 },
            oppStats: { setsWon: 2, setsLost: 3, setsPlayed: 5, totalPointsScored: 102, totalPointsAllowed: 110, kills: 55, errors: 25, ta: 165, assists: 50, aces: 5, se: 10, re: 8, digs: 70, bs: 2, ba: 12, be: 1, totalBlocks: 8 },
          },
        ],
        players: [
          { id: 'vp1', name: 'Pin OH', position: 'OH', mp: 2, ms: 2, sp: 8, kills: 36, errors: 10, ta: 95, assists: 2, aces: 4, se: 3, re: 2, recAtt: 40, digs: 22, bs: 1, ba: 4 },
          { id: 'vp2', name: 'Middle MB', position: 'MB', mp: 2, ms: 2, sp: 8, kills: 24, errors: 5, ta: 55, assists: 1, aces: 1, se: 2, re: 0, digs: 6, bs: 3, ba: 12 },
          { id: 'vp3', name: 'Opp Pin', position: 'OPP', mp: 2, ms: 2, sp: 8, kills: 28, errors: 8, ta: 75, assists: 2, aces: 3, se: 3, re: 0, digs: 14, bs: 1, ba: 8 },
          { id: 'vp4', name: 'Setter S', position: 'S', mp: 2, ms: 2, sp: 8, kills: 6, errors: 1, ta: 15, assists: 86, aces: 5, se: 2, re: 0, digs: 24, bs: 0, ba: 4 },
          { id: 'vp5', name: 'Libero L', position: 'L', mp: 2, ms: 0, sp: 8, kills: 0, errors: 0, ta: 0, assists: 8, aces: 2, se: 1, re: 2, recAtt: 50, digs: 42, bs: 0, ba: 0 },
        ],
      },
    },
  });

  // Match 1 hitPct = (45 - 12) / 110 = 0.300
  assert.equal(synth.gameLog[0].metrics.hitPct, 0.3);
  assert.equal(synth.setDominance.sweepsWon, 1);
  assert.equal(synth.setDominance.fiveSet.label, '1-0');
  assert.equal(synth.setDominance.deuceSets.label, '1-0'); // Set 2: 27-25
  assert.ok(synth.offensiveDistribution.normalizedEntropy > 0.7);
  // Pin OH points = 36 + 4 + 1 + 0.5*4 = 43 => 43 / 8 = 5.38 pts/set
  const pin = synth.players.find((p) => p.id === 'vp1');
  assert.equal(pin.points, 43);
  assert.equal(pin.pointsPerSet, 5.38);
  assertNoBadNumbers(synth, 'wvb-synth');
});

test('WVB engine and Hub Overview validate against all 4 real public/data/*.json datasets', () => {
  const wvbPath = path.join(DATA_DIR, 'wvb.json');
  assert.ok(fs.existsSync(wvbPath), 'public/data/wvb.json must exist');
  const wvbRaw = JSON.parse(fs.readFileSync(wvbPath, 'utf8'));

  for (const seasonKey of Object.keys(wvbRaw.seasons)) {
    for (const split of ['all', 'conference', 'home', 'away']) {
      const res = analyzeWomensVolleyball(wvbRaw, { season: seasonKey, split });
      assertNoBadNumbers(res, `wvb-${seasonKey}-${split}`);
      assert.equal(res.sport, 'wvb');
      if (split === 'all') {
        assert.ok(res.summary.record.games >= 20, `Expected >=20 matches in ${seasonKey}`);
        assert.ok(res.attack.hitPct !== null && res.attack.hitPct > 0.05 && res.attack.hitPct < 0.45);
        assert.ok(res.netDefense.blocksPerSet > 0.5 && res.netDefense.blocksPerSet < 5);
        assert.ok(res.players.length >= 8);
        assert.ok(res.insights.length >= 3 && res.insights.length <= 6);
      }
    }
  }

  // Test unified analyzeSport + buildHubSummary across all 4 real datasets
  const datasets = {
    football: JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'football.json'), 'utf8')),
    mbb: JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'mbb.json'), 'utf8')),
    wbb: JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'wbb.json'), 'utf8')),
    wvb: wvbRaw,
  };
  assert.throws(() => analyzeSport('hockey', {}), /Unsupported sport key/);

  const hub = buildHubSummary(datasets);
  assertNoBadNumbers(hub, 'hub-summary');
  assert.equal(hub.cards.length, 4);
  assert.ok(hub.programRecord.games >= 50);
  assert.ok(hub.recentFeed.length >= 8);
});
