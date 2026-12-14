#!/usr/bin/env node
/**
 * Check the files a nightly Charlie job must commit before pushing.
 * Usage: npm run validate:charlie
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];

function fail(message) {
  errors.push(message);
}

function readJson(rel) {
  const full = path.join(root, rel);
  if (!existsSync(full)) {
    fail(`missing ${rel}`);
    return null;
  }
  try {
    return JSON.parse(readFileSync(full, 'utf8'));
  } catch (err) {
    fail(`${rel} is not valid JSON (${err.message})`);
    return null;
  }
}

function isCalendarDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

const LOG_FIELDS = ['min', 'pts', 'fgm', 'fga', 'ftm', 'fta', 'reb', 'ast'];

function checkSeason(rel) {
  const data = readJson(rel);
  if (!data) return;
  if (!data.meta?.sources?.schedule) fail(`${rel} meta.sources.schedule is required`);
  if (!data.record?.overall) fail(`${rel} record.overall is required`);
  if (!Array.isArray(data.games) || data.games.length === 0) fail(`${rel} games must be a non-empty array`);
  for (const game of data.games || []) {
    if (!isCalendarDate(game.date)) fail(`${rel} game date must be YYYY-MM-DD, got ${game.date}`);
    if (!game.opponent) fail(`${rel} game is missing opponent`);
    if (!['final', 'upcoming'].includes(game.status)) fail(`${rel} bad status ${game.status} for ${game.opponent}`);
    if (game.status === 'final') {
      if (typeof game.usd !== 'number' || typeof game.opp !== 'number') {
        fail(`${rel} final ${game.opponent} is missing usd/opp scores`);
      }
    }
  }
  if (!Array.isArray(data.standings)) fail(`${rel} standings must be an array`);
}

function checkLogs(rel) {
  const data = readJson(rel);
  if (!data) return;
  if (!data.source) fail(`${rel} source is required`);
  if (data.crosscheck_vs_cumulative == null) fail(`${rel} crosscheck_vs_cumulative is required`);
  const players = data.players;
  if (!players || typeof players !== 'object' || Array.isArray(players)) {
    fail(`${rel} players must be an object keyed by name`);
    return;
  }
  const names = Object.keys(players);
  if (!names.length) fail(`${rel} has no players`);
  for (const name of names) {
    const games = players[name]?.games;
    if (!Array.isArray(games)) {
      fail(`${rel} ${name} is missing games`);
      continue;
    }
    for (const line of games) {
      if (!isCalendarDate(line.date)) fail(`${rel} ${name} line date must be YYYY-MM-DD`);
      for (const field of LOG_FIELDS) {
        if (line[field] == null || Number.isNaN(Number(line[field]))) {
          fail(`${rel} ${name} ${line.date} missing ${field}`);
        }
      }
    }
  }
}

function checkFootball(rel) {
  const data = readJson(rel);
  if (!data) return;
  if (!Array.isArray(data.meta?.sources) || data.meta.sources.length === 0) {
    fail(`${rel} meta.sources must list source URLs`);
  }
  const pathNodes = data.playoff?.path;
  if (!Array.isArray(pathNodes) || pathNodes.length < 4) fail(`${rel} playoff.path is required`);
  const rounds = new Set((pathNodes || []).map((node) => node.round));
  for (const round of ['Quarterfinal', 'Semifinal']) {
    if (!rounds.has(round)) fail(`${rel} playoff path is missing ${round}`);
  }
  for (const node of pathNodes || []) {
    if (node.date != null && !isCalendarDate(node.date)) fail(`${rel} path date must be YYYY-MM-DD`);
    if (node.status === 'final' && (typeof node.usd !== 'number' || typeof node.opp !== 'number')) {
      fail(`${rel} final path node ${node.round} needs usd and opp scores`);
    }
  }
  const next = data.playoff?.next;
  if (!next?.round || !next?.date || !next?.time_ct || !next?.opponent) {
    fail(`${rel} playoff.next needs round, date, time_ct, and opponent`);
  }
  if (!Array.isArray(data.storylines) || data.storylines.length === 0) fail(`${rel} storylines are required`);
  for (const story of data.storylines || []) {
    if (!story.title || !story.source || !story.asOf) fail(`${rel} each storyline needs title, asOf, and source`);
  }
}

function checkCards(rel) {
  const data = readJson(rel);
  if (!data) return;
  for (const sport of ['football', 'mbb', 'wbb']) {
    const cards = data[sport];
    if (!Array.isArray(cards) || cards.length === 0) {
      fail(`${rel} ${sport} needs at least one card`);
      continue;
    }
    for (const card of cards) {
      if (!card.file || !card.title || !card.width || !card.height) {
        fail(`${rel} card is missing file, title, width, or height`);
        continue;
      }
      const full = path.join(root, 'public', card.file.replace(/^\//, ''));
      if (!existsSync(full)) fail(`missing card file ${card.file}`);
      else if (statSync(full).size < 1000) fail(`${card.file} looks empty`);
    }
  }
}

checkSeason('public/data/charlie/mbb-2026-27.json');
checkSeason('public/data/charlie/wbb-2026-27.json');
checkLogs('public/data/charlie/mbb-2026-27-gamelogs.json');
checkLogs('public/data/charlie/wbb-2026-27-gamelogs.json');
checkFootball('public/data/charlie/football-2026.json');
checkCards('public/data/charlie/cards.json');

if (errors.length) {
  console.error(`validate:charlie failed with ${errors.length} problem(s):`);
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log('validate:charlie ok');
console.log('public/data/charlie/mbb-2026-27.json');
console.log('public/data/charlie/wbb-2026-27.json');
console.log('public/data/charlie/mbb-2026-27-gamelogs.json');
console.log('public/data/charlie/wbb-2026-27-gamelogs.json');
console.log('public/data/charlie/football-2026.json');
console.log('public/data/charlie/cards.json');
console.log('public/cards/{football,mbb,wbb}/*.png');
