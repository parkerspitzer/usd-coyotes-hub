import React, { useMemo, useState } from 'react';
import {
  Activity,
  Calendar,
  ChevronRight,
  Compass,
  Layers,
  RefreshCw,
  Scale,
  Target,
  TrendingUp,
} from 'lucide-react';
import { formatCentralDate } from '../analytics/centralTime.js';
import { conferenceStandingText, leagueOpenerText } from '../analytics/contestLabel.js';
import { analyzeMensBasketball } from '../analytics/index.js';
import BasketballSeason from '../components/season/BasketballSeason.jsx';
import { useCharlieData } from '../hooks/useCharlieData.js';
import BrandMark from '../components/BrandMark.jsx';
import {
  DivergingBarChart,
  ScatterPlot,
  TrendLineChart,
  scoreTierColor,
  CHART_POSITIVE,
  CHART_NEGATIVE,
} from '../components/charts/index.js';
import InsightCard from '../components/InsightCard.jsx';
import NextGameScout from '../components/NextGameScout.jsx';
import PlayerAvatar from '../components/PlayerAvatar.jsx';
import SportSubNav from '../components/SportSubNav.jsx';
import StatTable from '../components/StatTable.jsx';
import StatTerm from '../components/StatTerm.jsx';
import './MensBasketballView.css';

/* --------------------------------------------------------------------------
   Formatting & Safe Numeric Helpers (Zero NaN / Null Guarantee)
   -------------------------------------------------------------------------- */
function isNum(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return false;
  return Number.isFinite(Number(v));
}

function fmtNum(v, decimals = 1) {
  if (!isNum(v)) return '—';
  return Number(v).toFixed(decimals);
}

function fmtSigned(v, decimals = 1, suffix = '') {
  if (!isNum(v)) return '—';
  const n = Number(v);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(decimals)}${suffix}`;
}

function fmtPct(v, decimals = 1) {
  if (!isNum(v)) return '—';
  return `${Number(v).toFixed(decimals)}%`;
}

function fmtWinPct(v) {
  if (!isNum(v)) return '—';
  return `${(Number(v) * 100).toFixed(1)}%`;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function fmtDateShort(dateStr, isoDate) {
  const primary = isoDate && String(isoDate).includes('T') ? isoDate : dateStr;
  const label = formatCentralDate(primary, dateStr);
  return label === 'TBD' ? '—' : label;
}

function shortPlayerLabel(name) {
  if (!name) return '';
  const parts = String(name).trim().split(/\s+/);
  if (parts.length <= 1) return parts[0];
  return `${parts[0][0]}. ${parts.slice(1).join(' ')}`;
}

function normalizePlayerKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function getPillarScore(evaluation, key) {
  const found = evaluation?.pillars?.find((pl) => pl.key === key);
  return isNum(found?.score) ? Number(found.score) : null;
}

function tierBadgeClass(tier) {
  switch (tier) {
    case 'Elite':
      return 'mbb-tier--elite';
    case 'High Impact':
      return 'mbb-tier--high';
    case 'Solid Contributor':
      return 'mbb-tier--solid';
    case 'Developing':
      return 'mbb-tier--dev';
    default:
      return 'mbb-tier--limited';
  }
}

function scoreBarColor(score) {
  return scoreTierColor(score, { high: 72, mid: 58 });
}

function normalizeQuadrantDisplay(quadrant) {
  if (quadrant === 'Primary Engine' || quadrant === 'High-Efficiency Scorer') {
    return 'High-Efficiency Scorer';
  }
  if (quadrant === 'Volume Creator' || quadrant === 'High-Volume Scorer') {
    return 'High-Volume Scorer';
  }
  if (quadrant === 'Efficient Finisher') {
    return 'Efficient Finisher';
  }
  if (quadrant === 'Role / Defender' || quadrant === 'Role / Support' || quadrant === 'Role Contributor') {
    return 'Role Contributor';
  }
  return quadrant || 'Limited Minutes';
}

const SPLIT_OPTIONS = [
  { id: 'all', label: 'All Games' },
  { id: 'conference', label: 'Summit League' },
  { id: 'home', label: 'Home' },
  { id: 'away', label: 'Away' },
];

const PLAYER_LENSES = [
  {
    id: 'allAround',
    label: 'All-Around Impact',
    defaultSort: { key: 'impactIndex', dir: 'desc' },
    desc: 'Role-weighted overall score comparing scorers, rebounders, defenders, and passers on the same 0–100 scale.',
  },
  {
    id: 'scoring',
    label: 'Scoring & Efficiency',
    defaultSort: { key: 'scoringPillar', dir: 'desc' },
    desc: 'Scoring volume, shooting percentages (TS%, eFG%, 3P%, FT%), free-throw rate, and usage share.',
  },
  {
    id: 'playmaking',
    label: 'Playmaking & Ball Security',
    defaultSort: { key: 'playmakingPillar', dir: 'desc' },
    desc: 'Assists per game and per 40 minutes, assist share (AST%), turnovers, and assist-to-turnover ratio.',
  },
  {
    id: 'defenseGlass',
    label: 'Defense & Glass',
    defaultSort: { key: 'defensePillar', dir: 'desc' },
    desc: 'Steals, blocks, combined stocks per 40 minutes, rebounding rates (TRB%), and foul discipline.',
  },
  {
    id: 'per40',
    label: 'Per-40 & Reliability',
    defaultSort: { key: 'reliabilityPillar', dir: 'desc' },
    desc: 'Minutes-adjusted per-40 stats, Game Score per 40, game-to-game consistency, and estimated win shares.',
  },
];

const MBB_SCATTER_MODES = {
  usageTs: {
    id: 'usageTs',
    shortLabel: 'Usage vs. TS%',
    title: 'Usage Rate (USG%) vs. True Shooting (TS%)',
    subtitle: 'Bubble size shows minutes per game · Dashed lines mark 20% usage and 55% TS%',
    xKey: 'usgPct',
    yKey: 'tsPct',
    sizeKey: 'mpg',
    xLabel: 'Usage Rate (USG%)',
    yLabel: 'True Shooting (TS%)',
    xFormat: (v) => `${Number(v).toFixed(0)}%`,
    yFormat: (v) => `${Number(v).toFixed(0)}%`,
    xBenchmark: 20,
    yBenchmark: 55,
    emptyMessage: 'No players with sufficient minutes to plot Usage vs. True Shooting.',
    quadrants: {
      topRight: 'High-Efficiency Scorer',
      topLeft: 'Efficient Finisher',
      bottomRight: 'High-Volume Scorer',
      bottomLeft: 'Role Contributor',
    },
    cards: [
      {
        key: 'High-Efficiency Scorer',
        cls: 'mbb-quad-card--engine',
        swatch: 'var(--chart-series-1, #AD0000)',
        desc: 'High usage (≥20%) paired with strong efficiency (≥55% TS%). Primary scoring options.',
      },
      {
        key: 'Efficient Finisher',
        cls: 'mbb-quad-card--finisher',
        swatch: 'var(--chart-series-2, #14161A)',
        desc: 'Lower usage (<20%) with high conversion (≥55% TS%). Spot-up shooters and rim finishers.',
      },
      {
        key: 'High-Volume Scorer',
        cls: 'mbb-quad-card--volume',
        swatch: '#6E737B',
        desc: 'Heavy shot-creation load (≥20% USG) below 55% TS%. High-volume self-creators.',
      },
      {
        key: 'Role Contributor',
        cls: 'mbb-quad-card--role',
        swatch: '#B4B4B4',
        desc: 'Lower-usage rotation players contributing through defense, passing, and spacing.',
      },
    ],
    classify: (p) => normalizeQuadrantDisplay(p.quadrant),
    cardMetric: (p) => `${fmtNum(p.ppg, 1)}p`,
  },
  defenseGlass: {
    id: 'defenseGlass',
    shortLabel: 'Defense & Glass',
    title: 'Total Rebound % (TRB%) vs. Steals + Blocks / 40',
    subtitle: 'Bubble size shows minutes per game · Dashed lines mark 10% TRB% and 2.0 stocks/40',
    xKey: 'trbPct',
    yKey: 'stocksPer40',
    sizeKey: 'mpg',
    xLabel: 'Total Rebound % (TRB%)',
    yLabel: 'Stocks / 40 Min (STL + BLK)',
    xFormat: (v) => `${Number(v).toFixed(0)}%`,
    yFormat: (v) => Number(v).toFixed(1),
    xBenchmark: 10,
    yBenchmark: 2.0,
    emptyMessage: 'No players with sufficient minutes to plot Defense & Rebounding.',
    quadrants: {
      topRight: 'Two-Way Rebounders',
      topLeft: 'Active Defenders',
      bottomRight: 'Strong Rebounders',
      bottomLeft: 'Role Defenders',
    },
    cards: [
      {
        key: 'Two-Way Rebounders',
        cls: 'mbb-quad-card--engine',
        swatch: 'var(--chart-series-1, #AD0000)',
        desc: 'Strong rebounding share (≥10% TRB%) paired with active steals and blocks (≥2.0/40).',
      },
      {
        key: 'Active Defenders',
        cls: 'mbb-quad-card--finisher',
        swatch: 'var(--chart-series-2, #14161A)',
        desc: 'Frequent steals and shot contests on the perimeter or weak side (≥2.0 stocks/40).',
      },
      {
        key: 'Strong Rebounders',
        cls: 'mbb-quad-card--volume',
        swatch: '#6E737B',
        desc: 'High rebounding share (≥10% TRB%) closing out defensive possessions and creating second chances.',
      },
      {
        key: 'Role Defenders',
        cls: 'mbb-quad-card--role',
        swatch: '#B4B4B4',
        desc: 'Positional defenders focused on staying in front of their matchup without gambling.',
      },
    ],
    classify: (p) => {
      const hiReb = Number(p.trbPct) >= 10;
      const hiStk = Number(p.stocksPer40) >= 2.0;
      if (hiReb && hiStk) return 'Two-Way Rebounders';
      if (!hiReb && hiStk) return 'Active Defenders';
      if (hiReb && !hiStk) return 'Strong Rebounders';
      return 'Role Defenders';
    },
    cardMetric: (p) => `${fmtNum(p.stocksPer40, 1)} stk`,
  },
  playmaking: {
    id: 'playmaking',
    shortLabel: 'Playmaking & Security',
    title: 'Assist Rate (AST%) vs. Assist-to-Turnover Ratio',
    subtitle: 'Bubble size shows minutes per game · Dashed lines mark 14% AST% and 1.25 AST/TOV',
    xKey: 'astPct',
    yKey: 'astToTov',
    sizeKey: 'mpg',
    xLabel: 'Assist Percentage (AST%)',
    yLabel: 'Assist-to-Turnover Ratio',
    xFormat: (v) => `${Number(v).toFixed(0)}%`,
    yFormat: (v) => Number(v).toFixed(1),
    xBenchmark: 14,
    yBenchmark: 1.25,
    emptyMessage: 'No players with sufficient minutes to plot Playmaking & Ball Security.',
    quadrants: {
      topRight: 'Primary Playmakers',
      topLeft: 'Low-Turnover Passers',
      bottomRight: 'High-Usage Passers',
      bottomLeft: 'Off-Ball Finishers',
    },
    cards: [
      {
        key: 'Primary Playmakers',
        cls: 'mbb-quad-card--engine',
        swatch: 'var(--chart-series-1, #AD0000)',
        desc: 'High assist share (≥14% AST%) with steady ball security (≥1.25 AST/TOV).',
      },
      {
        key: 'Low-Turnover Passers',
        cls: 'mbb-quad-card--finisher',
        swatch: 'var(--chart-series-2, #14161A)',
        desc: 'Secondary ball-handlers who move the ball cleanly and avoid turnovers (≥1.25 AST/TOV).',
      },
      {
        key: 'High-Usage Passers',
        cls: 'mbb-quad-card--volume',
        swatch: '#6E737B',
        desc: 'Heavy passing load (≥14% AST%) with higher turnover exposure under ball pressure.',
      },
      {
        key: 'Off-Ball Finishers',
        cls: 'mbb-quad-card--role',
        swatch: '#B4B4B4',
        desc: 'Cutters, spot-up shooters, and interior finishers who rely on guard creation.',
      },
    ],
    classify: (p) => {
      const hiAst = Number(p.astPct) >= 14;
      const hiRatio = Number(p.astToTov) >= 1.25;
      if (hiAst && hiRatio) return 'Primary Playmakers';
      if (!hiAst && hiRatio) return 'Low-Turnover Passers';
      if (hiAst && !hiRatio) return 'High-Usage Passers';
      return 'Off-Ball Finishers';
    },
    cardMetric: (p) => `${fmtNum(p.astToTov, 2)} A:T`,
  },
  impactMinutes: {
    id: 'impactMinutes',
    shortLabel: 'Impact vs. Minutes',
    title: 'All-Around Impact Index (0–100) vs. Minutes Per Game',
    subtitle: 'Bubble size shows PPG · Dashed lines mark 20 MPG and a 62 Impact Index',
    xKey: 'mpg',
    yKey: 'impactIndex',
    sizeKey: 'ppg',
    xLabel: 'Minutes Per Game (MPG)',
    yLabel: 'All-Around Impact Index (0–100)',
    xFormat: (v) => `${Number(v).toFixed(0)}m`,
    yFormat: (v) => Number(v).toFixed(0),
    xBenchmark: 20,
    yBenchmark: 62,
    emptyMessage: 'No players with sufficient data to plot All-Around Impact vs. Minutes.',
    quadrants: {
      topRight: 'High-Impact Starters',
      topLeft: 'High-Impact Reserves',
      bottomRight: 'High-Minute Starters',
      bottomLeft: 'Reserve Depth',
    },
    cards: [
      {
        key: 'High-Impact Starters',
        cls: 'mbb-quad-card--engine',
        swatch: 'var(--chart-series-1, #AD0000)',
        desc: 'Starter workload (≥20 MPG) grading ≥62 across the overall role impact model.',
      },
      {
        key: 'High-Impact Reserves',
        cls: 'mbb-quad-card--finisher',
        swatch: 'var(--chart-series-2, #14161A)',
        desc: 'Bench players under 20 MPG producing ≥62 impact in their rotation minutes.',
      },
      {
        key: 'High-Minute Starters',
        cls: 'mbb-quad-card--volume',
        swatch: '#6E737B',
        desc: 'Regular rotation starters (≥20 MPG) filling specialized roles in the lineup.',
      },
      {
        key: 'Reserve Depth',
        cls: 'mbb-quad-card--role',
        swatch: '#B4B4B4',
        desc: 'Bench contributors logging reserve minutes and building season production.',
      },
    ],
    classify: (p) => {
      const hiMin = Number(p.mpg) >= 20;
      const hiIdx = Number(p.impactIndex) >= 62;
      if (hiMin && hiIdx) return 'High-Impact Starters';
      if (!hiMin && hiIdx) return 'High-Impact Reserves';
      if (hiMin && !hiIdx) return 'High-Minute Starters';
      return 'Reserve Depth';
    },
    cardMetric: (p) => `${fmtNum(p.impactIndex, 1)} idx`,
  },
};

const MBB_SCATTER_ORDER = ['usageTs', 'defenseGlass', 'playmaking', 'impactMinutes'];

/* --------------------------------------------------------------------------
   Bespoke Custom SVG: Sanford Coyote Sports Center Platinum Blueprint
   NCAA Half-Court Shot Diet & Spatial Efficiency Architecture
   -------------------------------------------------------------------------- */
function HalfCourtShotDietSvg({ shotDiet, activeZone, onSelectZone }) {
  const sd = shotDiet || {};
  const paintActive = activeZone === 'paint';
  const ftActive = activeZone === 'ft';
  const arcActive = activeZone === 'arc';

  const paintDiff =
    isNum(sd.pointsInPaintPerGame) && isNum(sd.oppPointsInPaintPerGame)
      ? Number(sd.pointsInPaintPerGame) - Number(sd.oppPointsInPaintPerGame)
      : null;

  return (
    <div className="mbb-court-wrap">
      <svg
        className="mbb-court-svg"
        viewBox="0 0 460 302"
        role="img"
        aria-label="Sanford Coyote Sports Center architectural half-court blueprint showing 2-point paint efficiency, free-throw stripe rate, and 3-point perimeter arc efficiency"
      >
        <defs>
          {/* Architectural platinum blueprint technical grid */}
          <pattern id="mbbBlueprintGrid" width="18" height="18" patternUnits="userSpaceOnUse">
            <path
              d="M 18 0 L 0 0 0 18"
              fill="none"
              stroke="var(--blueprint-grid)"
              strokeWidth="0.6"
            />
          </pattern>
        </defs>

        {/* Outer Platinum Blueprint Frame */}
        <rect x="0" y="0" width="460" height="302" rx="4" fill="var(--blueprint-frame)" />

        {/* Playing Floor Surface + Subtle Technical Grid */}
        <rect
          x="16"
          y="14"
          width="428"
          height="274"
          fill="var(--blueprint-floor)"
        />
        <rect
          x="16"
          y="14"
          width="428"
          height="274"
          fill="url(#mbbBlueprintGrid)"
        />

        {/* Interactive 3PT Perimeter Outer Zone (translucent Coyote Red efficiency wash) */}
        <path
          className="mbb-court-zone"
          d="M 16 14 L 444 14 L 444 288 L 16 288 Z M 48 14 L 48 76 A 183.6 183.6 0 0 0 412 76 L 412 14 Z"
          fill="var(--coyote-red)"
          fillRule="evenodd"
          opacity={arcActive ? 0.14 : 0.045}
          onClick={() => onSelectZone('arc')}
          onMouseEnter={() => onSelectZone('arc')}
        />

        {/* Interactive Painted Lane / 2PT Interior Zone Wash */}
        <rect
          className="mbb-court-zone"
          x="179"
          y="14"
          width="102"
          height="164"
          fill="var(--coyote-red)"
          opacity={paintActive ? 0.18 : 0.09}
          onClick={() => onSelectZone('paint')}
          onMouseEnter={() => onSelectZone('paint')}
        />

        {/* Interactive Free-Throw Circle Efficiency Wash */}
        <circle
          className="mbb-court-zone"
          cx="230"
          cy="178"
          r="51"
          fill="var(--coyote-red)"
          opacity={ftActive ? 0.15 : 0.055}
          onClick={() => onSelectZone('ft')}
          onMouseEnter={() => onSelectZone('ft')}
        />

        {/* Outer Court Boundary — Razor-Sharp 1.5px Obsidian */}
        <rect
          x="16"
          y="14"
          width="428"
          height="274"
          fill="none"
          stroke="var(--blueprint-line)"
          strokeWidth="1.5"
        />

        {/* Architectural Blueprint Corner Registration Ticks */}
        <g stroke="var(--blueprint-tick)" strokeWidth="0.8">
          <line x1="8" y1="14" x2="12" y2="14" />
          <line x1="16" y1="6" x2="16" y2="10" />
          <line x1="448" y1="14" x2="452" y2="14" />
          <line x1="444" y1="6" x2="444" y2="10" />
          <line x1="8" y1="288" x2="12" y2="288" />
          <line x1="448" y1="288" x2="452" y2="288" />
        </g>

        {/* NCAA 3-Point Arc (22' 1-3/4" scaled) */}
        <path
          d="M 48 14 L 48 76 A 183.6 183.6 0 0 0 412 76 L 412 14"
          fill="none"
          stroke={arcActive ? 'var(--coyote-red)' : 'var(--blueprint-line)'}
          strokeWidth={arcActive ? '2' : '1.5'}
        />

        {/* Painted Lane / Key Regulation Lines */}
        <rect
          x="179"
          y="14"
          width="102"
          height="164"
          fill="none"
          stroke={paintActive ? 'var(--coyote-red)' : 'var(--blueprint-line)'}
          strokeWidth={paintActive ? '2' : '1.5'}
        />

        {/* Regulation Lane Block & Hash Marks */}
        {[66, 86, 114, 142].map((yPos) => (
          <g key={yPos} stroke={paintActive ? 'var(--coyote-red)' : 'var(--blueprint-line)'} strokeWidth="1.4">
            <line x1="173" y1={yPos} x2="179" y2={yPos} />
            <line x1="281" y1={yPos} x2="287" y2={yPos} />
          </g>
        ))}

        {/* Free Throw Circle (Solid outer half, dashed inner half) */}
        <path
          d="M 179 178 A 51 51 0 0 0 281 178"
          fill="none"
          stroke={ftActive ? 'var(--coyote-red)' : 'var(--blueprint-line)'}
          strokeWidth={ftActive ? '2' : '1.5'}
        />
        <path
          d="M 179 178 A 51 51 0 0 1 281 178"
          fill="none"
          stroke={ftActive ? 'var(--coyote-red)' : 'var(--blueprint-line)'}
          strokeWidth="1.25"
          strokeDasharray="4 4"
        />

        {/* Restricted Area Arc (4 ft radius) */}
        <path
          d="M 198 50 A 32 32 0 0 0 262 50"
          fill="none"
          stroke="var(--blueprint-line)"
          strokeWidth="1.4"
        />

        {/* Backboard & Rim (Coyote Red Iron) */}
        <line x1="204" y1="36" x2="256" y2="36" stroke="var(--blueprint-line)" strokeWidth="2.6" strokeLinecap="round" />
        <line x1="230" y1="36" x2="230" y2="42" stroke="var(--blueprint-line)" strokeWidth="1.8" />
        <circle cx="230" cy="49" r="6.5" fill="none" stroke="var(--coyote-red)" strokeWidth="2.2" />

        {/* Half-Court Center Circle Arc at bottom */}
        <path
          d="M 179 288 A 51 51 0 0 1 281 288"
          fill="none"
          stroke="var(--blueprint-line)"
          strokeWidth="1.5"
        />
        <text
          x="230"
          y="281"
          textAnchor="middle"
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '7.5px',
            fontWeight: 600,
            letterSpacing: '0.16em',
            fill: 'var(--ink-faint)',
          }}
        >
          SANFORD COYOTE SPORTS CENTER
        </text>

        {/* --- CALLOUT 1: 2PT & PAINT (Centered in Key below Restricted Arc) --- */}
        <g
          className="mbb-court-callout"
          onClick={() => onSelectZone('paint')}
          onMouseEnter={() => onSelectZone('paint')}
        >
          <rect
            x="169"
            y="88"
            width="122"
            height="62"
            rx="3"
            fill="var(--blueprint-card-bg)"
            fillOpacity="0.97"
            stroke={paintActive ? 'var(--coyote-red)' : 'var(--blueprint-card-border)'}
            strokeWidth={paintActive ? '1.5' : '1'}
          />
          <rect
            x="169"
            y="88"
            width="122"
            height="2"
            rx="1"
            fill={paintActive ? 'var(--coyote-red)' : 'var(--blueprint-card-rule)'}
          />
          <text
            x="230"
            y="102"
            textAnchor="middle"
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '7.8px',
              fontWeight: 700,
              letterSpacing: '0.09em',
              fill: paintActive ? 'var(--coyote-red-text)' : 'var(--ink-muted)',
            }}
          >
            2PT &amp; PAINT
          </text>
          <text
            x="230"
            y="126"
            textAnchor="middle"
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: '23px',
              fontWeight: 800,
              fill: 'var(--ink-primary)',
            }}
          >
            {fmtPct(sd.twoPointPct)}
          </text>
          <text
            x="230"
            y="141"
            textAnchor="middle"
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '8.2px',
              fontWeight: 500,
              fill: 'var(--ink-secondary)',
            }}
          >
            {isNum(sd.pointsInPaintPerGame) ? `${fmtNum(sd.pointsInPaintPerGame)} Paint PPG` : 'Paint PPG —'}
          </text>
        </g>

        {/* --- CALLOUT 2: FREE THROW STRIPE (Left Wing + Hairline Leader to FT Line) --- */}
        <g
          className="mbb-court-callout"
          onClick={() => onSelectZone('ft')}
          onMouseEnter={() => onSelectZone('ft')}
        >
          <line
            x1="156"
            y1="178"
            x2="179"
            y2="178"
            stroke={ftActive ? 'var(--coyote-red)' : 'var(--ink-muted)'}
            strokeWidth="1.2"
            strokeDasharray="3 2"
          />
          <circle cx="179" cy="178" r="2.6" fill={ftActive ? 'var(--coyote-red)' : 'var(--blueprint-line)'} />
          <rect
            x="24"
            y="148"
            width="132"
            height="60"
            rx="3"
            fill="var(--blueprint-card-bg)"
            fillOpacity="0.97"
            stroke={ftActive ? 'var(--coyote-red)' : 'var(--blueprint-card-border)'}
            strokeWidth={ftActive ? '1.5' : '1'}
          />
          <rect
            x="24"
            y="148"
            width="132"
            height="2"
            rx="1"
            fill={ftActive ? 'var(--coyote-red)' : 'var(--blueprint-card-rule)'}
          />
          <text
            x="90"
            y="162"
            textAnchor="middle"
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '7.8px',
              fontWeight: 700,
              letterSpacing: '0.09em',
              fill: ftActive ? 'var(--coyote-red-text)' : 'var(--ink-muted)',
            }}
          >
            FREE THROW STRIPE
          </text>
          <text
            x="90"
            y="185"
            textAnchor="middle"
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: '22px',
              fontWeight: 800,
              fill: 'var(--ink-primary)',
            }}
          >
            {fmtPct(sd.ftPct)}
          </text>
          <text
            x="90"
            y="200"
            textAnchor="middle"
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '8.2px',
              fontWeight: 500,
              fill: 'var(--ink-secondary)',
            }}
          >
            FTr {fmtPct(sd.ftRate)} (FTA/FGA)
          </text>
        </g>

        {/* --- CALLOUT 3: 3PT ARC (Right Perimeter + Hairline Leader Beyond Arc) --- */}
        <g
          className="mbb-court-callout"
          onClick={() => onSelectZone('arc')}
          onMouseEnter={() => onSelectZone('arc')}
        >
          <line
            x1="367"
            y1="194"
            x2="367"
            y2="206"
            stroke={arcActive ? 'var(--coyote-red)' : 'var(--ink-muted)'}
            strokeWidth="1.2"
            strokeDasharray="3 2"
          />
          <circle cx="367" cy="192" r="2.6" fill={arcActive ? 'var(--coyote-red)' : 'var(--blueprint-line)'} />
          <rect
            x="298"
            y="206"
            width="138"
            height="60"
            rx="3"
            fill="var(--blueprint-card-bg)"
            fillOpacity="0.97"
            stroke={arcActive ? 'var(--coyote-red)' : 'var(--blueprint-card-border)'}
            strokeWidth={arcActive ? '1.5' : '1'}
          />
          <rect
            x="298"
            y="206"
            width="138"
            height="2"
            rx="1"
            fill={arcActive ? 'var(--coyote-red)' : 'var(--blueprint-card-rule)'}
          />
          <text
            x="367"
            y="220"
            textAnchor="middle"
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '7.8px',
              fontWeight: 700,
              letterSpacing: '0.09em',
              fill: arcActive ? 'var(--coyote-red-text)' : 'var(--ink-muted)',
            }}
          >
            3PT ARC
          </text>
          <text
            x="367"
            y="243"
            textAnchor="middle"
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: '22px',
              fontWeight: 800,
              fill: 'var(--ink-primary)',
            }}
          >
            {fmtPct(sd.threePointPct)}
          </text>
          <text
            x="367"
            y="258"
            textAnchor="middle"
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '8.2px',
              fontWeight: 500,
              fill: 'var(--ink-secondary)',
            }}
          >
            3PA Rate {fmtPct(sd.threePointRate)}
          </text>
        </g>
      </svg>

      {/* Interactive Zone Readout Strip */}
      <div className="mbb-zone-detail">
        {activeZone === 'paint' && (
          <>
            <span className="mbb-zone-detail__title">2PT &amp; Paint Interior</span>
            <span className="mbb-zone-detail__stats">
              2PT% {fmtPct(sd.twoPointPct)} · 2PA Share {fmtPct(sd.twoPointRate)} · USD{' '}
              {fmtNum(sd.pointsInPaintPerGame)} vs Opp {fmtNum(sd.oppPointsInPaintPerGame)} Paint PPG
              {paintDiff !== null ? ` (${fmtSigned(paintDiff, 1)})` : ''}
            </span>
          </>
        )}
        {activeZone === 'ft' && (
          <>
            <span className="mbb-zone-detail__title">Free Throw Stripe</span>
            <span className="mbb-zone-detail__stats">
              FT% {fmtPct(sd.ftPct)} · FTr {fmtPct(sd.ftRate)} · Free Throws supply{' '}
              {isNum(sd.scoringMix?.ftPct) && sd.scoringMix.ftPct > 0
                ? `${fmtNum(sd.scoringMix.ftPct)}%`
                : '—'}{' '}
              of USD points
            </span>
          </>
        )}
        {activeZone === 'arc' && (
          <>
            <span className="mbb-zone-detail__title">3PT Perimeter Arc</span>
            <span className="mbb-zone-detail__stats">
              3P% {fmtPct(sd.threePointPct)} · 3PA Rate {fmtPct(sd.threePointRate)} of FGA · 3PT
              supplies{' '}
              {isNum(sd.scoringMix?.threePtPct) && sd.scoringMix.threePtPct > 0
                ? `${fmtNum(sd.scoringMix.threePtPct)}%`
                : '—'}{' '}
              of total scoring
            </span>
          </>
        )}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Main Men's Basketball Analytics View
   -------------------------------------------------------------------------- */
export default function MensBasketballView({
  data,
  analytics,
  season,
  onSeasonChange, // kept for backward-compatible prop interface (season lives in global Navbar)
  onSyncSport,
  onSelectGame,
  matchup,
  onSelectPlayer,
  activeSubTab = 'overview',
  onSubTabChange,
  onOpenGlossary,
}) {
  const [split, setSplit] = useState('all');
  const [activeCourtZone, setActiveCourtZone] = useState('paint');
  const [trendMode, setTrendMode] = useState('rolling'); // 'rolling' | 'raw' | 'gmsc'
  const [scatterScope, setScatterScope] = useState('rotation'); // 'rotation' | 'all'
  const [scatterMode, setScatterMode] = useState('usageTs'); // 'usageTs' | 'defenseGlass' | 'playmaking' | 'impactMinutes'
  const [playerLens, setPlayerLens] = useState('allAround'); // 'allAround' | 'scoring' | 'playmaking' | 'defenseGlass' | 'per40'

  const resolvedSubTab = ['overview', 'next-game', 'players', 'games-trends', 'season'].includes(activeSubTab)
    ? activeSubTab
    : 'overview';
  const { charlie } = useCharlieData();

  // Available seasons from dataset (newest first)
  const availableSeasons = useMemo(() => {
    const keys = Object.keys(data?.seasons || {});
    if (keys.length) return keys.sort().reverse();
    if (analytics?.availableSeasons?.length) return [...analytics.availableSeasons].sort().reverse();
    return season ? [season] : [];
  }, [data, analytics, season]);

  const activeSeason = season || data?.defaultSeason || availableSeasons[0] || '';

  // Compute full-season report & active split report
  const baseAllReport = useMemo(() => {
    if (
      analytics &&
      analytics.season === activeSeason &&
      (!analytics.split || analytics.split === 'all')
    ) {
      return analytics;
    }
    if (!data) return analytics || null;
    return analyzeMensBasketball(data, { season: activeSeason, split: 'all' });
  }, [analytics, data, activeSeason]);

  const report = useMemo(() => {
    if (split === 'all') return baseAllReport;
    if (!data) return baseAllReport;
    return analyzeMensBasketball(data, { season: activeSeason, split });
  }, [split, baseAllReport, data, activeSeason]);

  const seasonObj = data?.seasons?.[activeSeason];
  const summary = report?.summary || {};
  const record = summary.record || { wins: 0, losses: 0, games: 0, label: '0-0', winPct: 0 };
  const confRecord = summary.conferenceRecord || { wins: 0, losses: 0, games: 0, label: '0-0' };
  const eff = summary.efficiency || {};
  const pyth = summary.pythagorean || {};
  const halves = summary.halves || {};
  const ff = report?.fourFactors || { offense: {}, defense: {}, diff: {}, weights: {} };
  const sd = report?.shotDiet || { scoringMix: { twoPtPct: 0, threePtPct: 0, ftPct: 0 } };
  const splits = report?.splits || {};
  const clutch = splits.clutch || { label: '0-0', games: 0 };
  const gameLog = report?.gameLog || [];
  const upcomingGames = report?.upcomingGames || [];
  const players = report?.players || [];
  const insights = report?.insights || [];
  const hasGames = gameLog.length > 0;

  const activeSplitLabel = SPLIT_OPTIONS.find((s) => s.id === split)?.label || 'All Games';
  const seasonLabel = seasonObj?.label || `${activeSeason} Season`;

  // Tempo classification micro-label
  const tempoLabel = useMemo(() => {
    if (!isNum(eff.pace)) return 'N/A';
    const p = Number(eff.pace);
    if (p >= 72) return 'UP-TEMPO';
    if (p <= 65) return 'DELIBERATE';
    return 'BALANCED';
  }, [eff.pace]);

  // Dean Oliver's Four Factors rows for DivergingBarChart
  const fourFactorRows = useMemo(() => {
    if (!hasGames) return [];
    return [
      {
        id: 'efg',
        label: 'eFG% (40%)',
        value: ff.diff?.efgPct,
        teamValue: fmtPct(ff.offense?.efgPct),
        oppValue: fmtPct(ff.defense?.efgPct),
        formattedDiff: fmtSigned(ff.diff?.efgPct, 1, '%'),
        positiveIsGood: true,
        detail: `Effective FG% (Weight 40%): USD ${fmtPct(ff.offense?.efgPct)} vs Opp ${fmtPct(ff.defense?.efgPct)}`,
      },
      {
        id: 'tov',
        label: 'TOV% (25%)',
        value: ff.diff?.tovPct,
        teamValue: fmtPct(ff.offense?.tovPct),
        oppValue: fmtPct(ff.defense?.tovPct),
        formattedDiff: fmtSigned(ff.diff?.tovPct, 1, '%'),
        positiveIsGood: false,
        detail: `Turnover Rate (Weight 25%, lower is better): USD ${fmtPct(ff.offense?.tovPct)} vs Opp Forced ${fmtPct(ff.defense?.tovPct)}`,
      },
      {
        id: 'orb',
        label: 'ORB% (20%)',
        value: ff.diff?.orbPct,
        teamValue: fmtPct(ff.offense?.orbPct),
        oppValue: fmtPct(ff.defense?.orbPct),
        formattedDiff: fmtSigned(ff.diff?.orbPct, 1, '%'),
        positiveIsGood: true,
        detail: `Offensive Rebound % (Weight 20%): USD ${fmtPct(ff.offense?.orbPct)} vs Opp ${fmtPct(ff.defense?.orbPct)}`,
      },
      {
        id: 'ftr',
        label: 'FTr (15%)',
        value: ff.diff?.ftr,
        teamValue: fmtPct(ff.offense?.ftr),
        oppValue: fmtPct(ff.defense?.ftr),
        formattedDiff: fmtSigned(ff.diff?.ftr, 1, '%'),
        positiveIsGood: true,
        detail: `Free Throw Rate FTA/FGA (Weight 15%): USD ${fmtPct(ff.offense?.ftr)} vs Opp ${fmtPct(ff.defense?.ftr)}`,
      },
    ];
  }, [hasGames, ff]);

  // Fast raw player lookup (ID first, normalized name fallback) for headshots & jersey metadata
  const rawPlayerById = useMemo(() => {
    const byId = new Map();
    const byName = new Map();
    const rawPlayers = data?.seasons?.[activeSeason]?.players || [];
    rawPlayers.forEach((rp) => {
      if (!rp) return;
      if (rp.id != null) byId.set(String(rp.id), rp);
      if (rp.playerId != null) byId.set(String(rp.playerId), rp);
      const nameKey = normalizePlayerKey(rp.name);
      if (nameKey && !byName.has(nameKey)) byName.set(nameKey, rp);
    });
    return { byId, byName };
  }, [data, activeSeason]);

  const enrichedPlayers = useMemo(() => {
    return players.map((p) => {
      const raw =
        (p.id != null ? rawPlayerById.byId.get(String(p.id)) : null) ||
        (p.playerId != null ? rawPlayerById.byId.get(String(p.playerId)) : null) ||
        rawPlayerById.byName.get(normalizePlayerKey(p.name)) ||
        null;
      const resolvedJersey =
        p.jersey !== null && p.jersey !== undefined && String(p.jersey).trim() !== ''
          ? p.jersey
          : raw?.jersey ?? null;
      const ev = p.evaluation || null;
      const topStrength = ev?.strengths?.[0] || null;
      const stocksPg =
        isNum(p.spg) || isNum(p.bpg)
          ? Number(((isNum(p.spg) ? Number(p.spg) : 0) + (isNum(p.bpg) ? Number(p.bpg) : 0)).toFixed(2))
          : null;
      return {
        ...p,
        headshot: p.headshot || raw?.headshot || null,
        jersey: resolvedJersey,
        position: p.position || raw?.position || null,
        year: p.year || raw?.year || null,
        roleGroup: ev?.roleGroup || 'Wing',
        impactIndex: isNum(ev?.overallIndex) ? Number(ev.overallIndex) : null,
        tier: ev?.tier || 'Developing',
        topStrength,
        topStrengthLabel: topStrength?.label || '—',
        stocksPg,
        scoringPillar: getPillarScore(ev, 'scoring'),
        playmakingPillar: getPillarScore(ev, 'playmaking'),
        reboundingPillar: getPillarScore(ev, 'rebounding'),
        defensePillar: getPillarScore(ev, 'defense'),
        creationPillar: getPillarScore(ev, 'creation'),
        reliabilityPillar: getPillarScore(ev, 'reliability'),
      };
    });
  }, [players, rawPlayerById]);

  const activeScatterCfg = MBB_SCATTER_MODES[scatterMode] || MBB_SCATTER_MODES.usageTs;

  // Dynamic multi-facet scatter plot dataset & quadrant breakdown
  const { scatterPoints, quadrantBuckets } = useMemo(() => {
    const cfg = activeScatterCfg;
    const qualified = enrichedPlayers.filter(
      (p) => isNum(p[cfg.xKey]) && isNum(p[cfg.yKey])
    );
    const rotation = qualified.filter((p) => isNum(p.mpg) && Number(p.mpg) >= 8);
    const chosen =
      scatterScope === 'rotation' && rotation.length >= 4 ? rotation : qualified;

    const topIds = new Set(
      [...chosen]
        .sort((a, b) => (b.impactIndex ?? b.mpg ?? 0) - (a.impactIndex ?? a.mpg ?? 0))
        .slice(0, 6)
        .map((p) => p.id)
    );

    const swatchByKey = new Map(cfg.cards.map((c) => [c.key, c.swatch]));
    const pts = chosen.map((p) => {
      const bucketKey = cfg.classify(p);
      return {
        ...p,
        shortLabel: shortPlayerLabel(p.name),
        displayQuadrant: bucketKey,
        dotColor: swatchByKey.get(bucketKey) || '#6E737B',
        highlight: topIds.has(p.id),
      };
    });

    const buckets = {};
    cfg.cards.forEach((c) => {
      buckets[c.key] = [];
    });
    qualified.forEach((p) => {
      const q = cfg.classify(p);
      if (buckets[q]) buckets[q].push(p);
    });
    Object.keys(buckets).forEach((k) => {
      buckets[k].sort((a, b) => (b.impactIndex ?? 0) - (a.impactIndex ?? 0));
    });

    return { scatterPoints: pts, quadrantBuckets: buckets };
  }, [enrichedPlayers, scatterScope, activeScatterCfg]);

  // TrendLineChart series data
  const trendData = useMemo(() => {
    return gameLog.map((g, i) => ({
      id: g.id,
      gameNum: i + 1,
      label: g.opponentAbbr || g.opponentShort || `G${i + 1}`,
      opponent: g.opponent,
      dateDisplay: g.dateDisplay,
      location: g.location,
      result: g.result,
      scoreText: isNum(g.usdScore) && isNum(g.oppScore) ? `${g.usdScore}-${g.oppScore}` : '—',
      ortg: g.metrics?.ortg,
      drtg: g.metrics?.drtg,
      netRtg: g.metrics?.netRtg,
      pace: g.metrics?.pace,
      gameScore: g.metrics?.gameScore,
      ortg5: g.rolling?.ortg5,
      drtg5: g.rolling?.drtg5,
      netRtg5: g.rolling?.netRtg5,
      gameScore5: g.rolling?.gameScore5,
      raw: g.raw,
    }));
  }, [gameLog]);

  // USD Native Series Palette: ORtg in Coyote Red (#AD0000) vs DRtg in Charcoal (#374151)
  const trendSeriesConfig = useMemo(() => {
    if (trendMode === 'raw') {
      return {
        series: [
          { key: 'ortg', label: 'USD ORtg (Game)', color: 'var(--chart-series-1, #AD0000)' },
          { key: 'drtg', label: 'Opp DRtg (Game)', color: 'var(--chart-series-3, #374151)' },
        ],
        yLabel: 'Pts / 100 Poss',
        refLine: { value: 105, label: 'D-I Avg (105)', color: 'var(--chart-crosshair)' },
      };
    }
    if (trendMode === 'gmsc') {
      return {
        series: [
          { key: 'gameScore', label: 'Team Game Score', color: 'var(--chart-series-1, #AD0000)', area: true },
          { key: 'gameScore5', label: '5-Gm Rolling Avg', color: 'var(--chart-series-2, #14161A)', dashed: true },
        ],
        yLabel: 'Hollinger GmSc',
        refLine: isNum(eff.avgGameScore)
          ? { value: eff.avgGameScore, label: `Avg (${fmtNum(eff.avgGameScore)})`, color: 'var(--chart-crosshair)' }
          : null,
      };
    }
    return {
      series: [
        { key: 'ortg5', label: 'Rolling 5-Gm ORtg', color: 'var(--chart-series-1, #AD0000)', area: true },
        { key: 'drtg5', label: 'Rolling 5-Gm DRtg', color: 'var(--chart-series-3, #374151)' },
      ],
      yLabel: 'Pts / 100 Poss',
      refLine: { value: 105, label: 'D-I Avg (105)', color: 'var(--chart-crosshair)' },
    };
  }, [trendMode, eff.avgGameScore]);

  // Half-by-half bar scale
  const maxHalfPts = Math.max(
    isNum(halves.h1AvgUsd) ? Number(halves.h1AvgUsd) : 0,
    isNum(halves.h1AvgOpp) ? Number(halves.h1AvgOpp) : 0,
    isNum(halves.h2AvgUsd) ? Number(halves.h2AvgUsd) : 0,
    isNum(halves.h2AvgOpp) ? Number(halves.h2AvgOpp) : 0,
    45
  );

  const halfAdjustmentDelta =
    isNum(halves.h2AvgDiff) && isNum(halves.h1AvgDiff)
      ? Number(halves.h2AvgDiff) - Number(halves.h1AvgDiff)
      : null;

  // Situational splits summary rows (always drawn from full-season splits for rich context)
  const situationalRows = useMemo(() => {
    const src = baseAllReport?.splits || splits;
    const rows = [
      { id: 'home', label: 'Home (SCSC)', s: src.home },
      { id: 'away', label: 'Road (Away)', s: src.away },
      { id: 'conf', label: 'Summit League', s: src.conference },
      { id: 'wins', label: 'In Wins', s: src.wins },
      { id: 'losses', label: 'In Losses', s: src.losses },
      { id: 'clutch', label: 'Close Games (≤5/OT)', s: src.clutch },
    ];
    return rows.filter((r) => r.s && r.s.games > 0);
  }, [baseAllReport, splits]);

  const activeLensMeta =
    PLAYER_LENSES.find((l) => l.id === playerLens) || PLAYER_LENSES[0];

  // Multi-Dimensional 5-Lens Advanced Player Matrix Columns
  const playerColumns = useMemo(() => {
    const playerIdentityCol = {
      key: 'name',
      label: 'Player',
      align: 'left',
      render: (_, p) => {
        const hasJersey =
          p.jersey !== null && p.jersey !== undefined && String(p.jersey).trim() !== '';
        const metaParts = [
          hasJersey ? `#${p.jersey}` : null,
          p.position || null,
          p.year || null,
        ].filter(Boolean);
        return (
          <div className="mbb-player-cell">
            <PlayerAvatar
              src={p.headshot}
              name={p.name}
              jersey={p.jersey}
              size={32}
              team="usd"
            />
            <div className="mbb-player-cell__body">
              <span className="mbb-player-cell__name">
                <span>{p.name}</span>
                {onSelectPlayer && (
                  <ChevronRight size={13} className="mbb-drill-caret" aria-hidden="true" />
                )}
              </span>
              <span className="mbb-player-cell__meta-row">
                <span className="mbb-role-chip">{p.roleGroup}</span>
                {metaParts.length > 0 && (
                  <span className="mbb-player-cell__meta">{metaParts.join(' · ')}</span>
                )}
              </span>
            </div>
          </div>
        );
      },
    };

    const renderScoreBar = (v, isFeatured = false) => {
      if (!isNum(v)) return '—';
      const score = Number(v);
      const pct = Math.max(0, Math.min(100, score));
      return (
        <div className={`mbb-score-cell-bar ${isFeatured ? 'mbb-score-cell-bar--featured' : ''}`}>
          <span className="mbb-score-cell-bar__num">{score.toFixed(1)}</span>
          <span className="mbb-score-cell-bar__track" aria-hidden="true">
            <span
              className="mbb-score-cell-bar__fill"
              style={{ width: `${pct}%`, background: scoreBarColor(score) }}
            />
          </span>
        </div>
      );
    };

    if (playerLens === 'scoring') {
      return [
        playerIdentityCol,
        {
          key: 'ppg',
          label: 'PPG',
          align: 'right',
          render: (v) => <strong>{fmtNum(v, 1)}</strong>,
        },
        {
          key: 'ptsPer40',
          label: 'Pts/40',
          align: 'right',
          tooltip: 'Points per 40 Minutes (min 10 min played)',
          format: (v) => fmtNum(v, 1),
        },
        {
          key: 'tsPct',
          label: 'TS%',
          align: 'right',
          tooltip: 'True Shooting Percentage',
          render: (v) => (
            <span className={isNum(v) && Number(v) >= 58 ? 'mbb-num-pos' : ''}>
              {fmtPct(v, 1)}
            </span>
          ),
          csvFormat: (v) => fmtPct(v, 1),
        },
        {
          key: 'efgPct',
          label: 'eFG%',
          align: 'right',
          tooltip: 'Effective Field Goal Percentage',
          format: (v) => fmtPct(v, 1),
        },
        { key: 'fgPct', label: 'FG%', align: 'right', format: (v) => fmtPct(v, 1) },
        { key: 'threePct', label: '3P%', align: 'right', format: (v) => fmtPct(v, 1) },
        {
          key: 'threeRate',
          label: '3PA Rate',
          align: 'right',
          tooltip: 'Share of field-goal attempts from 3-point range',
          format: (v) => fmtPct(v, 1),
        },
        { key: 'ftPct', label: 'FT%', align: 'right', format: (v) => fmtPct(v, 1) },
        {
          key: 'ftr',
          label: 'FTr',
          align: 'right',
          tooltip: 'Free Throw Rate (FTA / FGA)',
          format: (v) => fmtPct(v, 1),
        },
        {
          key: 'usgPct',
          label: 'USG%',
          align: 'right',
          tooltip: 'Dean Oliver Possession Usage Rate',
          format: (v) => fmtPct(v, 1),
        },
        {
          key: 'scoringPillar',
          label: 'Scoring Pillar',
          align: 'right',
          tooltip: 'Role-calibrated Scoring Efficiency pillar (0–100)',
          render: (v) => renderScoreBar(v, true),
          csvFormat: (v) => fmtNum(v, 1),
        },
      ];
    }

    if (playerLens === 'playmaking') {
      return [
        playerIdentityCol,
        {
          key: 'apg',
          label: 'APG',
          align: 'right',
          render: (v) => <strong>{fmtNum(v, 1)}</strong>,
        },
        {
          key: 'astPer40',
          label: 'AST/40',
          align: 'right',
          tooltip: 'Assists per 40 Minutes',
          format: (v) => fmtNum(v, 1),
        },
        {
          key: 'astPct',
          label: 'AST%',
          align: 'right',
          tooltip: 'Estimated share of teammate FGM assisted while on floor',
          render: (v) => (
            <span className={isNum(v) && Number(v) >= 18 ? 'mbb-num-pos' : ''}>
              {fmtPct(v, 1)}
            </span>
          ),
          csvFormat: (v) => fmtPct(v, 1),
        },
        {
          key: 'tovPg',
          label: 'TOV/G',
          align: 'right',
          tooltip: 'Turnovers per game (lower is better)',
          format: (v) => fmtNum(v, 1),
        },
        {
          key: 'tovPer40',
          label: 'TOV/40',
          align: 'right',
          tooltip: 'Turnovers per 40 Minutes (lower is better)',
          format: (v) => fmtNum(v, 1),
        },
        {
          key: 'astToTov',
          label: 'AST/TOV',
          align: 'right',
          tooltip: 'Assist-to-Turnover Ratio',
          render: (v) => (
            <span className={isNum(v) && Number(v) >= 1.5 ? 'mbb-num-pos' : ''}>
              {fmtNum(v, 2)}
            </span>
          ),
          csvFormat: (v) => fmtNum(v, 2),
        },
        {
          key: 'usgPct',
          label: 'USG%',
          align: 'right',
          tooltip: 'Possession Usage Rate',
          format: (v) => fmtPct(v, 1),
        },
        {
          key: 'playmakingPillar',
          label: 'Playmaking Pillar',
          align: 'right',
          tooltip: 'Role-calibrated Playmaking & Ball Security pillar (0–100)',
          render: (v) => renderScoreBar(v, true),
          csvFormat: (v) => fmtNum(v, 1),
        },
      ];
    }

    if (playerLens === 'defenseGlass') {
      return [
        playerIdentityCol,
        { key: 'spg', label: 'STL/G', align: 'right', format: (v) => fmtNum(v, 1) },
        { key: 'stlPer40', label: 'STL/40', align: 'right', format: (v) => fmtNum(v, 1) },
        { key: 'bpg', label: 'BLK/G', align: 'right', format: (v) => fmtNum(v, 1) },
        { key: 'blkPer40', label: 'BLK/40', align: 'right', format: (v) => fmtNum(v, 1) },
        {
          key: 'stocksPer40',
          label: 'Stocks/40',
          align: 'right',
          tooltip: 'Steals + Blocks per 40 Minutes',
          render: (v) => (
            <strong className={isNum(v) && Number(v) >= 2.4 ? 'mbb-num-pos' : ''}>
              {fmtNum(v, 1)}
            </strong>
          ),
          csvFormat: (v) => fmtNum(v, 1),
        },
        { key: 'orbPer40', label: 'ORB/40', align: 'right', format: (v) => fmtNum(v, 1) },
        { key: 'drbPer40', label: 'DRB/40', align: 'right', format: (v) => fmtNum(v, 1) },
        {
          key: 'trbPct',
          label: 'TRB%',
          align: 'right',
          tooltip: 'Estimated share of available rebounds grabbed while on floor',
          render: (v) => (
            <span className={isNum(v) && Number(v) >= 13 ? 'mbb-num-pos' : ''}>
              {fmtPct(v, 1)}
            </span>
          ),
          csvFormat: (v) => fmtPct(v, 1),
        },
        {
          key: 'pfPer40',
          label: 'PF/40',
          align: 'right',
          tooltip: 'Personal fouls per 40 Minutes (lower reflects cleaner discipline)',
          format: (v) => fmtNum(v, 1),
        },
        {
          key: 'defensePillar',
          label: 'Defense Pillar',
          align: 'right',
          tooltip: 'Defensive Disruption & Foul Discipline pillar (0–100)',
          render: (v) => renderScoreBar(v, true),
          csvFormat: (v) => fmtNum(v, 1),
        },
        {
          key: 'reboundingPillar',
          label: 'Glass Pillar',
          align: 'right',
          tooltip: 'Role-adjusted Rebounding & Glass Control pillar (0–100)',
          render: (v) => renderScoreBar(v, false),
          csvFormat: (v) => fmtNum(v, 1),
        },
      ];
    }

    if (playerLens === 'per40') {
      return [
        playerIdentityCol,
        {
          key: 'gp',
          label: 'GP/GS',
          align: 'right',
          sortValue: (r) => r.gp,
          render: (_, r) => `${isNum(r.gp) ? r.gp : '—'}/${isNum(r.gs) ? r.gs : '—'}`,
          csvFormat: (_, r) => `${r.gp ?? 0}/${r.gs ?? 0}`,
        },
        { key: 'mpg', label: 'MPG', align: 'right', format: (v) => fmtNum(v, 1) },
        { key: 'ptsPer40', label: 'Pts/40', align: 'right', format: (v) => fmtNum(v, 1) },
        { key: 'rebPer40', label: 'Reb/40', align: 'right', format: (v) => fmtNum(v, 1) },
        { key: 'astPer40', label: 'Ast/40', align: 'right', format: (v) => fmtNum(v, 1) },
        { key: 'stocksPer40', label: 'Stocks/40', align: 'right', format: (v) => fmtNum(v, 1) },
        {
          key: 'gameScorePer40',
          label: 'GmSc/40',
          align: 'right',
          tooltip: 'Hollinger Game Score per 40 Minutes',
          render: (v) => <strong>{fmtNum(v, 1)}</strong>,
          csvFormat: (v) => fmtNum(v, 1),
        },
        {
          key: 'consistencyScore',
          label: 'Consistency',
          align: 'right',
          tooltip: 'Game-to-game Game Score stability (0–100; higher = steadier nightly impact)',
          render: (v) =>
            isNum(v) ? (
              <span className={`mbb-cons-pill ${Number(v) >= 70 ? 'mbb-cons-pill--hi' : ''}`}>
                {Number(v).toFixed(0)}
              </span>
            ) : (
              '—'
            ),
          csvFormat: (v) => fmtNum(v, 1),
        },
        {
          key: 'winShareProxy',
          label: 'WS Proxy',
          align: 'right',
          tooltip: 'Estimated Win Share Contribution Proxy',
          render: (v) => <strong>{fmtNum(v, 2)}</strong>,
          csvFormat: (v) => fmtNum(v, 2),
        },
        {
          key: 'reliabilityPillar',
          label: 'Reliability Pillar',
          align: 'right',
          tooltip: 'Workload, availability & nightly consistency pillar (0–100)',
          render: (v) => renderScoreBar(v, true),
          csvFormat: (v) => fmtNum(v, 1),
        },
      ];
    }

    // Default: All-Around Impact lens
    return [
      playerIdentityCol,
      {
        key: 'impactIndex',
        label: 'Impact Index',
        align: 'right',
        tooltip: 'Role-weighted 6-pillar composite impact score (0–100)',
        render: (v) => renderScoreBar(v, true),
        csvFormat: (v) => fmtNum(v, 1),
      },
      {
        key: 'tier',
        label: 'Tier',
        align: 'left',
        render: (v) => (
          <span className={`mbb-tier-pill ${tierBadgeClass(v)}`}>{v || '—'}</span>
        ),
        csvFormat: (v) => v || '—',
      },
      {
        key: 'topStrengthLabel',
        label: 'Top Strength',
        align: 'left',
        render: (v, r) => (
          <span
            className="mbb-strength-tag"
            title={
              r.topStrength
                ? `${r.topStrength.label}: ${r.topStrength.value} — ${r.topStrength.detail}`
                : 'Primary evaluation facet'
            }
          >
            {v || '—'}
          </span>
        ),
        csvFormat: (v) => v || '—',
      },
      { key: 'mpg', label: 'MPG', align: 'right', format: (v) => fmtNum(v, 1) },
      {
        key: 'ppg',
        label: 'PPG',
        align: 'right',
        render: (v) => <strong>{fmtNum(v, 1)}</strong>,
      },
      { key: 'rpg', label: 'RPG', align: 'right', format: (v) => fmtNum(v, 1) },
      { key: 'apg', label: 'APG', align: 'right', format: (v) => fmtNum(v, 1) },
      {
        key: 'stocksPg',
        label: 'Stocks/G',
        align: 'right',
        tooltip: 'Steals + Blocks per game',
        format: (v) => fmtNum(v, 1),
      },
      {
        key: 'tsPct',
        label: 'TS%',
        align: 'right',
        tooltip: 'True Shooting Percentage',
        render: (v) => (
          <span className={isNum(v) && Number(v) >= 58 ? 'mbb-num-pos' : ''}>
            {fmtPct(v, 1)}
          </span>
        ),
        csvFormat: (v) => fmtPct(v, 1),
      },
      {
        key: 'astToTov',
        label: 'AST/TOV',
        align: 'right',
        format: (v) => fmtNum(v, 2),
      },
      {
        key: 'gameScoreAvg',
        label: 'GmSc',
        align: 'right',
        tooltip: 'Average Hollinger Game Score per game',
        format: (v) => fmtNum(v, 1),
      },
    ];
  }, [playerLens, onSelectPlayer]);

  // Game-by-Game Efficiency Log Columns
  const gameLogColumns = useMemo(
    () => [
      {
        key: 'dateDisplay',
        label: 'Date',
        align: 'left',
        format: (v) => fmtDateShort(v),
      },
      {
        key: 'opponent',
        label: 'Opponent',
        align: 'left',
        render: (_, g) => {
          const locCode = g.location === 'home' ? 'H' : g.location === 'away' ? 'A' : 'N';
          const locCls =
            g.location === 'home'
              ? 'mbb-loc-pill--home'
              : g.location === 'away'
              ? 'mbb-loc-pill--away'
              : '';
          return (
            <div className="mbb-opp-cell">
              <span className={`mbb-loc-pill ${locCls}`} title={g.venue || g.location}>
                {locCode}
              </span>
              <span className="mbb-opp-cell__name">
                {g.opponentRank ? `#${g.opponentRank} ` : ''}
                {g.opponent}
              </span>
              {g.conference && <span className="tag tag--brand">SL</span>}
              {g.isOvertime && <span className="tag tag--caution">OT</span>}
              {g.isClutch && <span className="tag tag--steel">Clutch</span>}
              {onSelectGame && (
                <ChevronRight size={13} className="mbb-drill-caret" aria-hidden="true" />
              )}
            </div>
          );
        },
      },
      {
        key: 'pointDiff',
        label: 'Result',
        align: 'left',
        render: (_, g) => (
          <span className="mbb-score-cell">
            <span className={`result-badge result-badge--${g.result || 'U'}`}>
              {g.result || '—'}
            </span>
            <span>
              {isNum(g.usdScore) && isNum(g.oppScore) ? `${g.usdScore}-${g.oppScore}` : '—'}
            </span>
          </span>
        ),
      },
      {
        key: 'halvesSplit',
        label: 'H1 / H2',
        align: 'right',
        sortable: false,
        render: (_, g) => {
          const h = g.halves || {};
          const h1 = isNum(h.h1Usd) && isNum(h.h1Opp) ? `${h.h1Usd}-${h.h1Opp}` : '—';
          const h2 = isNum(h.h2Usd) && isNum(h.h2Opp) ? `${h.h2Usd}-${h.h2Opp}` : '—';
          return `${h1} / ${h2}`;
        },
      },
      {
        key: 'metrics.pace',
        label: 'Pace',
        align: 'right',
        tooltip: 'Possessions per 40 minutes',
        format: (v) => fmtNum(v, 1),
      },
      {
        key: 'metrics.ortg',
        label: 'ORtg',
        align: 'right',
        tooltip: 'Offensive Rating (Pts / 100 Poss)',
        format: (v) => fmtNum(v, 1),
      },
      {
        key: 'metrics.drtg',
        label: 'DRtg',
        align: 'right',
        tooltip: 'Defensive Rating (Opp Pts / 100 Poss)',
        format: (v) => fmtNum(v, 1),
      },
      {
        key: 'metrics.netRtg',
        label: 'Net Rtg',
        term: 'netRtg',
        align: 'right',
        tooltip: 'Net Rating (ORtg minus DRtg)',
        render: (v) => (
          <span
            className={
              isNum(v) ? (Number(v) >= 0 ? 'mbb-num-pos' : 'mbb-num-neg') : ''
            }
          >
            {fmtSigned(v, 1)}
          </span>
        ),
      },
      {
        key: 'metrics.efgPct',
        label: 'eFG%',
        term: 'efgPct',
        align: 'right',
        format: (v) => fmtPct(v, 1),
      },
      {
        key: 'metrics.tovPct',
        label: 'TOV%',
        term: 'tovPct',
        align: 'right',
        format: (v) => fmtPct(v, 1),
      },
      {
        key: 'metrics.gameScore',
        label: 'GmSc',
        term: 'gameScore',
        align: 'right',
        tooltip: 'Team Game Score',
        format: (v) => fmtNum(v, 1),
      },
    ],
    [onSelectGame]
  );

  // Next-game badge for SportSubNav
  const nextGameBadge = useMemo(() => {
    if (matchup?.available) {
      const oppLabel =
        matchup.opponent?.shortName ||
        matchup.opponent?.abbr ||
        matchup.opponent?.name ||
        'Preview';
      const prefix = matchup.game?.location === 'away' ? '@' : 'vs';
      return `${prefix} ${oppLabel}`;
    }
    if (upcomingGames.length > 0) {
      const next = upcomingGames[0];
      const oppLabel = next.opponent?.shortName || next.opponent?.name || 'Next';
      const prefix = next.location === 'away' ? '@' : 'vs';
      return `${prefix} ${oppLabel}`;
    }
    return null;
  }, [matchup, upcomingGames]);

  const subTabs = useMemo(
    () => [
      {
        id: 'overview',
        label: 'Overview',
        description:
          'Four Factors comparison, half-court shot profile, 1st vs. 2nd half splits, and season takeaways.',
      },
      {
        id: 'next-game',
        label: 'Next Game',
        badge: nextGameBadge,
        description:
          'Upcoming opponent matchup comparison, projected win odds, and key players to watch.',
      },
      {
        id: 'players',
        label: 'Players',
        badge: enrichedPlayers.length,
        description:
          'Player efficiency chart and 5-view roster table covering scoring, passing, defense, and per-40 stats.',
      },
      {
        id: 'games-trends',
        label: 'Games & Trends',
        badge: gameLog.length,
        description:
          'Rolling 5-game efficiency trend, game-by-game results log, and upcoming schedule.',
      },
      {
        id: 'season',
        label: 'Season',
        description: 'Risers and fallers, rebounding record, splits, trend charts, and share cards.',
      },
    ],
    [nextGameBadge, enrichedPlayers.length, gameLog.length]
  );

  // Scoring Mix bar safety
  const mix2 = isNum(sd.scoringMix?.twoPtPct) ? Number(sd.scoringMix.twoPtPct) : 0;
  const mix3 = isNum(sd.scoringMix?.threePtPct) ? Number(sd.scoringMix.threePtPct) : 0;
  const mixFt = isNum(sd.scoringMix?.ftPct) ? Number(sd.scoringMix.ftPct) : 0;
  const hasScoringMix = mix2 + mix3 + mixFt > 0;

  if (!data && !report) {
    return (
      <div className="sport-page theme-mbb mbb-view">
        <div className="panel">
          <div className="panel__title">Men&apos;s Basketball Data Unavailable</div>
          <p className="panel__subtitle">
            Run a live sync to load South Dakota Coyotes Men&apos;s Basketball statistics.
          </p>
          <div style={{ marginTop: '14px' }}>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => onSyncSport && onSyncSport('mbb')}
            >
              <RefreshCw size={13} /> Sync MBB
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Keep references to optional props cleanly used without lint issues
  void onSeasonChange;
  void onOpenGlossary;

  return (
    <div className="sport-page theme-mbb mbb-view">
      {/* ================================================================
          1. SANFORD COYOTE SPORTS CENTER OBSIDIAN HERO + FUSED EFFICIENCY RIBBON
          ================================================================ */}
      <div className="mbb-masthead">
        <section className="mbb-hero">
          {/* Subtle architectural NCAA half-court arc wireframe */}
          <svg className="mbb-hero__court-mark" viewBox="0 0 360 250" aria-hidden="true">
            <rect x="14" y="10" width="332" height="230" fill="none" stroke="#FFFFFF" strokeWidth="1.25" />
            <path d="M 44 10 L 44 74 A 136 136 0 0 0 316 74 L 316 10" fill="none" stroke="#FFFFFF" strokeWidth="1.25" />
            <rect x="132" y="10" width="96" height="134" fill="none" stroke="#FFFFFF" strokeWidth="1.25" />
            <circle cx="180" cy="144" r="48" fill="none" stroke="#FFFFFF" strokeWidth="1.25" />
            <path d="M 152 44 A 28 28 0 0 0 208 44" fill="none" stroke="#FFFFFF" strokeWidth="1.1" />
            <circle cx="180" cy="40" r="7" fill="none" stroke="var(--coyote-red)" strokeWidth="2" opacity="0.9" />
          </svg>

          {/* Masked right-edge official USD Coyote Head watermark (~11% opacity) */}
          <BrandMark
            variant="coyote-dark"
            decorative
            className="mbb-hero__watermark"
            height={320}
          />

          <div className="mbb-hero__top">
            <div>
              <div className="mbb-hero__eyebrow">
                <BrandMark variant="summit" height={20} className="mbb-hero__summit-mark" />
                <span className="mbb-hero__eyebrow-rule" aria-hidden="true" />
                <span className="mbb-hero__eyebrow-loc">
                  SANFORD COYOTE SPORTS CENTER · VERMILLION, S.D.
                </span>
              </div>
              <h1 className="mbb-hero__title">Men&apos;s Basketball</h1>
              <p className="mbb-hero__lead">
                {seasonLabel} ·{' '}
                {split === 'all'
                  ? 'Full-season efficiency, shooting profile, and player statistics for South Dakota.'
                  : `${activeSplitLabel} split efficiency, shooting profile, and game results.`}
              </p>
            </div>

            <div className="mbb-hero__records">
              <div>
                <div className="mbb-hero-stat__label">
                  {split === 'all' ? 'Overall' : activeSplitLabel}
                </div>
                <div className="mbb-hero-stat__value">{record.label || '0-0'}</div>
                <div className="mbb-hero-stat__meta">
                  {hasGames
                    ? `${fmtWinPct(record.winPct)} · ${record.streak || '—'} · L5 ${record.last5?.label || '—'}`
                    : 'No completed games'}
                </div>
              </div>

              <div>
                <div className="mbb-hero-stat__label">Summit League</div>
                <div className="mbb-hero-stat__value">
                  {baseAllReport?.summary?.conferenceRecord?.label || confRecord.label || '0-0'}
                </div>
                <div className="mbb-hero-stat__meta">
                  {conferenceStandingText(
                    seasonObj?.record,
                    leagueOpenerText(seasonObj?.games, charlie?.mbb?.games, 'Summit')
                  ) ||
                    (baseAllReport?.summary?.conferenceRecord?.games
                      ? `${fmtWinPct(baseAllReport.summary.conferenceRecord.winPct)} conf`
                      : 'Conference play ahead')}
                </div>
              </div>

              <div>
                <div className="mbb-hero-stat__label">Scoring Average</div>
                <div className="mbb-hero-stat__value">
                  {hasGames ? fmtNum(record.avgPf, 1) : '—'}
                </div>
                <div className="mbb-hero-stat__meta">
                  {hasGames
                    ? `Opp ${fmtNum(record.avgPa, 1)} · Diff ${fmtSigned(record.avgDiff, 1)}`
                    : 'PPG / Opp PPG'}
                </div>
              </div>
            </div>
          </div>

          <div className="mbb-hero__controls">
            <div className="mbb-control-group">
              <span className="mbb-control-label">Split</span>
              <div className="mbb-segmented-dark" role="group" aria-label="Filter games by split">
                {SPLIT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`mbb-segmented-dark__btn ${
                      split === opt.id ? 'mbb-segmented-dark__btn--active' : ''
                    }`}
                    onClick={() => setSplit(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mbb-hero__ledger-meta">
              <span>{seasonLabel}</span>
              <span className="mbb-hero__meta-sep" aria-hidden="true">·</span>
              <span>{gameLog.length} Completed</span>
              {upcomingGames.length > 0 && (
                <>
                  <span className="mbb-hero__meta-sep" aria-hidden="true">·</span>
                  <span>{upcomingGames.length} Upcoming</span>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Fused 6-Column Efficiency Ribbon — Monochrome Precision, ONLY Net Rtg in #AD0000 */}
        <section className="mbb-ribbon" aria-label="Key team efficiency metrics">
          <div className="mbb-ribbon__cell">
            <div className="mbb-ribbon__top">
              <span className="mbb-ribbon__label">
                <StatTerm term="ortg" sport="mbb">ORtg</StatTerm>
              </span>
              <span className="mbb-ribbon__tag">OFF</span>
            </div>
            <div className="mbb-ribbon__value">{fmtNum(eff.ortg, 1)}</div>
            <div className="mbb-ribbon__sub">
              Pts / 100 Poss · {isNum(eff.totalPossessions) && eff.totalPossessions > 0 ? `${eff.totalPossessions} poss` : '—'}
            </div>
          </div>

          <div className="mbb-ribbon__cell">
            <div className="mbb-ribbon__top">
              <span className="mbb-ribbon__label">
                <StatTerm term="drtg" sport="mbb">DRtg</StatTerm>
              </span>
              <span className="mbb-ribbon__tag">DEF</span>
            </div>
            <div className="mbb-ribbon__value">{fmtNum(eff.drtg, 1)}</div>
            <div className="mbb-ribbon__sub">Pts Allowed / 100 Poss (lower better)</div>
          </div>

          <div className="mbb-ribbon__cell mbb-ribbon__cell--featured">
            <div className="mbb-ribbon__top">
              <span className="mbb-ribbon__label mbb-ribbon__label--featured">
                <StatTerm term="netRtg" sport="mbb">Net Rtg</StatTerm>
              </span>
              <span className="mbb-ribbon__tag mbb-ribbon__tag--featured">NET MARGIN</span>
            </div>
            <div
              className="mbb-ribbon__value mbb-ribbon__value--featured"
              style={{
                color: isNum(eff.netRtg)
                  ? Number(eff.netRtg) > 0
                    ? CHART_POSITIVE
                    : Number(eff.netRtg) < 0
                      ? CHART_NEGATIVE
                      : undefined
                  : undefined,
              }}
            >
              {fmtSigned(eff.netRtg, 1)}
            </div>
            <div className="mbb-ribbon__sub">
              <StatTerm term="gameScore" sport="mbb">Avg Team GmSc</StatTerm> · {fmtNum(eff.avgGameScore, 1)}
            </div>
          </div>

          <div className="mbb-ribbon__cell">
            <div className="mbb-ribbon__top">
              <span className="mbb-ribbon__label">
                <StatTerm term="pace" sport="mbb">Pace</StatTerm>
              </span>
              <span className="mbb-ribbon__tag">{tempoLabel}</span>
            </div>
            <div className="mbb-ribbon__value">{fmtNum(eff.pace, 1)}</div>
            <div className="mbb-ribbon__sub">Possessions / 40 min (OT-adjusted)</div>
          </div>

          <div className="mbb-ribbon__cell">
            <div className="mbb-ribbon__top">
              <span className="mbb-ribbon__label">
                <StatTerm term="pythagorean" sport="mbb">Pyth Win%</StatTerm>
              </span>
              <span className="mbb-ribbon__tag">EXP 11.5</span>
            </div>
            <div className="mbb-ribbon__value">
              {hasGames ? fmtWinPct(pyth.expectedWinPct) : '—'}
            </div>
            <div className="mbb-ribbon__sub">
              {hasGames ? (
                <>
                  Exp {fmtNum(pyth.expectedWins, 1)}W vs {pyth.actualWins ?? 0}W ·{' '}
                  <StatTerm term="luckDelta" sport="mbb">Luck</StatTerm> {fmtSigned(pyth.luckDelta, 2)}
                </>
              ) : (
                'Requires completed games'
              )}
            </div>
          </div>

          <div className="mbb-ribbon__cell">
            <div className="mbb-ribbon__top">
              <span className="mbb-ribbon__label">
                <StatTerm term="clutchRecord" sport="mbb">Close Games</StatTerm>
              </span>
              <span className="mbb-ribbon__tag">{clutch.games || 0} GM</span>
            </div>
            <div className="mbb-ribbon__value">
              {clutch.games > 0 ? clutch.label : '0-0'}
            </div>
            <div className="mbb-ribbon__sub">
              {clutch.games > 0
                ? `≤5 pts / OT · Net ${fmtSigned(clutch.netRtg, 1)} · FT ${fmtPct(clutch.ftPct)}`
                : 'No ≤5 pt or OT finishes'}
            </div>
          </div>
        </section>
      </div>

      {/* ================================================================
          STICKY 4-TAB WORKSPACE NAVIGATION
          ================================================================ */}
      <SportSubNav
        tabs={subTabs}
        activeTab={resolvedSubTab}
        onChange={onSubTabChange}
        sportLabel="Men's Basketball"
      />

      {resolvedSubTab === 'season' && (
        <BasketballSeason
          side="men"
          seasonKey="2026-27"
          activeSeason={activeSeason}
          seasonFile={charlie?.mbb}
          gamelogs={charlie?.mbbLogs}
          cards={charlie?.cards?.mbb || []}
          siteGames={seasonObj?.games || []}
        />
      )}

      {/* Empty Split Notice (e.g., 2026-27 Summit League before conference play begins) */}
      {!hasGames && resolvedSubTab !== 'next-game' && resolvedSubTab !== 'season' && (
        <div className="mbb-empty-split" role="status">
          <div>
            <div className="mbb-empty-split__text">
              <strong>No completed games in the {activeSplitLabel} split for {activeSeason} yet.</strong>
            </div>
            <div className="mbb-empty-split__sub">
              {upcomingGames.length > 0
                ? `${upcomingGames.length} upcoming ${activeSplitLabel.toLowerCase()} games are scheduled. Season player stats remain available in the Players tab.`
                : 'Switch to All Games or another season to inspect completed efficiency logs.'}
            </div>
          </div>
          <button
            type="button"
            className="btn btn--sm btn--ink"
            onClick={() => setSplit('all')}
          >
            View All Games
          </button>
        </div>
      )}

      {/* ================================================================
          TAB 1: OVERVIEW — Four Factors + Shot Profile + Halves/Splits + Takeaways
          ================================================================ */}
      {resolvedSubTab === 'overview' && (
        <>
          <section>
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker">Team Efficiency · Shooting &amp; Possessions</span>
                <h2>Four Factors Comparison &amp; Shot Selection</h2>
                <p className="section-header__desc">
                  Compares South Dakota against opponents across shooting, turnovers, offensive rebounding, and free throws alongside half-court scoring zones.
                </p>
              </div>
            </div>

            <div className="mbb-studio-grid">
              {/* Dean Oliver's Four Factors */}
              <div className="panel mbb-panel-stretch">
                <div className="panel__header">
                  <div>
                    <h3 className="panel__title">
                      <StatTerm term="fourFactors" sport="mbb">Four Factors Comparison</StatTerm>
                    </h3>
                    <p className="panel__subtitle">
                      USD offense vs. opponent defense ({activeSplitLabel}) — lower turnover rate favors USD.
                    </p>
                  </div>
                  <Scale size={17} style={{ color: 'var(--coyote-red)', flexShrink: 0 }} />
                </div>

                <div className="mbb-weight-bar" aria-label="Dean Oliver factor weights">
                  <span className="mbb-weight-chip">
                    <StatTerm term="efgPct" sport="mbb">eFG%</StatTerm> <strong>40%</strong>
                  </span>
                  <span className="mbb-weight-chip">
                    <StatTerm term="tovPct" sport="mbb">TOV%</StatTerm> <strong>25%</strong>
                  </span>
                  <span className="mbb-weight-chip">
                    <StatTerm term="orbPct" sport="mbb">ORB%</StatTerm> <strong>20%</strong>
                  </span>
                  <span className="mbb-weight-chip">
                    <StatTerm term="ftr" sport="mbb">FTr</StatTerm> <strong>15%</strong>
                  </span>
                </div>

                <DivergingBarChart
                  data={fourFactorRows}
                  leftLabel="Opp Edge"
                  rightLabel="Coyotes Edge"
                  positiveColor={CHART_POSITIVE}
                  negativeColor={CHART_NEGATIVE}
                  valueFormat={(v) => fmtSigned(v, 1, '%')}
                  emptyMessage={`No completed ${activeSplitLabel.toLowerCase()} games to compute Four Factors.`}
                />

                {/* Tabular Four Factors Ledger */}
                <div className="mbb-ff-ledger">
                  <table className="mbb-ff-table">
                    <thead>
                      <tr>
                        <th>Factor</th>
                        <th>Wt</th>
                        <th>USD Off</th>
                        <th>Opp Def</th>
                        <th>Edge</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        {
                          name: 'Effective FG%',
                          term: 'efgPct',
                          wt: '40%',
                          off: ff.offense?.efgPct,
                          def: ff.defense?.efgPct,
                          diff: ff.diff?.efgPct,
                          posGood: true,
                        },
                        {
                          name: 'Turnover Rate',
                          term: 'tovPct',
                          wt: '25%',
                          off: ff.offense?.tovPct,
                          def: ff.defense?.tovPct,
                          diff: ff.diff?.tovPct,
                          posGood: false,
                        },
                        {
                          name: 'Offensive Reb%',
                          term: 'orbPct',
                          wt: '20%',
                          off: ff.offense?.orbPct,
                          def: ff.defense?.orbPct,
                          diff: ff.diff?.orbPct,
                          posGood: true,
                        },
                        {
                          name: 'Free Throw Rate',
                          term: 'ftr',
                          wt: '15%',
                          off: ff.offense?.ftr,
                          def: ff.defense?.ftr,
                          diff: ff.diff?.ftr,
                          posGood: true,
                        },
                      ].map((row) => {
                        const good = isNum(row.diff)
                          ? row.posGood
                            ? Number(row.diff) >= 0
                            : Number(row.diff) <= 0
                          : null;
                        return (
                          <tr key={row.name}>
                            <td>
                              <StatTerm term={row.term} sport="mbb">
                                {row.name}
                              </StatTerm>
                            </td>
                            <td>{row.wt}</td>
                            <td>{fmtPct(row.off)}</td>
                            <td>{fmtPct(row.def)}</td>
                            <td className={good === null ? '' : good ? 'mbb-num-pos' : 'mbb-num-neg'}>
                              {fmtSigned(row.diff, 1, '%')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Wins vs Losses eFG% Swing Strip */}
                <div className="mbb-ff-wl-strip">
                  <div className="mbb-mini-split">
                    <span className="mbb-mini-split__label">
                      <StatTerm term="efgPct" sport="mbb">eFG%</StatTerm> in Wins
                    </span>
                    <span className="mbb-mini-split__val mbb-num-pos">
                      {fmtPct(splits.wins?.efgPct)}
                    </span>
                  </div>
                  <div className="mbb-mini-split">
                    <span className="mbb-mini-split__label">
                      <StatTerm term="efgPct" sport="mbb">eFG%</StatTerm> in Losses
                    </span>
                    <span className="mbb-mini-split__val mbb-num-neg">
                      {fmtPct(splits.losses?.efgPct)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Half-Court Shot Profile */}
              <div className="panel mbb-panel-stretch">
                <div className="panel__header">
                  <div>
                    <h3 className="panel__title">Shot Selection &amp; Scoring Mix</h3>
                    <p className="panel__subtitle">
                      Hover or select a court zone ·{' '}
                      <StatTerm term="tsPct" sport="mbb">TS%</StatTerm> {fmtPct(sd.tsPct)} ·{' '}
                      <StatTerm term="assistToFgm" sport="mbb">AST/FGM</StatTerm> {fmtPct(sd.assistRatio)}
                    </p>
                  </div>
                  <Target size={17} style={{ color: 'var(--ink-secondary)', flexShrink: 0 }} />
                </div>

                <HalfCourtShotDietSvg
                  shotDiet={sd}
                  activeZone={activeCourtZone}
                  onSelectZone={setActiveCourtZone}
                />

                {/* Scoring Mix Stacked Bar (#AD0000 / #14161A / #9CA3AF) */}
                <div className="mbb-mix-block">
                  <div className="mbb-mix-header">
                    <span className="mbb-mix-title">Scoring Mix (% of Total Points)</span>
                    <span className="mbb-scope-note">
                      FG% {fmtPct(sd.fgPct)} · 2PA {fmtPct(sd.twoPointRate)} /{' '}
                      <StatTerm term="threePointRate" sport="mbb">3PA</StatTerm> {fmtPct(sd.threePointRate)}
                    </span>
                  </div>
                  <div className="mbb-mix-bar" role="img" aria-label="Scoring mix breakdown by 2PT, 3PT, and FT">
                    {hasScoringMix ? (
                      <>
                        <div
                          className="mbb-mix-seg mbb-mix-seg--2pt"
                          style={{ width: `${mix2}%` }}
                          title={`2-Point Scoring Share: ${mix2.toFixed(1)}%`}
                        >
                          {mix2 >= 14 ? `2PT ${mix2.toFixed(1)}%` : ''}
                        </div>
                        <div
                          className="mbb-mix-seg mbb-mix-seg--3pt"
                          style={{ width: `${mix3}%` }}
                          title={`3-Point Scoring Share: ${mix3.toFixed(1)}%`}
                        >
                          {mix3 >= 14 ? `3PT ${mix3.toFixed(1)}%` : ''}
                        </div>
                        <div
                          className="mbb-mix-seg mbb-mix-seg--ft"
                          style={{ width: `${mixFt}%` }}
                          title={`Free Throw Scoring Share: ${mixFt.toFixed(1)}%`}
                        >
                          {mixFt >= 14 ? `FT ${mixFt.toFixed(1)}%` : ''}
                        </div>
                      </>
                    ) : (
                      <div
                        style={{
                          width: '100%',
                          display: 'grid',
                          placeItems: 'center',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.68rem',
                          color: 'var(--ink-muted)',
                        }}
                      >
                        No scoring mix data in current split
                      </div>
                    )}
                  </div>

                  <div className="mbb-mix-legend">
                    <span className="mbb-mix-legend__item">
                      <span className="mbb-mix-dot" style={{ background: 'var(--coyote-red)' }} />
                      2PT: {hasScoringMix ? `${mix2.toFixed(1)}%` : '—'}
                    </span>
                    <span className="mbb-mix-legend__item">
                      <span className="mbb-mix-dot" style={{ background: 'var(--chart-series-2)' }} />
                      3PT: {hasScoringMix ? `${mix3.toFixed(1)}%` : '—'}
                    </span>
                    <span className="mbb-mix-legend__item">
                      <span className="mbb-mix-dot" style={{ background: '#9CA3AF' }} />
                      FT: {hasScoringMix ? `${mixFt.toFixed(1)}%` : '—'}
                    </span>
                  </div>
                </div>

                {/* Secondary Shot Efficiency Strip */}
                <div className="mbb-shot-strip">
                  <div className="mbb-shot-tile">
                    <div className="mbb-shot-tile__label">
                      <StatTerm term="pointsPerShot" sport="mbb">Pts / Shot</StatTerm>
                    </div>
                    <div className="mbb-shot-tile__val">{fmtNum(sd.pointsPerShot, 2)}</div>
                    <div className="mbb-shot-tile__sub">Pts/FGA {fmtNum(sd.pointsPerFga, 2)}</div>
                  </div>
                  <div className="mbb-shot-tile">
                    <div className="mbb-shot-tile__label">
                      <StatTerm term="astToTov" sport="mbb">AST / TOV</StatTerm>
                    </div>
                    <div className="mbb-shot-tile__val">{fmtNum(sd.astToTov, 2)}</div>
                    <div className="mbb-shot-tile__sub">AST/FGM {fmtPct(sd.assistRatio)}</div>
                  </div>
                  <div className="mbb-shot-tile">
                    <div className="mbb-shot-tile__label">Fast Break</div>
                    <div className="mbb-shot-tile__val">{fmtNum(sd.fastBreakPerGame, 1)}</div>
                    <div className="mbb-shot-tile__sub">Pts / Game</div>
                  </div>
                  <div className="mbb-shot-tile">
                    <div className="mbb-shot-tile__label">Off TOV</div>
                    <div className="mbb-shot-tile__val">{fmtNum(sd.turnoverPointsPerGame, 1)}</div>
                    <div className="mbb-shot-tile__sub">STL% {fmtPct(sd.stealRate)}</div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 1st vs. 2nd Half Scoring & Situational Splits */}
          <section>
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker">Scoring by Half &amp; Game Context</span>
                <h2>1st vs. 2nd Half Scoring &amp; Situational Splits</h2>
                <p className="section-header__desc">
                  Shows how South Dakota scores before and after halftime alongside efficiency across home, road, conference, and close games.
                </p>
              </div>
            </div>

            <div className="mbb-halves-grid">
              <div className="panel mbb-panel-stretch">
                <div className="panel__header">
                  <div>
                    <h3 className="panel__title">1st Half vs. 2nd Half Scoring</h3>
                    <p className="panel__subtitle">
                      Second-half margin shift:{' '}
                      <strong>
                        {halfAdjustmentDelta !== null
                          ? `${fmtSigned(halfAdjustmentDelta, 1)} pts after halftime`
                          : '—'}
                      </strong>
                    </p>
                  </div>
                  <Activity size={17} style={{ color: 'var(--coyote-red)', flexShrink: 0 }} />
                </div>

                <div className="mbb-halves-box">
                  {[
                    {
                      title: '1st Half Average',
                      usd: halves.h1AvgUsd,
                      opp: halves.h1AvgOpp,
                      diff: halves.h1AvgDiff,
                    },
                    {
                      title: '2nd Half Average',
                      usd: halves.h2AvgUsd,
                      opp: halves.h2AvgOpp,
                      diff: halves.h2AvgDiff,
                    },
                  ].map((h) => {
                    const usdPct = isNum(h.usd) ? Math.min(100, (Number(h.usd) / maxHalfPts) * 100) : 0;
                    const oppPct = isNum(h.opp) ? Math.min(100, (Number(h.opp) / maxHalfPts) * 100) : 0;
                    const pos = isNum(h.diff) && Number(h.diff) >= 0;
                    return (
                      <div key={h.title} className="mbb-half-card">
                        <div className="mbb-half-card__head">
                          <span className="mbb-half-card__title">{h.title}</span>
                          <span className={`tag ${!isNum(h.diff) ? '' : pos ? 'tag--positive' : 'tag--negative'}`}>
                            {fmtSigned(h.diff, 1)} pts
                          </span>
                        </div>
                        <div className="mbb-half-bar-row">
                          <span className="mbb-half-bar-row__team">USD</span>
                          <div className="mbb-half-bar-track">
                            <div
                              className="mbb-half-bar-fill mbb-half-bar-fill--usd"
                              style={{ width: `${usdPct}%` }}
                            />
                          </div>
                          <span className="mbb-half-bar-row__val">{fmtNum(h.usd, 1)}</span>
                        </div>
                        <div className="mbb-half-bar-row">
                          <span className="mbb-half-bar-row__team">OPP</span>
                          <div className="mbb-half-bar-track">
                            <div
                              className="mbb-half-bar-fill mbb-half-bar-fill--opp"
                              style={{ width: `${oppPct}%` }}
                            />
                          </div>
                          <span className="mbb-half-bar-row__val">{fmtNum(h.opp, 1)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="panel mbb-panel-stretch">
                <div className="panel__header">
                  <div>
                    <h3 className="panel__title">Situational Efficiency Splits</h3>
                    <p className="panel__subtitle">
                      Full-season record and per-100-possession efficiency across game situations.
                    </p>
                  </div>
                  <Scale size={17} style={{ color: 'var(--ink-secondary)', flexShrink: 0 }} />
                </div>

                {situationalRows.length > 0 ? (
                  <table className="mbb-splits-table">
                    <thead>
                      <tr>
                        <th>Split</th>
                        <th>W-L</th>
                        <th>
                          <StatTerm term="ortg" sport="mbb">ORtg</StatTerm>
                        </th>
                        <th>
                          <StatTerm term="drtg" sport="mbb">DRtg</StatTerm>
                        </th>
                        <th>
                          <StatTerm term="netRtg" sport="mbb">Net</StatTerm>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {situationalRows.map((row) => (
                        <tr key={row.id}>
                          <td>{row.label}</td>
                          <td>{row.s.label}</td>
                          <td>{fmtNum(row.s.ortg, 1)}</td>
                          <td>{fmtNum(row.s.drtg, 1)}</td>
                          <td
                            className={
                              isNum(row.s.netRtg)
                                ? Number(row.s.netRtg) >= 0
                                  ? 'mbb-num-pos'
                                  : 'mbb-num-neg'
                                : ''
                            }
                          >
                            {fmtSigned(row.s.netRtg, 1)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="mbb-scope-note">No completed situational splits yet.</p>
                )}
              </div>
            </div>
          </section>

          {/* Season Takeaways */}
          <section>
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker">Season Summary</span>
                <h2>Season Takeaways</h2>
                <p className="section-header__desc">
                  Key efficiency, shooting, and roster takeaways from South Dakota&apos;s completed games.
                </p>
              </div>
              <span className="kicker">{insights.length} Takeaways</span>
            </div>

            <div className="grid-2">
              {insights.map((item, idx) => (
                <InsightCard key={item.id || idx} insight={item} sport="mbb" />
              ))}
            </div>
          </section>
        </>
      )}

      {/* ================================================================
          TAB 2: NEXT GAME — Dedicated Matchup Preview Room
          ================================================================ */}
      {resolvedSubTab === 'next-game' && (
        <section>
          {matchup?.available ? (
            <NextGameScout
              matchup={matchup}
              sport="mbb"
              onSelectPlayer={onSelectPlayer}
              onOpenGame={onSelectGame}
            />
          ) : (
            <div className="panel mbb-empty-nextgame">
              <div className="panel__header">
                <div>
                  <span className="kicker">Schedule Status</span>
                  <h2 className="panel__title" style={{ marginTop: '4px' }}>
                    No Upcoming Matchup Available for {seasonLabel}
                  </h2>
                  <p className="panel__subtitle" style={{ marginTop: '6px' }}>
                    All games in this season archive are complete, or the next opponent matchup preview is not yet published.
                  </p>
                </div>
                <Calendar size={20} style={{ color: 'var(--coyote-red)', flexShrink: 0 }} />
              </div>
              <div style={{ marginTop: '14px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {onSubTabChange && (
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => onSubTabChange('games-trends')}
                  >
                    View Completed Game Log
                  </button>
                )}
                {onSubTabChange && (
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => onSubTabChange('overview')}
                  >
                    Back to Overview
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* ================================================================
          TAB 3: PLAYERS — 4-Mode Scatter + 5-Lens Role-Aware Roster Table
          ================================================================ */}
      {resolvedSubTab === 'players' && (
        <>
          <section>
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker">Season Roster · 4 Chart Views</span>
                <h2>Player Efficiency &amp; Roles</h2>
                <p className="section-header__desc">
                  Plots each rotation player across scoring efficiency, defense and rebounding, playmaking, and overall impact — click any dot for full player stats.
                </p>
              </div>
              <div className="mbb-scatter-controls">
                <div
                  className="segmented mbb-segmented-wrap"
                  role="group"
                  aria-label="Select MBB scatter plot evaluation mode"
                >
                  {MBB_SCATTER_ORDER.map((modeKey) => {
                    const cfg = MBB_SCATTER_MODES[modeKey];
                    return (
                      <button
                        key={cfg.id}
                        type="button"
                        className={`segmented__btn ${
                          scatterMode === cfg.id ? 'segmented__btn--active' : ''
                        }`}
                        onClick={() => setScatterMode(cfg.id)}
                      >
                        {cfg.shortLabel}
                      </button>
                    );
                  })}
                </div>
                <div className="segmented mbb-segmented-wrap" role="group" aria-label="Filter scatter plot player pool">
                  <button
                    type="button"
                    className={`segmented__btn ${scatterScope === 'rotation' ? 'segmented__btn--active' : ''}`}
                    onClick={() => setScatterScope('rotation')}
                  >
                    Rotation (≥8 MPG)
                  </button>
                  <button
                    type="button"
                    className={`segmented__btn ${scatterScope === 'all' ? 'segmented__btn--active' : ''}`}
                    onClick={() => setScatterScope('all')}
                  >
                    All Qualified
                  </button>
                </div>
              </div>
            </div>

            <div className="panel">
              <div className="mbb-quad-grid">
                <div>
                  <div className="panel__header" style={{ marginBottom: '10px' }}>
                    <div>
                      <h3 className="panel__title" style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                        <Compass size={15} style={{ color: 'var(--coyote-red)', flexShrink: 0 }} />
                        <span>{activeScatterCfg.title}</span>
                      </h3>
                      <p className="panel__subtitle">
                        {activeScatterCfg.subtitle}
                        {onSelectPlayer ? ' · Click any player dot for full profile' : ''}
                      </p>
                    </div>
                    {split !== 'all' && (
                      <span className="tag tag--steel">Season Cumulative Roster</span>
                    )}
                  </div>

                  <ScatterPlot
                    data={scatterPoints}
                    xKey={activeScatterCfg.xKey}
                    yKey={activeScatterCfg.yKey}
                    labelKey="shortLabel"
                    sizeKey={activeScatterCfg.sizeKey}
                    colorKey="dotColor"
                    xLabel={activeScatterCfg.xLabel}
                    yLabel={activeScatterCfg.yLabel}
                    xFormat={activeScatterCfg.xFormat}
                    yFormat={activeScatterCfg.yFormat}
                    xBenchmark={activeScatterCfg.xBenchmark}
                    yBenchmark={activeScatterCfg.yBenchmark}
                    height={360}
                    onPointClick={onSelectPlayer ? (pt) => onSelectPlayer(pt) : undefined}
                    quadrants={activeScatterCfg.quadrants}
                    emptyMessage={activeScatterCfg.emptyMessage}
                    renderTooltip={(p) => (
                      <div>
                        <div className="chart-tooltip__title">
                          {p.name} {p.position ? `(${p.position})` : ''} · {p.roleGroup}
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Impact Index</span>
                          <span className="chart-tooltip__val">
                            {fmtNum(p.impactIndex, 1)} / 100 · {p.tier}
                          </span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Top Strength</span>
                          <span className="chart-tooltip__val">{p.topStrengthLabel}</span>
                        </div>
                        {scatterMode === 'usageTs' && (
                          <div className="chart-tooltip__row">
                            <span className="chart-tooltip__key">TS% / USG%</span>
                            <span className="chart-tooltip__val">
                              {fmtPct(p.tsPct)} / {fmtPct(p.usgPct)}
                            </span>
                          </div>
                        )}
                        {scatterMode === 'defenseGlass' && (
                          <div className="chart-tooltip__row">
                            <span className="chart-tooltip__key">TRB% / Stocks40</span>
                            <span className="chart-tooltip__val">
                              {fmtPct(p.trbPct)} / {fmtNum(p.stocksPer40, 1)}
                            </span>
                          </div>
                        )}
                        {scatterMode === 'playmaking' && (
                          <div className="chart-tooltip__row">
                            <span className="chart-tooltip__key">AST% / AST:TOV</span>
                            <span className="chart-tooltip__val">
                              {fmtPct(p.astPct)} / {fmtNum(p.astToTov, 2)}
                            </span>
                          </div>
                        )}
                        {scatterMode === 'impactMinutes' && (
                          <div className="chart-tooltip__row">
                            <span className="chart-tooltip__key">MPG / GmSc40</span>
                            <span className="chart-tooltip__val">
                              {fmtNum(p.mpg, 1)}m / {fmtNum(p.gameScorePer40, 1)}
                            </span>
                          </div>
                        )}
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">PPG / RPG / APG</span>
                          <span className="chart-tooltip__val">
                            {fmtNum(p.ppg, 1)} / {fmtNum(p.rpg, 1)} / {fmtNum(p.apg, 1)} · {fmtNum(p.mpg, 1)}m
                          </span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Role Group</span>
                          <span className="chart-tooltip__val">{p.displayQuadrant}</span>
                        </div>
                        {onSelectPlayer && (
                          <div className="mbb-tooltip-cue">Click dot for full player profile →</div>
                        )}
                      </div>
                    )}
                  />
                </div>

                {/* Right Column: Dynamic Mode Quadrant Breakdown */}
                <div className="mbb-quad-legend">
                  {activeScatterCfg.cards.map((q) => {
                    const list = quadrantBuckets[q.key] || [];
                    return (
                      <div key={q.key} className={`mbb-quad-card ${q.cls}`}>
                        <div className="mbb-quad-card__top">
                          <span className="mbb-quad-card__name">
                            <span
                              className="mbb-quad-card__dot"
                              style={{ background: q.swatch }}
                              aria-hidden="true"
                            />
                            {q.key}
                          </span>
                          <span className="mbb-quad-card__count">{list.length}</span>
                        </div>
                        <p className="mbb-quad-card__desc">{q.desc}</p>
                        <div className="mbb-quad-card__players">
                          {list.length > 0
                            ? list.slice(0, 4).map((p, i) => (
                                <React.Fragment key={p.id || p.name}>
                                  {i > 0 && <span className="mbb-quad-sep"> · </span>}
                                  {onSelectPlayer ? (
                                    <button
                                      type="button"
                                      className="mbb-quad-player-btn"
                                      onClick={() => onSelectPlayer(p)}
                                      title={`Open ${p.name} player profile`}
                                    >
                                      {shortPlayerLabel(p.name)} ({activeScatterCfg.cardMetric(p)})
                                    </button>
                                  ) : (
                                    <span>
                                      {shortPlayerLabel(p.name)} ({activeScatterCfg.cardMetric(p)})
                                    </span>
                                  )}
                                </React.Fragment>
                              ))
                            : 'None in current roster'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* 5-Lens Role-Aware Player Table */}
          <section>
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker">Roster Statistics · 5 Stat Views</span>
                <h2>Roster Statistics by Role</h2>
                <p className="section-header__desc">
                  Compare every Coyote across All-Around Impact, Scoring, Playmaking, Defense &amp; Glass, and Per-40 stats — hover any column header for a plain-English definition or click a player row for game logs.
                  {split !== 'all' ? ' (Season roster totals shown.)' : ''}
                </p>
              </div>
            </div>

            <div className="mbb-lens-bar">
              <div className="mbb-lens-bar__top">
                <span className="mbb-lens-bar__kicker">
                  <Layers size={13} aria-hidden="true" />
                  <span>Stat View</span>
                </span>
                <div
                  className="mbb-lens-tabs"
                  role="tablist"
                  aria-label="Men's Basketball player stat views"
                >
                  {PLAYER_LENSES.map((lens) => {
                    const isActive = playerLens === lens.id;
                    return (
                      <button
                        key={lens.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        className={`mbb-lens-btn ${isActive ? 'mbb-lens-btn--active' : ''}`}
                        onClick={() => setPlayerLens(lens.id)}
                      >
                        {lens.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <p className="mbb-lens-bar__desc">{activeLensMeta.desc}</p>
            </div>

            <StatTable
              key={`mbb-matrix-${playerLens}-${activeSeason}`}
              sport="mbb"
              columns={playerColumns}
              rows={enrichedPlayers}
              defaultSort={activeLensMeta.defaultSort}
              searchKeys={['name', 'position', 'roleGroup', 'tier', 'topStrengthLabel', 'quadrant', 'year']}
              searchPlaceholder="Search player, role, tier, or strength…"
              filterKey="roleGroup"
              filterLabel="All Roles"
              highlightTopN={3}
              compact
              caption={`${activeSeason} Roster · ${activeLensMeta.label}`}
              exportFileName={`usd-mbb-players-${activeSeason}-${playerLens}.csv`}
              onRowClick={onSelectPlayer ? (row) => onSelectPlayer(row) : undefined}
              emptyMessage="No Men's Basketball player statistics loaded for this season."
            />
          </section>
        </>
      )}

      {/* ================================================================
          TAB 4: GAMES & TRENDS — Rolling Trend + Game Log + Upcoming Schedule
          ================================================================ */}
      {resolvedSubTab === 'games-trends' && (
        <>
          <section>
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker">Season Progression</span>
                <h2>Rolling 5-Game Efficiency Trend</h2>
                <p className="section-header__desc">
                  Tracks South Dakota&apos;s points scored and allowed per 100 possessions over the season — click any game point to open the full box score.
                </p>
              </div>
              <div className="segmented" role="group" aria-label="Select trend chart series">
                <button
                  type="button"
                  className={`segmented__btn ${trendMode === 'rolling' ? 'segmented__btn--active' : ''}`}
                  onClick={() => setTrendMode('rolling')}
                >
                  Rolling 5-Gm ORtg/DRtg
                </button>
                <button
                  type="button"
                  className={`segmented__btn ${trendMode === 'raw' ? 'segmented__btn--active' : ''}`}
                  onClick={() => setTrendMode('raw')}
                >
                  Game ORtg/DRtg
                </button>
                <button
                  type="button"
                  className={`segmented__btn ${trendMode === 'gmsc' ? 'segmented__btn--active' : ''}`}
                  onClick={() => setTrendMode('gmsc')}
                >
                  Game Score
                </button>
              </div>
            </div>

            <div className="panel">
              <div className="panel__header">
                <div>
                  <h3 className="panel__title">
                    {trendMode === 'rolling'
                      ? 'Rolling 5-Game Offensive vs. Defensive Rating'
                      : trendMode === 'raw'
                      ? 'Single-Game Offensive vs. Defensive Rating'
                      : 'Team Game Score by Game'}
                  </h3>
                  <p className="panel__subtitle">
                    Higher <StatTerm term="ortg" sport="mbb">ORtg</StatTerm> (red) and lower{' '}
                    <StatTerm term="drtg" sport="mbb">DRtg</StatTerm> (slate) indicate stronger play · Click any point for box scores.
                  </p>
                </div>
                <TrendingUp size={17} style={{ color: 'var(--coyote-red)', flexShrink: 0 }} />
              </div>

              <TrendLineChart
                data={trendData}
                xKey="label"
                series={trendSeriesConfig.series}
                yLabel={trendSeriesConfig.yLabel}
                yFormat={(v) => (Number.isFinite(v) ? v.toFixed(0) : '—')}
                referenceLine={trendSeriesConfig.refLine}
                height={320}
                onPointClick={(row) => row && onSelectGame?.(row.raw || row)}
                emptyMessage={`No completed ${activeSplitLabel.toLowerCase()} games to chart efficiency trend.`}
                renderTooltip={(row) => (
                  <div>
                    <div className="chart-tooltip__title">
                      {row.result || '—'} vs {row.opponent} ({row.scoreText})
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">Date</span>
                      <span className="chart-tooltip__val">{fmtDateShort(row.dateDisplay)}</span>
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">Game ORtg / DRtg</span>
                      <span className="chart-tooltip__val">
                        {fmtNum(row.ortg, 1)} / {fmtNum(row.drtg, 1)}
                      </span>
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">5-Gm Roll ORtg / DRtg</span>
                      <span className="chart-tooltip__val">
                        {fmtNum(row.ortg5, 1)} / {fmtNum(row.drtg5, 1)}
                      </span>
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">Net Rtg / Pace</span>
                      <span className="chart-tooltip__val">
                        {fmtSigned(row.netRtg, 1)} / {fmtNum(row.pace, 1)}
                      </span>
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">Game Score</span>
                      <span className="chart-tooltip__val">{fmtNum(row.gameScore, 1)}</span>
                    </div>
                    {onSelectGame && (
                      <div className="mbb-tooltip-cue">Click point for full game breakdown →</div>
                    )}
                  </div>
                )}
              />

              {/* Linear Season Trend Slopes */}
              <div className="mbb-momentum-strip">
                <span className="mbb-slope-item">
                  <StatTerm term="ortg" sport="mbb">ORtg</StatTerm> Trend:{' '}
                  <strong>
                    {report?.momentum?.ortgTrend?.n >= 3
                      ? `${fmtSigned(report.momentum.ortgTrend.slope, 2)}/gm`
                      : '—'}
                  </strong>
                </span>
                <span className="mbb-slope-item">
                  <StatTerm term="drtg" sport="mbb">DRtg</StatTerm> Trend:{' '}
                  <strong>
                    {report?.momentum?.drtgTrend?.n >= 3
                      ? `${fmtSigned(report.momentum.drtgTrend.slope, 2)}/gm`
                      : '—'}
                  </strong>
                </span>
                <span className="mbb-slope-item">
                  <StatTerm term="netRtg" sport="mbb">Net Rtg</StatTerm> Trend:{' '}
                  <strong>
                    {report?.momentum?.netRtgTrend?.n >= 3
                      ? `${fmtSigned(report.momentum.netRtgTrend.slope, 2)}/gm`
                      : '—'}
                  </strong>
                </span>
              </div>
            </div>
          </section>

          <section className="stack-md">
            <div className="section-header" style={{ marginBottom: 0 }}>
              <div className="section-header__left">
                <span className="kicker">Completed Games</span>
                <h2>Game-by-Game Efficiency Log</h2>
                <p className="section-header__desc">
                  Final scores, halftime splits, pace, and efficiency ratings for every completed game — click any row for full team and player box scores.
                </p>
              </div>
            </div>

            <StatTable
              sport="mbb"
              columns={gameLogColumns}
              rows={gameLog}
              defaultSort={{ key: 'dateDisplay', dir: 'desc' }}
              searchKeys={['opponent', 'opponentShort', 'opponentAbbr', 'venue', 'dateDisplay']}
              searchPlaceholder="Search opponent or venue…"
              filterKey="result"
              filterLabel="All Results"
              compact
              caption={`${activeSplitLabel} · ${gameLog.length} Completed`}
              exportFileName={`usd-mbb-gamelog-${activeSeason}-${split}.csv`}
              onRowClick={(g) => g && onSelectGame?.(g.raw || g)}
              emptyMessage={`No completed games recorded for ${activeSeason} (${activeSplitLabel}).`}
            />

            {/* Compact 3-Column Upcoming Schedule Ledger */}
            <div className="panel">
              <div className="panel__header">
                <div>
                  <h3 className="panel__title">
                    Upcoming Schedule ({upcomingGames.length})
                  </h3>
                  <p className="panel__subtitle">
                    {upcomingGames.length > 0
                      ? `Remaining ${activeSplitLabel.toLowerCase()} games for ${activeSeason} · Select any matchup to view details`
                      : `${activeSeason} schedule is complete — all games finalized.`}
                  </p>
                </div>
                <Calendar size={17} style={{ color: 'var(--coyote-red)', flexShrink: 0 }} />
              </div>

              {upcomingGames.length > 0 ? (
                <div className="mbb-fixture-ledger" role="list">
                  {upcomingGames.map((u, idx) => {
                    const loc = u.location || 'neutral';
                    const locCode = loc === 'home' ? 'H' : loc === 'away' ? 'A' : 'N';
                    const oppName = u.opponent?.name || u.opponent?.shortName || 'TBA';
                    const oppRank = u.opponent?.rank;
                    return (
                      <button
                        key={u.id || `up-${idx}`}
                        type="button"
                        role="listitem"
                        className={`mbb-fixture-cell ${u.isConference ? 'mbb-fixture-cell--conf' : ''}`}
                        onClick={() => onSelectGame && onSelectGame(u)}
                      >
                        <div className="mbb-fixture-cell__meta">
                          <span className="mbb-fixture-cell__date">
                            {fmtDateShort(u.dateDisplay || u.date)}
                          </span>
                          <span className="mbb-fixture-cell__badges">
                            <span
                              className={`mbb-loc-pill ${
                                loc === 'home'
                                  ? 'mbb-loc-pill--home'
                                  : loc === 'away'
                                  ? 'mbb-loc-pill--away'
                                  : ''
                              }`}
                            >
                              {locCode}
                            </span>
                            {u.isConference && (
                              <span className="mbb-summit-chip">SL</span>
                            )}
                          </span>
                        </div>
                        <div className="mbb-fixture-cell__opp">
                          <span className="mbb-fixture-cell__prefix">
                            {loc === 'away' ? '@' : 'vs'}
                          </span>{' '}
                          {oppRank ? `#${oppRank} ` : ''}
                          {oppName}
                        </div>
                        <div className="mbb-fixture-cell__venue">
                          {u.venue || 'Venue TBA'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="mbb-scope-note">
                  No upcoming games remaining in this filter. Switch to 2026-27 to view upcoming Summit League and non-conference games.
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
