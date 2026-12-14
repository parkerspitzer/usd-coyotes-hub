import React, { useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  ChevronRight,
  MapPin,
  RefreshCw,
  Shield,
} from 'lucide-react';
import { formatCentralDate, formatCentralTime } from '../analytics/centralTime.js';
import { contestTag } from '../analytics/contestLabel.js';
import { analyzeFootball } from '../analytics/index.js';
import FootballSeason from '../components/season/FootballSeason.jsx';
import { useCharlieData } from '../hooks/useCharlieData.js';
import BrandMark from '../components/BrandMark.jsx';
import {
  ScatterPlot,
  TrendLineChart,
  resultPolarityColor,
  CHART_POSITIVE,
  CHART_NEGATIVE,
} from '../components/charts/index.js';
import InsightCard from '../components/InsightCard.jsx';
import NextGameScout from '../components/NextGameScout.jsx';
import PlayerAvatar from '../components/PlayerAvatar.jsx';
import SportSubNav from '../components/SportSubNav.jsx';
import StatTable from '../components/StatTable.jsx';
import StatTerm from '../components/StatTerm.jsx';
import './FootballView.css';

function normalizeName(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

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
  { value: 'all', label: 'All Games' },
  { value: 'conference', label: 'MVFC' },
  { value: 'home', label: 'Home' },
  { value: 'away', label: 'Away' },
];

const UNIT_TABS = [
  { key: 'quarterbacks', label: 'Quarterbacks' },
  { key: 'rushers', label: 'Rushers' },
  { key: 'receivers', label: 'Receivers' },
  { key: 'havocLeaders', label: 'Defense' },
  { key: 'specialTeams', label: 'Special Teams' },
];

const TIER_RANK = {
  Elite: 5,
  'High Impact': 4,
  'Solid Contributor': 3,
  Developing: 2,
  'Limited Sample': 1,
};

function tierBadgeClass(tier) {
  if (tier === 'Elite') return 'fb-tier-badge--elite';
  if (tier === 'High Impact') return 'fb-tier-badge--high';
  if (tier === 'Solid Contributor') return 'fb-tier-badge--solid';
  return 'fb-tier-badge--muted';
}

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

function fmtPct(v, decimals = 1) {
  return isFiniteNum(v) ? `${v.toFixed(decimals)}%` : '—';
}

function fmtInt(v) {
  return isFiniteNum(v) ? Math.round(v).toLocaleString('en-US') : '—';
}

function fmtCompact(v) {
  if (!isFiniteNum(v)) return '—';
  return Number.isInteger(v) ? v.toLocaleString('en-US') : v.toFixed(1);
}

function clampPct(v) {
  if (!isFiniteNum(v)) return 0;
  return Math.max(0, Math.min(100, v));
}

function formatShortDate(dateDisplay, isoDate) {
  const primary = isoDate && String(isoDate).includes('T') ? isoDate : dateDisplay;
  return formatCentralDate(primary, dateDisplay);
}

function compactOpponentTag(game) {
  const raw = game.opponentAbbr || game.opponentShort || game.opponent || '';
  const trimmed = String(raw).trim();
  const shortCode = trimmed.length > 9 ? `${trimmed.slice(0, 8)}…` : trimmed;
  if (!shortCode) return '';
  return game.location === 'away' ? `@${shortCode}` : shortCode;
}

/**
 * 100-Yard Field Position & Red-Zone SVG Diagram.
 * Displays USD vs. Opponent yards per play, Red Zone TD & scoring efficiency,
 * Time of Possession split, and 3rd/4th down conversion rates.
 */
function GridironFieldVisualizer({ summary }) {
  const eff = summary?.efficiency || {};
  const rz = summary?.redZone || {};
  const downs = summary?.downs || {};
  const fc = summary?.fieldControl || {};

  const hasTop = isFiniteNum(fc.topSharePct);
  const topShare = hasTop ? clampPct(fc.topSharePct) : 50;
  const oppTopShare = hasTop ? Number((100 - topShare).toFixed(1)) : null;
  const usdTopWidth = (topShare / 100) * 800;
  const scrimmageX = Math.max(262, Math.min(698, 80 + usdTopWidth));

  // Drive velocity bars inside center midfield zone (x: 262..698 -> width 436)
  const offYpp = isFiniteNum(eff.offYpp) ? eff.offYpp : 0;
  const defYpp = isFiniteNum(eff.defYpp) ? eff.defYpp : 0;
  const maxYppScale = Math.max(8.5, offYpp + 1, defYpp + 1);
  const offArrowLen = Math.max(105, Math.min(390, (offYpp / maxYppScale) * 410));
  const defArrowLen = Math.max(105, Math.min(390, (defYpp / maxYppScale) * 410));

  const usdRzTdW = (clampPct(rz.usdTdPct) / 100) * 116;
  const usdRzScoreW = (clampPct(rz.usdScorePct) / 100) * 116;
  const oppRzTdW = (clampPct(rz.oppTdPct) / 100) * 116;
  const oppRzScoreW = (clampPct(rz.oppScorePct) / 100) * 116;

  const yardNumbers = [
    { yd: 10, label: '10' },
    { yd: 20, label: '20' },
    { yd: 30, label: '30' },
    { yd: 40, label: '40' },
    { yd: 50, label: '50' },
    { yd: 60, label: '40' },
    { yd: 70, label: '30' },
    { yd: 80, label: '20' },
    { yd: 90, label: '10' },
  ];

  return (
    <section className="fb-field-panel" aria-label="Field Position and Red-Zone Efficiency Diagram">
      <div className="panel__header" style={{ marginBottom: 0 }}>
        <div>
          <div className="kicker">Field Position &amp; Finishing</div>
          <h2 className="panel__title">Field Position &amp; Red-Zone Efficiency</h2>
          <p className="panel__subtitle">
            Compares USD and opponent yards per play, touchdown rate inside the 20-yard line, and
            time of possession.
          </p>
        </div>
        <div className="fb-field-pills">
          <span className="fb-inline-stat">
            <span className="fb-inline-stat__key">
              <StatTerm term="ypp" sport="football">
                Net YPP
              </StatTerm>
            </span>
            <span
              className={`fb-inline-stat__val ${
                isFiniteNum(eff.netYpp) ? (eff.netYpp >= 0 ? 'fb-num-pos' : 'fb-num-neg') : ''
              }`}
            >
              {fmtSigned(eff.netYpp, 2)}
            </span>
          </span>
          <span className="fb-inline-stat">
            <span className="fb-inline-stat__key">
              <StatTerm term="finishingDrives" sport="football">
                RZ Pts/Trip
              </StatTerm>
            </span>
            <span className="fb-inline-stat__val">{fmtNum(rz.pointsPerRedZoneTrip, 2)}</span>
          </span>
          <span className="fb-inline-stat">
            <span className="fb-inline-stat__key">
              <StatTerm term="top" sport="football">
                TOP Share
              </StatTerm>
            </span>
            <span className="fb-inline-stat__val">
              {fc.avgTopFormatted || '—'} ({fmtPct(fc.topSharePct)})
            </span>
          </span>
        </div>
      </div>

      <div className="fb-field-svg-wrap">
        <svg
          className="fb-field-svg"
          viewBox="0 0 960 328"
          role="img"
          aria-label="Obsidian 100-yard football field diagram displaying USD drive efficiency, red zone conversion, and time of possession split"
        >
          <defs>
            <pattern
              id="fb-rz-usd-hatch"
              width="10"
              height="10"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line x1="0" y1="0" x2="0" y2="10" stroke="rgba(173, 0, 0, 0.28)" strokeWidth="3.5" />
            </pattern>
            <pattern
              id="fb-rz-opp-hatch"
              width="10"
              height="10"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(-45)"
            >
              <line x1="0" y1="0" x2="0" y2="10" stroke="rgba(110, 115, 123, 0.24)" strokeWidth="3.5" />
            </pattern>
          </defs>

          {/* Outer Pure Obsidian Broadcast Surround */}
          <rect x="0" y="0" width="960" height="328" fill="#0B0B0D" />

          {/* Top Time of Possession Territory Split Bar */}
          <rect x="80" y="14" width="800" height="24" rx="2" fill="#4B5563" />
          <rect x="80" y="14" width={usdTopWidth} height="24" rx="2" fill="#AD0000" />
          <line
            x1={80 + usdTopWidth}
            y1="11"
            x2={80 + usdTopWidth}
            y2="41"
            stroke="#FFFFFF"
            strokeWidth="2"
          />
          <text
            x="89"
            y="30"
            fill="#FFFFFF"
            fontFamily="var(--font-mono)"
            fontSize="10.5"
            fontWeight="700"
            letterSpacing="0.4"
          >
            {`USD TOP ${fc.avgTopFormatted || '—'} · ${fmtPct(fc.topSharePct)}`}
          </text>
          <text
            x="871"
            y="30"
            textAnchor="end"
            fill="#F3F4F6"
            fontFamily="var(--font-mono)"
            fontSize="10.5"
            fontWeight="700"
            letterSpacing="0.4"
          >
            {`OPP TOP ${fc.avgOppTopFormatted || '—'} · ${fmtPct(oppTopShare)}`}
          </text>

          {/* Left End Zone — Coyote Red (#AD0000) */}
          <rect x="16" y="50" width="64" height="236" fill="#AD0000" stroke="rgba(255,255,255,0.65)" strokeWidth="1.5" />
          <text
            x="48"
            y="168"
            textAnchor="middle"
            dominantBaseline="middle"
            fill="#FFFFFF"
            fontFamily="var(--font-monument)"
            fontSize="27"
            letterSpacing="5"
            transform="rotate(-90 48 168)"
          >
            COYOTES
          </text>

          {/* Right End Zone — Brushed Pewter (#4B5563) */}
          <rect x="880" y="50" width="64" height="236" fill="#4B5563" stroke="rgba(255,255,255,0.48)" strokeWidth="1.5" />
          <text
            x="912"
            y="168"
            textAnchor="middle"
            dominantBaseline="middle"
            fill="rgba(255,255,255,0.88)"
            fontFamily="var(--font-monument)"
            fontSize="25"
            letterSpacing="4.5"
            transform="rotate(90 912 168)"
          >
            OPPONENT
          </text>

          {/* 100-Yard Obsidian Charcoal Turf — Subtle Alternating 5-Yard Bands */}
          {Array.from({ length: 20 }, (_, i) => (
            <rect
              key={`band-${i}`}
              x={80 + i * 40}
              y="50"
              width="40"
              height="236"
              fill={i % 2 === 0 ? '#111317' : '#161920'}
            />
          ))}

          {/* Shaded 20-Yard Red Zones */}
          <rect x="80" y="50" width="160" height="236" fill="url(#fb-rz-opp-hatch)" />
          <rect x="720" y="50" width="160" height="236" fill="url(#fb-rz-usd-hatch)" />

          {/* 5-Yard & 10-Yard Architectural Field Lines */}
          {Array.from({ length: 19 }, (_, idx) => {
            const yd = (idx + 1) * 5;
            const x = 80 + yd * 8;
            const isTen = yd % 10 === 0;
            const isFifty = yd === 50;
            return (
              <line
                key={`yl-${yd}`}
                x1={x}
                x2={x}
                y1="50"
                y2="286"
                stroke={
                  isFifty
                    ? 'rgba(255,255,255,0.56)'
                    : isTen
                    ? 'rgba(255,255,255,0.26)'
                    : 'rgba(255,255,255,0.1)'
                }
                strokeWidth={isFifty ? '1.75' : '1'}
              />
            );
          })}

          {/* Inner NCAA Hash Marks (every 2 yards) */}
          {Array.from({ length: 49 }, (_, i) => {
            const x = 88 + i * 16;
            return (
              <g key={`hash-${i}`} stroke="rgba(255,255,255,0.22)" strokeWidth="1">
                <line x1={x} x2={x} y1="118" y2="123" />
                <line x1={x} x2={x} y1="213" y2="218" />
              </g>
            );
          })}

          {/* 20-Yard Red Zone Boundary Rules */}
          <line x1="240" x2="240" y1="50" y2="286" stroke="#9CA3AF" strokeWidth="1.25" strokeDasharray="4 4" />
          <line x1="720" x2="720" y1="50" y2="286" stroke="#C8102E" strokeWidth="1.5" strokeDasharray="4 4" />

          {/* Yard Numbers Top & Bottom */}
          {yardNumbers.map((n) => {
            const x = 80 + n.yd * 8;
            return (
              <g key={`yn-${n.yd}`} fill="rgba(255,255,255,0.46)" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700">
                <text x={x} y="66" textAnchor="middle">{n.label}</text>
                <text x={x} y="278" textAnchor="middle">{n.label}</text>
              </g>
            );
          })}

          {/* Crisp White Field Sideline Perimeter */}
          <rect x="80" y="50" width="800" height="236" fill="none" stroke="rgba(255,255,255,0.62)" strokeWidth="1.5" />

          {/* Midfield TOP Territory Scrimmage Marker */}
          <line
            x1={scrimmageX}
            x2={scrimmageX}
            y1="50"
            y2="286"
            stroke="rgba(255,255,255,0.36)"
            strokeWidth="1.25"
            strokeDasharray="3 3"
          />

          {/* LEFT 20-YD CALLOUT: Opponent Red Zone Allowed */}
          <g transform="translate(90, 82)">
            <rect
              x="0"
              y="0"
              width="140"
              height="172"
              rx="4"
              fill="rgba(11, 11, 13, 0.94)"
              stroke="rgba(255, 255, 255, 0.16)"
              strokeWidth="1"
            />
            <rect x="0" y="0" width="140" height="3" rx="1" fill="#4B5563" />
            <text x="12" y="22" fill="#B4B4B4" fontFamily="var(--font-mono)" fontSize="9.5" fontWeight="700" letterSpacing="0.8">
              OPP RZ ALLOWED
            </text>
            <text x="12" y="58" fill="#FFFFFF" fontFamily="var(--font-monument)" fontSize="36" letterSpacing="0.8">
              {fmtPct(rz.oppTdPct)}
            </text>
            <text x="12" y="73" fill="rgba(255,255,255,0.62)" fontFamily="var(--font-mono)" fontSize="9.5">
              {`TD Rate (${fmtInt(rz.oppTd)}/${fmtInt(rz.oppAtt)})`}
            </text>

            {/* TD bar */}
            <rect x="12" y="84" width="116" height="6" rx="1.5" fill="rgba(255,255,255,0.12)" />
            <rect x="12" y="84" width={oppRzTdW} height="6" rx="1.5" fill="#6E737B" />

            {/* Score Rate bar */}
            <text x="12" y="110" fill="rgba(255,255,255,0.74)" fontFamily="var(--font-mono)" fontSize="9.5">
              {`Score: ${fmtPct(rz.oppScorePct)} (${fmtInt(rz.oppScores)}/${fmtInt(rz.oppAtt)})`}
            </text>
            <rect x="12" y="118" width="116" height="6" rx="1.5" fill="rgba(255,255,255,0.12)" />
            <rect x="12" y="118" width={oppRzScoreW} height="6" rx="1.5" fill="#B4B4B4" />

            <line x1="12" y1="140" x2="128" y2="140" stroke="rgba(255,255,255,0.12)" />
            <text x="12" y="157" fill="#B4B4B4" fontFamily="var(--font-mono)" fontSize="9" fontWeight="600">
              {`OPP 3RD: ${fmtPct(downs.oppThirdDownPct)}`}
            </text>
          </g>

          {/* RIGHT 20-YD CALLOUT: USD Red Zone Offense */}
          <g transform="translate(730, 82)">
            <rect
              x="0"
              y="0"
              width="140"
              height="172"
              rx="4"
              fill="rgba(11, 11, 13, 0.94)"
              stroke="rgba(173, 0, 0, 0.72)"
              strokeWidth="1.25"
            />
            <rect x="0" y="0" width="140" height="3" rx="1" fill="#AD0000" />
            <text x="12" y="22" fill="#FFFFFF" fontFamily="var(--font-mono)" fontSize="9.5" fontWeight="700" letterSpacing="0.8">
              USD RED ZONE
            </text>
            <text x="12" y="58" fill="#FFFFFF" fontFamily="var(--font-monument)" fontSize="36" letterSpacing="0.8">
              {fmtPct(rz.usdTdPct)}
            </text>
            <text x="12" y="73" fill="rgba(255,255,255,0.62)" fontFamily="var(--font-mono)" fontSize="9.5">
              {`TD Rate (${fmtInt(rz.usdTd)}/${fmtInt(rz.usdAtt)})`}
            </text>

            {/* TD bar */}
            <rect x="12" y="84" width="116" height="6" rx="1.5" fill="rgba(255,255,255,0.12)" />
            <rect x="12" y="84" width={usdRzTdW} height="6" rx="1.5" fill="#C8102E" />

            {/* Score Rate bar */}
            <text x="12" y="110" fill="rgba(255,255,255,0.78)" fontFamily="var(--font-mono)" fontSize="9.5">
              {`Score: ${fmtPct(rz.usdScorePct)} (${fmtInt(rz.usdScores)}/${fmtInt(rz.usdAtt)})`}
            </text>
            <rect x="12" y="118" width="116" height="6" rx="1.5" fill="rgba(255,255,255,0.12)" />
            <rect x="12" y="118" width={usdRzScoreW} height="6" rx="1.5" fill="#E5E7EB" />

            <line x1="12" y1="140" x2="128" y2="140" stroke="rgba(255,255,255,0.12)" />
            <text x="12" y="157" fill="#FFFFFF" fontFamily="var(--font-mono)" fontSize="9.5" fontWeight="700">
              {`${fmtNum(rz.pointsPerRedZoneTrip, 2)} PTS / RZ TRIP`}
            </text>
          </g>

          {/* CENTER YARDS PER PLAY LANE 1: USD OFFENSE (Coyote Red #AD0000 ->) */}
          <g transform="translate(264, 100)">
            <rect x="0" y="0" width="432" height="56" rx="4" fill="rgba(11, 11, 13, 0.88)" stroke="rgba(255,255,255,0.14)" />
            <text x="14" y="19" fill="#E5E7EB" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700" letterSpacing="0.8">
              USD YARDS PER PLAY →
            </text>
            <text x="418" y="19" textAnchor="end" fill="#FFFFFF" fontFamily="var(--font-mono)" fontSize="11" fontWeight="700">
              {`${fmtNum(eff.offYpp, 2)} YPP · ${fmtNum(eff.offYardsPerGame, 1)} YDS/GM`}
            </text>
            <rect x="14" y="30" width="404" height="14" rx="2" fill="rgba(255,255,255,0.08)" />
            <rect x="14" y="30" width={Math.min(392, offArrowLen)} height="14" rx="2" fill="#AD0000" />
            <polygon
              points={`${14 + Math.min(392, offArrowLen)},27 ${24 + Math.min(392, offArrowLen)},37 ${14 + Math.min(392, offArrowLen)},47`}
              fill="#C8102E"
            />
          </g>

          {/* CENTER YARDS PER PLAY LANE 2: OPPONENT ALLOWED (Brushed Pewter #4B5563 <-) */}
          <g transform="translate(264, 178)">
            <rect x="0" y="0" width="432" height="56" rx="4" fill="rgba(11, 11, 13, 0.88)" stroke="rgba(255,255,255,0.14)" />
            <text x="14" y="19" fill="#E5E7EB" fontFamily="var(--font-mono)" fontSize="11" fontWeight="700">
              {`${fmtNum(eff.defYpp, 2)} YPP · ${fmtNum(eff.defYardsPerGame, 1)} YDS/GM`}
            </text>
            <text x="418" y="19" textAnchor="end" fill="#9CA3AF" fontFamily="var(--font-mono)" fontSize="10" fontWeight="700" letterSpacing="0.8">
              ← OPPONENT ALLOWED
            </text>
            <rect x="14" y="30" width="404" height="14" rx="2" fill="rgba(255,255,255,0.08)" />
            <rect
              x={418 - Math.min(392, defArrowLen)}
              y="30"
              width={Math.min(392, defArrowLen)}
              height="14"
              rx="2"
              fill="#4B5563"
              stroke="#6E737B"
              strokeWidth="0.75"
            />
            <polygon
              points={`${418 - Math.min(392, defArrowLen)},27 ${408 - Math.min(392, defArrowLen)},37 ${418 - Math.min(392, defArrowLen)},47`}
              fill="#4B5563"
            />
          </g>

          {/* Bottom Sideline Summary Caption */}
          <text
            x="480"
            y="311"
            textAnchor="middle"
            fill="rgba(255,255,255,0.68)"
            fontFamily="var(--font-mono)"
            fontSize="10.5"
            letterSpacing="0.6"
          >
            {`3RD DOWN: USD ${fmtPct(downs.thirdDownPct)} vs OPP ${fmtPct(downs.oppThirdDownPct)}  ·  4TH DOWN: USD ${fmtPct(downs.fourthDownPct)} vs OPP ${fmtPct(downs.oppFourthDownPct)}  ·  SCORING OPP: ${fmtNum(rz.pointsPerScoringOpp, 2)} PTS`}
          </text>
        </svg>
      </div>

      {/* Down Conversions & Field Discipline Strip */}
      <div className="fb-field-telemetry">
        <div className="fb-field-stat">
          <div className="fb-field-stat__top">
            <span className="fb-field-stat__label">
              <StatTerm term="thirdDownPct" sport="football">
                3rd Down Conversions
              </StatTerm>
            </span>
            <span
              className={`fb-field-stat__delta ${
                isFiniteNum(downs.thirdDownDiff)
                  ? downs.thirdDownDiff >= 0
                    ? 'fb-num-pos'
                    : 'fb-num-neg'
                  : ''
              }`}
            >
              {fmtSigned(downs.thirdDownDiff, 1)}%
            </span>
          </div>
          <div className="fb-field-stat__pair">
            <span className="fb-field-stat__usd font-monument">{fmtPct(downs.thirdDownPct)}</span>
            <span className="fb-field-stat__opp">Opp {fmtPct(downs.oppThirdDownPct)}</span>
          </div>
          <div className="fb-mini-bars">
            <div className="fb-mini-bar-track">
              <div className="fb-mini-bar-fill fb-mini-bar-fill--usd" style={{ width: `${clampPct(downs.thirdDownPct)}%` }} />
            </div>
            <div className="fb-mini-bar-track">
              <div className="fb-mini-bar-fill fb-mini-bar-fill--opp" style={{ width: `${clampPct(downs.oppThirdDownPct)}%` }} />
            </div>
          </div>
        </div>

        <div className="fb-field-stat">
          <div className="fb-field-stat__top">
            <span className="fb-field-stat__label">
              <StatTerm term="fourthDownPct" sport="football">
                4th Down Conversions
              </StatTerm>
            </span>
            <span className="fb-field-stat__delta">Rate</span>
          </div>
          <div className="fb-field-stat__pair">
            <span className="fb-field-stat__usd font-monument">{fmtPct(downs.fourthDownPct)}</span>
            <span className="fb-field-stat__opp">Opp {fmtPct(downs.oppFourthDownPct)}</span>
          </div>
          <div className="fb-mini-bars">
            <div className="fb-mini-bar-track">
              <div className="fb-mini-bar-fill fb-mini-bar-fill--obsidian" style={{ width: `${clampPct(downs.fourthDownPct)}%` }} />
            </div>
            <div className="fb-mini-bar-track">
              <div className="fb-mini-bar-fill fb-mini-bar-fill--opp" style={{ width: `${clampPct(downs.oppFourthDownPct)}%` }} />
            </div>
          </div>
        </div>

        <div className="fb-field-stat">
          <div className="fb-field-stat__top">
            <span className="fb-field-stat__label">1st Downs / Game</span>
            <span className="fb-field-stat__delta">Drives</span>
          </div>
          <div className="fb-field-stat__pair">
            <span className="fb-field-stat__usd font-monument">{fmtNum(downs.firstDownsPerGame, 1)}</span>
            <span className="fb-field-stat__opp">Opp {fmtNum(downs.oppFirstDownsPerGame, 1)}</span>
          </div>
          <div className="fb-kpi-tile__meta">
            <StatTerm term="finishingDrives" sport="football">
              Finishing Drives
            </StatTerm>
            : <strong>{fmtNum(rz.pointsPerScoringOpp, 2)}</strong> pts / opp
          </div>
        </div>

        <div className="fb-field-stat">
          <div className="fb-field-stat__top">
            <span className="fb-field-stat__label">Penalty Yards / Game</span>
            <span className="fb-field-stat__delta">Yds/Gm</span>
          </div>
          <div className="fb-field-stat__pair">
            <span className="fb-field-stat__usd font-monument">{fmtNum(fc.penaltyYardsPerGame, 1)}</span>
            <span className="fb-field-stat__opp">Opp {fmtNum(fc.oppPenaltyYardsPerGame, 1)}</span>
          </div>
          <div className="fb-kpi-tile__meta">
            Penalties: <strong>{fmtNum(fc.penaltiesPerGame, 1)}</strong> / game
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * USD Coyotes Men's Football View.
 */
export default function FootballView({
  data,
  analytics,
  season,
  onSeasonChange, // eslint-disable-line no-unused-vars
  onSyncSport,
  onSelectGame,
  matchup,
  onSelectPlayer,
  activeSubTab = 'overview',
  onSubTabChange,
  onOpenGlossary, // eslint-disable-line no-unused-vars
}) {
  const [split, setSplit] = useState('all');
  const [scatterMode, setScatterMode] = useState('offense'); // 'offense' | 'control'
  const [trendMode, setTrendMode] = useState('epa'); // 'epa' | 'ypp'
  const [activeUnit, setActiveUnit] = useState('quarterbacks');
  const [localSubTab, setLocalSubTab] = useState(activeSubTab || 'overview');
  const { charlie } = useCharlieData();

  const currentSubTab = onSubTabChange ? activeSubTab || 'overview' : localSubTab;
  const handleSubTabChange = (nextTab) => {
    if (onSubTabChange) {
      onSubTabChange(nextTab);
    } else {
      setLocalSubTab(nextTab);
    }
  };

  // Use passed analytics for 'all' split when matching active season; otherwise compute split report
  const report = useMemo(() => {
    if (!data) return analytics || null;
    if (
      split === 'all' &&
      analytics &&
      (!season || String(analytics.season) === String(season))
    ) {
      return analytics;
    }
    return analyzeFootball(data, { season, split });
  }, [data, analytics, season, split]);

  const activeSeasonKey = season || report?.season || Object.keys(data?.seasons || {}).sort().reverse()[0] || '';

  // Fast raw player & headshot lookup from active season roster (ID match + normalized name fallback)
  const { headshotById, rawPlayerById, rawPlayerByName } = useMemo(() => {
    const hsById = new Map();
    const byId = new Map();
    const byName = new Map();
    const rawPlayers = data?.seasons?.[activeSeasonKey]?.players || [];
    for (const p of rawPlayers) {
      if (!p) continue;
      const idKeys = [p.id, p.playerId].filter(
        (k) => k !== null && k !== undefined && String(k).trim() !== ''
      );
      for (const k of idKeys) {
        const sk = String(k);
        byId.set(sk, p);
        if (p.headshot) hsById.set(sk, p.headshot);
      }
      const norm = normalizeName(p.name || p.fullName);
      if (norm && !byName.has(norm)) {
        byName.set(norm, p);
      }
    }
    return { headshotById: hsById, rawPlayerById: byId, rawPlayerByName: byName };
  }, [data, activeSeasonKey]);

  const summary = report?.summary || {};
  const record = summary.record || {};
  const confRecord = summary.conferenceRecord || {};
  const eff = summary.efficiency || {};
  const havoc = summary.havoc || {};
  const rz = summary.redZone || {};
  const downs = summary.downs || {};
  const turnovers = summary.turnovers || {};
  const pyth = summary.pythagorean || {};
  const fieldControl = summary.fieldControl || {};
  const passRunUsd = report?.passRun?.usd || {};
  const passRunOpp = report?.passRun?.opp || {};
  const gameLog = report?.gameLog || [];
  const upcomingGames = report?.upcomingGames || [];
  const players = report?.players || {};
  const insights = report?.insights || [];
  const momentum = report?.momentum || {};
  const splitsObj = report?.splits || {};

  // Prepare scatter plot rows — polarity: green wins, Coyote Red losses
  const scatterData = useMemo(
    () =>
      gameLog.map((g) => ({
        id: g.id,
        label: compactOpponentTag(g),
        opponent: g.opponent,
        dateDisplay: g.dateDisplay,
        result: g.result,
        scoreStr: `${g.result || ''} ${g.usdScore ?? '—'}–${g.oppScore ?? '—'}`,
        color: resultPolarityColor(g.result),
        offSuccessRate: g.metrics?.offSuccessRate,
        offExplosiveness: g.metrics?.offExplosiveness,
        offEpaPerPlay: g.metrics?.offEpaPerPlay,
        defEpaPerPlay: g.metrics?.defEpaPerPlay,
        netEpaPerPlay: g.metrics?.netEpaPerPlay,
        offYpp: g.metrics?.offYpp,
        defYpp: g.metrics?.defYpp,
        defHavocRate: g.metrics?.defHavocRate,
        totalYds: g.usd?.totalYds ?? 300,
        raw: g.raw,
      })),
    [gameLog]
  );

  // Prepare trend line rows from gameLog
  const trendData = useMemo(
    () =>
      gameLog.map((g, idx) => ({
        id: g.id,
        label: g.opponentAbbr || g.opponentShort || `G${idx + 1}`,
        opponent: g.opponent,
        dateDisplay: g.dateDisplay,
        result: g.result,
        scoreStr: `${g.result || ''} ${g.usdScore ?? '—'}–${g.oppScore ?? '—'}`,
        netEpaPerPlay: g.metrics?.netEpaPerPlay,
        netEpa3: g.rolling?.netEpa3,
        netYpp: g.metrics?.netYpp,
        netYpp3: g.rolling?.netYpp3,
        defHavocRate: g.metrics?.defHavocRate,
        raw: g.raw,
      })),
    [gameLog]
  );

  // Positional unit table definitions
  const unitConfig = useMemo(() => {
    const resolvePlayerMeta = (row) => {
      const idKey =
        row?.id != null && String(row.id).trim() !== ''
          ? String(row.id)
          : row?.playerId != null && String(row.playerId).trim() !== ''
          ? String(row.playerId)
          : '';
      const rawP =
        (idKey && rawPlayerById.get(idKey)) ||
        (row?.name ? rawPlayerByName.get(normalizeName(row.name)) : null) ||
        null;
      const headshot =
        row?.headshot ||
        (idKey && headshotById.get(idKey)) ||
        rawP?.headshot ||
        null;
      const jersey = row?.jersey ?? row?.number ?? rawP?.jersey ?? rawP?.number ?? null;
      const position = row?.position || rawP?.position || null;
      const year = row?.year || rawP?.year || null;
      return { headshot, jersey, position, year };
    };

    const playerCol = {
      key: 'name',
      label: 'Player',
      align: 'left',
      render: (_, row) => {
        const meta = resolvePlayerMeta(row);
        const cleanJersey =
          meta.jersey !== null && meta.jersey !== undefined && String(meta.jersey).trim() !== ''
            ? `#${String(meta.jersey).replace(/^#+/, '').trim()}`
            : null;
        const subMeta = [cleanJersey, meta.position, meta.year].filter(Boolean).join(' · ') || 'USD';
        return (
          <div className="fb-player-cell">
            <PlayerAvatar
              src={meta.headshot}
              name={row.name}
              jersey={meta.jersey}
              size={32}
              team="usd"
              className="fb-player-avatar"
            />
            <div className="fb-player-info">
              <div className="fb-player-name-row">
                <span className="fb-player-name">{row.name}</span>
                {onSelectPlayer && (
                  <span className="fb-player-cue" aria-hidden="true">
                    Profile →
                  </span>
                )}
              </div>
              <div className="fb-player-sub">{subMeta}</div>
            </div>
          </div>
        );
      },
    };

    const impactCol = {
      key: 'overallIndex',
      label: 'Impact',
      align: 'right',
      tooltip: 'Role-weighted Multi-Facet Impact Index (0–100)',
      accessor: (r) => r?.evaluation?.overallIndex ?? null,
      sortValue: (r) => (isFiniteNum(r?.evaluation?.overallIndex) ? r.evaluation.overallIndex : -1),
      csvFormat: (v) => (isFiniteNum(v) ? v.toFixed(1) : '—'),
      render: (v) => {
        if (!isFiniteNum(v)) return <span className="text-muted">—</span>;
        const pct = clampPct(v);
        const fillCls =
          v >= 72
            ? 'fb-impact-bar__fill--elite'
            : v >= 56
              ? 'fb-impact-bar__fill--solid'
              : 'fb-impact-bar__fill--muted';
        const scoreCls = v >= 72 ? 'fb-impact-score--elite' : '';
        return (
          <div className="fb-impact-cell" title={`Role Impact Index: ${v.toFixed(1)} / 100`}>
            <div className="fb-impact-bar" aria-hidden="true">
              <div className={`fb-impact-bar__fill ${fillCls}`} style={{ width: `${pct}%` }} />
            </div>
            <span className={`fb-impact-score ${scoreCls}`}>{v.toFixed(1)}</span>
          </div>
        );
      },
    };

    const tierCol = {
      key: 'evalTier',
      label: 'Tier',
      align: 'left',
      tooltip: 'Role-Adjusted Performance Tier',
      accessor: (r) => r?.evaluation?.tier || null,
      sortValue: (r) => TIER_RANK[r?.evaluation?.tier] ?? 0,
      csvFormat: (v) => v || '—',
      render: (v) => {
        if (!v) return <span className="text-muted">—</span>;
        return <span className={`fb-tier-badge ${tierBadgeClass(v)}`}>{v}</span>;
      },
    };

    const strengthCol = {
      key: 'topStrength',
      label: 'Top Strength',
      align: 'left',
      tooltip: 'Highest-Rated Unit Skill Pillar',
      accessor: (r) => r?.evaluation?.strengths?.[0]?.label || null,
      sortValue: (r) => r?.evaluation?.strengths?.[0]?.label || '',
      csvFormat: (v) => v || '—',
      render: (_, row) => {
        const top = row?.evaluation?.strengths?.[0];
        if (!top?.label) return <span className="text-muted">—</span>;
        const tip = [top.label, top.value, top.detail].filter(Boolean).join(' · ');
        return (
          <span className="fb-strength-chip" title={tip}>
            {top.label}
          </span>
        );
      },
    };

    return {
      quarterbacks: {
        rows: players.quarterbacks || [],
        defaultSort: { key: 'passYds', dir: 'desc' },
        caption: 'Quarterback Passing Accuracy, Efficiency & ANY/A',
        columns: [
          playerCol,
          impactCol,
          tierCol,
          strengthCol,
          { key: 'gp', label: 'GP', align: 'right', format: (v) => fmtInt(v) },
          {
            key: 'compAtt',
            label: 'Comp/Att',
            align: 'right',
            accessor: (r) => `${fmtInt(r.passComp)}/${fmtInt(r.passAtt)}`,
            sortValue: (r) => r.passAtt ?? 0,
          },
          { key: 'compPct', label: 'Comp%', align: 'right', format: (v) => fmtPct(v) },
          { key: 'passYds', label: 'Pass Yds', align: 'right', format: (v) => fmtInt(v) },
          { key: 'ypa', label: 'YPA', align: 'right', format: (v) => fmtNum(v, 2) },
          {
            key: 'tdInt',
            label: 'TD / INT',
            align: 'right',
            accessor: (r) => `${fmtInt(r.passTd)} / ${fmtInt(r.passInt)}`,
            sortValue: (r) => r.passTd ?? 0,
          },
          {
            key: 'anya',
            label: 'ANY/A',
            align: 'right',
            term: 'anya',
            format: (v) => fmtNum(v, 2),
          },
          {
            key: 'passEff',
            label: 'Pass Eff',
            align: 'right',
            term: 'passEfficiency',
            render: (v) => (
              <strong className={isFiniteNum(v) && v >= 145 ? 'fb-num-pos' : ''}>
                {fmtNum(v, 1)}
              </strong>
            ),
          },
        ],
      },
      rushers: {
        rows: players.rushers || [],
        defaultSort: { key: 'rushYds', dir: 'desc' },
        caption: 'Rushing Production, Yards per Carry & Workload Share',
        columns: [
          playerCol,
          impactCol,
          tierCol,
          strengthCol,
          { key: 'gp', label: 'GP', align: 'right', format: (v) => fmtInt(v) },
          { key: 'rushAtt', label: 'Att', align: 'right', format: (v) => fmtInt(v) },
          { key: 'rushYds', label: 'Rush Yds', align: 'right', format: (v) => fmtInt(v) },
          {
            key: 'ypc',
            label: 'YPC',
            align: 'right',
            term: 'ypc',
            render: (v) => (
              <strong className={isFiniteNum(v) && v >= 5.0 ? 'fb-num-pos' : ''}>
                {fmtNum(v, 2)}
              </strong>
            ),
          },
          { key: 'rushTd', label: 'Rush TD', align: 'right', format: (v) => fmtInt(v) },
          { key: 'rushLong', label: 'Long', align: 'right', format: (v) => (isFiniteNum(v) && v > 0 ? v : '—') },
          { key: 'rushYdsPerGame', label: 'Yds/Gm', align: 'right', format: (v) => fmtNum(v, 1) },
          { key: 'rushSharePct', label: 'Carry Share', align: 'right', term: 'carryShare', format: (v) => fmtPct(v) },
        ],
      },
      receivers: {
        rows: players.receivers || [],
        defaultSort: { key: 'recYds', dir: 'desc' },
        caption: 'Receiving Production, Yards per Catch & Yardage Share',
        columns: [
          playerCol,
          impactCol,
          tierCol,
          strengthCol,
          { key: 'gp', label: 'GP', align: 'right', format: (v) => fmtInt(v) },
          { key: 'receptions', label: 'Rec', align: 'right', format: (v) => fmtInt(v) },
          { key: 'recYds', label: 'Rec Yds', align: 'right', format: (v) => fmtInt(v) },
          {
            key: 'ypr',
            label: 'YPR',
            align: 'right',
            term: 'ypr',
            render: (v) => (
              <strong className={isFiniteNum(v) && v >= 13.0 ? 'fb-num-pos' : ''}>
                {fmtNum(v, 1)}
              </strong>
            ),
          },
          { key: 'recTd', label: 'Rec TD', align: 'right', format: (v) => fmtInt(v) },
          { key: 'recLong', label: 'Long', align: 'right', format: (v) => (isFiniteNum(v) && v > 0 ? v : '—') },
          { key: 'recYdsPerGame', label: 'Yds/Gm', align: 'right', format: (v) => fmtNum(v, 1) },
          { key: 'recYardSharePct', label: 'Yd Share', align: 'right', term: 'carryShare', format: (v) => fmtPct(v) },
        ],
      },
      havocLeaders: {
        rows: players.havocLeaders || [],
        defaultSort: { key: 'havocPlays', dir: 'desc' },
        caption: 'Defense — Tackles, Pass Rush, Coverage & Turnovers',
        columns: [
          playerCol,
          impactCol,
          tierCol,
          strengthCol,
          { key: 'gp', label: 'GP', align: 'right', format: (v) => fmtInt(v) },
          { key: 'tackles', label: 'Tkl', align: 'right', format: (v) => fmtInt(v), term: 'tackles' },
          {
            key: 'soloAst',
            label: 'Solo/Ast',
            align: 'right',
            term: 'tackles',
            accessor: (r) => `${fmtInt(r.solo)}/${fmtInt(r.astTackles)}`,
            sortValue: (r) => r.solo ?? 0,
            csvFormat: (_, r) => `${fmtInt(r.solo)}/${fmtInt(r.astTackles)}`,
          },
          { key: 'tfl', label: 'TFL', align: 'right', format: (v) => fmtNum(v, 1), term: 'tfl' },
          { key: 'sacks', label: 'Sacks', align: 'right', format: (v) => fmtNum(v, 1), term: 'sacks' },
          { key: 'qbh', label: 'QBH', align: 'right', format: (v) => fmtInt(v), term: 'qbh' },
          { key: 'defInt', label: 'INT', align: 'right', format: (v) => fmtInt(v), term: 'defInt' },
          { key: 'pbu', label: 'PBU', align: 'right', format: (v) => fmtInt(v), term: 'pbu' },
          { key: 'ff', label: 'FF', align: 'right', format: (v) => fmtInt(v), term: 'ff' },
          { key: 'fr', label: 'FR', align: 'right', format: (v) => fmtInt(v), term: 'fr' },
          {
            key: 'havocPlays',
            label: 'Havoc',
            align: 'right',
            term: 'havocRate',
            render: (v) => <strong className="fb-num-brand">{fmtNum(v, 1)}</strong>,
          },
          { key: 'havocSharePct', label: 'Share%', align: 'right', term: 'havocRate', format: (v) => fmtPct(v) },
        ],
      },
      specialTeams: {
        rows: players.specialTeams || [],
        defaultSort: { key: 'overallIndex', dir: 'desc' },
        caption: 'Special Teams — Placekicking, Punting & Returns',
        columns: [
          playerCol,
          impactCol,
          tierCol,
          strengthCol,
          { key: 'gp', label: 'GP', align: 'right', format: (v) => fmtInt(v) },
          {
            key: 'fgMadeAtt',
            label: 'FG M/A',
            align: 'right',
            term: 'fgKickPct',
            accessor: (r) => (isFiniteNum(r.fga) && r.fga > 0 ? `${fmtInt(r.fgm)}/${fmtInt(r.fga)}` : '—'),
            sortValue: (r) => (isFiniteNum(r.fga) && r.fga > 0 ? r.fgm ?? 0 : -1),
            csvFormat: (v) => v || '—',
          },
          {
            key: 'fgPct',
            label: 'FG%',
            align: 'right',
            term: 'fgKickPct',
            accessor: (r) => (isFiniteNum(r.fga) && r.fga > 0 && isFiniteNum(r.fgPct) ? r.fgPct : null),
            csvFormat: (v) => fmtPct(v),
            render: (v) =>
              isFiniteNum(v) ? (
                <strong className={v >= 80 ? 'fb-num-pos' : ''}>{fmtPct(v)}</strong>
              ) : (
                <span className="text-muted">—</span>
              ),
          },
          {
            key: 'fgLong',
            label: 'Long',
            align: 'right',
            tooltip: 'Longest Field Goal Made (or Punt Long for Punters)',
            accessor: (r) =>
              isFiniteNum(r.fgLong) && r.fgLong > 0
                ? r.fgLong
                : isFiniteNum(r.puntLong) && r.puntLong > 0
                  ? r.puntLong
                  : null,
            csvFormat: (_, r) =>
              isFiniteNum(r.fgLong) && r.fgLong > 0
                ? `${Math.round(r.fgLong)} FG`
                : isFiniteNum(r.puntLong) && r.puntLong > 0
                  ? `${Math.round(r.puntLong)} P`
                  : '—',
            render: (_, r) => {
              if (isFiniteNum(r.fgLong) && r.fgLong > 0) {
                return <span>{fmtInt(r.fgLong)}</span>;
              }
              if (isFiniteNum(r.puntLong) && r.puntLong > 0) {
                return (
                  <span title="Longest Punt (yards)">
                    {fmtInt(r.puntLong)}
                    <span className="fb-unit-sub">p</span>
                  </span>
                );
              }
              return <span className="text-muted">—</span>;
            },
          },
          {
            key: 'xpMadeAtt',
            label: 'XP M/A',
            align: 'right',
            term: 'fgKickPct',
            accessor: (r) => (isFiniteNum(r.xpa) && r.xpa > 0 ? `${fmtInt(r.xpm)}/${fmtInt(r.xpa)}` : '—'),
            sortValue: (r) => (isFiniteNum(r.xpa) && r.xpa > 0 ? r.xpm ?? 0 : -1),
            csvFormat: (v) => v || '—',
          },
          {
            key: 'punts',
            label: 'Punts',
            align: 'right',
            term: 'puntAvg',
            accessor: (r) => (isFiniteNum(r.punts) && r.punts > 0 ? r.punts : null),
            format: (v) => fmtInt(v),
          },
          {
            key: 'puntAvg',
            label: 'Punt Avg',
            align: 'right',
            term: 'puntAvg',
            accessor: (r) => (isFiniteNum(r.punts) && r.punts > 0 && isFiniteNum(r.puntAvg) ? r.puntAvg : null),
            csvFormat: (v) => fmtNum(v, 1),
            render: (v) =>
              isFiniteNum(v) ? (
                <strong className={v >= 43 ? 'fb-num-pos' : ''}>{fmtNum(v, 1)}</strong>
              ) : (
                <span className="text-muted">—</span>
              ),
          },
          {
            key: 'puntsIn20',
            label: 'In-20',
            align: 'right',
            term: 'in20',
            accessor: (r) => (isFiniteNum(r.punts) && r.punts > 0 ? r.puntsIn20 ?? 0 : null),
            format: (v) => fmtInt(v),
          },
          {
            key: 'returnYds',
            label: 'KR / PR Yds',
            align: 'right',
            term: 'returnYards',
            accessor: (r) => (isFiniteNum(r.returnYds) && r.returnYds > 0 ? r.returnYds : null),
            sortValue: (r) => (isFiniteNum(r.returnYds) && r.returnYds > 0 ? r.returnYds : -1),
            csvFormat: (_, r) =>
              (isFiniteNum(r.krYds) && r.krYds > 0) || (isFiniteNum(r.prYds) && r.prYds > 0)
                ? `${fmtInt(r.krYds || 0)} / ${fmtInt(r.prYds || 0)}`
                : '—',
            render: (_, r) => {
              const hasRet =
                (isFiniteNum(r.krYds) && r.krYds > 0) ||
                (isFiniteNum(r.prYds) && r.prYds > 0) ||
                (isFiniteNum(r.returnYds) && r.returnYds > 0);
              if (!hasRet) return <span className="text-muted">—</span>;
              return (
                <span title={`Total Return Yards: ${fmtInt(r.returnYds)}`}>
                  {fmtInt(r.krYds || 0)} / {fmtInt(r.prYds || 0)}
                </span>
              );
            },
          },
        ],
      },
    };
  }, [players, headshotById, rawPlayerById, rawPlayerByName, onSelectPlayer]);

  const currentUnit = unitConfig[activeUnit] || unitConfig.quarterbacks;

  // Game-by-game analytics ledger columns
  const ledgerColumns = useMemo(
    () => [
      {
        key: 'dateDisplay',
        label: 'Date',
        align: 'left',
        sortValue: (g) => g.date || g.dateDisplay || '',
        render: (_, g) => (
          <span className="font-mono" style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
            {formatShortDate(g.dateDisplay, g.date)}
          </span>
        ),
      },
      {
        key: 'opponent',
        label: 'Opponent',
        align: 'left',
        render: (_, g) => (
          <div className="fb-opp-cell">
            <span className={`fb-opp-loc ${g.location === 'home' ? 'fb-opp-loc--home' : ''}`}>
              {g.location === 'home' ? 'VS' : g.location === 'away' ? '@' : 'N'}
            </span>
            <div>
              <div className="fb-opp-name">
                {g.opponentRank && <span className="fb-rank-badge">#{g.opponentRank}</span>}
                {g.opponentShort || g.opponent}
              </div>
              {(() => {
                const tag = contestTag(
                  { ...g, isConference: g.conference, opponent: g.opponent },
                  'football',
                  charlie?.football
                );
                if (tag === 'NON-CONF') return null;
                return (
                  <div className="row-wrap" style={{ gap: '4px', marginTop: '2px' }}>
                    <span className="fb-micro-tag fb-micro-tag--brand">{tag}</span>
                  </div>
                );
              })()}
            </div>
          </div>
        ),
      },
      {
        key: 'pointDiff',
        label: 'Result',
        align: 'left',
        sortValue: (g) => g.pointDiff ?? -999,
        csvFormat: (_, g) => `${g.result || ''} ${g.usdScore ?? ''}–${g.oppScore ?? ''}`.trim(),
        render: (_, g) => (
          <div className="fb-score-cell">
            <span className={`result-badge result-badge--${g.result || 'U'}`}>
              {g.result || '—'}
            </span>
            <span>
              {g.usdScore ?? '—'}–{g.oppScore ?? '—'}
            </span>
          </div>
        ),
      },
      {
        key: 'lineScores',
        label: '4Q Line Score',
        align: 'left',
        sortable: false,
        csvFormat: (_, g) => {
          const usdQ = g.lineScores?.usd || [];
          const oppQ = g.lineScores?.opp || [];
          const periods = g.lineScores?.periods || [];
          if (!usdQ.length) return '—';
          return usdQ.map((pts, i) => `${periods[i] || `Q${i + 1}`}:${pts}-${oppQ[i] ?? ''}`).join(' | ');
        },
        render: (_, g) => {
          const usdQ = g.lineScores?.usd || [];
          const oppQ = g.lineScores?.opp || [];
          const periods = g.lineScores?.periods || [];
          if (!usdQ.length) return <span className="text-muted">—</span>;
          return (
            <div className="fb-quarter-strip" title="Top: USD · Bottom: Opponent">
              {usdQ.map((pts, i) => (
                <span key={periods[i] || i} className="fb-q-pill">
                  <span className="fb-q-pill__usd">{pts}</span>
                  <span className="fb-q-pill__opp">{oppQ[i] ?? '—'}</span>
                </span>
              ))}
            </div>
          );
        },
      },
      {
        key: 'netEpaPerPlay',
        label: 'Net EPA',
        align: 'right',
        accessor: (g) => g.metrics?.netEpaPerPlay,
        render: (v) => (
          <span className={isFiniteNum(v) ? (v >= 0 ? 'fb-num-pos' : 'fb-num-neg') : ''}>
            {fmtSigned(v, 3)}
          </span>
        ),
      },
      {
        key: 'offDefYpp',
        label: 'Off / Def YPP',
        align: 'right',
        accessor: (g) => `${fmtNum(g.metrics?.offYpp, 2)} / ${fmtNum(g.metrics?.defYpp, 2)}`,
        sortValue: (g) => g.metrics?.netYpp ?? -99,
      },
      {
        key: 'defHavocRate',
        label: 'Havoc%',
        align: 'right',
        accessor: (g) => g.metrics?.defHavocRate,
        format: (v) => fmtPct(v),
      },
      {
        key: 'redZone',
        label: 'Red Zone',
        align: 'right',
        accessor: (g) => {
          if (isFiniteNum(g.usd?.redZoneAtt) && g.usd.redZoneAtt > 0) {
            return `${fmtInt(g.usd.redZoneTd)}/${fmtInt(g.usd.redZoneAtt)} TD`;
          }
          return fmtPct(g.metrics?.redZoneTdPct);
        },
        sortValue: (g) => g.metrics?.redZoneTdPct ?? -1,
      },
      {
        key: 'turnoverMargin',
        label: 'TO Margin',
        align: 'right',
        accessor: (g) => g.metrics?.turnoverMargin,
        render: (v) => {
          if (!isFiniteNum(v)) return '—';
          if (v === 0) return <span className="text-muted">E</span>;
          return (
            <span className={v > 0 ? 'fb-num-pos' : 'fb-num-neg'}>
              {v > 0 ? `+${v}` : String(v)}
            </span>
          );
        },
      },
    ],
    [charlie]
  );

  // Havoc share math (Front-7 vs Secondary share of havoc plays)
  const f7Rate = isFiniteNum(havoc.front7HavocRate) ? havoc.front7HavocRate : 0;
  const secRate = isFiniteNum(havoc.secondaryHavocRate) ? havoc.secondaryHavocRate : 0;
  const totalRateSum = f7Rate + secRate;
  const f7BarPct = totalRateSum > 0 ? (f7Rate / totalRateSum) * 100 : 50;
  const secBarPct = totalRateSum > 0 ? 100 - f7BarPct : 50;

  // Pass vs Run share math
  const passPlayPct = clampPct(passRunUsd.passSharePlays);
  const rushPlayPct = isFiniteNum(passRunUsd.rushSharePlays)
    ? clampPct(passRunUsd.rushSharePlays)
    : Math.max(0, 100 - passPlayPct);
  const passYardPct = clampPct(passRunUsd.passShareYards);
  const rushYardPct = isFiniteNum(passRunUsd.rushShareYards)
    ? clampPct(passRunUsd.rushShareYards)
    : Math.max(0, 100 - passYardPct);
  const passLeverage =
    isFiniteNum(passRunUsd.passShareYards) && isFiniteNum(passRunUsd.passSharePlays)
      ? passRunUsd.passShareYards - passRunUsd.passSharePlays
      : null;

  const activeSplitLabel =
    SPLIT_OPTIONS.find((opt) => opt.value === split)?.label || 'All Games';
  const latestRolling = gameLog.length ? gameLog[gameLog.length - 1].rolling : null;
  const standing = report?.meta?.standing || data?.seasons?.[activeSeasonKey]?.record?.standing || null;

  const activeRosterCount = useMemo(() => {
    const unique = new Set();
    const groups = [
      players.quarterbacks,
      players.rushers,
      players.receivers,
      players.havocLeaders,
      players.specialTeams,
    ];
    for (const grp of groups) {
      for (const p of grp || []) {
        const key =
          p?.id != null && String(p.id).trim() !== ''
            ? String(p.id)
            : normalizeName(p?.name || p?.fullName);
        if (key) unique.add(key);
      }
    }
    return unique.size || (players.all || []).length;
  }, [players]);

  const nextGameBadge = useMemo(() => formatNextGameBadge(matchup), [matchup]);

  const subTabs = useMemo(
    () => [
      {
        id: 'overview',
        label: 'Overview',
        description:
          'Field position, red-zone execution, defensive pressure, passing vs. rushing balance, and season takeaways.',
      },
      {
        id: 'next-game',
        label: 'Next Game',
        badge: nextGameBadge,
        description:
          'Upcoming matchup comparison, projected win odds, positional matchups, and players to watch.',
      },
      {
        id: 'players',
        label: 'Players',
        badge: activeRosterCount,
        description:
          'Individual statistics and role ratings across Quarterbacks, Rushers, Receivers, Defense, and Special Teams.',
      },
      {
        id: 'games-trends',
        label: 'Games & Trends',
        badge: gameLog.length,
        description:
          'Per-game efficiency plots, rolling 3-game trends, full game results, and upcoming schedule.',
      },
      {
        id: 'season',
        label: 'Season',
        description: 'FCS playoff path, next-game matchup, storylines, and share cards.',
      },
    ],
    [nextGameBadge, activeRosterCount, gameLog.length]
  );

  if (!report) {
    return (
      <div className="sport-page theme-football fb-view">
        <div className="fb-empty-banner">
          <h3>Football Dataset Unavailable</h3>
          <p>Sync football data to load USD Coyotes season statistics.</p>
          {onSyncSport && (
            <button
              type="button"
              className="btn btn--primary btn--sm"
              style={{ marginTop: '12px' }}
              onClick={() => onSyncSport('football')}
            >
              <RefreshCw size={13} /> Sync Football Data
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="sport-page theme-football fb-view">
      {/* ================================================================
          1. HERO BANNER
         ================================================================ */}
      <section className="fb-hero" aria-label="USD Coyotes Men's Football Overview">
        <BrandMark
          variant="coyote-dark"
          decorative
          height={340}
          className="fb-hero__watermark"
        />

        <div className="fb-hero__inner">
          <div className="fb-hero__topbar">
            <div className="fb-hero__eyebrow">
              <BrandMark variant="mvfc" height={22} className="fb-hero__league-mark" />
              <span className="fb-hero__eyebrow-rule" aria-hidden="true" />
              <span>DAKOTADOME · VERMILLION, S.D.</span>
            </div>

            <div className="segmented segmented--dark fb-hero__splits" role="group" aria-label="Football Split Filter">
              {SPLIT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`segmented__btn ${split === opt.value ? 'segmented__btn--active' : ''}`}
                  onClick={() => setSplit(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="fb-hero__body">
            <div>
              <div className="fb-hero__title-row">
                <h1 className="fb-hero__title font-monument">Men&apos;s Football</h1>
                {standing && (
                  <span className="fb-hero__standing-pill">
                    <Award size={12} />
                    {standing}
                  </span>
                )}
              </div>
              <p className="fb-hero__lead">
                {report.label || `${activeSeasonKey} Season`} · <strong>{activeSplitLabel}</strong>{' '}
                ({fmtInt(record.games)} completed
                {upcomingGames.length > 0 ? `, ${upcomingGames.length} upcoming` : ''}) · Scoring{' '}
                <span className="tabular">{fmtNum(record.avgPf, 1)}</span> PPG while allowing{' '}
                <span className="tabular">{fmtNum(record.avgPa, 1)}</span> PPG
                {record.streak ? ` · Streak: ${record.streak}` : ''}
                {record.last5?.label ? ` · Last 5: ${record.last5.label}` : ''}.
              </p>
            </div>

            <div className="fb-hero__scoreboard">
              <div className="fb-hero__score-cell">
                <span className="fb-hero__score-label">
                  {split === 'all' ? 'Overall Record' : `${activeSplitLabel} Record`}
                </span>
                <span className="fb-hero__score-val font-monument">{record.label || '0-0'}</span>
                <span className="fb-hero__score-sub">
                  {isFiniteNum(record.winPct) ? `${(record.winPct * 100).toFixed(1)}% Win` : '—'}
                </span>
              </div>

              <div className="fb-hero__score-cell">
                <span className="fb-hero__score-label">MVFC Record</span>
                <span className="fb-hero__score-val font-monument">{confRecord.label || '0-0'}</span>
                <span className="fb-hero__score-sub">
                  {standing || (confRecord.games > 0 ? `${confRecord.games} league gms` : 'Non-conf split')}
                </span>
              </div>

              <div className="fb-hero__score-cell">
                <span className="fb-hero__score-label">Point Margin</span>
                <span
                  className={`fb-hero__score-val font-monument ${
                    isFiniteNum(record.avgDiff)
                      ? record.avgDiff >= 0
                        ? 'fb-hero__score-val--pos'
                        : 'fb-hero__score-val--neg'
                      : ''
                  }`}
                >
                  {fmtSigned(record.avgDiff, 1)}
                </span>
                <span className="fb-hero__score-sub">
                  {`PF ${fmtInt(record.pf)} · PA ${fmtInt(record.pa)}`}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================
          2. 6-KPI STRIP (Net EPA/Play Featured)
         ================================================================ */}
      <section className="fb-kpi-strip" aria-label="Football Key Performance Indicators">
        <div className="fb-kpi-tile kpi-tile--featured">
          <div className="fb-kpi-tile__head">
            <span className="fb-kpi-tile__label">
              <StatTerm term="netEpa" sport="football">
                Net EPA / Play
              </StatTerm>
            </span>
            <span className="fb-kpi-tile__delta fb-kpi-tile__delta--brand">Key Stat</span>
          </div>
          <div
            className={`fb-kpi-tile__value font-monument ${
              isFiniteNum(eff.netEpaPerPlay)
                ? eff.netEpaPerPlay >= 0
                  ? 'fb-kpi-tile__value--pos'
                  : 'fb-kpi-tile__value--neg'
                : ''
            }`}
          >
            {fmtSigned(eff.netEpaPerPlay, 3)}
          </div>
          <div className="fb-kpi-tile__meta">
            Off <strong>{fmtSigned(eff.offEpaPerPlay, 3)}</strong> · Def{' '}
            <strong>{fmtSigned(eff.defEpaPerPlay, 3)}</strong>
          </div>
        </div>

        <div className="fb-kpi-tile">
          <div className="fb-kpi-tile__head">
            <span className="fb-kpi-tile__label">
              <StatTerm term="ypp" sport="football">
                Off / Def YPP
              </StatTerm>
            </span>
            <span
              className={`fb-kpi-tile__delta ${
                isFiniteNum(eff.netYpp)
                  ? eff.netYpp >= 0
                    ? 'fb-num-pos'
                    : 'fb-num-neg'
                  : ''
              }`}
            >
              {fmtSigned(eff.netYpp, 2)}
            </span>
          </div>
          <div className="fb-kpi-tile__value font-monument">
            {fmtNum(eff.offYpp, 2)}
            <span className="fb-kpi-tile__slash">
              {' / '}
              {fmtNum(eff.defYpp, 2)}
            </span>
          </div>
          <div className="fb-kpi-tile__meta">
            <StatTerm term="successRate" sport="football">
              Success
            </StatTerm>{' '}
            <strong>{fmtPct(eff.offSuccessRate)}</strong> ·{' '}
            <StatTerm term="explosiveness" sport="football">
              Expl
            </StatTerm>{' '}
            <strong>{fmtNum(eff.offExplosiveness, 2)}x</strong>
          </div>
        </div>

        <div className="fb-kpi-tile">
          <div className="fb-kpi-tile__head">
            <span className="fb-kpi-tile__label">
              <StatTerm term="havocRate" sport="football">
                Def Havoc Rate
              </StatTerm>
            </span>
            <span className="fb-kpi-tile__delta">{fmtInt(havoc.totalHavocPlays)} Plays</span>
          </div>
          <div className="fb-kpi-tile__value font-monument">{fmtPct(havoc.defHavocRate)}</div>
          <div className="fb-kpi-tile__meta">
            Front-7 <strong>{fmtPct(havoc.front7HavocRate)}</strong> · Sec{' '}
            <strong>{fmtPct(havoc.secondaryHavocRate)}</strong>
          </div>
        </div>

        <div className="fb-kpi-tile">
          <div className="fb-kpi-tile__head">
            <span className="fb-kpi-tile__label">
              <StatTerm term="redZoneTdPct" sport="football">
                Red Zone TD%
              </StatTerm>
            </span>
            <span className="fb-kpi-tile__delta">{fmtPct(rz.usdScorePct)} Score</span>
          </div>
          <div className="fb-kpi-tile__value font-monument">{fmtPct(rz.usdTdPct)}</div>
          <div className="fb-kpi-tile__meta">
            <strong>
              {fmtInt(rz.usdTd)}/{fmtInt(rz.usdAtt)}
            </strong>{' '}
            TDs · Opp <strong>{fmtPct(rz.oppTdPct)}</strong>
          </div>
        </div>

        <div className="fb-kpi-tile">
          <div className="fb-kpi-tile__head">
            <span className="fb-kpi-tile__label">
              <StatTerm term="pythagorean" sport="football">
                Pythagorean Wins
              </StatTerm>
            </span>
            <span className="fb-kpi-tile__delta">
              <StatTerm term="luckDelta" sport="football">
                Luck
              </StatTerm>{' '}
              {fmtSigned(pyth.luckDelta, 2)}
            </span>
          </div>
          <div className="fb-kpi-tile__value font-monument">
            {fmtNum(pyth.expectedWins, 2)}
            <span className="fb-kpi-tile__slash">
              {' vs '}
              {fmtInt(pyth.actualWins)}W
            </span>
          </div>
          <div className="fb-kpi-tile__meta">
            TO-Adj Exp: <strong>{fmtNum(pyth.luckAdjustedWins, 2)}W</strong> (exp{' '}
            {pyth.exponent ?? 2.37})
          </div>
        </div>

        <div className="fb-kpi-tile">
          <div className="fb-kpi-tile__head">
            <span className="fb-kpi-tile__label">
              <StatTerm term="thirdDownPct" sport="football">
                3rd Down
              </StatTerm>{' '}
              &amp;{' '}
              <StatTerm term="top" sport="football">
                TOP
              </StatTerm>
            </span>
            <span className="fb-kpi-tile__delta">{fieldControl.avgTopFormatted || '—'}</span>
          </div>
          <div className="fb-kpi-tile__value font-monument">{fmtPct(downs.thirdDownPct)}</div>
          <div className="fb-kpi-tile__meta">
            Opp 3rd <strong>{fmtPct(downs.oppThirdDownPct)}</strong> · TOP{' '}
            <strong>{fmtPct(fieldControl.topSharePct)}</strong>
          </div>
        </div>
      </section>

      {/* ================================================================
          3. STICKY 4-TAB SPORT SUB-NAVIGATION
         ================================================================ */}
      <SportSubNav
        tabs={subTabs}
        activeTab={currentSubTab}
        onChange={handleSubTabChange}
        sportLabel="Men's Football"
      />

      {currentSubTab === 'season' && (
        <FootballSeason
          activeSeason={activeSeasonKey}
          football={charlie?.football}
          cards={charlie?.cards?.football || []}
          siteGames={data?.seasons?.[activeSeasonKey]?.games || []}
        />
      )}

      {/* ================================================================
          TAB 1: OVERVIEW
         ================================================================ */}
      {currentSubTab === 'overview' && (
        <>
          {gameLog.length === 0 ? (
            <div className="fb-empty-banner">
              <h3>No Completed Games in &ldquo;{activeSplitLabel}&rdquo; Split</h3>
              <p>
                Select <strong>All Games</strong> or switch seasons in the navigation bar to view
                completed football statistics.
              </p>
              {split !== 'all' && (
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  style={{ marginTop: '12px' }}
                  onClick={() => setSplit('all')}
                >
                  Show All Games
                </button>
              )}
            </div>
          ) : (
            <>
              {/* 100-Yard Field & Red-Zone Diagram */}
              <GridironFieldVisualizer summary={summary} />

              {/* Defensive Pressure & Turnovers + Passing vs. Rushing Balance */}
              <section className="fb-trench-grid" aria-label="Defensive Pressure and Passing vs. Rushing Balance">
                {/* Column 1: Defensive Pressure & Turnovers */}
                <div className="panel fb-havoc-panel">
                  <div className="panel__header" style={{ marginBottom: 0 }}>
                    <div>
                      <div className="kicker">Defense</div>
                      <h2 className="panel__title">Defensive Pressure &amp; Turnovers</h2>
                      <p className="panel__subtitle">
                        How often USD disrupts plays at the line of scrimmage or in coverage, plus
                        season turnover margin.
                      </p>
                    </div>
                    <div className="row-wrap">
                      <span className="tag tag--brand">
                        {fmtPct(havoc.defHavocRate)}{' '}
                        <StatTerm term="havocRate" sport="football">
                          Havoc
                        </StatTerm>
                      </span>
                      {isFiniteNum(havoc.offHavocAllowedRate) && (
                        <span className="tag">Allowed {fmtPct(havoc.offHavocAllowedRate)}</span>
                      )}
                    </div>
                  </div>

                  <div className="fb-havoc-bar-block">
                    <div className="fb-havoc-bar-labels">
                      <span>
                        <strong className="fb-label-brand">
                          <StatTerm term="front7Havoc" sport="football">
                            Front-7
                          </StatTerm>
                        </strong>{' '}
                        {fmtPct(havoc.front7HavocRate)} ({fmtNum(f7BarPct, 0)}% share)
                      </span>
                      <span>
                        <strong className="fb-label-obsidian">
                          <StatTerm term="secondaryHavoc" sport="football">
                            Secondary
                          </StatTerm>
                        </strong>{' '}
                        {fmtPct(havoc.secondaryHavocRate)} ({fmtNum(secBarPct, 0)}% share)
                      </span>
                    </div>
                    <div className="fb-stacked-bar" aria-label="Front-7 vs Secondary Disruption Split">
                      <div
                        className="fb-stacked-bar__seg fb-stacked-bar__seg--front7"
                        style={{ width: `${f7BarPct}%` }}
                      >
                        {f7BarPct >= 22 ? `Front-7 · ${fmtPct(havoc.front7HavocRate)}` : ''}
                      </div>
                      <div
                        className="fb-stacked-bar__seg fb-stacked-bar__seg--secondary"
                        style={{ width: `${secBarPct}%` }}
                      >
                        {secBarPct >= 22 ? `Secondary · ${fmtPct(havoc.secondaryHavocRate)}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="fb-havoc-counts">
                    <div className="fb-count-box">
                      <div className="fb-count-box__val font-monument">{fmtCompact(havoc.sacks)}</div>
                      <div className="fb-count-box__lbl">
                        <StatTerm term="sacks" sport="football">
                          Sacks
                        </StatTerm>
                      </div>
                    </div>
                    <div className="fb-count-box">
                      <div className="fb-count-box__val font-monument">{fmtCompact(havoc.tfl)}</div>
                      <div className="fb-count-box__lbl">
                        <StatTerm term="tfl" sport="football">
                          TFL
                        </StatTerm>
                      </div>
                    </div>
                    <div className="fb-count-box">
                      <div className="fb-count-box__val font-monument">{fmtInt(havoc.interceptions)}</div>
                      <div className="fb-count-box__lbl">
                        <StatTerm term="defInt" sport="football">
                          INT
                        </StatTerm>
                      </div>
                    </div>
                    <div className="fb-count-box">
                      <div className="fb-count-box__val font-monument">{fmtInt(havoc.pbu)}</div>
                      <div className="fb-count-box__lbl">
                        <StatTerm term="pbu" sport="football">
                          PBU
                        </StatTerm>
                      </div>
                    </div>
                    <div className="fb-count-box">
                      <div className="fb-count-box__val font-monument">{fmtInt(havoc.forcedFumbles)}</div>
                      <div className="fb-count-box__lbl">
                        <StatTerm term="ff" sport="football">
                          FF
                        </StatTerm>
                      </div>
                    </div>
                  </div>

                  {/* Turnover Margin Card */}
                  <div
                    className={`fb-turnover-card ${
                      isFiniteNum(turnovers.margin) && turnovers.margin < 0
                        ? 'fb-turnover-card--neg'
                        : ''
                    }`}
                  >
                    <div
                      className={`fb-turnover-card__big font-monument ${
                        isFiniteNum(turnovers.margin)
                          ? turnovers.margin >= 0
                            ? 'fb-turnover-card__big--pos'
                            : 'fb-turnover-card__big--neg'
                          : ''
                      }`}
                    >
                      {isFiniteNum(turnovers.margin)
                        ? `${turnovers.margin > 0 ? '+' : ''}${turnovers.margin}`
                        : '—'}
                    </div>
                    <div className="fb-turnover-card__meta">
                      <span className="fb-turnover-card__title">
                        <Shield size={11} style={{ verticalAlign: '-1px', marginRight: '5px' }} />
                        <StatTerm term="turnoverMargin" sport="football">
                          Turnover Margin &amp; Ball Security
                        </StatTerm>
                      </span>
                      <div className="fb-turnover-card__row">
                        <span>
                          Takeaways: <strong>{fmtInt(turnovers.takeaways)}</strong>
                        </span>
                        <span>
                          Giveaways: <strong>{fmtInt(turnovers.giveaways)}</strong>
                        </span>
                        <span>
                          Per Gm: <strong>{fmtSigned(turnovers.marginPerGame, 2)}</strong>
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Column 2: Passing vs. Rushing Balance */}
                <div className="panel fb-identity-panel">
                  <div className="panel__header" style={{ marginBottom: 0 }}>
                    <div>
                      <div className="kicker">Offense</div>
                      <h2 className="panel__title">Passing vs. Rushing Balance</h2>
                      <p className="panel__subtitle">
                        Play-call split, share of total yardage gained through the air and on the
                        ground, and efficiency by phase.
                      </p>
                    </div>
                    {passLeverage !== null && (
                      <span className="tag">
                        Pass Yardage Lift {fmtSigned(passLeverage, 1)}%
                      </span>
                    )}
                  </div>

                  <div className="fb-dual-share">
                    <div className="fb-share-row">
                      <div className="fb-share-row__head">
                        <span className="fb-share-row__title">Play Share</span>
                        <span>
                          Pass {fmtPct(passRunUsd.passSharePlays)} ({fmtInt(passRunUsd.passAtt)}) · Rush{' '}
                          {fmtPct(passRunUsd.rushSharePlays)} ({fmtInt(passRunUsd.rushAtt)})
                        </span>
                      </div>
                      <div className="fb-stacked-bar">
                        <div
                          className="fb-stacked-bar__seg fb-stacked-bar__seg--pass"
                          style={{ width: `${passPlayPct}%` }}
                        >
                          {passPlayPct >= 18 ? `PASS ${fmtPct(passRunUsd.passSharePlays)}` : ''}
                        </div>
                        <div
                          className="fb-stacked-bar__seg fb-stacked-bar__seg--rush"
                          style={{ width: `${rushPlayPct}%` }}
                        >
                          {rushPlayPct >= 18 ? `RUN ${fmtPct(passRunUsd.rushSharePlays)}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="fb-share-row">
                      <div className="fb-share-row__head">
                        <span className="fb-share-row__title">Yardage Share</span>
                        <span>
                          Pass {fmtPct(passRunUsd.passShareYards)} ({fmtInt(passRunUsd.passYds)} yds) ·
                          Rush {fmtPct(passRunUsd.rushShareYards)} ({fmtInt(passRunUsd.rushYds)} yds)
                        </span>
                      </div>
                      <div className="fb-stacked-bar">
                        <div
                          className="fb-stacked-bar__seg fb-stacked-bar__seg--pass"
                          style={{ width: `${passYardPct}%` }}
                        >
                          {passYardPct >= 18 ? `PASS ${fmtPct(passRunUsd.passShareYards)}` : ''}
                        </div>
                        <div
                          className="fb-stacked-bar__seg fb-stacked-bar__seg--rush"
                          style={{ width: `${rushYardPct}%` }}
                        >
                          {rushYardPct >= 18 ? `RUN ${fmtPct(passRunUsd.rushShareYards)}` : ''}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="fb-phase-grid">
                    <div className="fb-phase-card fb-phase-card--pass">
                      <div className="fb-phase-card__head">
                        <div>
                          <div className="kicker">
                            <StatTerm term="passEfficiency" sport="football">
                              Pass Efficiency
                            </StatTerm>
                          </div>
                          <div className="fb-phase-card__title">Passing Game</div>
                        </div>
                        <div className="fb-phase-card__primary font-monument">
                          {fmtNum(passRunUsd.passEfficiency, 1)}
                        </div>
                      </div>
                      <div className="fb-phase-stats">
                        <div>
                          <div className="fb-phase-stat__lbl">
                            <StatTerm term="anya" sport="football">
                              ANY/A
                            </StatTerm>
                          </div>
                          <div className="fb-phase-stat__val">{fmtNum(passRunUsd.anya, 2)}</div>
                        </div>
                        <div>
                          <div className="fb-phase-stat__lbl">
                            <StatTerm term="compPct" sport="football">
                              Comp%
                            </StatTerm>
                          </div>
                          <div className="fb-phase-stat__val">{fmtPct(passRunUsd.compPct)}</div>
                        </div>
                        <div>
                          <div className="fb-phase-stat__lbl">
                            <StatTerm term="ypa" sport="football">
                              Pass YPA
                            </StatTerm>
                          </div>
                          <div className="fb-phase-stat__val">{fmtNum(passRunUsd.passYpa, 2)}</div>
                        </div>
                        <div>
                          <div className="fb-phase-stat__lbl">
                            <StatTerm term="defInt" sport="football">
                              TD / INT
                            </StatTerm>
                          </div>
                          <div className="fb-phase-stat__val">
                            {fmtInt(passRunUsd.passTd)} / {fmtInt(passRunUsd.passInt)}
                          </div>
                        </div>
                      </div>
                      <div className="fb-phase-card__opp">
                        {fmtNum(passRunUsd.passYardsPerGame, 1)} yds/gm · Opp Allowed:{' '}
                        {fmtNum(passRunOpp.passYpa, 2)} YPA ({fmtNum(passRunOpp.passEfficiency, 1)} eff)
                      </div>
                    </div>

                    <div className="fb-phase-card fb-phase-card--rush">
                      <div className="fb-phase-card__head">
                        <div>
                          <div className="kicker">
                            <StatTerm term="ypc" sport="football">
                              Yards per Carry
                            </StatTerm>
                          </div>
                          <div className="fb-phase-card__title">Rushing Game</div>
                        </div>
                        <div className="fb-phase-card__primary font-monument">
                          {fmtNum(passRunUsd.rushYpc, 2)}
                          <span className="fb-phase-card__unit"> YPC</span>
                        </div>
                      </div>
                      <div className="fb-phase-stats">
                        <div>
                          <div className="fb-phase-stat__lbl">Yds / Game</div>
                          <div className="fb-phase-stat__val">{fmtNum(passRunUsd.rushYardsPerGame, 1)}</div>
                        </div>
                        <div>
                          <div className="fb-phase-stat__lbl">Rush TDs</div>
                          <div className="fb-phase-stat__val">{fmtInt(passRunUsd.rushTd)}</div>
                        </div>
                        <div>
                          <div className="fb-phase-stat__lbl">Total Yards</div>
                          <div className="fb-phase-stat__val">{fmtInt(passRunUsd.rushYds)}</div>
                        </div>
                        <div>
                          <div className="fb-phase-stat__lbl">Carries</div>
                          <div className="fb-phase-stat__val">{fmtInt(passRunUsd.rushAtt)}</div>
                        </div>
                      </div>
                      <div className="fb-phase-card__opp">
                        Opp Allowed: {fmtNum(passRunOpp.rushYpc, 2)} YPC (
                        {fmtNum(passRunOpp.rushYardsPerGame, 1)} yds/gm)
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}

          {/* Key Season Takeaways */}
          {insights.length > 0 && (
            <section aria-label="Season Takeaways">
              <div className="section-header">
                <div className="section-header__left">
                  <span className="kicker">Season Summary</span>
                  <h2 className="section-title">Season Takeaways</h2>
                  <p className="section-header__desc">
                    Key strengths, efficiency margins, and areas to watch from the{' '}
                    {report.label || `${activeSeasonKey} Season`} ({activeSplitLabel}).
                  </p>
                </div>
                <span className="tag">{insights.length} Takeaways</span>
              </div>

              <div className="grid-3">
                {insights.map((ins, idx) => (
                  <InsightCard key={ins.id || idx} insight={ins} sport="football" />
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* ================================================================
          TAB 2: NEXT GAME
         ================================================================ */}
      {currentSubTab === 'next-game' && (
        matchup?.available ? (
          <NextGameScout
            matchup={matchup}
            sport="football"
            onSelectPlayer={onSelectPlayer}
            onOpenGame={onSelectGame}
          />
        ) : (
          <section className="fb-empty-banner" aria-label="No Upcoming Matchup">
            <h3>No Upcoming Matchup Available</h3>
            <p>
              There is no scheduled matchup preview for {report.label || activeSeasonKey}. Review
              completed game results or team overview stats below.
            </p>
            <div className="fb-empty-actions">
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

      {/* ================================================================
          TAB 3: PLAYERS (5-UNIT EXPLORER)
         ================================================================ */}
      {currentSubTab === 'players' && (
        <section aria-label="Player Statistics by Unit">
          <div className="section-header">
            <div className="section-header__left">
              <span className="kicker">Roster &amp; Position Groups</span>
              <h2 className="section-title">Player Statistics by Unit</h2>
              <p className="section-header__desc">
                Compare individual production, role impact scores (0–100), and performance tiers
                across all five units. Select any player for their full profile and game log.
              </p>
            </div>
            {split !== 'all' && (
              <span className="tag">Season Cumulative Roster Totals</span>
            )}
          </div>

          <div className="fb-unit-tabs">
            <div className="fb-unit-tab-group" role="tablist" aria-label="Football Positional Units">
              {UNIT_TABS.map((tab) => {
                const count = (players[tab.key] || []).length;
                const isActive = activeUnit === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`fb-unit-tab ${isActive ? 'fb-unit-tab--active' : ''}`}
                    onClick={() => setActiveUnit(tab.key)}
                  >
                    <span>{tab.label}</span>
                    <span className="fb-unit-tab__count">{count}</span>
                  </button>
                );
              })}
            </div>
            {onSelectPlayer && (
              <span className="fb-click-hint">Select any player to view full profile</span>
            )}
          </div>

          <StatTable
            key={`${activeSeasonKey}-${activeUnit}`}
            sport="football"
            columns={currentUnit.columns}
            rows={currentUnit.rows}
            defaultSort={currentUnit.defaultSort}
            searchKeys={['name', 'position', 'jersey', 'year', 'evaluation.tier']}
            searchPlaceholder={`Filter ${UNIT_TABS.find((t) => t.key === activeUnit)?.label || 'players'}…`}
            caption={currentUnit.caption}
            exportFileName={`usd-football-${activeSeasonKey}-${activeUnit}.csv`}
            highlightTopN={3}
            onRowClick={onSelectPlayer ? (row) => onSelectPlayer?.(row) : undefined}
            emptyMessage="No player statistics recorded for this positional unit."
          />
        </section>
      )}

      {/* ================================================================
          TAB 4: GAMES & TRENDS
         ================================================================ */}
      {currentSubTab === 'games-trends' && (
        <>
          {gameLog.length === 0 ? (
            <div className="fb-empty-banner">
              <h3>No Completed Games in &ldquo;{activeSplitLabel}&rdquo; Split</h3>
              <p>
                Select <strong>All Games</strong> or switch seasons in the navigation bar to view
                game charts and results.
              </p>
              {split !== 'all' && (
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  style={{ marginTop: '12px' }}
                  onClick={() => setSplit('all')}
                >
                  Show All Games
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Game Efficiency Quadrant (ScatterPlot) */}
              <section className="panel" aria-label="Game Efficiency Quadrant">
                <div className="panel__header">
                  <div>
                    <div className="kicker">Game-by-Game Efficiency</div>
                    <h2 className="panel__title">Game Efficiency Quadrant</h2>
                    <p className="panel__subtitle">
                      {scatterMode === 'offense'
                        ? 'Compares how often USD stays on schedule (Success Rate) against big-play output (Explosiveness) in each game. Select any point to open the box score.'
                        : 'Compares Offensive EPA/Play against Defensive EPA/Play Allowed (lower defensive EPA is better). Games in the bottom-right show strong play on both sides.'}
                    </p>
                  </div>

                  <div className="segmented" role="group" aria-label="Scatter Quadrant Mode">
                    <button
                      type="button"
                      className={`segmented__btn ${scatterMode === 'offense' ? 'segmented__btn--active' : ''}`}
                      onClick={() => setScatterMode('offense')}
                    >
                      Offensive Profile
                    </button>
                    <button
                      type="button"
                      className={`segmented__btn ${scatterMode === 'control' ? 'segmented__btn--active' : ''}`}
                      onClick={() => setScatterMode('control')}
                    >
                      Offense vs. Defense
                    </button>
                  </div>
                </div>

                {scatterMode === 'offense' ? (
                  <ScatterPlot
                    data={scatterData}
                    xKey="offSuccessRate"
                    yKey="offExplosiveness"
                    labelKey="label"
                    sizeKey="totalYds"
                    colorKey="color"
                    defaultColor="#AD0000"
                    xLabel="Offensive Success Rate (%)"
                    yLabel="Explosiveness Index (1.00 = FCS Avg)"
                    xFormat={(v) => `${v.toFixed(0)}%`}
                    yFormat={(v) => `${v.toFixed(2)}x`}
                    xBenchmark={42}
                    yBenchmark={1.0}
                    quadrants={{
                      topRight: 'Explosive & Consistent',
                      topLeft: 'Big-Play Driven',
                      bottomRight: 'Steady Drives',
                      bottomLeft: 'Stalled Drives',
                    }}
                    height={360}
                    showLabels
                    onPointClick={(pt) => onSelectGame?.(pt?.raw || pt)}
                    renderTooltip={(pt) => (
                      <>
                        <div className="chart-tooltip__title">
                          {pt.opponent} · {pt.scoreStr}
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Off Success Rate</span>
                          <span className="chart-tooltip__val">{fmtPct(pt.offSuccessRate)}</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Explosiveness</span>
                          <span className="chart-tooltip__val">{fmtNum(pt.offExplosiveness, 2)}x</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Off / Def YPP</span>
                          <span className="chart-tooltip__val">
                            {fmtNum(pt.offYpp, 2)} / {fmtNum(pt.defYpp, 2)}
                          </span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Net EPA / Play</span>
                          <span className="chart-tooltip__val">{fmtSigned(pt.netEpaPerPlay, 3)}</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Def Havoc%</span>
                          <span className="chart-tooltip__val">{fmtPct(pt.defHavocRate)}</span>
                        </div>
                      </>
                    )}
                  />
                ) : (
                  <ScatterPlot
                    data={scatterData}
                    xKey="offEpaPerPlay"
                    yKey="defEpaPerPlay"
                    labelKey="label"
                    sizeKey="totalYds"
                    colorKey="color"
                    defaultColor="#AD0000"
                    xLabel="Offensive EPA / Play (+ is Better)"
                    yLabel="Defensive EPA / Play Allowed (Lower is Better)"
                    xFormat={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`}
                    yFormat={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`}
                    xBenchmark={0}
                    yBenchmark={0}
                    quadrants={{
                      bottomRight: 'Strong Offense & Defense',
                      topRight: 'High-Scoring Shootout',
                      bottomLeft: 'Defensive Battle',
                      topLeft: 'Tough Outing',
                    }}
                    height={360}
                    showLabels
                    onPointClick={(pt) => onSelectGame?.(pt?.raw || pt)}
                    renderTooltip={(pt) => (
                      <>
                        <div className="chart-tooltip__title">
                          {pt.opponent} · {pt.scoreStr}
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Off EPA / Play</span>
                          <span className="chart-tooltip__val">{fmtSigned(pt.offEpaPerPlay, 3)}</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Def EPA Allowed</span>
                          <span className="chart-tooltip__val">{fmtSigned(pt.defEpaPerPlay, 3)}</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Net EPA / Play</span>
                          <span className="chart-tooltip__val">{fmtSigned(pt.netEpaPerPlay, 3)}</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Off / Def YPP</span>
                          <span className="chart-tooltip__val">
                            {fmtNum(pt.offYpp, 2)} / {fmtNum(pt.defYpp, 2)}
                          </span>
                        </div>
                      </>
                    )}
                  />
                )}

                <div className="fb-quadrant-meta">
                  <div className="fb-legend-row">
                    <span className="fb-legend-item">
                      <span className="fb-legend-dot" style={{ background: CHART_POSITIVE }} />
                      Win
                    </span>
                    <span className="fb-legend-item">
                      <span className="fb-legend-dot" style={{ background: CHART_NEGATIVE }} />
                      Loss
                    </span>
                    <span className="fb-legend-item">Bubble size = USD Total Yards</span>
                  </div>
                  <span className="kicker">Select any game for scoring plays &amp; box scores</span>
                </div>

                {/* Situational Split Comparison Bar */}
                {split === 'all' && (
                  <div className="fb-split-matrix">
                    {[
                      { key: 'home', title: 'DakotaDome (Home)' },
                      { key: 'away', title: 'Road (Away)' },
                      { key: 'conference', title: 'MVFC Play' },
                      { key: 'nonConference', title: 'Non-Conference' },
                    ].map(({ key, title }) => {
                      const sp = splitsObj[key];
                      return (
                        <div key={key} className="fb-split-card">
                          <div className="fb-split-card__head">
                            <span>{title}</span>
                            <span>{sp?.games ? `${sp.games}G` : '0G'}</span>
                          </div>
                          <div className="fb-split-card__rec font-monument">{sp?.label || '0-0'}</div>
                          <div className="fb-split-card__sub">
                            Net EPA {fmtSigned(sp?.netEpaPerPlay, 3)} · Net YPP {fmtSigned(sp?.netYpp, 2)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Season Efficiency Trend (TrendLineChart) */}
              <section className="panel" aria-label="Season Efficiency Trend">
                <div className="panel__header">
                  <div>
                    <div className="kicker">Season Progression</div>
                    <h2 className="panel__title">Season Efficiency Trend</h2>
                    <p className="panel__subtitle">
                      Tracks per-game efficiency alongside a 3-game rolling average relative to an
                      even baseline. Select any game to open the box score.
                    </p>
                  </div>

                  <div className="row-wrap">
                    {latestRolling && (
                      <span className="tag">
                        L3 EPA {fmtSigned(latestRolling.netEpa3, 3)} · L3 YPP{' '}
                        {fmtSigned(latestRolling.netYpp3, 2)}
                      </span>
                    )}
                    {momentum?.netEpaTrend?.n >= 3 && (
                      <span
                        className={`tag ${
                          momentum.netEpaTrend.slope >= 0 ? 'tag--positive' : 'tag--negative'
                        }`}
                      >
                        Trend {fmtSigned(momentum.netEpaTrend.slope, 3)}/gm
                      </span>
                    )}
                    <div className="segmented" role="group" aria-label="Trend Metric Mode">
                      <button
                        type="button"
                        className={`segmented__btn ${trendMode === 'epa' ? 'segmented__btn--active' : ''}`}
                        onClick={() => setTrendMode('epa')}
                      >
                        Net EPA/Play
                      </button>
                      <button
                        type="button"
                        className={`segmented__btn ${trendMode === 'ypp' ? 'segmented__btn--active' : ''}`}
                        onClick={() => setTrendMode('ypp')}
                      >
                        Net Yards/Play
                      </button>
                    </div>
                  </div>
                </div>

                {trendMode === 'epa' ? (
                  <TrendLineChart
                    data={trendData}
                    xKey="label"
                    series={[
                      { key: 'netEpaPerPlay', label: 'Game Net EPA/Play', color: 'var(--chart-series-1, #AD0000)', area: true },
                      { key: 'netEpa3', label: '3-Gm Rolling Net EPA', color: 'var(--chart-series-2, #14161A)', dashed: true },
                    ]}
                    yLabel="Net EPA / Play"
                    yFormat={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`}
                    referenceLine={{ value: 0, label: 'Even (0.00)', color: 'var(--chart-series-3, #6E737B)' }}
                    height={300}
                    showDots
                    onPointClick={(row) => onSelectGame?.(row?.raw || row)}
                    renderTooltip={(row) => (
                      <>
                        <div className="chart-tooltip__title">
                          {row.opponent} · {row.scoreStr}
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Game Net EPA</span>
                          <span className="chart-tooltip__val">{fmtSigned(row.netEpaPerPlay, 3)}</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">3-Gm Rolling EPA</span>
                          <span className="chart-tooltip__val">{fmtSigned(row.netEpa3, 3)}</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Game Net YPP</span>
                          <span className="chart-tooltip__val">{fmtSigned(row.netYpp, 2)}</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">3-Gm Rolling YPP</span>
                          <span className="chart-tooltip__val">{fmtSigned(row.netYpp3, 2)}</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Def Havoc%</span>
                          <span className="chart-tooltip__val">{fmtPct(row.defHavocRate)}</span>
                        </div>
                      </>
                    )}
                  />
                ) : (
                  <TrendLineChart
                    data={trendData}
                    xKey="label"
                    series={[
                      { key: 'netYpp', label: 'Game Net YPP', color: 'var(--chart-series-1, #AD0000)', area: true },
                      { key: 'netYpp3', label: '3-Gm Rolling Net YPP', color: 'var(--chart-series-3, #6E737B)', dashed: true },
                    ]}
                    yLabel="Net Yards / Play"
                    yFormat={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`}
                    referenceLine={{ value: 0, label: 'Even (0.0)', color: 'var(--chart-series-3, #6E737B)' }}
                    height={300}
                    showDots
                    onPointClick={(row) => onSelectGame?.(row?.raw || row)}
                    renderTooltip={(row) => (
                      <>
                        <div className="chart-tooltip__title">
                          {row.opponent} · {row.scoreStr}
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Game Net YPP</span>
                          <span className="chart-tooltip__val">{fmtSigned(row.netYpp, 2)}</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">3-Gm Rolling YPP</span>
                          <span className="chart-tooltip__val">{fmtSigned(row.netYpp3, 2)}</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Game Net EPA</span>
                          <span className="chart-tooltip__val">{fmtSigned(row.netEpaPerPlay, 3)}</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">3-Gm Rolling EPA</span>
                          <span className="chart-tooltip__val">{fmtSigned(row.netEpa3, 3)}</span>
                        </div>
                      </>
                    )}
                  />
                )}
              </section>
            </>
          )}

          {/* Game-by-Game Schedule & Analytics Ledger + Upcoming Schedule */}
          <section aria-label="Game-by-Game Schedule and Results">
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker">Schedule &amp; Box Scores</span>
                <h2 className="section-title">Game-by-Game Results &amp; Metrics</h2>
                <p className="section-header__desc">
                  Completed games with quarter scores, EPA margin, yards per play, and red-zone
                  results. Select any row for scoring plays and full box scores.
                </p>
              </div>
              <span className="tag tag--brand">{gameLog.length} Completed Games</span>
            </div>

            <StatTable
              key={`ledger-${activeSeasonKey}-${split}`}
              sport="football"
              columns={ledgerColumns}
              rows={gameLog}
              defaultSort={{ key: 'dateDisplay', dir: 'asc' }}
              searchKeys={['opponent', 'opponentShort', 'dateDisplay', 'result']}
              searchPlaceholder="Search opponent or date…"
              caption={`${report.label || activeSeasonKey} · ${activeSplitLabel}`}
              exportFileName={`usd-football-${activeSeasonKey}-${split}-gamelog.csv`}
              onRowClick={(row) => onSelectGame?.(row?.raw || row)}
              emptyMessage="No completed games match the selected split filter."
            />

            {upcomingGames.length > 0 && (
              <div className="fb-upcoming-section">
                <div className="fb-upcoming-header">
                  <span className="kicker">Upcoming Schedule ({upcomingGames.length})</span>
                  <span className="fb-upcoming-hint">Select a game for matchup details</span>
                </div>
                <div className="fb-upcoming-strip">
                  {upcomingGames.map((game) => {
                    const opp = typeof game.opponent === 'object' && game.opponent ? game.opponent : { name: game.opponent };
                    const locLabel =
                      game.location === 'home' ? 'Home' : game.location === 'away' ? 'Away' : 'Neutral';
                    return (
                      <button
                        key={game.id || `${game.dateDisplay}-${opp.name}`}
                        type="button"
                        className="fb-upcoming-card"
                        onClick={() => onSelectGame?.(game)}
                      >
                        <div className="fb-upcoming-card__main">
                          <span className="fb-upcoming-card__logo" aria-hidden="true">
                            {(opp.abbreviation || opp.shortName || opp.name || 'OPP')
                              .slice(0, 4)
                              .toUpperCase()}
                          </span>
                          <div className="fb-upcoming-card__body">
                            <div className="fb-upcoming-card__badges">
                              <span className="fb-upcoming-date">
                                <Calendar size={10} />
                                {formatShortDate(game.dateDisplay, game.date)}
                              </span>
                              <span className={`fb-micro-tag ${game.location === 'home' ? 'fb-micro-tag--brand' : ''}`}>
                                {locLabel}
                              </span>
                              <span className="fb-micro-tag fb-micro-tag--brand">
                                {contestTag(game, 'football', charlie?.football)}
                              </span>
                              {formatCentralTime(game.date) && (
                                <span className="fb-micro-tag">{formatCentralTime(game.date)}</span>
                              )}
                            </div>
                            <div className="fb-upcoming-card__title">
                              {game.location === 'away' ? '@ ' : 'vs '}
                              {opp.name || opp.shortName || 'TBA'}
                            </div>
                            {game.venue && (
                              <div className="fb-upcoming-card__meta">
                                <MapPin size={10} />
                                <span>{game.venue}</span>
                              </div>
                            )}
                          </div>
                        </div>
                        <ChevronRight size={16} className="fb-upcoming-card__arrow" />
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
