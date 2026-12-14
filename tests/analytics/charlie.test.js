import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatCentralDate, formatCentralTime, centralDateKey } from '../../src/analytics/centralTime.js';
import { contestTag, conferenceStandingText, leagueOpenerText } from '../../src/analytics/contestLabel.js';
import { buildRisers } from '../../src/analytics/charlieTrends.js';
import { deriveSeasonDesk } from '../../src/analytics/charlieBasketball.js';

const root = new URL('../../', import.meta.url);

test('evening UTC instants display as the Central calendar date', () => {
  assert.equal(centralDateKey('2026-12-13T00:45Z'), '2026-12-12');
  assert.equal(formatCentralDate('2026-12-13T00:45Z'), 'Dec 12');
  assert.equal(formatCentralTime('2026-12-13T00:45Z'), '6:45 PM CT');
  assert.equal(centralDateKey('2026-12-09T02:00Z'), '2026-12-08');
  assert.equal(formatCentralDate('2026-12-16T01:00Z'), 'Dec 15');
  assert.equal(formatCentralTime('2026-12-16T01:00Z'), '7:00 PM CT');
  assert.equal(formatCentralDate('2026-12-19T21:00Z'), 'Dec 19');
  assert.equal(formatCentralTime('2026-12-19T21:00Z'), '3:00 PM CT');
  assert.equal(centralDateKey('2026-12-12'), '2026-12-12');
});

test('conference rank is hidden until league games exist', () => {
  const record = { conferenceWins: 0, conferenceLosses: 0, conferenceTies: 0, standing: '1st in Summit' };
  assert.equal(conferenceStandingText(record, 'Summit play opens Jan 7'), 'Summit play opens Jan 7');
  assert.equal(
    conferenceStandingText({ ...record, conferenceWins: 1, standing: '3rd in Summit' }, 'Summit play opens Jan 7'),
    '3rd in Summit'
  );
  const games = [{ date: '2027-01-08T01:00Z', dateDisplay: '2027-01-08', isConference: true }];
  assert.equal(leagueOpenerText(games, null, 'Summit'), 'Summit play opens Jan 7');
});

test('FCS semifinal is not labeled non-conference', () => {
  const football = JSON.parse(readFileSync(new URL('public/data/charlie/football-2026.json', root), 'utf8'));
  const semifinal = {
    date: '2026-12-19T21:00Z',
    dateDisplay: '2026-12-19',
    isConference: false,
    isPostseason: true,
    opponent: { name: 'South Dakota State Jackrabbits' },
  };
  assert.equal(contestTag(semifinal, 'football', football), 'FCS Playoffs: Semifinal');
  const regular = {
    date: '2026-10-31T20:00Z',
    isConference: true,
    isPostseason: false,
    opponent: { name: 'South Dakota State Jackrabbits' },
  };
  assert.equal(contestTag(regular, 'football', football), 'CONF');
  const quarter = {
    date: '2026-12-13T00:45Z',
    isConference: false,
    isPostseason: true,
    opponent: { name: 'Tarleton State Texans' },
  };
  assert.equal(contestTag(quarter, 'football', football), 'FCS Playoffs: Quarterfinal');
});

test('risers match the trends.py rule on the committed game logs', () => {
  const logs = JSON.parse(readFileSync(new URL('public/data/charlie/mbb-2026-27-gamelogs.json', root), 'utf8'));
  const board = buildRisers(logs);
  const byName = Object.fromEntries(board.players.map((row) => [row.name, row]));
  assert.equal(byName['Jahni Summers'].status, 'Rising');
  assert.equal(byName['Jahni Summers'].net, 4);
  assert.equal(byName['Josiah Dotzler'].status, 'Cooling');
  assert.equal(byName['Vince Buzelis'].status, 'Cooling');
  assert.equal(byName['Cade Kelderman'].status, 'Steady');
  assert.equal(byName['Brandon Domsch'].eligible, false);
  assert.equal(board.checkOk, true);
  assert.match(board.sampleCaveat, /small/i);
});

test('men rebound split and women under-60 split come from box scores', () => {
  const men = JSON.parse(readFileSync(new URL('public/data/charlie/mbb-2026-27.json', root), 'utf8'));
  const women = JSON.parse(readFileSync(new URL('public/data/charlie/wbb-2026-27.json', root), 'utf8'));
  const mbb = deriveSeasonDesk(men, { side: 'men' });
  const wbb = deriveSeasonDesk(women, { side: 'women' });
  assert.equal(mbb.boards.won.label, '7-3');
  assert.equal(mbb.boards.lost.label, '0-5');
  assert.equal(mbb.confStarted, false);
  assert.equal(mbb.splits.summit, null);
  assert.ok(mbb.splits.home);
  assert.equal(wbb.under60.held.label, '8-0');
  assert.equal(wbb.under60.reached.label, '0-4');
  assert.equal(wbb.confOpener.date, '2027-01-07');
});
