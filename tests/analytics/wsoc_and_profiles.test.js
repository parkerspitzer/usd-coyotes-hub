import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  analyzeNextGameMatchup,
  analyzePlayerProfile,
  analyzeSport,
  analyzeWomensSoccer,
  attachBasketballEvaluations,
  attachFootballEvaluations,
  attachVolleyballEvaluations,
  attachWomensSoccerEvaluations,
  buildHubSummary,
  estimateSoccerXg,
} from '../../src/analytics/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../public/data');

function assertNoNaNOrInfinity(obj, pathStr = 'root') {
  if (typeof obj === 'number') {
    assert.ok(Number.isFinite(obj), `Non-finite number (${obj}) at ${pathStr}`);
    return;
  }
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => assertNoNaNOrInfinity(item, `${pathStr}[${idx}]`));
    return;
  }
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'raw') continue;
      assertNoNaNOrInfinity(v, `${pathStr}.${k}`);
    }
  }
}

const VALID_TIERS = new Set(['Elite', 'High Impact', 'Solid Contributor', 'Developing', 'Limited Sample']);

function assertValidEvaluation(ev, contextLabel) {
  assert.ok(ev && typeof ev === 'object', `${contextLabel}: missing evaluation`);
  assert.equal(typeof ev.roleGroup, 'string', `${contextLabel}: roleGroup must be string`);
  assert.ok(ev.overallIndex >= 0 && ev.overallIndex <= 100, `${contextLabel}: overallIndex out of bounds (${ev.overallIndex})`);
  assert.ok(VALID_TIERS.has(ev.tier), `${contextLabel}: invalid tier "${ev.tier}"`);
  assert.ok(Array.isArray(ev.pillars) && ev.pillars.length >= 5 && ev.pillars.length <= 6, `${contextLabel}: expected 5-6 pillars, got ${ev.pillars?.length}`);
  for (const pil of ev.pillars) {
    assert.ok(pil.key && pil.label, `${contextLabel}: pillar missing key/label`);
    assert.ok(pil.score >= 0 && pil.score <= 100, `${contextLabel}.${pil.key}: score out of bounds (${pil.score})`);
    assert.ok(pil.teamAvg >= 0 && pil.teamAvg <= 100, `${contextLabel}.${pil.key}: teamAvg out of bounds (${pil.teamAvg})`);
    assert.equal(typeof pil.rawDisplay, 'string', `${contextLabel}.${pil.key}: rawDisplay must be string`);
    assert.equal(typeof pil.detail, 'string', `${contextLabel}.${pil.key}: detail must be string`);
  }
  assert.ok(Array.isArray(ev.strengths), `${contextLabel}: strengths must be array`);
  assert.ok(Array.isArray(ev.secondaryImpacts), `${contextLabel}: secondaryImpacts must be array`);
  assert.ok(Array.isArray(ev.growthAreas), `${contextLabel}: growthAreas must be array`);
  assert.ok(ev.lensScores && typeof ev.lensScores === 'object', `${contextLabel}: lensScores missing`);
}

test('estimateSoccerXg produces bounded NCAA D1 xG values and handles missing inputs', () => {
  assert.equal(estimateSoccerXg({}), null);
  const normal = estimateSoccerXg({ shots: 14, shotsOnGoal: 6, penaltyAtt: 0, corners: 5 });
  assert.ok(normal > 1.0 && normal < 2.2, `Expected realistic match xG, got ${normal}`);

  const withPk = estimateSoccerXg({ shots: 14, shotsOnGoal: 6, penaltyAtt: 1, corners: 5 });
  assert.ok(withPk > normal + 0.4, 'Penalty attempt should lift xG significantly');

  const shotsOnly = estimateSoccerXg({ shots: 10 });
  assert.ok(shotsOnly > 0.7 && shotsOnly < 1.3);
});

test('analyzeWomensSoccer handles empty, draws, upcoming-only, and partial null boxes cleanly', () => {
  const empty = analyzeWomensSoccer({ sport: 'wsoc', seasons: { '2026': { games: [], players: [] } } });
  assert.equal(empty.summary.record.games, 0);
  assert.equal(empty.summary.record.label, '0-0-0');
  assertNoNaNOrInfinity(empty);

  const synthetic = {
    sport: 'wsoc',
    defaultSeason: '2026',
    seasons: {
      '2026': {
        games: [
          {
            id: 'm1',
            date: '2026-09-01',
            completed: true,
            location: 'home',
            isConference: true,
            result: 'W',
            usdScore: 2,
            oppScore: 0,
            opponent: { name: 'Omaha', shortName: 'Omaha', abbreviation: 'OMA' },
            lineScores: { periods: ['1H', '2H'], usd: [1, 1], opp: [0, 0] },
            teamStats: { goals: 2, assists: 2, shots: 16, shotsOnGoal: 8, saves: 3, corners: 6, fouls: 8, yellowCards: 1, redCards: 0, shutout: 1 },
            oppStats: { goals: 0, assists: 0, shots: 7, shotsOnGoal: 3, saves: 6, corners: 2, fouls: 11, yellowCards: 2, redCards: 0, shutout: 0 },
            gameDetails: { scoringPlays: [{ minute: 22, team: 'usd', scorer: 'Striker A' }] },
          },
          {
            id: 'm2',
            date: '2026-09-05',
            completed: true,
            location: 'away',
            isConference: true,
            result: 'T',
            usdScore: 1,
            oppScore: 1,
            opponent: { name: 'Denver', shortName: 'Denver', abbreviation: 'DEN' },
            lineScores: { periods: ['1H', '2H'], usd: [0, 1], opp: [1, 0] },
            teamStats: { goals: 1, shots: 10, shotsOnGoal: 4, saves: 5, corners: 4, fouls: 12, yellowCards: 1, redCards: 0 },
            oppStats: { goals: 1, shots: 12, shotsOnGoal: 6, saves: 3, corners: 5, fouls: 9, yellowCards: 0, redCards: 0 },
            gameDetails: { scoringPlays: [{ minute: 19, team: 'opp', scorer: 'Opp B' }, { minute: 74, team: 'usd', scorer: 'Mid B' }] },
          },
          {
            id: 'm3',
            date: '2026-10-15',
            completed: false,
            location: 'home',
            isConference: true,
            opponent: { name: 'South Dakota State', shortName: 'SDSU', abbreviation: 'SDSU' },
          },
        ],
        players: [
          { id: 'p1', name: 'Striker A', position: 'F', gp: 15, gs: 15, minutes: 1250, goals: 8, assists: 3, points: 19, shots: 45, shotsOnGoal: 24, gwg: 3, yellowCards: 0, redCards: 0 },
          { id: 'p2', name: 'Keeper A', position: 'GK', isGoalkeeper: true, gp: 15, gs: 15, minutes: 1350, gk: { gp: 15, gs: 15, minutes: 1350, goalsAllowed: 11, gaa: 0.73, saves: 58, savePct: 84.1, wins: 8, losses: 3, ties: 4, shutouts: 7, shotsFaced: 145 } },
        ],
      },
    },
  };

  const out = analyzeWomensSoccer(synthetic);
  assert.equal(out.summary.record.label, '1-0-1');
  assert.equal(out.summary.conferencePoints, 4);
  assert.equal(out.summary.cleanSheets, 1);
  assert.equal(out.summary.cleanSheetPct, 50);
  assert.equal(out.upcomingGames.length, 1);
  assert.equal(out.halfCadence.situational.scoringFirst.label, '1-0-0');
  assert.equal(out.halfCadence.situational.concedingFirst.label, '0-0-1');
  assert.equal(out.players.outfield.length, 1);
  assert.equal(out.players.goalkeepers.length, 1);
  assertValidEvaluation(out.players.outfield[0].evaluation, 'wsoc-outfield');
  assertValidEvaluation(out.players.goalkeepers[0].evaluation, 'wsoc-gk');
  assert.equal(out.players.goalkeepers[0].evaluation.pillars.length, 5);
  assert.equal(out.players.outfield[0].evaluation.pillars.length, 6);
  assertNoNaNOrInfinity(out);
});

test('Multi-dimensional role-aware evaluation elevates non-PPG basketball specialists, liberos, setters, and defensive/ST players', () => {
  // Basketball: defensive rebounding center with 7.5 PPG vs inefficient volume chucker with 15 PPG
  const bbPlayers = [
    {
      id: 'def-big',
      name: 'Defensive Anchor',
      position: 'C',
      gp: 25,
      gs: 25,
      min: 700,
      mpg: 28,
      ppg: 7.5,
      rpg: 9.8,
      apg: 1.8,
      spg: 1.3,
      bpg: 2.3,
      tsPct: 62.0,
      efgPct: 60.0,
      ptsPer40: 10.7,
      rebPer40: 14.0,
      orbPer40: 4.1,
      drbPer40: 9.9,
      trbPct: 19.5,
      astPer40: 2.6,
      astPct: 12.0,
      astToTov: 1.9,
      tovPer40: 1.4,
      stlPer40: 1.9,
      blkPer40: 3.3,
      stocksPer40: 5.2,
      pfPer40: 2.5,
      usgPct: 14.5,
      ftr: 42.0,
      threeRate: 5.0,
      threePct: null,
      fg3a: 2,
      gameScoreAvg: 12.4,
      gameScorePer40: 17.7,
      consistencyScore: 84,
    },
    {
      id: 'pass-pg',
      name: 'Floor General PG',
      position: 'PG',
      gp: 25,
      gs: 25,
      min: 750,
      mpg: 30,
      ppg: 8.2,
      rpg: 3.6,
      apg: 6.4,
      spg: 2.1,
      bpg: 0.2,
      tsPct: 55.5,
      efgPct: 51.0,
      ptsPer40: 10.9,
      rebPer40: 4.8,
      orbPer40: 0.9,
      drbPer40: 3.9,
      trbPct: 7.5,
      astPer40: 8.5,
      astPct: 34.0,
      astToTov: 3.4,
      tovPer40: 2.5,
      stlPer40: 2.8,
      blkPer40: 0.3,
      stocksPer40: 3.1,
      pfPer40: 2.2,
      usgPct: 16.5,
      ftr: 31.0,
      threeRate: 36.0,
      threePct: 37.5,
      fg3a: 60,
      gameScoreAvg: 12.0,
      gameScorePer40: 16.0,
      consistencyScore: 82,
    },
    {
      id: 'vol-chucker',
      name: 'Inefficient Scorer',
      position: 'SG',
      gp: 25,
      gs: 20,
      min: 700,
      mpg: 28,
      ppg: 15.2,
      rpg: 2.1,
      apg: 1.1,
      spg: 0.4,
      bpg: 0.1,
      tsPct: 44.0,
      efgPct: 40.5,
      ptsPer40: 21.7,
      rebPer40: 3.0,
      orbPer40: 0.4,
      drbPer40: 2.6,
      trbPct: 4.5,
      astPer40: 1.6,
      astPct: 7.0,
      astToTov: 0.55,
      tovPer40: 3.9,
      stlPer40: 0.6,
      blkPer40: 0.1,
      stocksPer40: 0.7,
      pfPer40: 4.8,
      usgPct: 29.0,
      ftr: 16.0,
      threeRate: 45.0,
      threePct: 26.0,
      fg3a: 110,
      gameScoreAvg: 5.5,
      gameScorePer40: 7.8,
      consistencyScore: 44,
    },
  ];
  attachBasketballEvaluations(bbPlayers, { sport: 'mbb' });
  assert.ok(bbPlayers[0].evaluation.overallIndex > bbPlayers[2].evaluation.overallIndex + 15, 'Elite defensive/rebounding big must easily outrank inefficient higher-PPG scorer');
  assert.ok(bbPlayers[1].evaluation.overallIndex > bbPlayers[2].evaluation.overallIndex + 15, 'Elite playmaking low-TO PG must easily outrank inefficient higher-PPG scorer');
  assert.ok(bbPlayers[0].evaluation.lensScores.defenseGlass >= 80);
  assert.ok(bbPlayers[1].evaluation.lensScores.playmaking >= 80);

  // Volleyball: Elite Libero vs average pin
  const vbPlayers = [
    {
      id: 'lib1',
      name: 'Star Libero',
      position: 'L',
      positionalArchetype: 'L/DS',
      sp: 90,
      kills: 2,
      errors: 1,
      ta: 10,
      hitPct: 0.1,
      killPct: 20,
      errorPct: 10,
      killsPerSet: 0.02,
      assists: 95,
      assistsPerSet: 1.06,
      aces: 32,
      se: 18,
      acesPerSet: 0.36,
      aceToError: 1.78,
      re: 12,
      recAtt: 480,
      recPct: 97.5,
      digs: 430,
      digsPerSet: 4.78,
      bs: 0,
      ba: 0,
      be: 0,
      bhe: 1,
      totalBlocks: 0,
      blocksPerSet: 0,
      points: 34,
      pointsPerSet: 0.38,
    },
  ];
  attachVolleyballEvaluations(vbPlayers);
  assert.ok(vbPlayers[0].evaluation.overallIndex >= 72, `Elite libero should score High Impact/Elite, got ${vbPlayers[0].evaluation.overallIndex}`);
  assert.equal(vbPlayers[0].evaluation.roleGroup, 'L/DS');
});

test('All 5 live public/data/*.json datasets pass full analytics, multi-dimensional evaluations, player profiles, matchup scout, and 5-sport Hub summary', () => {
  const sports = ['football', 'mbb', 'wbb', 'wvb', 'wsoc'];
  const datasets = {};

  for (const sp of sports) {
    const filePath = path.join(DATA_DIR, `${sp}.json`);
    assert.ok(fs.existsSync(filePath), `Missing real dataset ${filePath}`);
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    datasets[sp] = data;

    // Validate all available seasons and splits
    const seasons = Object.keys(data.seasons || {});
    assert.ok(seasons.length >= 2, `${sp}: expected >=2 seasons`);

    for (const season of seasons) {
      for (const split of ['all', 'conference', 'home', 'away']) {
        const res = analyzeSport(sp, data, { season, split });
        assert.equal(res.sport, sp);
        assert.equal(res.season, season);
        assertNoNaNOrInfinity(res, `${sp}[${season}][${split}]`);
      }
    }

    // Validate every player's multi-dimensional evaluation on default season
    const mainRes = analyzeSport(sp, data);
    const plist = sp === 'football' || sp === 'wsoc' ? mainRes.players.all : mainRes.players;
    assert.ok(plist.length > 0, `${sp}: expected players`);
    for (const p of plist) {
      assertValidEvaluation(p.evaluation, `${sp}.player(${p.name})`);
    }

    // Validate player profiles (both with and without sportAnalytics)
    const samplePlayer = plist[0];
    const profWith = analyzePlayerProfile(sp, samplePlayer.id, data, mainRes);
    const profWithout = analyzePlayerProfile(sp, samplePlayer.id, data);
    assert.equal(profWith.found, true);
    assert.equal(profWithout.found, true);
    assertValidEvaluation(profWith.evaluation, `${sp}.profile(${samplePlayer.name})`);
    assert.equal(profWith.evaluation.overallIndex, profWithout.evaluation.overallIndex);
    assertNoNaNOrInfinity(profWith, `${sp}.profile`);

    // Validate wsoc goalkeeper profile explicitly
    if (sp === 'wsoc') {
      assert.ok(mainRes.players.goalkeepers.length >= 1, 'wsoc should have goalkeepers');
      const gk = mainRes.players.goalkeepers[0];
      const gkProf = analyzePlayerProfile('wsoc', gk.id, data, mainRes);
      assert.equal(gkProf.found, true);
      assert.equal(gkProf.bio.isGoalkeeper, true);
      assert.equal(gkProf.evaluation.roleGroup, 'GK');
      assert.equal(gkProf.evaluation.pillars.length, 5);
      assertNoNaNOrInfinity(gkProf, 'wsoc.gkProfile');
    }

    // Validate NextGameMatchup
    const matchup = analyzeNextGameMatchup(sp, data, mainRes);
    assert.equal(matchup.available, true, `${sp}: expected nextGame matchup`);
    assert.ok(matchup.taleOfTheTape.length >= 7, `${sp}: expected >=7 Tale of the Tape rows`);
    assert.ok(matchup.opponentPlayersToWatch.length >= 3, `${sp}: expected opponent players to watch`);
    assert.ok(matchup.whatToExpect.length >= 4, `${sp}: expected >=4 What to Expect cards`);
    if (sp === 'wsoc') {
      assert.ok(matchup.projection.threeWayProbs, 'wsoc projection must include 3-way W/D/L probs');
      const sum3 = Number((matchup.projection.threeWayProbs.usdWin + matchup.projection.threeWayProbs.draw + matchup.projection.threeWayProbs.oppWin).toFixed(1));
      assert.equal(sum3, 100, `wsoc 3-way probs must sum to 100, got ${sum3}`);
    }
    assertNoNaNOrInfinity(matchup, `${sp}.matchup`);
  }

  // Validate 5-program Hub Summary
  const hub = buildHubSummary(datasets);
  assert.equal(hub.cards.length, 5, 'Hub Summary must include all 5 USD programs');
  assert.deepEqual(hub.cards.map((c) => c.sport), ['football', 'mbb', 'wbb', 'wvb', 'wsoc']);
  const wsocCard = hub.cards.find((c) => c.sport === 'wsoc');
  assert.ok(wsocCard.signatureMetric.label.includes('xG') || wsocCard.signatureMetric.label.includes('Goal'));
  assertNoNaNOrInfinity(hub, 'hubSummary');
});
