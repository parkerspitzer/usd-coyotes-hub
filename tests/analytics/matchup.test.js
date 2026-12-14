import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeNextGameMatchup,
  analyzePlayerProfile,
  analyzeSport,
} from '../../src/analytics/index.js';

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

test('analyzeNextGameMatchup handles missing, empty, and partial null opponent payloads without NaN', () => {
  for (const sport of ['football', 'mbb', 'wbb', 'wvb']) {
    const empty = analyzeNextGameMatchup(sport, { seasons: { '2026': { games: [], players: [] } } });
    assert.equal(empty.available, false);
    assertNoBadNumbers(empty, `${sport}-empty`);

    const partial = analyzeNextGameMatchup(sport, {
      defaultSeason: '2026',
      seasons: {
        '2026': {
          games: [
            {
              id: 'g1',
              date: '2026-10-01',
              opponent: { id: 'opp1', name: 'Test Rival', abbreviation: 'TRV' },
              location: 'home',
              completed: true,
              result: 'W',
              usdScore: sport === 'wvb' ? 3 : 28,
              oppScore: sport === 'wvb' ? 1 : 14,
            },
          ],
          players: [],
          nextGame: {
            game: {
              id: 'next1',
              date: '2026-12-20T19:00Z',
              location: 'away',
              venue: 'Rival Arena',
              mode: 'upcoming',
              modeLabel: 'NEXT GAME SCOUT',
            },
            opponent: {
              id: 'opp1',
              name: 'Test Rival',
              shortName: 'Test Rival',
              abbreviation: 'TRV',
              record: { wins: 5, losses: 5 },
              teamStats: null,
              oppAllowedStats: null,
              players: [],
            },
            headToHead: [],
          },
        },
      },
    });

    assert.equal(partial.available, true);
    assert.ok(partial.projection.usdWinProb >= 0 && partial.projection.usdWinProb <= 100);
    assert.equal(Math.round(partial.projection.usdWinProb + partial.projection.oppWinProb), 100);
    assert.ok(partial.taleOfTheTape.length >= 6);
    assert.ok(partial.whatToExpect.length >= 2);
    assert.equal(partial.headToHead.totalMeetings, 1);
    assertNoBadNumbers(partial, `${sport}-partial`);
  }
});

test('analyzeNextGameMatchup computes full synthetic football, basketball, and volleyball scouting intelligence', () => {
  // Synthetic Football Matchup
  const fbDataset = {
    defaultSeason: '2026',
    seasons: {
      '2026': {
        teamStats: {
          usd: { gamesWithStats: 10, points: 340, plays: 620, totalYards: 4100, passYards: 2400, rushYards: 1700, thirdDownConv: 55, thirdDownAtt: 120, redZoneTDs: 28, redZoneAtt: 36, turnovers: 8 },
          opp: { gamesWithStats: 10, points: 210, plays: 640, totalYards: 3200, turnovers: 16 },
        },
        games: [
          {
            id: 'f1',
            date: '2026-11-14',
            opponent: { id: 'o1', name: 'Rival State', abbreviation: 'RST' },
            location: 'home',
            completed: true,
            result: 'W',
            usdScore: 34,
            oppScore: 17,
            teamStats: { points: 34, plays: 64, totalYards: 425, passYards: 250, passComp: 19, passAtt: 27, passTD: 3, interceptionsThrown: 0, rushYards: 175, rushAtt: 37, rushTD: 2, thirdDownConv: 7, thirdDownAtt: 13, redZoneScores: 4, redZoneAtt: 4, redZoneTDs: 4, turnovers: 0, sacks: 3, tfl: 7, defInt: 2, forcedFumbles: 1, passesDefended: 4, possessionSeconds: 1980 },
            oppStats: { points: 17, plays: 60, totalYards: 295, passYards: 185, rushYards: 110, thirdDownConv: 4, thirdDownAtt: 13, turnovers: 2, possessionSeconds: 1620 },
          },
        ],
        players: [
          { id: 'u-qb', name: 'USD QB', jersey: '7', position: 'QB', side: 'OFF', headshot: 'https://example.com/uqb.jpg', gp: 10, passing: { comp: 190, att: 280, yards: 2400, td: 24, int: 5 }, rushing: { att: 40, yards: 220, td: 3 } },
          { id: 'u-rb', name: 'USD RB', jersey: '3', position: 'RB', side: 'OFF', headshot: 'https://example.com/urb.jpg', gp: 10, rushing: { att: 180, yards: 1050, td: 11 }, receiving: { rec: 15, yards: 140, td: 1 } },
          { id: 'u-lb', name: 'USD LB', jersey: '44', position: 'LB', side: 'DEF', headshot: 'https://example.com/ulb.jpg', gp: 10, defense: { tackles: 78, solo: 45, tfl: 12, sacks: 5, int: 2, pbu: 4, ff: 2 } },
        ],
        nextGame: {
          game: { id: 'ng-fb', date: '2026-12-13T00:45Z', location: 'away', venue: 'Memorial Stadium', isPostseason: true, mode: 'upcoming', modeLabel: 'FCS PLAYOFF SCOUT' },
          opponent: {
            id: 'tsu',
            name: 'Tarleton State Texans',
            shortName: 'Tarleton State',
            abbreviation: 'TSU',
            rank: 4,
            conference: 'UAC',
            record: { wins: 13, losses: 0, conferenceWins: 8, conferenceLosses: 0, streak: 'W13' },
            recentForm: [
              { date: '2026-12-06', opponent: 'Opponent A', opponentAbbr: 'OPA', result: 'W', oppScore: 38, theirScore: 14, location: 'home' },
              { date: '2026-11-29', opponent: 'Opponent B', opponentAbbr: 'OPB', result: 'W', oppScore: 31, theirScore: 21, location: 'home' },
            ],
            teamStats: { gamesWithStats: 13, points: 481, plays: 840, totalYards: 5600, passYards: 3100, rushYards: 2500, thirdDownConv: 78, thirdDownAtt: 165, redZoneTDs: 42, redZoneAtt: 55, turnovers: 10 },
            oppAllowedStats: { gamesWithStats: 13, points: 234, plays: 830, totalYards: 4100, turnovers: 22 },
            players: [
              { id: 'o-qb', name: 'Victor Gabalis', jersey: '11', position: 'QB', headshot: 'https://example.com/oqb.jpg', gp: 13, passing: { comp: 220, att: 340, yards: 3050, td: 28, int: 7 }, rushing: { att: 30, yards: 120, td: 2 } },
              { id: 'o-rb', name: 'Kayvon Britten', jersey: '4', position: 'RB', headshot: 'https://example.com/orb.jpg', gp: 13, rushing: { att: 230, yards: 1450, td: 16 }, receiving: { rec: 14, yards: 110, td: 0 } },
              { id: 'o-wr', name: 'Darius Cooper', jersey: '6', position: 'WR', headshot: 'https://example.com/owr.jpg', gp: 13, receiving: { rec: 65, yards: 1120, td: 11 } },
              { id: 'o-de', name: 'Brandon Tolvert', jersey: '90', position: 'DE', headshot: 'https://example.com/ode.jpg', gp: 13, defense: { tackles: 64, tfl: 14, sacks: 8.5, int: 0, pbu: 2, ff: 2 } },
            ],
          },
          headToHead: [],
        },
      },
    },
  };

  const fbAnalysis = analyzeSport('football', fbDataset);
  const fbMatchup = analyzeNextGameMatchup('football', fbDataset, fbAnalysis);
  assertNoBadNumbers(fbMatchup, 'synthetic-fb-matchup');
  assert.equal(fbMatchup.available, true);
  assert.equal(fbMatchup.mode, 'upcoming');
  assert.equal(fbMatchup.taleOfTheTape.length, 8);
  assert.equal(fbMatchup.opponentPlayersToWatch.length, 4);
  assert.equal(fbMatchup.opponentPlayersToWatch[0].threatLevel, 'High');
  assert.equal(fbMatchup.opponentPlayersToWatch[0].primaryStatValue, '3,050 pass yds');
  assert.match(fbMatchup.opponentPlayersToWatch[0].primaryStatValue, /,|pass yds/);
  const rbWatch = fbMatchup.opponentPlayersToWatch.find((p) => p.primaryStatLabel === 'Rush Yards');
  assert.ok(rbWatch);
  assert.equal(rbWatch.primaryStatValue, '1,450 rush yds');
  const wrWatch = fbMatchup.opponentPlayersToWatch.find((p) => p.primaryStatLabel === 'Rec Yards');
  assert.ok(wrWatch);
  assert.equal(wrWatch.primaryStatValue, '1,120 rec yds');
  const defWatch = fbMatchup.opponentPlayersToWatch.find((p) => p.primaryStatLabel === 'Sacks');
  assert.ok(defWatch);
  assert.match(defWatch.primaryStatValue, /sacks/i);
  assert.equal(fbMatchup.keyBattles.length, 3);
  assert.ok(fbMatchup.keyBattles[0].usdPlayer.headshot.includes('uqb.jpg'));
  assert.ok(fbMatchup.keyBattles[0].oppPlayer.statLine.includes('3,050 yds'));
  assert.ok(fbMatchup.whatToExpect.length >= 4);
  const watchCard = fbMatchup.whatToExpect.find((c) => c.id === 'expect-containment');
  assert.ok(watchCard);
  assert.equal(watchCard.metric, '3,050 pass yds');
  assert.ok(!String(watchCard.summary).includes('pass yds Pass Yards'));
  assert.ok(fbMatchup.projection.modelDrivers.length >= 4);

  // Synthetic WVB Rival Benchmark Matchup
  const wvbDataset = {
    defaultSeason: '2026',
    seasons: {
      '2026': {
        teamStats: {
          usd: { setsWon: 66, setsLost: 32, setsPlayed: 98, totalPointsScored: 2231, totalPointsAllowed: 1981, kills: 1319, errors: 503, ta: 3677, aces: 168, totalBlocks: 212, digs: 1683, hitPct: 0.222, killsPerSet: 13.46, acesPerSet: 1.71, blocksPerSet: 2.16, digsPerSet: 17.17 },
          opp: { setsWon: 32, setsLost: 66, setsPlayed: 98, kills: 1144, errors: 507, ta: 3562, hitPct: 0.179 },
        },
        games: [
          {
            id: 'v1',
            date: '2026-11-24',
            opponent: { id: 'sdsu', name: 'South Dakota State', abbreviation: 'SDSU' },
            location: 'neutral',
            completed: true,
            result: 'L',
            usdScore: 1,
            oppScore: 3,
            lineScores: { usd: [25, 22, 20, 21], opp: [23, 25, 25, 25] },
            teamStats: { setsWon: 1, setsLost: 3, setsPlayed: 4, totalPointsScored: 88, totalPointsAllowed: 98, kills: 48, errors: 22, ta: 145, hitPct: 0.179, assists: 45, aces: 5, digs: 62, totalBlocks: 8 },
            oppStats: { setsWon: 3, setsLost: 1, setsPlayed: 4, totalPointsScored: 98, totalPointsAllowed: 88, kills: 55, errors: 18, ta: 140, hitPct: 0.264, assists: 52, aces: 7, digs: 66, totalBlocks: 10 },
          },
        ],
        players: [
          { id: 'u-oh', name: 'Lauren Medeck', jersey: '4', position: 'OH', sp: 98, mp: 27, kills: 350, errors: 120, ta: 980, assists: 25, aces: 22, digs: 280, bs: 8, ba: 42, totalBlocks: 29, points: 401 },
          { id: 'u-s', name: 'Avery Van Hook', jersey: '1', position: 'S', sp: 98, mp: 27, kills: 45, errors: 15, ta: 130, assists: 980, aces: 30, digs: 240, bs: 2, ba: 38, totalBlocks: 21, points: 96 },
        ],
        nextGame: {
          game: { id: 'rival-sdsu', date: null, location: 'home', venue: 'Sanford Coyote Sports Center', mode: 'rival_benchmark', modeLabel: 'RIVAL REMATCH BENCHMARK' },
          opponent: {
            id: 'sdsu',
            name: 'South Dakota State Jackrabbits',
            shortName: 'South Dakota State',
            abbreviation: 'SDSU',
            conference: 'Summit League',
            record: { wins: 17, losses: 10, conferenceWins: 11, conferenceLosses: 5, streak: 'W3' },
            teamStats: { setsWon: 60, setsLost: 42, setsPlayed: 102, kills: 1350, errors: 490, ta: 3580, hitPct: 0.24, killsPerSet: 13.24, acesPerSet: 1.55, blocksPerSet: 2.35, digsPerSet: 16.1 },
            oppAllowedStats: { hitPct: 0.192 },
            players: [
              { id: 'o-oh', name: 'Sylvie Zgonc', jersey: '7', position: 'OH', sp: 102, kills: 420, errors: 140, ta: 1120, hitPct: 0.25, aces: 35, digs: 310, bs: 6, ba: 44, totalBlocks: 28, points: 483 },
              { id: 'o-s', name: 'Rylee Martin', jersey: '14', position: 'S', sp: 102, kills: 30, errors: 10, ta: 95, assists: 940, aces: 24, digs: 210, totalBlocks: 18, points: 72 },
              { id: 'o-mb', name: 'Madison Burr', jersey: '12', position: 'MB', sp: 100, kills: 210, errors: 55, ta: 480, hitPct: 0.323, bs: 18, ba: 96, totalBlocks: 66, points: 280 },
            ],
          },
          headToHead: [],
        },
      },
    },
  };

  const wvbAnalysis = analyzeSport('wvb', wvbDataset);
  const wvbMatchup = analyzeNextGameMatchup('wvb', wvbDataset, wvbAnalysis);
  assertNoBadNumbers(wvbMatchup, 'synthetic-wvb-matchup');
  assert.equal(wvbMatchup.mode, 'rival_benchmark');
  assert.equal(wvbMatchup.taleOfTheTape.length, 7);
  assert.ok(wvbMatchup.projection.projectedUsdScore <= 3 && wvbMatchup.projection.projectedOppScore <= 3);
  assert.ok(wvbMatchup.projection.projectedUsdScore === 3 || wvbMatchup.projection.projectedOppScore === 3);
  assert.equal(wvbMatchup.headToHead.totalMeetings, 1);
  assert.ok(wvbMatchup.keyBattles.length >= 2);
});

test('analyzePlayerProfile resolves players by ID or object, computes splits, form trend, gameLogs, and bestGame', () => {
  const mbbDataset = {
    defaultSeason: '2026-27',
    seasons: {
      '2026-27': {
        games: [
          { id: 'g1', date: '2026-11-05', opponent: { name: 'Team A', abbreviation: 'TA' }, location: 'home', completed: true, result: 'W', usdScore: 80, oppScore: 70 },
          { id: 'g2', date: '2026-11-10', opponent: { name: 'Team B', abbreviation: 'TB' }, location: 'away', completed: true, result: 'L', usdScore: 68, oppScore: 74 },
          { id: 'g3', date: '2026-11-15', opponent: { name: 'Team C', abbreviation: 'TC' }, location: 'home', completed: true, result: 'W', usdScore: 85, oppScore: 72 },
          { id: 'g4', date: '2026-11-20', opponent: { name: 'Team D', abbreviation: 'TD' }, location: 'away', completed: true, result: 'W', usdScore: 79, oppScore: 71 },
          { id: 'g5', date: '2026-11-25', opponent: { name: 'Team E', abbreviation: 'TE' }, location: 'home', completed: true, result: 'W', usdScore: 88, oppScore: 75 },
        ],
        players: [
          {
            id: 'p-star',
            name: 'Isaac Bruns',
            jersey: '23',
            position: 'G',
            year: 'Jr.',
            height: '6-5',
            hometown: 'North Sioux City, S.D.',
            headshot: 'https://example.com/bruns.jpg',
            gp: 5,
            gs: 5,
            min: 165,
            pts: 92,
            fgm: 32,
            fga: 66,
            fg3m: 10,
            fg3a: 25,
            ftm: 18,
            fta: 22,
            orb: 5,
            drb: 20,
            reb: 25,
            ast: 15,
            stl: 7,
            blk: 2,
            tov: 8,
            pf: 10,
            gameLogs: [
              { gameId: 'g1', date: '2026-11-05', opponent: 'Team A', starter: true, min: 30, pts: 12, fgm: 4, fga: 12, fg3m: 1, fg3a: 5, ftm: 3, fta: 4, orb: 1, drb: 3, reb: 4, ast: 2, stl: 1, blk: 0, tov: 2, pf: 2 },
              { gameId: 'g2', date: '2026-11-10', opponent: 'Team B', starter: true, min: 32, pts: 11, fgm: 4, fga: 13, fg3m: 1, fg3a: 5, ftm: 2, fta: 3, orb: 1, drb: 3, reb: 4, ast: 2, stl: 1, blk: 0, tov: 2, pf: 3 },
              { gameId: 'g3', date: '2026-11-15', opponent: 'Team C', starter: true, min: 34, pts: 20, fgm: 7, fga: 13, fg3m: 2, fg3a: 5, ftm: 4, fta: 5, orb: 1, drb: 5, reb: 6, ast: 3, stl: 2, blk: 1, tov: 1, pf: 2 },
              { gameId: 'g4', date: '2026-11-20', opponent: 'Team D', starter: true, min: 35, pts: 23, fgm: 8, fga: 14, fg3m: 3, fg3a: 5, ftm: 4, fta: 4, orb: 1, drb: 4, reb: 5, ast: 4, stl: 2, blk: 0, tov: 2, pf: 1 },
              { gameId: 'g5', date: '2026-11-25', opponent: 'Team E', starter: true, min: 34, pts: 26, fgm: 9, fga: 14, fg3m: 3, fg3a: 5, ftm: 5, fta: 6, orb: 1, drb: 5, reb: 6, ast: 4, stl: 1, blk: 1, tov: 1, pf: 2 },
            ],
          },
        ],
      },
    },
  };

  const mbbAnalysis = analyzeSport('mbb', mbbDataset);
  const byId = analyzePlayerProfile('mbb', 'p-star', mbbDataset, mbbAnalysis);
  const byObj = analyzePlayerProfile('mbb', mbbAnalysis.players[0], mbbDataset, mbbAnalysis);

  assertNoBadNumbers(byId, 'mbb-profile-byId');
  assert.equal(byId.found, true);
  assert.equal(byObj.found, true);
  assert.equal(byId.bio.headshot, 'https://example.com/bruns.jpg');
  assert.equal(byObj.bio.headshot, 'https://example.com/bruns.jpg');
  assert.equal(byId.bio.hometown, 'North Sioux City, S.D.');
  assert.equal(byId.headlineMetrics.length, 6);
  assert.equal(byId.formTrend, 'rising');
  assert.equal(byId.gameLogs.length, 5);
  assert.equal(byId.impactSeries.length, 5);
  assert.equal(byId.bestGame.gameId, 'g5');
  assert.equal(byId.splits.home.games, 3);
  assert.equal(byId.splits.away.games, 2);
  assert.equal(byId.splits.wins.games, 4);
  assert.equal(byId.splits.losses.games, 1);
  assert.ok(byId.scoutingNotes.length >= 2);

  // Unknown player returns clean not-found envelope
  const missing = analyzePlayerProfile('mbb', 'does-not-exist', mbbDataset, mbbAnalysis);
  assert.equal(missing.found, false);
  assertNoBadNumbers(missing, 'mbb-profile-missing');
});

test('next-game passer yards render as a labeled primaryStatValue and passing.long is populated', () => {
  const filePath = path.join(DATA_DIR, 'football.json');
  const dataset = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const nextPlayers =
    dataset.seasons?.[dataset.defaultSeason]?.nextGame?.opponent?.players ||
    dataset.nextGame?.opponent?.players ||
    [];
  const passers = nextPlayers
    .filter((p) => Number(p?.passing?.yards) > 0 && Number(p?.passing?.att) >= 25)
    .sort((a, b) => Number(b.passing.yards) - Number(a.passing.yards));
  assert.ok(passers.length > 0, 'next opponent roster should include a quarterback with pass yards');
  const qb = passers[0];
  assert.ok((qb.passing?.long ?? 0) > 0, `${qb.name} passing.long should be populated, got ${qb.passing?.long}`);

  const cadenHits = [];
  const scan = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) {
      obj.forEach(scan);
      return;
    }
    if (typeof obj.name === 'string' && /caden\s+anderson/i.test(obj.name)) cadenHits.push(obj.name);
    Object.values(obj).forEach(scan);
  };
  scan(dataset);
  assert.equal(cadenHits.length, 0, `unexpected Caden Anderson records: ${cadenHits.join(', ')}`);

  const analysis = analyzeSport('football', dataset);
  const matchup = analyzeNextGameMatchup('football', dataset, analysis);
  assert.equal(matchup.available, true);
  const watch = matchup.opponentPlayersToWatch.find((p) => p.name === qb.name);
  assert.ok(watch, `Players to Watch should include ${qb.name}`);
  assert.equal(watch.primaryStatLabel, 'Pass Yards');
  const labeledYards = `${Number(qb.passing.yards).toLocaleString('en-US')} pass yds`;
  assert.equal(watch.primaryStatValue, labeledYards);
  assert.ok(!/^\d+$/.test(watch.primaryStatValue), 'primaryStatValue must not be a bare integer');

  for (const p of matchup.opponentPlayersToWatch) {
    assert.equal(typeof p.primaryStatValue, 'string');
    assert.ok(p.primaryStatValue.length > 0);
    assert.ok(
      /[a-z%]/.test(p.primaryStatValue),
      `${p.name} primaryStatValue should include a unit/label, got "${p.primaryStatValue}"`
    );
  }
});

test('analyzeNextGameMatchup and analyzePlayerProfile validate cleanly against all 4 real public/data/*.json files', () => {
  const sports = ['football', 'mbb', 'wbb', 'wvb'];
  for (const sport of sports) {
    const filePath = path.join(DATA_DIR, `${sport}.json`);
    assert.ok(fs.existsSync(filePath), `Missing ${filePath}`);
    const dataset = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const analysis = analyzeSport(sport, dataset);
    const matchup = analyzeNextGameMatchup(sport, dataset, analysis);
    assertNoBadNumbers(matchup, `real-matchup-${sport}`);

    // If dataset has enriched nextGame OR upcomingGames, verify full matchup contract
    const hasNext = Boolean(dataset.nextGame || dataset.seasons?.[dataset.defaultSeason]?.nextGame || analysis.upcomingGames.length > 0);
    if (hasNext) {
      assert.equal(matchup.available, true, `${sport} matchup should be available`);
      assert.ok(matchup.taleOfTheTape.length >= 6, `${sport} taleOfTheTape should have >=6 rows`);
      assert.ok(matchup.projection.usdWinProb >= 0 && matchup.projection.usdWinProb <= 100);
      assert.equal(Math.round(matchup.projection.usdWinProb + matchup.projection.oppWinProb), 100);
      assert.ok(matchup.whatToExpect.length >= 4, `${sport} whatToExpect should have >=4 cards`);
      if (dataset.nextGame?.opponent?.players?.length > 0) {
        assert.ok(matchup.opponentPlayersToWatch.length >= 4, `${sport} should rank >=4 opponent players to watch`);
        assert.ok(matchup.keyBattles.length >= 2, `${sport} should generate >=2 head-to-head key battles`);
      }
      if (sport === 'wvb' && matchup.headToHead.totalMeetings > 0) {
        assert.equal(matchup.headToHead.totalMeetings, 5, 'WVB H2H vs SDSU should deduplicate cleanly to 5 meetings');
        assert.ok(matchup.headToHead.meetings.every((m) => Boolean(m.gameId)), 'All WVB H2H meetings should resolve gameId');
      }
    }

    // Validate player profiles for top 5 players in each sport (testing both ID and analytics player object)
    const roster = sport === 'football' ? analysis.players.all : analysis.players;
    assert.ok(roster.length > 0, `${sport} roster must be non-empty`);
    let headshotsFound = 0;
    for (const p of roster.slice(0, 5)) {
      const profByObj = analyzePlayerProfile(sport, p, dataset, analysis);
      const profById = analyzePlayerProfile(sport, p.id, dataset, analysis);
      assertNoBadNumbers(profByObj, `real-profile-${sport}-${p.id}`);
      assertNoBadNumbers(profById, `real-profile-id-${sport}-${p.id}`);
      assert.equal(profByObj.found, true);
      assert.equal(profById.found, true);
      assert.ok(profByObj.headlineMetrics.length >= 4);
      assert.ok(['rising', 'steady', 'cooling'].includes(profByObj.formTrend));
      assert.equal(profByObj.impactSeries.length, profByObj.gameLogs.length);
      if (profByObj.bio.headshot) headshotsFound++;
    }
    assert.ok(headshotsFound >= 3, `${sport} top 5 players should resolve real headshots`);
  }
});
