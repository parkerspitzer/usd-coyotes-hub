import React, { useMemo, useState } from 'react';
import { Calendar, ChevronRight, MapPin } from 'lucide-react';
import { analyzeWomensSoccer } from '../analytics/index.js';
import BrandMark from '../components/BrandMark.jsx';
import {
  ScatterPlot,
  TrendLineChart,
  resultPolarityColor,
  CHART_POSITIVE,
  CHART_NEGATIVE,
  CHART_NEUTRAL,
} from '../components/charts/index.js';
import InsightCard from '../components/InsightCard.jsx';
import NextGameScout from '../components/NextGameScout.jsx';
import PlayerAvatar from '../components/PlayerAvatar.jsx';
import SportSubNav from '../components/SportSubNav.jsx';
import StatTable from '../components/StatTable.jsx';
import StatTerm from '../components/StatTerm.jsx';
import './WomensSoccerView.css';

function formatNextGameBadge(matchup) {
  if (!matchup?.available) return undefined;
  const opp = matchup.opponent || {};
  const raw = String(opp.shortName || opp.abbr || opp.abbreviation || opp.name || '').trim();
  if (!raw) return matchup.mode === 'rival_benchmark' ? 'Rival' : 'Upcoming';
  const shortName = raw.length > 16 ? `${raw.slice(0, 15)}…` : raw;
  const loc = matchup.game?.location;
  return loc === 'away' ? `@ ${shortName}` : `vs ${shortName}`;
}

const SPLIT_OPTIONS = [
  { value: 'all', label: 'All Matches' },
  { value: 'conference', label: 'Summit League' },
  { value: 'home', label: 'Home' },
  { value: 'away', label: 'Away' },
];

const PLAYER_LENSES = [
  { key: 'allAround', label: 'All-Around' },
  { key: 'finishing', label: 'Attack & Finishing' },
  { key: 'creation', label: 'Playmaking' },
  { key: 'goalkeepers', label: 'Goalkeepers' },
  { key: 'workload', label: 'Workload & Discipline' },
];

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function fmtNum(v, decimals = 1) {
  return isFiniteNum(v) ? v.toFixed(decimals) : '—';
}

function fmtSigned(v, decimals = 2) {
  if (!isFiniteNum(v)) return '—';
  const sign = v > 0 ? '+' : '';
  return `${sign}${v.toFixed(decimals)}`;
}

function fmtSignedInt(v) {
  if (!isFiniteNum(v)) return '—';
  const rounded = Math.round(v);
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

function fmtPct(v, decimals = 1) {
  return isFiniteNum(v) ? `${v.toFixed(decimals)}%` : '—';
}

function fmtInt(v) {
  return isFiniteNum(v) ? Math.round(v).toLocaleString('en-US') : '—';
}

function clamp(v, min, max) {
  if (!isFiniteNum(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function normalizeResultCode(res) {
  const c = String(res || '').trim().toUpperCase().slice(0, 1);
  if (c === 'W') return 'W';
  if (c === 'L') return 'L';
  if (c === 'T' || c === 'D') return 'D';
  return 'U';
}

function formatShortDate(dateDisplay, isoDate) {
  const raw = dateDisplay || (isoDate ? String(isoDate).slice(0, 10) : null);
  if (!raw) return 'TBD';
  const parts = String(raw).split('-');
  if (parts.length !== 3) return raw;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  if (m >= 0 && m < 12 && Number.isFinite(d)) {
    return `${months[m]} ${d}`;
  }
  return raw;
}

function compactOpponentTag(game) {
  const raw = game.opponentAbbr || game.opponentShort || game.opponent || '';
  const trimmed = String(raw).trim();
  const shortCode = trimmed.length > 9 ? `${trimmed.slice(0, 8)}…` : trimmed;
  if (!shortCode) return '';
  return game.location === 'away' ? `@${shortCode}` : shortCode;
}

function tierTagClass(tier) {
  if (tier === 'Elite') return 'tag--brand';
  if (tier === 'High Impact') return 'tag--obsidian';
  if (tier === 'Solid Contributor') return 'tag--steel';
  return '';
}

function deltaToneClass(val, inverse = false) {
  if (!isFiniteNum(val) || Math.abs(val) < 0.005) return 'text-muted';
  const good = inverse ? val < 0 : val > 0;
  return good ? 'text-positive' : 'text-negative';
}

/**
 * Deduplicate roster rows that share the same normalized name + jersey
 * (for example, an alternate spelling entry with missing GK game logs).
 * Prefers entries with richer raw gameLogs / GK telemetry / minutes.
 */
function deduplicatePlayers(players = [], rawPlayers = []) {
  if (!Array.isArray(players) || players.length === 0) return [];
  const rawById = new Map((rawPlayers || []).map((rp) => [String(rp.id || rp.name), rp]));
  const map = new Map();

  for (const p of players) {
    const key = `${String(p.name || '').trim().toLowerCase()}|${String(p.jersey ?? '').trim()}`;
    const rawRec = rawById.get(String(p.id || p.name));
    const richness =
      (Array.isArray(rawRec?.gameLogs) ? rawRec.gameLogs.length * 100 : 0) +
      (rawRec?.gk ? 500 : 0) +
      (isFiniteNum(p.minutes) ? p.minutes : 0) +
      (isFiniteNum(p.evaluation?.overallIndex) ? p.evaluation.overallIndex : 0);

    const existing = map.get(key);
    if (!existing || richness > existing.richness) {
      map.set(key, { player: p, richness });
    }
  }

  return Array.from(map.values()).map((entry) => entry.player);
}

/**
 * Full-Pitch Field Control, Shooting & Goalkeeping SVG Diagram.
 * Obsidian #111317 soccer pitch displaying:
 * - Field Tilt (Coyote Red #AD0000 vs Pewter #4B5563)
 * - Attacking Funnel (Shots/M -> SOG/M -> xG/M & Goals/M)
 * - Corner Kick Edge
 * - USD Goalkeeping (Save%, Clean Sheets, Goals Prevented xGA - GA)
 */
function FullPitchTacticalDiagram({ summary, attackAndControl, goalkeeping }) {
  const fieldTilt = isFiniteNum(attackAndControl?.fieldTiltIndex)
    ? clamp(attackAndControl.fieldTiltIndex, 10, 90)
    : 50;
  const oppTilt = Number((100 - fieldTilt).toFixed(1));
  const tiltBarX = 244;
  const tiltBarW = 552;
  const usdTiltW = (fieldTilt / 100) * tiltBarW;
  const dividerX = tiltBarX + usdTiltW;

  const usdCk = attackAndControl?.cornersPerMatch;
  const oppCk = attackAndControl?.oppCornersPerMatch;
  const ckDiff = isFiniteNum(usdCk) && isFiniteNum(oppCk) ? usdCk - oppCk : null;

  const shotsDiff =
    isFiniteNum(attackAndControl?.shotsPerMatch) && isFiniteNum(attackAndControl?.oppShotsPerMatch)
      ? attackAndControl.shotsPerMatch - attackAndControl.oppShotsPerMatch
      : null;

  const goalsPrev = goalkeeping?.goalsPrevented;
  const finishingDelta = summary?.finishingDelta;

  return (
    <section className="wsoc-pitch-panel" aria-label="Field Control, Shooting and Goalkeeping Diagram">
      <div className="wsoc-pitch-panel__head">
        <div>
          <span className="kicker kicker--accent">First Bank &amp; Trust Soccer Complex</span>
          <h2 className="panel__title" style={{ marginTop: '2px' }}>
            Field Control, Shooting &amp; Goalkeeping
          </h2>
          <p className="panel__subtitle">
            Shows USD&apos;s share of shots and corners (Field Tilt), shooting accuracy and expected goals, and team goalkeeping performance.
          </p>
        </div>

        <div className="wsoc-pitch-legend" aria-hidden="true">
          <span className="wsoc-pitch-legend__item">
            <span className="wsoc-pitch-legend__swatch" style={{ background: '#AD0000' }} />
            USD Share &amp; Attack
          </span>
          <span className="wsoc-pitch-legend__item">
            <span className="wsoc-pitch-legend__swatch" style={{ background: '#4B5563' }} />
            Opponent Share
          </span>
          <span className="wsoc-pitch-legend__item">
            <span className="wsoc-pitch-legend__swatch" style={{ background: '#FFFFFF', border: '1px solid #CFD4DC' }} />
            Pitch Markings
          </span>
        </div>
      </div>

      <div className="wsoc-pitch-canvas-wrap">
        <svg
          className="wsoc-pitch-svg"
          viewBox="0 0 1040 420"
          role="img"
          aria-label={`Horizontal soccer pitch diagram showing ${fmtPct(attackAndControl?.fieldTiltIndex)} Field Tilt, ${fmtNum(attackAndControl?.shotsPerMatch, 1)} shots per match, ${fmtNum(summary?.xgForPerMatch, 2)} expected goals per match, and ${fmtPct(goalkeeping?.savePct)} goalkeeper save percentage with ${fmtInt(goalkeeping?.cleanSheets)} clean sheets.`}
        >
          <defs>
            <linearGradient id="wsoc-funnel-grad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#AD0000" stopOpacity="0.06" />
              <stop offset="60%" stopColor="#AD0000" stopOpacity="0.20" />
              <stop offset="100%" stopColor="#C8102E" stopOpacity="0.34" />
            </linearGradient>
            <linearGradient id="wsoc-wall-grad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#AD0000" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#14161A" stopOpacity="0.88" />
            </linearGradient>
          </defs>

          {/* Architectural Obsidian Pitch Base & Mowed-Turf Banding */}
          <rect x="0" y="0" width="1040" height="420" rx="6" fill="#111317" />
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((band) => (
            <rect
              key={band}
              x={36 + band * 96.8}
              y="34"
              width="96.8"
              height="352"
              fill={band % 2 === 0 ? '#15181F' : '#111317'}
            />
          ))}

          {/* Crisp White Regulation Pitch Markings */}
          <g fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5">
            {/* Touchlines & Goal Lines */}
            <rect x="36" y="34" width="968" height="352" />
            {/* Halfway Line */}
            <line x1="520" y1="34" x2="520" y2="386" />
            {/* Center Circle & Spot */}
            <circle cx="520" cy="210" r="58" />
            <circle cx="520" cy="210" r="3" fill="rgba(255,255,255,0.45)" stroke="none" />

            {/* Left Defending Penalty Area (18-yard & 6-yard) */}
            <rect x="36" y="104" width="178" height="212" />
            <rect x="36" y="156" width="64" height="108" />
            <path d="M 214 166 A 48 48 0 0 1 214 254" />
            <circle cx="152" cy="210" r="2.5" fill="rgba(255,255,255,0.4)" stroke="none" />
            {/* Left Goal Frame */}
            <rect x="22" y="176" width="14" height="68" stroke="rgba(255,255,255,0.42)" />

            {/* Right Attacking Penalty Area (18-yard & 6-yard) */}
            <rect x="826" y="104" width="178" height="212" />
            <rect x="940" y="156" width="64" height="108" />
            <path d="M 826 166 A 48 48 0 0 0 826 254" />
            <circle cx="888" cy="210" r="2.5" fill="rgba(255,255,255,0.4)" stroke="none" />
            {/* Right Goal Frame */}
            <rect x="1004" y="176" width="14" height="68" stroke="rgba(255,255,255,0.42)" />

            {/* Corner Arcs */}
            <path d="M 36 46 A 12 12 0 0 0 48 34" />
            <path d="M 36 374 A 12 12 0 0 1 48 386" />
            <path d="M 992 34 A 12 12 0 0 0 1004 46" />
            <path d="M 992 386 A 12 12 0 0 1 1004 374" />
          </g>

          {/* Pitch Direction Labels along outer margin */}
          <text
            x="40"
            y="22"
            fill="rgba(255,255,255,0.52)"
            fontFamily="var(--font-mono)"
            fontSize="10"
            fontWeight="600"
            letterSpacing="1.2"
          >
            DEFENDING BOX · USD GOAL
          </text>
          <text
            x="520"
            y="22"
            textAnchor="middle"
            fill="rgba(255,255,255,0.45)"
            fontFamily="var(--font-mono)"
            fontSize="10"
            fontWeight="600"
            letterSpacing="1.4"
          >
            TERRITORIAL MIDFIELD · ATTACKING DIRECTION →
          </text>
          <text
            x="1000"
            y="22"
            textAnchor="end"
            fill="rgba(255,255,255,0.52)"
            fontFamily="var(--font-mono)"
            fontSize="10"
            fontWeight="600"
            letterSpacing="1.2"
          >
            ATTACKING 18 · OPPONENT GOAL
          </text>

          {/* 1. TOP FIELD TILT BAR (x: 244..796, y: 46..114) */}
          <g>
            <rect
              x="232"
              y="44"
              width="576"
              height="70"
              rx="4"
              fill="rgba(11, 11, 13, 0.88)"
              stroke="rgba(255, 255, 255, 0.14)"
              strokeWidth="1"
            />
            <text
              x="244"
              y="62"
              fill="#FFFFFF"
              fontFamily="var(--font-mono)"
              fontSize="10.5"
              fontWeight="700"
              letterSpacing="0.9"
            >
              USD FIELD TILT · {fmtPct(attackAndControl?.fieldTiltIndex)}
            </text>
            <text
              x="796"
              y="62"
              textAnchor="end"
              fill="rgba(255,255,255,0.62)"
              fontFamily="var(--font-mono)"
              fontSize="10.5"
              fontWeight="600"
              letterSpacing="0.8"
            >
              OPPONENT · {isFiniteNum(attackAndControl?.fieldTiltIndex) ? `${oppTilt.toFixed(1)}%` : '—'}
            </text>

            {/* Split Bar */}
            <rect x={tiltBarX} y="70" width={tiltBarW} height="18" rx="2" fill="#4B5563" />
            <rect x={tiltBarX} y="70" width={usdTiltW} height="18" rx="2" fill="#AD0000" />
            {/* 50% Midline Benchmark */}
            <line
              x1="520"
              y1="67"
              x2="520"
              y2="91"
              stroke="rgba(255,255,255,0.72)"
              strokeWidth="1.2"
              strokeDasharray="2 2"
            />
            {/* Dynamic Territory Marker */}
            <line
              x1={dividerX}
              y1="68"
              x2={dividerX}
              y2="90"
              stroke="#FFFFFF"
              strokeWidth="2"
            />

            <text
              x="244"
              y="104"
              fill="rgba(255,255,255,0.68)"
              fontFamily="var(--font-mono)"
              fontSize="9.8"
            >
              SHOT SHARE {fmtPct(attackAndControl?.shotSharePct)} · CORNER SHARE {fmtPct(attackAndControl?.cornerSharePct)}
            </text>
            <text
              x="796"
              y="104"
              textAnchor="end"
              fill="rgba(255,255,255,0.52)"
              fontFamily="var(--font-mono)"
              fontSize="9.8"
            >
              50% EVEN TERRITORY LINE
            </text>
          </g>

          {/* 2. LEFT DEFENDING BOX — USD GOALKEEPING (x: 44..208, y: 112..308) */}
          <g>
            {/* Goal-Line Coyote Red Defensive Accent Bar */}
            <rect x="36" y="162" width="5" height="96" fill="#AD0000" />

            <rect
              x="46"
              y="114"
              width="162"
              height="192"
              rx="4"
              fill="url(#wsoc-wall-grad)"
              stroke="rgba(255,255,255,0.20)"
              strokeWidth="1"
            />
            <rect x="46" y="114" width="162" height="3" rx="1" fill="#AD0000" />

            <text
              x="127"
              y="134"
              textAnchor="middle"
              fill="rgba(255,255,255,0.74)"
              fontFamily="var(--font-mono)"
              fontSize="9.5"
              fontWeight="700"
              letterSpacing="1.1"
            >
              USD GOALKEEPING
            </text>

            <text
              x="127"
              y="182"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="var(--font-monument)"
              fontSize="42"
              letterSpacing="1"
            >
              {fmtPct(goalkeeping?.savePct)}
            </text>
            <text
              x="127"
              y="198"
              textAnchor="middle"
              fill="rgba(255,255,255,0.62)"
              fontFamily="var(--font-mono)"
              fontSize="9.5"
              letterSpacing="0.9"
            >
              TEAM SAVE PCT
            </text>

            <line x1="60" y1="212" x2="194" y2="212" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />

            {/* Clean Sheets & Goals Prevented Split */}
            <text
              x="88"
              y="238"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="var(--font-monument)"
              fontSize="24"
            >
              {fmtInt(goalkeeping?.cleanSheets)} CS
            </text>
            <text
              x="88"
              y="252"
              textAnchor="middle"
              fill="rgba(255,255,255,0.58)"
              fontFamily="var(--font-mono)"
              fontSize="8.8"
            >
              {fmtPct(goalkeeping?.cleanSheetPct, 0)} SHUTOUTS
            </text>

            <line x1="127" y1="220" x2="127" y2="258" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />

            <text
              x="166"
              y="238"
              textAnchor="middle"
              fill={isFiniteNum(goalsPrev) && goalsPrev < 0 ? '#FF8E9E' : '#FFFFFF'}
              fontFamily="var(--font-monument)"
              fontSize="24"
            >
              {fmtSigned(goalsPrev, 1)}
            </text>
            <text
              x="166"
              y="252"
              textAnchor="middle"
              fill="rgba(255,255,255,0.58)"
              fontFamily="var(--font-mono)"
              fontSize="8.8"
            >
              xGA − GA
            </text>

            <rect
              x="58"
              y="268"
              width="138"
              height="26"
              rx="3"
              fill="rgba(11,11,13,0.72)"
              stroke="rgba(255,255,255,0.12)"
            />
            <text
              x="127"
              y="285"
              textAnchor="middle"
              fill="rgba(255,255,255,0.82)"
              fontFamily="var(--font-mono)"
              fontSize="9.5"
              fontWeight="600"
            >
              {fmtNum(goalkeeping?.gaa, 2)} GAA · {fmtNum(goalkeeping?.savesPerMatch, 2)} SV/M
            </text>
          </g>

          {/* 3. ATTACKING FUNNEL ACROSS MIDFIELD INTO OPPONENT 18-YARD BOX (x: 244..994, y: 146..274) */}
          <g>
            {/* Tapered Coyote Red Attacking Channel */}
            <polygon
              points="250,142 630,152 996,174 996,246 630,268 250,278"
              fill="url(#wsoc-funnel-grad)"
              stroke="rgba(173,0,0,0.45)"
              strokeWidth="1"
            />

            {/* Stage 1: Shot Generation */}
            <rect
              x="256"
              y="152"
              width="176"
              height="116"
              rx="4"
              fill="rgba(11,11,13,0.9)"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="1"
            />
            <text
              x="270"
              y="172"
              fill="rgba(255,255,255,0.58)"
              fontFamily="var(--font-mono)"
              fontSize="9.5"
              fontWeight="700"
              letterSpacing="1"
            >
              01 · SHOT VOLUME
            </text>
            <text
              x="270"
              y="218"
              fill="#FFFFFF"
              fontFamily="var(--font-monument)"
              fontSize="38"
            >
              {fmtNum(attackAndControl?.shotsPerMatch, 1)}
            </text>
            <text
              x="344"
              y="214"
              fill="rgba(255,255,255,0.62)"
              fontFamily="var(--font-mono)"
              fontSize="10"
            >
              SH / MATCH
            </text>
            <text
              x="270"
              y="240"
              fill="rgba(255,255,255,0.78)"
              fontFamily="var(--font-mono)"
              fontSize="10"
            >
              {fmtInt(attackAndControl?.shots)} USD vs {fmtInt(attackAndControl?.oppShots)} Opp
            </text>
            <text
              x="270"
              y="256"
              fill={isFiniteNum(shotsDiff) && shotsDiff >= 0 ? '#FFFFFF' : '#FF8E9E'}
              fontFamily="var(--font-mono)"
              fontSize="9.5"
              fontWeight="600"
            >
              {fmtSigned(shotsDiff, 1)} SH/M Margin
            </text>

            {/* Funnel Connector Arrow 1 -> 2 */}
            <path d="M 438 210 L 456 210 M 451 204 L 457 210 L 451 216" stroke="#C8102E" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />

            {/* Stage 2: On-Target Accuracy */}
            <rect
              x="464"
              y="152"
              width="176"
              height="116"
              rx="4"
              fill="rgba(11,11,13,0.9)"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="1"
            />
            <text
              x="478"
              y="172"
              fill="rgba(255,255,255,0.58)"
              fontFamily="var(--font-mono)"
              fontSize="9.5"
              fontWeight="700"
              letterSpacing="1"
            >
              02 · ON TARGET
            </text>
            <text
              x="478"
              y="218"
              fill="#FFFFFF"
              fontFamily="var(--font-monument)"
              fontSize="38"
            >
              {fmtNum(attackAndControl?.sogPerMatch, 1)}
            </text>
            <text
              x="538"
              y="214"
              fill="rgba(255,255,255,0.62)"
              fontFamily="var(--font-mono)"
              fontSize="10"
            >
              SOG / MATCH
            </text>
            <text
              x="478"
              y="240"
              fill="rgba(255,255,255,0.78)"
              fontFamily="var(--font-mono)"
              fontSize="10"
            >
              {fmtPct(attackAndControl?.sogAccuracyPct)} SOG Accuracy
            </text>
            <text
              x="478"
              y="256"
              fill="rgba(255,255,255,0.62)"
              fontFamily="var(--font-mono)"
              fontSize="9.5"
            >
              {fmtInt(attackAndControl?.sog)} USD vs {fmtInt(attackAndControl?.oppSog)} Opp
            </text>

            {/* Funnel Connector Arrow 2 -> 3 */}
            <path d="M 646 210 L 664 210 M 659 204 L 665 210 L 659 216" stroke="#C8102E" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />

            {/* Stage 3: Expected Goals & Finishing Box inside Attacking 18 */}
            <rect
              x="672"
              y="148"
              width="314"
              height="124"
              rx="4"
              fill="rgba(11,11,13,0.92)"
              stroke="#AD0000"
              strokeWidth="1.4"
            />
            <rect x="672" y="148" width="314" height="3" fill="#AD0000" />
            <text
              x="686"
              y="169"
              fill="#FFFFFF"
              fontFamily="var(--font-mono)"
              fontSize="9.5"
              fontWeight="700"
              letterSpacing="1"
            >
              03 · CHANCE QUALITY &amp; FINISHING
            </text>

            {/* Left Half: xG/M */}
            <text
              x="686"
              y="215"
              fill="#FFFFFF"
              fontFamily="var(--font-monument)"
              fontSize="38"
            >
              {fmtNum(summary?.xgForPerMatch, 2)}
            </text>
            <text
              x="756"
              y="211"
              fill="rgba(255,255,255,0.65)"
              fontFamily="var(--font-mono)"
              fontSize="10"
            >
              xG/M
            </text>
            <text
              x="686"
              y="238"
              fill="rgba(255,255,255,0.78)"
              fontFamily="var(--font-mono)"
              fontSize="9.8"
            >
              {fmtNum(summary?.xgFor, 1)} xG vs {fmtNum(summary?.xgAgainst, 1)} xGA
            </text>
            <text
              x="686"
              y="255"
              fill="#FFFFFF"
              fontFamily="var(--font-mono)"
              fontSize="9.6"
              fontWeight="600"
            >
              Net xG: {fmtSigned(summary?.netXgPerMatch, 2)}/M
            </text>

            {/* Vertical Divider inside Stage 3 */}
            <line x1="836" y1="178" x2="836" y2="258" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />

            {/* Right Half: Actual Goals/M */}
            <text
              x="850"
              y="215"
              fill="#FFFFFF"
              fontFamily="var(--font-monument)"
              fontSize="38"
            >
              {fmtNum(summary?.goalsPerMatch, 2)}
            </text>
            <text
              x="920"
              y="211"
              fill="rgba(255,255,255,0.65)"
              fontFamily="var(--font-mono)"
              fontSize="10"
            >
              G/M
            </text>
            <text
              x="850"
              y="238"
              fill="rgba(255,255,255,0.78)"
              fontFamily="var(--font-mono)"
              fontSize="9.8"
            >
              {fmtPct(attackAndControl?.shotConversionPct)} Conv · {fmtInt(summary?.goalsFor)} G
            </text>
            <text
              x="850"
              y="255"
              fill={isFiniteNum(finishingDelta) && finishingDelta < -1.5 ? '#FF8E9E' : '#FFFFFF'}
              fontFamily="var(--font-mono)"
              fontSize="9.6"
              fontWeight="600"
            >
              G − xG: {fmtSigned(finishingDelta, 1)}
            </text>
          </g>

          {/* 4. BOTTOM CORNER KICK & SET-PIECE EDGE STRIP (x: 232..808, y: 316..370) */}
          <g>
            <rect
              x="232"
              y="316"
              width="576"
              height="52"
              rx="4"
              fill="rgba(11, 11, 13, 0.88)"
              stroke="rgba(255, 255, 255, 0.14)"
              strokeWidth="1"
            />
            {/* Minimal Corner Flag Glyph */}
            <line x1="252" y1="330" x2="252" y2="354" stroke="#FFFFFF" strokeWidth="1.5" />
            <polygon points="252,330 264,335 252,340" fill="#AD0000" />

            <text
              x="274"
              y="338"
              fill="rgba(255,255,255,0.58)"
              fontFamily="var(--font-mono)"
              fontSize="9.3"
              fontWeight="700"
              letterSpacing="1"
            >
              CORNER KICK EDGE
            </text>
            <text
              x="274"
              y="355"
              fill="#FFFFFF"
              fontFamily="var(--font-mono)"
              fontSize="11"
              fontWeight="600"
            >
              USD {fmtNum(usdCk, 1)} CK/M ({fmtInt(attackAndControl?.corners)}) · OPP {fmtNum(oppCk, 1)} CK/M ({fmtInt(attackAndControl?.oppCorners)})
            </text>

            <rect
              x="686"
              y="327"
              width="108"
              height="30"
              rx="3"
              fill={
                isFiniteNum(ckDiff) && ckDiff >= 0
                  ? CHART_POSITIVE
                  : isFiniteNum(ckDiff) && ckDiff < 0
                    ? CHART_NEGATIVE
                    : CHART_NEUTRAL
              }
            />
            <text
              x="740"
              y="346"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="var(--font-mono)"
              fontSize="11.5"
              fontWeight="700"
            >
              {fmtSigned(ckDiff, 1)} CK/M
            </text>
          </g>
        </svg>
      </div>

      {/* Mobile-Friendly 4-Col Summary Rail Below Pitch */}
      <div className="wsoc-pitch-rail">
        <div className="wsoc-pitch-rail__cell">
          <span className="wsoc-pitch-rail__kicker">
            <StatTerm term="fieldTilt" sport="wsoc">
              Field Tilt
            </StatTerm>
          </span>
          <div className="wsoc-pitch-rail__row">
            <span className="wsoc-pitch-rail__val font-monument">{fmtPct(attackAndControl?.fieldTiltIndex)}</span>
            <span className="tag tag--brand">SH {fmtPct(attackAndControl?.shotSharePct)}</span>
          </div>
          <span className="wsoc-pitch-rail__detail">
            USD {fmtNum(attackAndControl?.shotsPerMatch, 1)} vs Opp {fmtNum(attackAndControl?.oppShotsPerMatch, 1)} shots/match
          </span>
        </div>

        <div className="wsoc-pitch-rail__cell">
          <span className="wsoc-pitch-rail__kicker">
            <StatTerm term="xg" sport="wsoc">
              Shooting &amp; Expected Goals
            </StatTerm>
          </span>
          <div className="wsoc-pitch-rail__row">
            <span className="wsoc-pitch-rail__val font-monument">{fmtNum(summary?.xgForPerMatch, 2)} xG/M</span>
            <span className="tag tag--steel">{fmtPct(attackAndControl?.sogAccuracyPct)} SOG%</span>
          </div>
          <span className="wsoc-pitch-rail__detail">
            {fmtNum(summary?.goalsPerMatch, 2)} G/M actual ·{' '}
            <StatTerm term="finishingDelta" sport="wsoc">
              G − xG
            </StatTerm>{' '}
            {fmtSigned(finishingDelta, 1)}
          </span>
        </div>

        <div className="wsoc-pitch-rail__cell">
          <span className="wsoc-pitch-rail__kicker">
            <StatTerm term="cornersPerMatch" sport="wsoc">
              Corner Kick Edge
            </StatTerm>
          </span>
          <div className="wsoc-pitch-rail__row">
            <span className="wsoc-pitch-rail__val font-monument">{fmtSigned(ckDiff, 1)} CK/M</span>
            <span className="tag tag--steel">{fmtPct(attackAndControl?.cornerSharePct)} Share</span>
          </div>
          <span className="wsoc-pitch-rail__detail">
            {fmtInt(attackAndControl?.corners)} USD corners vs {fmtInt(attackAndControl?.oppCorners)} allowed
          </span>
        </div>

        <div className="wsoc-pitch-rail__cell">
          <span className="wsoc-pitch-rail__kicker">
            <StatTerm term="savePct" sport="wsoc">
              Goalkeeping &amp; Saves
            </StatTerm>
          </span>
          <div className="wsoc-pitch-rail__row">
            <span className="wsoc-pitch-rail__val font-monument">{fmtPct(goalkeeping?.savePct)}</span>
            <span className="tag tag--obsidian">{fmtInt(goalkeeping?.cleanSheets)} CS</span>
          </div>
          <span className="wsoc-pitch-rail__detail">
            {fmtSigned(goalsPrev, 1)}{' '}
            <StatTerm term="goalsPrevented" sport="wsoc">
              goals prevented
            </StatTerm>{' '}
            · {fmtNum(goalkeeping?.gaa, 2)}{' '}
            <StatTerm term="gaa" sport="wsoc">
              GAA
            </StatTerm>
          </span>
        </div>
      </div>
    </section>
  );
}

/**
 * USD Coyotes Women's Soccer View.
 */
export default function WomensSoccerView({
  data,
  analytics,
  matchup,
  season,
  onSelectGame,
  onSelectPlayer,
  activeSubTab = 'overview',
  onSubTabChange,
  onOpenGlossary, // eslint-disable-line no-unused-vars
}) {
  const [split, setSplit] = useState('all');
  const [scatterMode, setScatterMode] = useState('shotShare');
  const [trendMode, setTrendMode] = useState('xgVsGoals');
  const [activeLens, setActiveLens] = useState('allAround');
  const [localSubTab, setLocalSubTab] = useState(activeSubTab || 'overview');

  const currentSubTab = onSubTabChange ? activeSubTab || 'overview' : localSubTab;
  const handleSubTabChange = (nextTab) => {
    if (onSubTabChange) {
      onSubTabChange(nextTab);
    } else {
      setLocalSubTab(nextTab);
    }
  };

  const seasonKey = season || data?.defaultSeason || analytics?.season || '';
  const seasonObj = data?.seasons?.[seasonKey] || null;
  const rawPlayers = seasonObj?.players || [];

  const viewAnalytics = useMemo(() => {
    if (split === 'all' && analytics && analytics.season === seasonKey) {
      return analytics;
    }
    if (!data) return analytics || null;
    return analyzeWomensSoccer(data, { season: seasonKey, split });
  }, [data, analytics, seasonKey, split]);

  const summary = viewAnalytics?.summary || {};
  const attack = viewAnalytics?.attackAndControl || {};
  const gk = viewAnalytics?.goalkeeping || {};
  const halfCadence = viewAnalytics?.halfCadence || {};
  const discipline = viewAnalytics?.discipline || {};
  const gameLog = Array.isArray(viewAnalytics?.gameLog) ? viewAnalytics.gameLog : [];
  const upcomingGames = Array.isArray(viewAnalytics?.upcomingGames)
    ? viewAnalytics.upcomingGames
    : [];
  const insights = Array.isArray(viewAnalytics?.insights) ? viewAnalytics.insights : [];

  const rec = summary.record || { wins: 0, losses: 0, ties: 0, games: 0, label: '0-0-0' };
  const confRec = summary.conferenceRecord || { wins: 0, losses: 0, ties: 0, games: 0, label: '0-0-0' };
  const activeSplitLabel = SPLIT_OPTIONS.find((s) => s.value === split)?.label || 'All Matches';

  const recentForm = useMemo(() => gameLog.slice(-5), [gameLog]);

  // Deduplicate players cleanly (e.g., Sam Mattes alternate entry in 2026) and compute team shot share
  const rosterPools = useMemo(() => {
    const allDedup = deduplicatePlayers(viewAnalytics?.players?.all || [], rawPlayers);
    const outfieldDedup = deduplicatePlayers(viewAnalytics?.players?.outfield || [], rawPlayers);
    const gkDedup = deduplicatePlayers(viewAnalytics?.players?.goalkeepers || [], rawPlayers);

    const teamTotalShots = Math.max(
      attack.shots || 0,
      outfieldDedup.reduce((acc, p) => acc + (p.shots || 0), 0),
      1
    );

    const enrich = (p) => ({
      ...p,
      shotShareOfTeam: isFiniteNum(p.shots) ? Number(((p.shots / teamTotalShots) * 100).toFixed(1)) : 0,
      overallIndex: p.evaluation?.overallIndex ?? null,
      evalTier: p.evaluation?.tier ?? '—',
      topStrength: p.evaluation?.strengths?.[0] || null,
      creationIndex: p.evaluation?.lensScores?.creation ?? null,
    });

    return {
      all: allDedup.map(enrich),
      outfield: outfieldDedup.map(enrich),
      goalkeepers: gkDedup.map(enrich),
    };
  }, [viewAnalytics, rawPlayers, attack.shots]);

  // Scatter plot points
  const scatterData = useMemo(() => {
    return gameLog.map((g, idx) => {
      const code = normalizeResultCode(g.result);
      const color = resultPolarityColor(code);
      return {
        id: g.id || `wsoc-sc-${idx}`,
        label: compactOpponentTag(g),
        opponent: g.opponent,
        dateDisplay: formatShortDate(g.dateDisplay, g.date),
        resultCode: code,
        scoreDisplay: `${g.usdScore ?? '—'}–${g.oppScore ?? '—'}`,
        shotSharePct: g.shotSharePct,
        netXg: g.netXg,
        xgFor: g.xgFor,
        xgAgainst: g.xgAgainst,
        corners: g.corners,
        oppCorners: g.oppCorners,
        isCleanSheet: g.isCleanSheet,
        color,
        highlight: Math.abs(g.netXg ?? 0) >= 1.2 || g.conference,
        raw: g.raw,
      };
    });
  }, [gameLog]);

  // Rolling 5-match trend series (includes trailing 5-match USD xG vs Actual Goals)
  const trendData = useMemo(() => {
    const win = 5;
    return gameLog.map((g, idx) => {
      const slice = gameLog.slice(Math.max(0, idx - win + 1), idx + 1);
      const xgVals = slice.map((m) => m.xgFor).filter(isFiniteNum);
      const xgaVals = slice.map((m) => m.xgAgainst).filter(isFiniteNum);
      const xgFor5 = xgVals.length ? Number((xgVals.reduce((a, b) => a + b, 0) / xgVals.length).toFixed(2)) : null;
      const xgAgainst5 = xgaVals.length ? Number((xgaVals.reduce((a, b) => a + b, 0) / xgaVals.length).toFixed(2)) : null;

      return {
        id: g.id || `wsoc-tr-${idx}`,
        label: compactOpponentTag(g) || `M${idx + 1}`,
        opponent: g.opponent,
        dateDisplay: formatShortDate(g.dateDisplay, g.date),
        resultCode: normalizeResultCode(g.result),
        scoreDisplay: `${g.usdScore ?? '—'}–${g.oppScore ?? '—'}`,
        xgFor5,
        xgAgainst5,
        goalsFor5: g.rolling?.goalsFor5 ?? null,
        netXg5: g.rolling?.netXg5 ?? null,
        shotShare5: g.rolling?.shotShare5 ?? null,
        matchXgFor: g.xgFor,
        matchXgAgainst: g.xgAgainst,
        matchNetXg: g.netXg,
        matchShotShare: g.shotSharePct,
        raw: g.raw,
      };
    });
  }, [gameLog]);

  // Half-by-Half comparison bar scale
  const maxHalfGoals = Math.max(
    1,
    halfCadence.h1GoalsFor || 0,
    halfCadence.h1GoalsAgainst || 0,
    halfCadence.h2GoalsFor || 0,
    halfCadence.h2GoalsAgainst || 0
  );

  const situationalCards = useMemo(() => {
    const s = halfCadence.situational || {};
    return [
      { key: 'scoringFirst', label: 'Scoring First', data: s.scoringFirst, highlight: true },
      { key: 'concedingFirst', label: 'Conceding First', data: s.concedingFirst, highlight: false },
      { key: 'leadingAtHalf', label: 'Leading at Half', data: s.leadingAtHalf, highlight: true },
      { key: 'tiedAtHalf', label: 'Tied at Half', data: s.tiedAtHalf, highlight: false },
      { key: 'trailingAtHalf', label: 'Trailing at Half', data: s.trailingAtHalf, highlight: false },
      { key: 'oneGoalMatches', label: '1-Goal Matches', data: s.oneGoalMatches, highlight: false },
    ];
  }, [halfCadence]);

  // Player Table Columns per Lens
  const playerIdentityCol = useMemo(
    () => ({
      key: 'name',
      label: 'Player',
      sortValue: (r) => r.name || '',
      render: (_val, r) => (
        <div className="wsoc-player-cell">
          <PlayerAvatar src={r.headshot} name={r.name} jersey={r.jersey} size={32} team="usd" />
          <div className="wsoc-player-meta">
            <span className="wsoc-player-name">{r.name}</span>
            <span className="wsoc-player-sub">
              {r.jersey ? `#${String(r.jersey).replace(/^#/, '')} · ` : ''}
              {r.position || r.roleGroup}
              {r.archetype ? ` · ${r.archetype}` : ''}
            </span>
          </div>
        </div>
      ),
    }),
    []
  );

  const indexCol = useMemo(
    () => ({
      key: 'overallIndex',
      label: 'Impact Idx',
      align: 'right',
      tooltip: 'Role-weighted multi-dimensional evaluation index (0–100)',
      render: (val) =>
        isFiniteNum(val) ? (
          <span className="wsoc-index-pill">
            <span className="wsoc-index-bar" aria-hidden="true">
              <span className="wsoc-index-bar__fill" style={{ width: `${clamp(val, 0, 100)}%` }} />
            </span>
            <span>{val.toFixed(1)}</span>
          </span>
        ) : (
          '—'
        ),
    }),
    []
  );

  const lensConfig = useMemo(() => {
    if (activeLens === 'finishing') {
      return {
        rows: rosterPools.outfield,
        filterKey: 'roleGroup',
        filterLabel: 'All Outfield',
        defaultSort: { key: 'goals', dir: 'desc' },
        exportName: `usd-wsoc-${seasonKey}-attack-finishing.csv`,
        columns: [
          playerIdentityCol,
          { key: 'goals', label: 'G', align: 'right', format: fmtInt },
          { key: 'goalsPer90', label: 'G/90', align: 'right', format: (v) => fmtNum(v, 2) },
          { key: 'estXg', label: 'xG', align: 'right', format: (v) => fmtNum(v, 2) },
          {
            key: 'finishingDelta',
            label: 'G − xG',
            align: 'right',
            tooltip: 'Finishing efficiency above/below modeled expected goals',
            render: (v) => <span className={deltaToneClass(v)}>{fmtSigned(v, 2)}</span>,
          },
          { key: 'shots', label: 'SH', align: 'right', format: fmtInt },
          { key: 'shotsPer90', label: 'SH/90', align: 'right', format: (v) => fmtNum(v, 2) },
          { key: 'sogPct', label: 'SOG%', align: 'right', format: (v) => fmtPct(v, 1) },
          { key: 'shotConversionPct', label: 'Conv%', align: 'right', format: (v) => fmtPct(v, 1) },
          { key: 'gwg', label: 'GWG', align: 'right', format: fmtInt },
        ],
      };
    }

    if (activeLens === 'creation') {
      return {
        rows: rosterPools.outfield,
        filterKey: 'roleGroup',
        filterLabel: 'All Outfield',
        defaultSort: { key: 'goalContribPer90', dir: 'desc' },
        exportName: `usd-wsoc-${seasonKey}-playmaking.csv`,
        columns: [
          playerIdentityCol,
          { key: 'assists', label: 'A', align: 'right', format: fmtInt },
          { key: 'assistsPer90', label: 'A/90', align: 'right', format: (v) => fmtNum(v, 2) },
          { key: 'goalContribPer90', label: 'G+A/90', align: 'right', format: (v) => fmtNum(v, 2) },
          { key: 'points', label: 'Pts', align: 'right', format: fmtInt },
          { key: 'pointsPer90', label: 'Pts/90', align: 'right', format: (v) => fmtNum(v, 2) },
          {
            key: 'shotShareOfTeam',
            label: 'Shot Sh%',
            align: 'right',
            tooltip: 'Share of total USD team shots taken by this player',
            format: (v) => fmtPct(v, 1),
          },
          { key: 'minutes', label: 'MIN', align: 'right', format: fmtInt },
          {
            key: 'creationIndex',
            label: 'Create Idx',
            align: 'right',
            format: (v) => fmtNum(v, 1),
          },
        ],
      };
    }

    if (activeLens === 'goalkeepers') {
      return {
        rows: rosterPools.goalkeepers,
        filterKey: null,
        filterLabel: 'All',
        defaultSort: { key: 'gk.minutes', dir: 'desc' },
        exportName: `usd-wsoc-${seasonKey}-goalkeepers.csv`,
        columns: [
          playerIdentityCol,
          {
            key: 'gkGpGs',
            label: 'GP/GS',
            align: 'right',
            accessor: (r) => r.gk?.gp ?? r.gp ?? 0,
            render: (_v, r) => `${r.gk?.gp ?? r.gp ?? 0}/${r.gk?.gs ?? r.gs ?? 0}`,
          },
          { key: 'gk.minutes', label: 'MIN', align: 'right', format: fmtInt },
          { key: 'gk.saves', label: 'SV', align: 'right', format: fmtInt },
          { key: 'gk.savePct', label: 'SV%', align: 'right', format: (v) => fmtPct(v, 1) },
          { key: 'gk.goalsAllowed', label: 'GA', align: 'right', format: fmtInt },
          { key: 'gk.gaa', label: 'GAA', align: 'right', format: (v) => fmtNum(v, 2) },
          { key: 'gk.shutouts', label: 'SHO', align: 'right', format: fmtInt },
          {
            key: 'gk.goalsPrevented',
            label: 'Goals Prev.',
            align: 'right',
            tooltip: 'Modeled xGA minus actual goals allowed (positive = above expectation)',
            render: (v) => <span className={deltaToneClass(v)}>{fmtSigned(v, 2)}</span>,
          },
          indexCol,
        ],
      };
    }

    if (activeLens === 'workload') {
      return {
        rows: rosterPools.all,
        filterKey: 'roleGroup',
        filterLabel: 'All Roles',
        defaultSort: { key: 'minutes', dir: 'desc' },
        exportName: `usd-wsoc-${seasonKey}-workload-discipline.csv`,
        columns: [
          playerIdentityCol,
          { key: 'gp', label: 'GP', align: 'right', format: fmtInt },
          { key: 'gs', label: 'GS', align: 'right', format: fmtInt },
          { key: 'minutes', label: 'MIN', align: 'right', format: fmtInt },
          { key: 'minPerGame', label: 'Min/G', align: 'right', format: (v) => fmtNum(v, 1) },
          {
            key: 'yellowCards',
            label: 'YC',
            align: 'right',
            render: (v) => (
              <span className="wsoc-card-count">
                {v > 0 && <span className="wsoc-card-icon wsoc-card-icon--yellow" aria-hidden="true" />}
                <span>{fmtInt(v)}</span>
              </span>
            ),
          },
          {
            key: 'redCards',
            label: 'RC',
            align: 'right',
            render: (v) => (
              <span className="wsoc-card-count">
                {v > 0 && <span className="wsoc-card-icon wsoc-card-icon--red" aria-hidden="true" />}
                <span>{fmtInt(v)}</span>
              </span>
            ),
          },
          indexCol,
        ],
      };
    }

    // Default: All-Around Impact
    return {
      rows: rosterPools.all,
      filterKey: 'roleGroup',
      filterLabel: 'All Roles',
      defaultSort: { key: 'overallIndex', dir: 'desc' },
      exportName: `usd-wsoc-${seasonKey}-all-around-impact.csv`,
      columns: [
        playerIdentityCol,
        {
          key: 'roleGroup',
          label: 'Role',
          render: (v) => <span className="tag tag--steel">{v || '—'}</span>,
        },
        indexCol,
        {
          key: 'evalTier',
          label: 'Tier',
          render: (v) => <span className={`tag ${tierTagClass(v)}`}>{v || '—'}</span>,
        },
        {
          key: 'topStrength',
          label: 'Top Strength',
          sortable: false,
          render: (s) =>
            s ? (
              <div className="wsoc-strength-chip">
                <span className="wsoc-strength-chip__lbl">{s.label}</span>
                <span className="wsoc-strength-chip__val">{s.value}</span>
              </div>
            ) : (
              '—'
            ),
        },
        { key: 'goals', label: 'G', align: 'right', format: fmtInt },
        { key: 'assists', label: 'A', align: 'right', format: fmtInt },
        { key: 'shots', label: 'SH', align: 'right', format: fmtInt },
        { key: 'minutes', label: 'MIN', align: 'right', format: fmtInt },
      ],
    };
  }, [activeLens, rosterPools, seasonKey, playerIdentityCol, indexCol]);

  // Match-by-Match Ledger rows & columns
  const ledgerRows = useMemo(() => {
    return gameLog.map((m) => ({
      ...m,
      outcomeCode: normalizeResultCode(m.result),
    }));
  }, [gameLog]);

  const ledgerColumns = useMemo(
    () => [
      {
        key: 'date',
        label: 'Date',
        render: (_v, m) => <span className="stat-num">{formatShortDate(m.dateDisplay, m.date)}</span>,
      },
      {
        key: 'opponent',
        label: 'Matchup',
        render: (_v, m) => (
          <div className="wsoc-match-cell">
            <span className="wsoc-match-loc">{m.location === 'away' ? '@' : m.location === 'neutral' ? 'N' : 'vs'}</span>
            <span className="wsoc-match-opp">{m.opponent}</span>
            {m.conference && <span className="tag tag--steel">Summit</span>}
            {m.isPostseason && <span className="tag tag--obsidian">Post</span>}
          </div>
        ),
      },
      {
        key: 'outcomeCode',
        label: 'Result',
        render: (code, m) => (
          <div className="wsoc-result-cell">
            <span className={`result-badge result-badge--${code}`}>{code}</span>
            <span className="wsoc-score-str">
              {m.usdScore ?? '—'}–{m.oppScore ?? '—'}
            </span>
            {m.isCleanSheet && <span className="tag tag--brand">CS</span>}
          </div>
        ),
      },
      {
        key: 'halves',
        label: '1H / 2H',
        sortable: false,
        render: (h) =>
          h ? (
            <div className="wsoc-halves-pills">
              <span className="wsoc-half-pill">
                <em>1H</em> {h.h1Usd}–{h.h1Opp}
              </span>
              <span className="wsoc-half-pill">
                <em>2H</em> {h.h2Usd}–{h.h2Opp}
              </span>
              {h.hasOt && (
                <span className="wsoc-half-pill">
                  <em>OT</em> {h.otUsd}–{h.otOpp}
                </span>
              )}
            </div>
          ) : (
            '—'
          ),
      },
      {
        key: 'usd.shots',
        label: 'SH (SOG)',
        align: 'right',
        render: (_v, m) => (
          <span className="stat-num">
            {fmtInt(m.usd?.shots)} ({fmtInt(m.usd?.shotsOnGoal)})
          </span>
        ),
      },
      {
        key: 'corners',
        label: 'CK',
        align: 'right',
        render: (_v, m) => (
          <span className="stat-num">
            {fmtInt(m.corners)}–{fmtInt(m.oppCorners)}
          </span>
        ),
      },
      {
        key: 'xgFor',
        label: 'USD xG',
        align: 'right',
        format: (v) => fmtNum(v, 2),
      },
      {
        key: 'xgAgainst',
        label: 'Opp xG',
        align: 'right',
        format: (v) => fmtNum(v, 2),
      },
      {
        key: 'netXg',
        label: 'Net xG',
        align: 'right',
        render: (v) => <span className={deltaToneClass(v)}>{fmtSigned(v, 2)}</span>,
      },
      {
        key: 'savePct',
        label: 'SV%',
        align: 'right',
        format: (v) => fmtPct(v, 1),
      },
    ],
    []
  );

  // Trend chart config
  const trendConfig = useMemo(() => {
    if (trendMode === 'netXg') {
      return {
        yLabel: 'Rolling 5-Match Net xG',
        yFormat: (v) => fmtSigned(v, 2),
        referenceLine: { value: 0, label: 'Even xG (0.00)' },
        series: [
          { key: 'netXg5', label: 'Rolling 5M Net xG', color: 'var(--chart-series-1, #AD0000)', area: true },
          { key: 'matchNetXg', label: 'Match Net xG', color: 'var(--chart-series-3, #6E737B)', dashed: true },
        ],
      };
    }
    if (trendMode === 'shotShare') {
      return {
        yLabel: 'Shot Share %',
        yFormat: (v) => `${Math.round(v)}%`,
        referenceLine: { value: 50, label: '50% Parity' },
        series: [
          { key: 'shotShare5', label: 'Rolling 5M Shot Share%', color: 'var(--chart-series-1, #AD0000)', area: true },
          { key: 'matchShotShare', label: 'Single-Match Share%', color: 'var(--chart-series-3, #6E737B)', dashed: true },
        ],
      };
    }
    return {
      yLabel: 'Goals / xG per Match (5M)',
      yFormat: (v) => fmtNum(v, 2),
      referenceLine: undefined,
      series: [
        { key: 'xgFor5', label: 'Rolling 5M USD xG', color: 'var(--chart-series-1, #AD0000)', area: true },
        { key: 'goalsFor5', label: 'Rolling 5M Actual Goals', color: 'var(--chart-series-2, #14161A)', dashed: true },
      ],
    };
  }, [trendMode]);

  const summitPointsPerMatch =
    confRec.games > 0 ? Number(((summary.conferencePoints ?? 0) / confRec.games).toFixed(2)) : summary.pointsPerMatch;

  const nextGameBadge = useMemo(() => formatNextGameBadge(matchup), [matchup]);

  const subTabs = useMemo(
    () => [
      {
        id: 'overview',
        label: 'Overview',
        description:
          'Field control, shooting quality, goalkeeping, half-by-half scoring, and season takeaways.',
      },
      {
        id: 'next-game',
        label: 'Next Game',
        badge: nextGameBadge,
        description:
          'Upcoming matchup comparison, projected win/draw odds, key matchups, and players to watch.',
      },
      {
        id: 'players',
        label: 'Players',
        badge: rosterPools.all.length,
        description:
          'Outfielders and goalkeepers across all-around impact, finishing, playmaking, keeping, and workload.',
      },
      {
        id: 'games-trends',
        label: 'Games & Trends',
        badge: gameLog.length,
        description:
          'Match control scatter plot, rolling 5-match expected goals trend, results ledger, and upcoming schedule.',
      },
    ],
    [nextGameBadge, rosterPools.all.length, gameLog.length]
  );

  return (
    <div className="sport-page wsoc-room">
      {/* ====================================================================
          1. HERO BANNER
         ==================================================================== */}
      <section className="wsoc-hero" aria-label="USD Coyotes Women's Soccer Overview">
        {/* Subtle Architectural Soccer Pitch Geometry */}
        <svg
          className="wsoc-hero__pitch-bg"
          viewBox="0 0 1200 320"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <g fill="none" stroke="#FFFFFF" strokeWidth="1.2">
            <rect x="24" y="18" width="1152" height="284" />
            <line x1="600" y1="18" x2="600" y2="302" />
            <circle cx="600" cy="160" r="72" />
            <circle cx="600" cy="160" r="3" fill="#FFFFFF" />
            <rect x="24" y="72" width="150" height="176" />
            <rect x="24" y="114" width="54" height="92" />
            <path d="M 174 122 A 42 42 0 0 1 174 198" />
            <rect x="1026" y="72" width="150" height="176" />
            <rect x="1122" y="114" width="54" height="92" />
            <path d="M 1026 122 A 42 42 0 0 0 1026 198" />
          </g>
        </svg>

        {/* Masked Right-Edge Official Coyote Mark */}
        <div className="wsoc-hero__watermark" aria-hidden="true">
          <BrandMark variant="coyote-dark" height={235} decorative />
        </div>

        <div className="wsoc-hero__inner">
          {/* Top Eyebrow + 1-Row Dark Split Filter */}
          <div className="wsoc-hero__topbar">
            <div className="wsoc-hero__eyebrow">
              <BrandMark variant="summit" height={20} className="wsoc-hero__league-mark" />
              <span className="wsoc-hero__eyebrow-rule" aria-hidden="true" />
              <span className="wsoc-hero__kicker">
                First Bank &amp; Trust Soccer Complex · Vermillion, S.D.
              </span>
            </div>

            <div className="wsoc-hero__controls">
              <div
                className="segmented segmented--dark wsoc-split-filter"
                role="group"
                aria-label="Filter Women's Soccer matches by split"
              >
                {SPLIT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`segmented__btn ${split === opt.value ? 'segmented__btn--active' : ''}`}
                    onClick={() => setSplit(opt.value)}
                    aria-pressed={split === opt.value}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Main Broadcast Headline & 3-Part Scoreboard */}
          <div className="wsoc-hero__main">
            <div>
              <h1 className="wsoc-hero__title font-monument">Women&apos;s Soccer</h1>

              <div className="wsoc-hero__meta-row">
                <span className="wsoc-hero__chip wsoc-hero__chip--brand">
                  {seasonObj?.label || (seasonKey ? `${seasonKey} Season` : 'Current Season')}
                </span>
                <span className="wsoc-hero__chip">
                  {activeSplitLabel} · {rec.games ?? 0} Matches
                </span>
                {recentForm.length > 0 && (
                  <span className="wsoc-hero__chip">
                    <span>Last {recentForm.length}</span>
                    <span className="wsoc-hero__form-dots" aria-label="Recent match form">
                      {recentForm.map((m, i) => {
                        const code = normalizeResultCode(m.result);
                        return (
                          <span
                            key={m.id || i}
                            className={`wsoc-form-dot wsoc-form-dot--${code}`}
                            title={`${code} ${m.location === 'away' ? '@' : 'vs'} ${m.opponent} (${m.usdScore}–${m.oppScore})`}
                          >
                            {code}
                          </span>
                        );
                      })}
                    </span>
                  </span>
                )}
              </div>

              <p className="wsoc-hero__lead">
                Expected goals, shot share, goalkeeper performance, and Summit League 3-1-0
                standings across the full Coyote roster.
              </p>
            </div>

            {/* 3-Part Soccer Scoreboard */}
            <div className="wsoc-scoreboard" aria-label="Season summary scoreboard">
              <div className="wsoc-scoreboard__cell">
                <span className="wsoc-scoreboard__label">W-L-D Record</span>
                <span className="wsoc-scoreboard__val font-monument">{rec.label || '0-0-0'}</span>
                <span className="wsoc-scoreboard__sub">
                  {fmtInt(summary.totalPoints)} Pts · {fmtNum(summary.pointsPerMatch, 2)} Pts/M
                </span>
              </div>

              <div className="wsoc-scoreboard__cell">
                <span className="wsoc-scoreboard__label">Summit League</span>
                <span className="wsoc-scoreboard__val font-monument">{confRec.label || '0-0-0'}</span>
                <span className="wsoc-scoreboard__sub">
                  {fmtInt(summary.conferencePoints)} Conf Pts (3-1-0)
                </span>
              </div>

              <div className="wsoc-scoreboard__cell">
                <span className="wsoc-scoreboard__label">Goal Diff</span>
                <span
                  className={`wsoc-scoreboard__val font-monument ${
                    (summary.goalDiff ?? 0) < 0 ? 'wsoc-scoreboard__val--negative' : ''
                  }`}
                >
                  {fmtSignedInt(summary.goalDiff)}
                </span>
                <span className="wsoc-scoreboard__sub">
                  {fmtInt(summary.goalsFor)} GF – {fmtInt(summary.goalsAgainst)} GA
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ====================================================================
          2. 6-KPI STRIP (Net xG/Match Featured)
         ==================================================================== */}
      <section className="wsoc-kpi-strip" aria-label="Key Women's Soccer Performance Indicators">
        {/* 1. ONLY FEATURED TILE: Net xG / Match */}
        <article className="wsoc-kpi-card kpi-tile--featured">
          <div className="wsoc-kpi-card__top">
            <span className="wsoc-kpi-card__label">
              <StatTerm term="netXg" sport="wsoc">
                Net xG / Match
              </StatTerm>
            </span>
            <span className="tag tag--brand">xG Margin</span>
          </div>
          <div className="wsoc-kpi-card__val font-monument">
            {fmtSigned(summary.netXgPerMatch, 2)}
          </div>
          <div className="wsoc-kpi-card__sub">
            {fmtNum(summary.xgForPerMatch, 2)} xG vs {fmtNum(summary.xgAgainstPerMatch, 2)} xGA · {fmtSigned(summary.netXg, 1)} Tot
          </div>
        </article>

        {/* 2. Goals / Match + Finishing Delta */}
        <article className="wsoc-kpi-card">
          <div className="wsoc-kpi-card__top">
            <span className="wsoc-kpi-card__label">Goals / Match</span>
            <span className="tag tag--steel">
              <StatTerm term="finishingDelta" sport="wsoc">
                G−xG
              </StatTerm>{' '}
              {fmtSigned(summary.finishingDelta, 1)}
            </span>
          </div>
          <div className="wsoc-kpi-card__val font-monument">
            {fmtNum(summary.goalsPerMatch, 2)}
          </div>
          <div className="wsoc-kpi-card__sub">
            {fmtInt(summary.goalsFor)} Goals vs {fmtNum(summary.xgFor, 1)} xG · {fmtNum(attack.assistsPerMatch, 2)} A/M
          </div>
        </article>

        {/* 3. GAA & Clean Sheets + Save% */}
        <article className="wsoc-kpi-card">
          <div className="wsoc-kpi-card__top">
            <span className="wsoc-kpi-card__label">
              <StatTerm term="gaa" sport="wsoc">
                GAA
              </StatTerm>{' '}
              &amp;{' '}
              <StatTerm term="cleanSheet" sport="wsoc">
                Clean Sheets
              </StatTerm>
            </span>
            <span className="tag tag--steel">
              {fmtPct(gk.savePct)}{' '}
              <StatTerm term="savePct" sport="wsoc">
                SV%
              </StatTerm>
            </span>
          </div>
          <div className="wsoc-kpi-card__val font-monument">
            {fmtNum(gk.gaa, 2)}
          </div>
          <div className="wsoc-kpi-card__sub">
            {fmtInt(gk.cleanSheets)} CS ({fmtPct(gk.cleanSheetPct, 0)}) · {fmtSigned(gk.goalsPrevented, 1)}{' '}
            <StatTerm term="goalsPrevented" sport="wsoc">
              Prev
            </StatTerm>
          </div>
        </article>

        {/* 4. Field Tilt / Shot Share */}
        <article className="wsoc-kpi-card">
          <div className="wsoc-kpi-card__top">
            <span className="wsoc-kpi-card__label">
              <StatTerm term="fieldTilt" sport="wsoc">
                Field Tilt
              </StatTerm>
            </span>
            <span className="tag tag--steel">{fmtPct(attack.shotSharePct)} SH</span>
          </div>
          <div className="wsoc-kpi-card__val font-monument">
            {fmtPct(attack.fieldTiltIndex)}
          </div>
          <div className="wsoc-kpi-card__sub">
            {fmtNum(attack.shotsPerMatch, 1)} vs {fmtNum(attack.oppShotsPerMatch, 1)} Sh/M · {fmtPct(attack.cornerSharePct)} CK
          </div>
        </article>

        {/* 5. SOG Accuracy & Conversion */}
        <article className="wsoc-kpi-card">
          <div className="wsoc-kpi-card__top">
            <span className="wsoc-kpi-card__label">
              <StatTerm term="sogPct" sport="wsoc">
                SOG Accuracy
              </StatTerm>
            </span>
            <span className="tag tag--steel">
              {fmtPct(attack.shotConversionPct)}{' '}
              <StatTerm term="shotConversion" sport="wsoc">
                Conv
              </StatTerm>
            </span>
          </div>
          <div className="wsoc-kpi-card__val font-monument">
            {fmtPct(attack.sogAccuracyPct)}
          </div>
          <div className="wsoc-kpi-card__sub">
            {fmtNum(attack.sogPerMatch, 1)} SOG/M ({fmtInt(attack.sog)} total) · Opp {fmtPct(attack.oppSogAccuracyPct)}
          </div>
        </article>

        {/* 6. Summit Points / Match */}
        <article className="wsoc-kpi-card">
          <div className="wsoc-kpi-card__top">
            <span className="wsoc-kpi-card__label">
              <StatTerm term="summitPoints" sport="wsoc">
                Summit Pts / Match
              </StatTerm>
            </span>
            <span className="tag tag--steel">{fmtInt(summary.conferencePoints)} Pts</span>
          </div>
          <div className="wsoc-kpi-card__val font-monument">
            {fmtNum(summitPointsPerMatch, 2)}
          </div>
          <div className="wsoc-kpi-card__sub">
            Summit {confRec.label} · Overall {fmtNum(summary.pointsPerMatch, 2)} Pts/M
          </div>
        </article>
      </section>

      {/* ====================================================================
          3. STICKY 4-TAB SPORT SUB-NAVIGATION
         ==================================================================== */}
      <SportSubNav
        tabs={subTabs}
        activeTab={currentSubTab}
        onChange={handleSubTabChange}
        sportLabel="Women's Soccer"
      />

      {/* ====================================================================
          TAB 1: OVERVIEW
         ==================================================================== */}
      {currentSubTab === 'overview' && (
        <>
          {/* Full-Pitch Field Control, Shooting & Goalkeeping Diagram */}
          <FullPitchTacticalDiagram
            summary={summary}
            attackAndControl={attack}
            goalkeeping={gk}
          />

          {/* Half-by-Half Goal Cadence, Situational Splits & Discipline */}
          <section className="stack-md" aria-label="Goals by Half, Game States and Discipline">
            <div className="section-header" style={{ marginBottom: 0 }}>
              <div className="section-header__left">
                <span className="kicker kicker--accent">Match Flow &amp; Game States</span>
                <h2 className="section-title">Goals by Half &amp; Game States</h2>
                <p className="section-header__desc">
                  Compares 1st-half and 2nd-half scoring, W-L-D records by match situation, and
                  fouls and cards{' '}
                  {split === 'all'
                    ? 'across all matches.'
                    : split === 'conference'
                      ? 'in Summit League matches.'
                      : `in ${split} matches.`}
                </p>
              </div>
            </div>

            <div className="wsoc-cadence-grid">
              {/* Left: 1H vs 2H Scoring */}
              <div className="panel wsoc-halves-stack">
                <div className="row-between">
                  <div>
                    <span className="kicker">Half-by-Half Scoring</span>
                    <h3 className="panel__title" style={{ marginTop: '2px' }}>
                      1st Half vs. 2nd Half Goals
                    </h3>
                  </div>
                  <span className="tag tag--steel">{fmtInt(halfCadence.matchesTracked)} Matches</span>
                </div>

                {/* 1st Half */}
                <div className="wsoc-half-row">
                  <div className="wsoc-half-row__top">
                    <span className="wsoc-half-row__title">
                      1st Half <span className="wsoc-half-row__clock">0&apos;–45&apos;</span>
                    </span>
                    <span className="wsoc-half-row__score">
                      <span>{fmtInt(halfCadence.h1GoalsFor)}–{fmtInt(halfCadence.h1GoalsAgainst)}</span>
                      <span className={`tag ${(halfCadence.h1Diff ?? 0) >= 0 ? 'tag--positive' : 'tag--negative'}`}>
                        {fmtSignedInt(halfCadence.h1Diff)}
                      </span>
                    </span>
                  </div>
                  <div className="wsoc-half-bars">
                    <div className="wsoc-half-bar-wrap">
                      <div className="wsoc-half-bar-label">
                        <span>USD</span>
                        <strong>{fmtInt(halfCadence.h1GoalsFor)} G</strong>
                      </div>
                      <div className="wsoc-half-bar-track">
                        <div
                          className="wsoc-half-bar-fill wsoc-half-bar-fill--usd"
                          style={{ width: `${clamp(((halfCadence.h1GoalsFor || 0) / maxHalfGoals) * 100, 0, 100)}%` }}
                        />
                      </div>
                    </div>
                    <div className="wsoc-half-bar-wrap">
                      <div className="wsoc-half-bar-label">
                        <span>OPP</span>
                        <strong>{fmtInt(halfCadence.h1GoalsAgainst)} G</strong>
                      </div>
                      <div className="wsoc-half-bar-track">
                        <div
                          className="wsoc-half-bar-fill wsoc-half-bar-fill--opp"
                          style={{ width: `${clamp(((halfCadence.h1GoalsAgainst || 0) / maxHalfGoals) * 100, 0, 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2nd Half */}
                <div className="wsoc-half-row">
                  <div className="wsoc-half-row__top">
                    <span className="wsoc-half-row__title">
                      2nd Half <span className="wsoc-half-row__clock">46&apos;–90&apos;</span>
                    </span>
                    <span className="wsoc-half-row__score">
                      <span>{fmtInt(halfCadence.h2GoalsFor)}–{fmtInt(halfCadence.h2GoalsAgainst)}</span>
                      <span className={`tag ${(halfCadence.h2Diff ?? 0) >= 0 ? 'tag--positive' : 'tag--negative'}`}>
                        {fmtSignedInt(halfCadence.h2Diff)}
                      </span>
                    </span>
                  </div>
                  <div className="wsoc-half-bars">
                    <div className="wsoc-half-bar-wrap">
                      <div className="wsoc-half-bar-label">
                        <span>USD</span>
                        <strong>{fmtInt(halfCadence.h2GoalsFor)} G</strong>
                      </div>
                      <div className="wsoc-half-bar-track">
                        <div
                          className="wsoc-half-bar-fill wsoc-half-bar-fill--usd"
                          style={{ width: `${clamp(((halfCadence.h2GoalsFor || 0) / maxHalfGoals) * 100, 0, 100)}%` }}
                        />
                      </div>
                    </div>
                    <div className="wsoc-half-bar-wrap">
                      <div className="wsoc-half-bar-label">
                        <span>OPP</span>
                        <strong>{fmtInt(halfCadence.h2GoalsAgainst)} G</strong>
                      </div>
                      <div className="wsoc-half-bar-track">
                        <div
                          className="wsoc-half-bar-fill wsoc-half-bar-fill--opp"
                          style={{ width: `${clamp(((halfCadence.h2GoalsAgainst || 0) / maxHalfGoals) * 100, 0, 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Goal Distribution Share Bar */}
                <div className="wsoc-share-strip">
                  <div className="row-between">
                    <span className="kicker">USD Goal Timing Split</span>
                    <span className="stat-num" style={{ fontSize: '0.73rem', color: 'var(--ink-secondary)' }}>
                      1H {fmtPct(halfCadence.firstHalfSharePct)} · 2H {fmtPct(halfCadence.secondHalfSharePct)}
                    </span>
                  </div>
                  <div className="wsoc-share-bar" role="img" aria-label="First half vs second half USD goal share">
                    <div
                      className="wsoc-share-bar__h1"
                      style={{ width: `${clamp(halfCadence.firstHalfSharePct ?? 50, 0, 100)}%` }}
                    />
                    <div
                      className="wsoc-share-bar__h2"
                      style={{ width: `${clamp(halfCadence.secondHalfSharePct ?? 50, 0, 100)}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Right: Situational Match-State W-L-D Pills */}
              <div className="panel stack-sm">
                <div className="row-between">
                  <div>
                    <span className="kicker">Game States</span>
                    <h3 className="panel__title" style={{ marginTop: '2px' }}>
                      Situational W-L-D Records
                    </h3>
                  </div>
                  <span className="kicker">
                    <StatTerm term="summitPoints" sport="wsoc">
                      3-1-0 Points
                    </StatTerm>
                  </span>
                </div>

                <div className="wsoc-situational-grid">
                  {situationalCards.map(({ key, label, data: bucket, highlight }) => {
                    const games = bucket?.games ?? 0;
                    const pct = bucket?.winPct;
                    return (
                      <div key={key} className={`wsoc-sit-pill ${highlight ? 'wsoc-sit-pill--highlight' : ''}`}>
                        <div className="wsoc-sit-pill__head">
                          <span className="wsoc-sit-pill__label">{label}</span>
                          <span className="wsoc-sit-pill__pts">{fmtInt(bucket?.points ?? 0)} pts</span>
                        </div>
                        <div className="wsoc-sit-pill__body">
                          <span className="wsoc-sit-pill__rec font-monument">
                            {bucket?.label || '0-0-0'}
                          </span>
                          <span className="wsoc-sit-pill__pct">
                            {games > 0 ? `${fmtPct(pct, 0)} · ${games}M` : '0M'}
                          </span>
                        </div>
                        <div className="wsoc-sit-pill__track">
                          <div
                            className="wsoc-sit-pill__fill"
                            style={{ width: `${clamp(pct ?? 0, 0, 100)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Full-Width Discipline, Fouls & Set-Piece Strip */}
            <div className="wsoc-discipline-strip" aria-label="Discipline and Fouls Summary">
              <div className="wsoc-disc-cell">
                <span className="wsoc-disc-cell__label">Fouls / Match</span>
                <div className="wsoc-disc-cell__val-row">
                  <span className="wsoc-disc-cell__val font-monument">{fmtNum(discipline.foulsPerMatch, 1)}</span>
                  <span className="tag tag--steel">vs {fmtNum(discipline.oppFoulsPerMatch, 1)} Opp</span>
                </div>
                <span className="wsoc-disc-cell__sub">
                  {fmtInt(discipline.fouls)} USD vs {fmtInt(discipline.oppFouls)} Opp ({fmtSigned(discipline.foulDiff, 1)}/M)
                </span>
              </div>

              <div className="wsoc-disc-cell">
                <span className="wsoc-disc-cell__label">
                  <StatTerm term="cardsDiscipline" sport="wsoc">
                    Yellow Cards
                  </StatTerm>
                </span>
                <div className="wsoc-disc-cell__val-row">
                  <span className="wsoc-card-icon wsoc-card-icon--yellow" aria-hidden="true" />
                  <span className="wsoc-disc-cell__val font-monument">{fmtInt(discipline.yellowCards)}</span>
                  <span className="tag tag--steel">Opp {fmtInt(discipline.oppYellowCards)}</span>
                </div>
                <span className="wsoc-disc-cell__sub">
                  {fmtNum(discipline.cardsPerMatch, 2)} total cards / match
                </span>
              </div>

              <div className="wsoc-disc-cell">
                <span className="wsoc-disc-cell__label">
                  <StatTerm term="cardsDiscipline" sport="wsoc">
                    Red Cards
                  </StatTerm>
                </span>
                <div className="wsoc-disc-cell__val-row">
                  <span className="wsoc-card-icon wsoc-card-icon--red" aria-hidden="true" />
                  <span className="wsoc-disc-cell__val font-monument">{fmtInt(discipline.redCards)}</span>
                  <span className="tag tag--steel">Opp {fmtInt(discipline.oppRedCards)}</span>
                </div>
                <span className="wsoc-disc-cell__sub">
                  {discipline.redCards === 0 ? 'No red cards recorded' : 'Red cards recorded'}
                </span>
              </div>

              <div className="wsoc-disc-cell">
                <span className="wsoc-disc-cell__label">Penalty Kicks</span>
                <div className="wsoc-disc-cell__val-row">
                  <span className="wsoc-disc-cell__val font-monument">
                    {fmtInt(attack.penaltyGoals)}/{fmtInt(attack.penaltyAtt)}
                  </span>
                  <span className="tag tag--steel">PKs</span>
                </div>
                <span className="wsoc-disc-cell__sub">
                  {attack.penaltyAtt > 0
                    ? `${Math.round((attack.penaltyGoals / attack.penaltyAtt) * 100)}% conversion from spot`
                    : 'No penalty attempts recorded'}
                </span>
              </div>

              <div className="wsoc-disc-cell">
                <span className="wsoc-disc-cell__label">Offsides &amp; Assists</span>
                <div className="wsoc-disc-cell__val-row">
                  <span className="wsoc-disc-cell__val font-monument">{fmtNum(attack.offsidesPerMatch, 1)}</span>
                  <span className="tag tag--steel">OFF/M</span>
                </div>
                <span className="wsoc-disc-cell__sub">
                  {fmtPct(attack.assistToGoalRatio, 0)} assisted goal ratio ({fmtInt(attack.assists)} A)
                </span>
              </div>
            </div>
          </section>

          {/* Season Takeaways */}
          {insights.length > 0 && (
            <section aria-label="Season Takeaways">
              <div className="section-header">
                <div className="section-header__left">
                  <span className="kicker kicker--accent">Season Summary</span>
                  <h2 className="section-title">Season Takeaways</h2>
                  <p className="section-header__desc">
                    Key statistical trends and performance highlights{' '}
                    {split === 'all'
                      ? 'across all matches.'
                      : split === 'conference'
                        ? 'in Summit League matches.'
                        : `in ${split} matches.`}
                  </p>
                </div>
                <span className="tag">{insights.length} Takeaways</span>
              </div>

              <div className="grid-3">
                {insights.map((ins, idx) => (
                  <InsightCard
                    key={ins.id || idx}
                    sport="wsoc"
                    category={ins.category}
                    tone={ins.severity || 'brand'}
                    title={ins.title}
                    metric={ins.value}
                    metricLabel={ins.metric}
                    summary={ins.summary}
                    evidence={ins.detail || ins.action}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* ====================================================================
          TAB 2: NEXT GAME
         ==================================================================== */}
      {currentSubTab === 'next-game' && (
        matchup?.available ? (
          <NextGameScout
            matchup={matchup}
            sport="wsoc"
            onSelectPlayer={onSelectPlayer}
            onOpenGame={onSelectGame}
          />
        ) : (
          <section className="wsoc-empty-banner" aria-label="No Upcoming Matchup">
            <h3>No Upcoming Matchup Available</h3>
            <p>
              There is no scheduled matchup preview for{' '}
              {seasonObj?.label || (seasonKey ? `${seasonKey} Season` : 'this season')}. Review
              completed match results or the team overview below.
            </p>
            <div className="wsoc-empty-actions">
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={() => handleSubTabChange('games-trends')}
              >
                View Games &amp; Trends
              </button>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => handleSubTabChange('overview')}
              >
                Back to Overview
              </button>
            </div>
          </section>
        )
      )}

      {/* ====================================================================
          TAB 3: PLAYERS (5-LENS ROLE-AWARE EXPLORER)
         ==================================================================== */}
      {currentSubTab === 'players' && (
        <section aria-label="Player Statistics">
          <div className="section-header">
            <div className="section-header__left">
              <span className="kicker kicker--accent">Roster &amp; Positions</span>
              <h2 className="section-title">Player Statistics</h2>
              <p className="section-header__desc">
                Switch between five stat views across outfielders and goalkeepers. Select any
                player to open her full profile and match log.
              </p>
            </div>
          </div>

          <div className="wsoc-lens-bar">
            <div className="wsoc-lens-tabs" role="tablist" aria-label="Player stat views">
              {PLAYER_LENSES.map((lens) => (
                <button
                  key={lens.key}
                  type="button"
                  role="tab"
                  aria-selected={activeLens === lens.key}
                  className={`wsoc-lens-tab ${activeLens === lens.key ? 'wsoc-lens-tab--active' : ''}`}
                  onClick={() => setActiveLens(lens.key)}
                >
                  {lens.label}
                </button>
              ))}
            </div>
            <span className="kicker">
              {lensConfig.rows.length} {activeLens === 'goalkeepers' ? 'Goalkeepers' : 'Players'} · Select row for profile
            </span>
          </div>

          <StatTable
            key={`${seasonKey}-${activeLens}`}
            sport="wsoc"
            columns={lensConfig.columns}
            rows={lensConfig.rows}
            defaultSort={lensConfig.defaultSort}
            searchKeys={['name', 'position', 'roleGroup', 'archetype', 'jersey']}
            searchPlaceholder="Search player or role…"
            filterKey={lensConfig.filterKey}
            filterLabel={lensConfig.filterLabel}
            highlightTopN={3}
            onRowClick={(row) => onSelectPlayer?.(row)}
            exportFileName={lensConfig.exportName}
            emptyMessage="No players available for this stat view."
          />
        </section>
      )}

      {/* ====================================================================
          TAB 4: GAMES & TRENDS
         ==================================================================== */}
      {currentSubTab === 'games-trends' && (
        <>
          {/* Match Control Quadrant + Rolling 5-Match xG vs. Goals (2-Col) */}
          <section className="grid-2" aria-label="Match Control and Rolling Expected Goals Charts">
            {/* Left: Match Control Quadrant */}
            <div className="panel wsoc-chart-panel">
              <div className="wsoc-chart-head">
                <div>
                  <span className="kicker kicker--accent">Match Control</span>
                  <h2 className="panel__title" style={{ marginTop: '2px' }}>
                    Match Control vs. Expected Goals
                  </h2>
                  <p className="panel__subtitle">
                    {scatterMode === 'shotShare'
                      ? 'Plots USD shot share against Net Expected Goals in each match. Top-right matches show strong volume and chance quality.'
                      : 'Compares USD Expected Goals against opponent Expected Goals allowed. Top-left matches show high creation with few chances allowed.'}
                  </p>
                </div>

                <div className="segmented" role="group" aria-label="Scatter plot metric toggle">
                  <button
                    type="button"
                    className={`segmented__btn ${scatterMode === 'shotShare' ? 'segmented__btn--active' : ''}`}
                    onClick={() => setScatterMode('shotShare')}
                  >
                    Share vs Net xG
                  </button>
                  <button
                    type="button"
                    className={`segmented__btn ${scatterMode === 'xgDuel' ? 'segmented__btn--active' : ''}`}
                    onClick={() => setScatterMode('xgDuel')}
                  >
                    USD vs Opp xG
                  </button>
                </div>
              </div>

              <div className="wsoc-scatter-legend">
                <div className="wsoc-scatter-legend__dots">
                  <span className="wsoc-scatter-dot-item">
                    <span className="wsoc-scatter-dot" style={{ background: CHART_POSITIVE }} /> Win
                  </span>
                  <span className="wsoc-scatter-dot-item">
                    <span className="wsoc-scatter-dot" style={{ background: CHART_NEUTRAL }} /> Draw
                  </span>
                  <span className="wsoc-scatter-dot-item">
                    <span className="wsoc-scatter-dot" style={{ background: CHART_NEGATIVE }} /> Loss
                  </span>
                </div>
                <span>Select any match point to inspect box score</span>
              </div>

              <ScatterPlot
                data={scatterData}
                xKey={scatterMode === 'shotShare' ? 'shotSharePct' : 'xgAgainst'}
                yKey={scatterMode === 'shotShare' ? 'netXg' : 'xgFor'}
                labelKey="label"
                colorKey="color"
                xLabel={scatterMode === 'shotShare' ? 'USD Shot Share (%)' : 'Opponent Expected Goals (xGA)'}
                yLabel={scatterMode === 'shotShare' ? 'Net Expected Goals (xG − xGA)' : 'USD Expected Goals (xG)'}
                xFormat={(v) => (scatterMode === 'shotShare' ? `${Math.round(v)}%` : v.toFixed(1))}
                yFormat={(v) => (scatterMode === 'shotShare' ? fmtSigned(v, 1) : v.toFixed(1))}
                xBenchmark={scatterMode === 'shotShare' ? 50 : summary.xgAgainstPerMatch ?? 1.2}
                yBenchmark={scatterMode === 'shotShare' ? 0 : summary.xgForPerMatch ?? 1.4}
                quadrants={
                  scatterMode === 'shotShare'
                    ? {
                        topRight: 'High Share & Positive xG',
                        topLeft: 'Clinical Counterattack',
                        bottomRight: 'High Volume, Low xG',
                        bottomLeft: 'Under Pressure',
                      }
                    : {
                        topLeft: 'Strong Attack & Defense',
                        topRight: 'Open, High-Chance Match',
                        bottomLeft: 'Low-Event Match',
                        bottomRight: 'Under Pressure',
                      }
                }
                height={320}
                showLabels
                onPointClick={(pt) => pt?.raw && onSelectGame?.(pt.raw)}
                renderTooltip={(pt) => (
                  <>
                    <div className="chart-tooltip__title">
                      {pt.resultCode} {pt.scoreDisplay} · {pt.opponent}
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">Date</span>
                      <span className="chart-tooltip__val">{pt.dateDisplay}</span>
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">USD / Opp xG</span>
                      <span className="chart-tooltip__val">
                        {fmtNum(pt.xgFor, 2)} / {fmtNum(pt.xgAgainst, 2)} ({fmtSigned(pt.netXg, 2)})
                      </span>
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">Shot Share · CK</span>
                      <span className="chart-tooltip__val">
                        {fmtPct(pt.shotSharePct)} · {fmtInt(pt.corners)}–{fmtInt(pt.oppCorners)}
                      </span>
                    </div>
                  </>
                )}
              />
            </div>

            {/* Right: Rolling 5-Match xG vs. Goals */}
            <div className="panel wsoc-chart-panel">
              <div className="wsoc-chart-head">
                <div>
                  <span className="kicker kicker--accent">Rolling 5-Match Trend</span>
                  <h2 className="panel__title" style={{ marginTop: '2px' }}>
                    {trendMode === 'xgVsGoals'
                      ? 'Rolling 5-Match xG vs. Goals'
                      : trendMode === 'netXg'
                        ? 'Rolling 5-Match Net xG Margin'
                        : 'Rolling 5-Match Shot Share %'}
                  </h2>
                  <p className="panel__subtitle">
                    Tracks a 5-match moving average to smooth out single-match finishing swings.
                    Select any point to open the match report.
                  </p>
                </div>

                <div className="segmented" role="group" aria-label="Rolling trend mode toggle">
                  <button
                    type="button"
                    className={`segmented__btn ${trendMode === 'xgVsGoals' ? 'segmented__btn--active' : ''}`}
                    onClick={() => setTrendMode('xgVsGoals')}
                  >
                    xG vs Goals
                  </button>
                  <button
                    type="button"
                    className={`segmented__btn ${trendMode === 'netXg' ? 'segmented__btn--active' : ''}`}
                    onClick={() => setTrendMode('netXg')}
                  >
                    Net xG
                  </button>
                  <button
                    type="button"
                    className={`segmented__btn ${trendMode === 'shotShare' ? 'segmented__btn--active' : ''}`}
                    onClick={() => setTrendMode('shotShare')}
                  >
                    Shot Share
                  </button>
                </div>
              </div>

              <div className="wsoc-scatter-legend">
                <span>5-match trailing average smooths single-match finishing variance</span>
                <span>Select point to open match report</span>
              </div>

              <TrendLineChart
                data={trendData}
                xKey="label"
                series={trendConfig.series}
                yLabel={trendConfig.yLabel}
                yFormat={trendConfig.yFormat}
                referenceLine={trendConfig.referenceLine}
                height={300}
                showDots
                onPointClick={(row) => row?.raw && onSelectGame?.(row.raw)}
                renderTooltip={(row) => (
                  <>
                    <div className="chart-tooltip__title">
                      {row.resultCode} {row.scoreDisplay} · {row.opponent} ({row.dateDisplay})
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">5M USD xG / Goals</span>
                      <span className="chart-tooltip__val">
                        {fmtNum(row.xgFor5, 2)} xG · {fmtNum(row.goalsFor5, 2)} G
                      </span>
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">5M Net xG / Share</span>
                      <span className="chart-tooltip__val">
                        {fmtSigned(row.netXg5, 2)} · {fmtPct(row.shotShare5)}
                      </span>
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">Match xG</span>
                      <span className="chart-tooltip__val">
                        {fmtNum(row.matchXgFor, 2)} – {fmtNum(row.matchXgAgainst, 2)}
                      </span>
                    </div>
                  </>
                )}
              />
            </div>
          </section>

          {/* Match-by-Match Results Ledger + Upcoming Schedule */}
          <section aria-label="Match-by-Match Results">
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker kicker--accent">Schedule &amp; Box Scores</span>
                <h2 className="section-title">Match-by-Match Results</h2>
                <p className="section-header__desc">
                  Completed matches with halftime splits, shots on goal, corners, expected goals,
                  and save percentage. Select any row for full match details.
                </p>
              </div>
              <span className="tag tag--brand">{ledgerRows.length} Completed Matches</span>
            </div>

            <StatTable
              key={`${seasonKey}-${split}-ledger`}
              sport="wsoc"
              columns={ledgerColumns}
              rows={ledgerRows}
              defaultSort={{ key: 'date', dir: 'desc' }}
              searchKeys={['opponent', 'opponentShort', 'dateDisplay']}
              searchPlaceholder="Search opponent or date…"
              filterKey="outcomeCode"
              filterLabel="All Results"
              filterOptions={['W', 'D', 'L']}
              onRowClick={(m) => onSelectGame?.(m.raw)}
              exportFileName={`usd-wsoc-${seasonKey}-${split}-matches.csv`}
              emptyMessage="No completed matches for this split filter."
            />

            {upcomingGames.length > 0 && (
              <div className="wsoc-upcoming-section">
                <div className="wsoc-upcoming-header">
                  <span className="kicker">Upcoming Schedule ({upcomingGames.length})</span>
                  <span className="wsoc-upcoming-hint">Select a match for matchup details</span>
                </div>
                <div className="wsoc-upcoming-strip">
                  {upcomingGames.map((game) => {
                    const opp =
                      typeof game.opponent === 'object' && game.opponent
                        ? game.opponent
                        : { name: game.opponent };
                    const locLabel =
                      game.location === 'home'
                        ? 'Home'
                        : game.location === 'away'
                          ? 'Away'
                          : 'Neutral';
                    return (
                      <button
                        key={game.id || `${game.dateDisplay || game.date}-${opp.name}`}
                        type="button"
                        className="wsoc-upcoming-card"
                        onClick={() => onSelectGame?.(game)}
                      >
                        <div className="wsoc-upcoming-card__main">
                          <span className="wsoc-upcoming-card__logo" aria-hidden="true">
                            {(opp.abbreviation || opp.shortName || opp.name || 'OPP')
                              .slice(0, 4)
                              .toUpperCase()}
                          </span>
                          <div className="wsoc-upcoming-card__body">
                            <div className="wsoc-upcoming-card__badges">
                              <span className="wsoc-upcoming-date">
                                <Calendar size={10} />
                                {formatShortDate(game.dateDisplay, game.date)}
                              </span>
                              <span
                                className={`tag ${game.location === 'home' ? 'tag--brand' : 'tag--steel'}`}
                              >
                                {locLabel}
                              </span>
                              {game.isConference && <span className="tag tag--steel">Summit</span>}
                              {game.isPostseason && <span className="tag tag--obsidian">Post</span>}
                            </div>
                            <div className="wsoc-upcoming-card__title">
                              {game.location === 'away' ? '@ ' : 'vs '}
                              {opp.name || opp.shortName || 'TBA'}
                            </div>
                            {game.venue && (
                              <div className="wsoc-upcoming-card__meta">
                                <MapPin size={10} />
                                <span>{game.venue}</span>
                              </div>
                            )}
                          </div>
                        </div>
                        <ChevronRight size={16} className="wsoc-upcoming-card__arrow" />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
