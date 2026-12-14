import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Calendar,
  Compass,
  Crosshair,
  Flame,
  Layers,
  ShieldAlert,
  TrendingUp,
  Users,
} from 'lucide-react';
import { formatCentralDate } from '../analytics/centralTime.js';
import { conferenceStandingText, leagueOpenerText } from '../analytics/contestLabel.js';
import { analyzeWomensBasketball } from '../analytics/index.js';
import BasketballSeason from '../components/season/BasketballSeason.jsx';
import { useCharlieData } from '../hooks/useCharlieData.js';
import BrandMark from '../components/BrandMark.jsx';
import {
  HeatmapGrid,
  RadarChart,
  ScatterPlot,
  TrendLineChart,
  scoreTierColor,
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
import './WomensBasketballView.css';

const SPLIT_OPTIONS = [
  { key: 'all', label: 'All Games' },
  { key: 'conference', label: 'Summit League' },
  { key: 'home', label: 'Home' },
  { key: 'away', label: 'Away' },
];

/**
 * USD Coyotes tonal palette for player role categories.
 * Restrained Coyote Red / Deep Crimson / Obsidian / Carbon / Pewter hierarchy.
 */
const ARCHETYPE_STYLES = {
  'Two-Way Contributor': { color: 'var(--coyote-red-text)', bg: 'var(--coyote-red-tint)', border: 'var(--border-strong)' },
  'Two-Way Star': { color: 'var(--coyote-red-text)', bg: 'var(--coyote-red-tint)', border: 'var(--border-strong)' },
  'Two-Way Anchor': { color: 'var(--coyote-red-text)', bg: 'var(--coyote-red-tint)', border: 'var(--border-strong)' },
  'Defensive Specialist': { color: 'var(--tone-negative)', bg: 'var(--tone-negative-bg)', border: 'var(--border-strong)' },
  'Defensive Disruptor': { color: 'var(--tone-negative)', bg: 'var(--tone-negative-bg)', border: 'var(--border-strong)' },
  'Key Reserve': { color: 'var(--coyote-red-text)', bg: 'var(--coyote-red-tint)', border: 'var(--border-strong)' },
  'Bench Spark': { color: 'var(--coyote-red-text)', bg: 'var(--coyote-red-tint)', border: 'var(--border-strong)' },
  '3-Point Shooter': { color: 'var(--coyote-red-text)', bg: 'var(--coyote-red-tint)', border: 'var(--border-strong)' },
  'Perimeter Threat': { color: 'var(--coyote-red-text)', bg: 'var(--coyote-red-tint)', border: 'var(--border-strong)' },
  Playmaker: { color: 'var(--ink-primary)', bg: 'var(--tone-steel-bg)', border: 'var(--border-strong)' },
  'Floor General': { color: 'var(--ink-primary)', bg: 'var(--tone-steel-bg)', border: 'var(--border-strong)' },
  Rebounder: { color: 'var(--ink-secondary)', bg: 'var(--bg-recessed)', border: 'var(--border-strong)' },
  'Glass Cleaner': { color: 'var(--ink-secondary)', bg: 'var(--bg-recessed)', border: 'var(--border-strong)' },
  'Rotation Contributor': { color: 'var(--ink-muted)', bg: 'var(--bg-surface-subtle)', border: 'var(--border-hairline)' },
  'Depth Reserve': { color: 'var(--ink-faint)', bg: 'var(--bg-surface-subtle)', border: 'var(--border-hairline)' },
};

const WBB_PLAYER_LENSES = [
  {
    id: 'allAround',
    label: 'All-Around Impact',
    defaultSort: { key: 'impactIndex', dir: 'desc' },
    desc: 'Role-weighted overall score comparing defenders, rebounders, passers, and scorers on a 0–100 scale.',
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
    desc: 'Steals, blocks, combined stocks per 40 minutes, offensive and defensive rebounding rates, and foul discipline.',
  },
  {
    id: 'per40',
    label: 'Per-40 & Reliability',
    defaultSort: { key: 'reliabilityPillar', dir: 'desc' },
    desc: 'Minutes-adjusted per-40 stats, Game Score per 40, game-to-game consistency, and estimated win shares.',
  },
];

const WBB_SCATTER_MODES = [
  {
    id: 'impact',
    label: 'Impact vs. Minutes',
    xKey: 'mpg',
    yKey: 'impactIndex',
    sizeKey: 'ppg',
    xLabel: 'Minutes Per Game (MPG)',
    yLabel: 'All-Around Impact Index (0–100)',
    xFormat: (v) => (isFiniteNum(v) ? `${Number(v).toFixed(0)}m` : '—'),
    yFormat: (v) => (isFiniteNum(v) ? Number(v).toFixed(0) : '—'),
    xBenchmark: 20,
    yBenchmark: 60,
    quadrants: {
      topRight: 'High-Impact Starters',
      topLeft: 'Per-Minute Contributors',
      bottomRight: 'High-Minute Starters',
      bottomLeft: 'Reserve Depth',
    },
    caption: 'Overall Impact Index vs. MPG (bubble size = PPG)',
  },
  {
    id: 'consistency',
    label: 'Pts/40 vs. Consistency',
    xKey: 'ptsPer40',
    yKey: 'consistencyScore',
    sizeKey: 'mpg',
    xLabel: 'Points Per 40 Minutes',
    yLabel: 'Game Score Consistency (0–100)',
    xFormat: (v) => (isFiniteNum(v) ? Number(v).toFixed(1) : '—'),
    yFormat: (v) => (isFiniteNum(v) ? Number(v).toFixed(0) : '—'),
    xBenchmark: undefined,
    yBenchmark: undefined,
    quadrants: {
      topRight: 'Reliable Scorers',
      topLeft: 'Defense & Role',
      bottomRight: 'High-Variance Scorers',
      bottomLeft: 'Reserve Depth',
    },
    caption: 'Scoring rate vs. game-to-game stability (bubble size = MPG)',
  },
  {
    id: 'twoway',
    label: 'TS% vs. Stocks/40',
    xKey: 'tsPct',
    yKey: 'stocksPer40',
    sizeKey: 'mpg',
    xLabel: 'True Shooting Percentage (TS%)',
    yLabel: 'Steals + Blocks Per 40 (Stocks/40)',
    xFormat: (v) => (isFiniteNum(v) ? `${Number(v).toFixed(0)}%` : '—'),
    yFormat: (v) => (isFiniteNum(v) ? Number(v).toFixed(1) : '—'),
    xBenchmark: 52,
    yBenchmark: 2.2,
    quadrants: {
      topRight: 'Two-Way Contributors',
      topLeft: 'Defensive Specialists',
      bottomRight: 'Efficient Finishers',
      bottomLeft: 'Support Rotation',
    },
    caption: 'Shooting efficiency vs. steals and blocks per 40 (bubble size = MPG)',
  },
  {
    id: 'playGlass',
    label: 'Playmaking & Glass',
    xKey: 'astPer40',
    yKey: 'rebPer40',
    sizeKey: 'mpg',
    xLabel: 'Assists Per 40 Minutes (AST/40)',
    yLabel: 'Rebounds Per 40 Minutes (REB/40)',
    xFormat: (v) => (isFiniteNum(v) ? Number(v).toFixed(1) : '—'),
    yFormat: (v) => (isFiniteNum(v) ? Number(v).toFixed(1) : '—'),
    xBenchmark: 3.0,
    yBenchmark: 7.0,
    quadrants: {
      topRight: 'Playmakers & Rebounders',
      topLeft: 'Rebounders',
      bottomRight: 'Playmakers',
      bottomLeft: 'Perimeter Shooters',
    },
    caption: 'Assists vs. rebounds per 40 minutes (bubble size = MPG)',
  },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function isFiniteNum(v) {
  return v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
}

function fmtNum(v, decimals = 1) {
  if (!isFiniteNum(v)) return '—';
  return Number(v).toFixed(decimals);
}

function fmtSigned(v, decimals = 1) {
  if (!isFiniteNum(v)) return '—';
  const n = Number(v);
  if (Math.abs(n) < 1e-9) return (0).toFixed(decimals);
  return `${n > 0 ? '+' : ''}${n.toFixed(decimals)}`;
}

function fmtPct(v, decimals = 1) {
  if (!isFiniteNum(v)) return '—';
  return `${Number(v).toFixed(decimals)}%`;
}

function fmtDateShort(dateStr, isoDate) {
  const primary = isoDate && String(isoDate).includes('T') ? isoDate : dateStr;
  const label = formatCentralDate(primary, dateStr);
  return label === 'TBD' ? '—' : label;
}

function locationPrefix(loc) {
  if (loc === 'away') return '@';
  if (loc === 'neutral') return 'vs (N)';
  return 'vs';
}

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function getArchetypeStyle(arch) {
  return ARCHETYPE_STYLES[arch] || ARCHETYPE_STYLES['Rotation Contributor'];
}

function normalizePlayerName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function getPillarScore(evaluation, key) {
  const found = evaluation?.pillars?.find((pl) => pl.key === key);
  return isFiniteNum(found?.score) ? Number(found.score) : null;
}

function wbbTierClass(tier) {
  switch (tier) {
    case 'Elite':
      return 'wbb-tier--elite';
    case 'High Impact':
      return 'wbb-tier--high';
    case 'Solid Contributor':
      return 'wbb-tier--solid';
    case 'Developing':
      return 'wbb-tier--dev';
    default:
      return 'wbb-tier--limited';
  }
}

function wbbBarColor(score) {
  return scoreTierColor(score, { high: 70, mid: 56 });
}

/**
 * Custom SVG semi-circular Disruption Index Gauge (0-100, D1 WBB avg marker at 50).
 * Styled in USD Coyote Red, Obsidian, and Pewter precision.
 */
function DisruptionGauge({ value }) {
  const valid = isFiniteNum(value);
  const score = valid ? clamp(Number(value), 0, 100) : 0;
  const cx = 86;
  const cy = 88;
  const r = 54;
  const startAngle = Math.PI; // left (180 deg)
  const endAngle = 0; // right (0 deg)
  const valAngle = startAngle - (score / 100) * Math.PI;

  const arcPoint = (angle, radius = r) => ({
    x: cx + Math.cos(angle) * radius,
    y: cy - Math.sin(angle) * radius,
  });

  const bgStart = arcPoint(startAngle);
  const bgEnd = arcPoint(endAngle);
  const valEnd = arcPoint(valAngle);

  // D1 benchmark tick at 50 (top = PI/2)
  const tickInner = arcPoint(Math.PI / 2, r - 8);
  const tickOuter = arcPoint(Math.PI / 2, r + 8);

  const strokeColor = !valid
    ? '#CFD4DC'
    : score >= 50
      ? CHART_POSITIVE
      : CHART_NEUTRAL;

  const tierLabel = !valid
    ? 'No Sample'
    : score >= 62
      ? 'High-Pressure'
      : score >= 50
        ? 'Above D1 Avg'
        : 'Disciplined Base';

  return (
    <div className="wbb-gauge-box">
      <svg
        width="172"
        height="112"
        viewBox="0 0 172 112"
        role="img"
        aria-label={`Defensive Disruption Index ${valid ? score.toFixed(1) : 'unavailable'} out of 100`}
      >
        <path
          d={`M ${bgStart.x.toFixed(2)} ${bgStart.y.toFixed(2)} A ${r} ${r} 0 0 1 ${bgEnd.x.toFixed(2)} ${bgEnd.y.toFixed(2)}`}
          fill="none"
          stroke="var(--bg-recessed)"
          strokeWidth="11"
          strokeLinecap="butt"
        />
        {valid && score > 0 && (
          <path
            d={`M ${bgStart.x.toFixed(2)} ${bgStart.y.toFixed(2)} A ${r} ${r} 0 0 1 ${valEnd.x.toFixed(2)} ${valEnd.y.toFixed(2)}`}
            fill="none"
            stroke={strokeColor}
            strokeWidth="11"
            strokeLinecap="butt"
          />
        )}
        {/* D1 WBB Avg (50) Benchmark Tick */}
        <line
          x1={tickInner.x.toFixed(2)}
          y1={tickInner.y.toFixed(2)}
          x2={tickOuter.x.toFixed(2)}
          y2={tickOuter.y.toFixed(2)}
          stroke="var(--ink-primary)"
          strokeWidth="2"
        />
        <text
          x={cx}
          y="14"
          textAnchor="middle"
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '8.5px',
            fontWeight: 700,
            fill: 'var(--ink-muted)',
            letterSpacing: '0.06em',
          }}
        >
          D1 AVG 50
        </text>
        <text
          x={cx}
          y="73"
          textAnchor="middle"
          style={{
            fontFamily: 'var(--font-monument)',
            fontSize: '33px',
            fontWeight: 400,
            letterSpacing: '0.02em',
            fill: 'var(--ink-primary)',
          }}
        >
          {valid ? score.toFixed(1) : '—'}
        </text>
        <text
          x={cx}
          y="89"
          textAnchor="middle"
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '8.5px',
            fontWeight: 700,
            fill: score >= 50 ? CHART_POSITIVE : CHART_NEUTRAL,
            textTransform: 'uppercase',
            letterSpacing: '0.08em',
          }}
        >
          {tierLabel}
        </text>
        <text x="26" y="105" style={{ fontFamily: 'var(--font-mono)', fontSize: '9px', fill: 'var(--ink-faint)' }}>
          0
        </text>
        <text
          x="146"
          y="105"
          textAnchor="end"
          style={{ fontFamily: 'var(--font-mono)', fontSize: '9px', fill: 'var(--ink-faint)' }}
        >
          100
        </text>
      </svg>
      <span className="wbb-gauge-caption">
        <StatTerm term="disruptionIndex" sport="wbb">Disruption Index</StatTerm>
      </span>
    </div>
  );
}

/**
 * Custom SVG Horizontal Concentration Visual for Rotation Depth & Lineup Balance.
 * Uses a deliberate USD tonal ramp (Coyote Red → Deep Crimson → Obsidian → Carbon → Pewter → Silver → Light Pewter).
 */
function RotationConcentrationStudio({ players, rotationDepth, onSelectPlayer }) {
  const [hoveredPlayer, setHoveredPlayer] = useState(null);

  const starterRamp = [
    { bg: '#AD0000', fg: '#FFFFFF' },
    { bg: '#82000B', fg: '#FFFFFF' },
    { bg: '#3A4150', fg: '#FFFFFF' },
    { bg: '#4C5566', fg: '#FFFFFF' },
    { bg: '#3B4049', fg: '#FFFFFF' },
  ];
  const benchRamp = [
    { bg: '#6E737B', fg: '#FFFFFF' },
    { bg: '#8C929C', fg: '#FFFFFF' },
    { bg: '#B4B4B4', fg: '#0F1115' },
    { bg: '#C7CBD2', fg: '#0F1115' },
    { bg: '#D4D7DD', fg: '#0F1115' },
    { bg: '#E2E5EA', fg: '#0F1115' },
  ];

  const { minSegments, ptsSegments, top3MinX, top3PtsX, topRotation } = useMemo(() => {
    const valid = (Array.isArray(players) ? players : []).filter((p) => p && (p.min > 0 || p.pts > 0));
    const byMin = [...valid].sort((a, b) => (b.minutesSharePct ?? 0) - (a.minutesSharePct ?? 0));
    const byPts = [...valid].sort((a, b) => (b.scoringSharePct ?? 0) - (a.scoringSharePct ?? 0));

    const buildSegs = (list, key) => {
      const total = list.reduce((acc, p) => acc + (isFiniteNum(p[key]) ? Number(p[key]) : 0), 0) || 100;
      let cursor = 0;
      let sIdx = 0;
      let bIdx = 0;
      return list.map((p) => {
        const share = isFiniteNum(p[key]) ? Number(p[key]) : 0;
        const pctWidth = (share / total) * 100;
        const tone = p.isPrimaryStarter
          ? starterRamp[Math.min(sIdx++, starterRamp.length - 1)]
          : benchRamp[Math.min(bIdx++, benchRamp.length - 1)];
        const seg = {
          player: p,
          x: cursor,
          width: pctWidth,
          share,
          color: tone.bg,
          textColor: tone.fg,
        };
        cursor += pctWidth;
        return seg;
      });
    };

    const mSegs = buildSegs(byMin, 'minutesSharePct');
    const pSegs = buildSegs(byPts, 'scoringSharePct');
    const t3Min = mSegs.slice(0, 3).reduce((acc, s) => acc + s.width, 0);
    const t3Pts = pSegs.slice(0, 3).reduce((acc, s) => acc + s.width, 0);

    return {
      minSegments: mSegs,
      ptsSegments: pSegs,
      top3MinX: t3Min,
      top3PtsX: t3Pts,
      topRotation: byMin.slice(0, 10),
    };
  }, [players]);

  if (!topRotation.length) {
    return <div className="chart-empty">No player minutes or scoring distribution data available.</div>;
  }

  const maxBarShare = Math.max(
    ...topRotation.map((p) => Math.max(p.minutesSharePct ?? 0, p.scoringSharePct ?? 0)),
    20
  );

  const svgW = 560;
  const barX = 112;
  const barW = 432;

  return (
    <div className="wbb-rot-svg-wrap">
      <div className="chart-legend" style={{ marginBottom: '12px' }}>
        <span className="chart-legend__item">
          <span className="chart-legend__swatch" style={{ background: 'var(--coyote-red)' }} />
          Primary Starters (Crimson / Obsidian)
        </span>
        <span className="chart-legend__item">
          <span className="chart-legend__swatch" style={{ background: 'var(--chart-series-3)' }} />
          Bench Unit (Pewter / Silver)
        </span>
        <span className="chart-legend__item">
          <span
            className="chart-legend__swatch"
            style={{ background: 'transparent', borderTop: '2px dashed #0F1115' }}
          />
          Top-3 Share Cutoff
        </span>
      </div>

      <svg
        className="chart-svg"
        viewBox={`0 0 ${svgW} 120`}
        height="120"
        role="img"
        aria-label="Horizontal concentration chart of minutes share and scoring share across rotation"
      >
        {/* Minutes Concentration Ribbon */}
        <text
          x="0"
          y="32"
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '10px',
            fontWeight: 700,
            fill: 'var(--ink-primary)',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
          }}
        >
          MINUTES SHARE
        </text>
        <text
          x="0"
          y="45"
          style={{ fontFamily: 'var(--font-mono)', fontSize: '9.5px', fill: 'var(--ink-muted)' }}
        >
          Top 3: {fmtPct(rotationDepth?.top3MinutesShare)}
        </text>

        <rect x={barX} y="16" width={barW} height="30" rx="2" fill="var(--bg-recessed)" />
        {minSegments.map((seg) => {
          const sx = barX + (seg.x / 100) * barW;
          const sw = Math.max(0, (seg.width / 100) * barW - 1.2);
          const isHot = hoveredPlayer?.id === seg.player.id;
          return (
            <g
              key={`min-${seg.player.id}`}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoveredPlayer(seg.player)}
              onMouseLeave={() => setHoveredPlayer(null)}
              onClick={() => onSelectPlayer?.(seg.player)}
            >
              <rect
                x={sx}
                y="16"
                width={sw}
                height="30"
                fill={seg.color}
                fillOpacity={hoveredPlayer && !isHot ? 0.45 : 0.96}
                stroke={isHot ? 'var(--ink-primary)' : 'var(--bg-surface)'}
                strokeWidth={isHot ? '1.6' : '0.9'}
              />
              {sw > 30 && (
                <text
                  x={sx + sw / 2}
                  y="34"
                  textAnchor="middle"
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: '9px',
                    fontWeight: 700,
                    fill: seg.textColor,
                    pointerEvents: 'none',
                  }}
                >
                  {seg.player.jersey ? `#${seg.player.jersey}` : `${Math.round(seg.share)}%`}
                </text>
              )}
            </g>
          );
        })}
        {/* Top-3 Minutes Marker */}
        <line
          x1={barX + (top3MinX / 100) * barW}
          x2={barX + (top3MinX / 100) * barW}
          y1="10"
          y2="52"
          stroke="var(--ink-primary)"
          strokeWidth="1.5"
          strokeDasharray="3 2"
        />

        {/* Scoring Concentration Ribbon */}
        <text
          x="0"
          y="84"
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '10px',
            fontWeight: 700,
            fill: 'var(--ink-primary)',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
          }}
        >
          SCORING SHARE
        </text>
        <text
          x="0"
          y="97"
          style={{ fontFamily: 'var(--font-mono)', fontSize: '9.5px', fill: 'var(--ink-muted)' }}
        >
          Top 3: {fmtPct(rotationDepth?.top3ScoringShare)}
        </text>

        <rect x={barX} y="68" width={barW} height="30" rx="2" fill="var(--bg-recessed)" />
        {ptsSegments.map((seg) => {
          const sx = barX + (seg.x / 100) * barW;
          const sw = Math.max(0, (seg.width / 100) * barW - 1.2);
          const isHot = hoveredPlayer?.id === seg.player.id;
          return (
            <g
              key={`pts-${seg.player.id}`}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoveredPlayer(seg.player)}
              onMouseLeave={() => setHoveredPlayer(null)}
              onClick={() => onSelectPlayer?.(seg.player)}
            >
              <rect
                x={sx}
                y="68"
                width={sw}
                height="30"
                fill={seg.color}
                fillOpacity={hoveredPlayer && !isHot ? 0.45 : 0.96}
                stroke={isHot ? 'var(--ink-primary)' : 'var(--bg-surface)'}
                strokeWidth={isHot ? '1.6' : '0.9'}
              />
              {sw > 30 && (
                <text
                  x={sx + sw / 2}
                  y="86"
                  textAnchor="middle"
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: '9px',
                    fontWeight: 700,
                    fill: seg.textColor,
                    pointerEvents: 'none',
                  }}
                >
                  {seg.player.jersey ? `#${seg.player.jersey}` : `${Math.round(seg.share)}%`}
                </text>
              )}
            </g>
          );
        })}
        {/* Top-3 Scoring Marker */}
        <line
          x1={barX + (top3PtsX / 100) * barW}
          x2={barX + (top3PtsX / 100) * barW}
          y1="62"
          y2="104"
          stroke="var(--ink-primary)"
          strokeWidth="1.5"
          strokeDasharray="3 2"
        />

        {/* Axis Ticks */}
        {[0, 25, 50, 75, 100].map((t) => (
          <text
            key={t}
            x={barX + (t / 100) * barW}
            y="116"
            textAnchor={t === 0 ? 'start' : t === 100 ? 'end' : 'middle'}
            style={{ fontFamily: 'var(--font-mono)', fontSize: '9px', fill: 'var(--ink-faint)' }}
          >
            {t}%
          </text>
        ))}
      </svg>

      <div className={`wbb-rot-hover-bar ${hoveredPlayer ? 'wbb-rot-hover-bar--active' : ''}`}>
        {hoveredPlayer ? (
          <>
            <span>
              <strong>
                {hoveredPlayer.jersey ? `#${hoveredPlayer.jersey} ` : ''}
                {hoveredPlayer.name}
              </strong>{' '}
              ({hoveredPlayer.isPrimaryStarter ? 'Starter' : 'Bench'} · {hoveredPlayer.position})
            </span>
            <span>
              MIN <strong>{fmtPct(hoveredPlayer.minutesSharePct)}</strong> ({fmtNum(hoveredPlayer.mpg)} MPG) · PTS{' '}
              <strong>{fmtPct(hoveredPlayer.scoringSharePct)}</strong> ({fmtNum(hoveredPlayer.ppg)} PPG)
              {onSelectPlayer ? ' · Click for Profile →' : ''}
            </span>
          </>
        ) : (
          <span>
            Hover or click any ribbon segment or player row to inspect rotation share or open their player profile.
          </span>
        )}
      </div>

      {/* Top Rotation Dual Comparison Bars */}
      <div className="wbb-rot-player-list">
        {topRotation.map((p) => {
          const minW = clamp(((p.minutesSharePct ?? 0) / maxBarShare) * 100, 0, 100);
          const ptsW = clamp(((p.scoringSharePct ?? 0) / maxBarShare) * 100, 0, 100);
          const isHot = hoveredPlayer?.id === p.id;
          return (
            <div
              key={p.id || p.name}
              className={`wbb-rot-player-row ${isHot ? 'wbb-rot-player-row--active' : ''} ${
                onSelectPlayer ? 'wbb-rot-player-row--clickable' : ''
              }`}
              onMouseEnter={() => setHoveredPlayer(p)}
              onMouseLeave={() => setHoveredPlayer(null)}
              onClick={() => onSelectPlayer?.(p)}
              role={onSelectPlayer ? 'button' : undefined}
              tabIndex={onSelectPlayer ? 0 : undefined}
              onKeyDown={(e) => {
                if (onSelectPlayer && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onSelectPlayer(p);
                }
              }}
              aria-label={onSelectPlayer ? `Open player profile for ${p.name}` : undefined}
            >
              <div className="wbb-rot-player-name" title={`${p.name} (${p.archetype})`}>
                <span
                  className={`wbb-role-dot ${
                    p.isPrimaryStarter ? 'wbb-role-dot--starter' : 'wbb-role-dot--bench'
                  }`}
                />
                <PlayerAvatar
                  src={p.headshot}
                  name={p.name}
                  jersey={p.jersey}
                  size={24}
                  team="usd"
                />
                <span className="wbb-rot-player-label">{p.name}</span>
              </div>
              <div className="wbb-rot-dual-bars">
                <div className="wbb-rot-track" title={`Minutes Share: ${fmtPct(p.minutesSharePct)}`}>
                  <div
                    style={{
                      width: `${minW.toFixed(1)}%`,
                      height: '100%',
                      background: p.isPrimaryStarter ? '#AD0000' : '#3B4049',
                    }}
                  />
                </div>
                <div className="wbb-rot-track" title={`Scoring Share: ${fmtPct(p.scoringSharePct)}`}>
                  <div
                    style={{
                      width: `${ptsW.toFixed(1)}%`,
                      height: '100%',
                      background: p.isPrimaryStarter ? '#14161A' : '#B4B4B4',
                    }}
                  />
                </div>
              </div>
              <div className="wbb-rot-nums">
                <span>
                  {fmtNum(p.minutesSharePct)}%M / {fmtNum(p.scoringSharePct)}%P
                </span>
                {onSelectPlayer && (
                  <ArrowUpRight size={12} className="wbb-row-cue" aria-hidden="true" />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * USD Coyotes Women's Basketball — 4-Quarter Scoring, Defense & Rotation View.
 */
export default function WomensBasketballView({
  data,
  analytics,
  season,
  onSeasonChange,
  onSyncSport,
  onSelectGame,
  matchup,
  onSelectPlayer,
  activeSubTab = 'overview',
  onSubTabChange,
  onOpenGlossary,
}) {
  const [split, setSplit] = useState('all');
  const [heatmapSort, setHeatmapSort] = useState('chrono'); // 'chrono' | 'margin' | 'clutch'
  const [scatterMode, setScatterMode] = useState('impact'); // 'impact' | 'consistency' | 'twoway' | 'playGlass'
  const [playerLens, setPlayerLens] = useState('allAround'); // 'allAround' | 'scoring' | 'playmaking' | 'defenseGlass' | 'per40'
  const [trendMode, setTrendMode] = useState('efficiency'); // 'efficiency' | 'disruption'
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);

  const resolvedSubTab = ['overview', 'next-game', 'players', 'games-trends', 'season'].includes(activeSubTab)
    ? activeSubTab
    : 'overview';
  const { charlie } = useCharlieData();

  const activeSeason = useMemo(() => {
    if (season) return season;
    if (data?.defaultSeason) return data.defaultSeason;
    const keys = Object.keys(data?.seasons || {}).sort().reverse();
    return keys[0] || '';
  }, [data, season]);

  // Full-season analytics baseline (used for accurate full-season bench PPG when viewing sub-splits)
  const seasonBaseline = useMemo(() => {
    if (analytics && analytics.season === activeSeason && analytics.split === 'all') {
      return analytics;
    }
    if (!data) return analytics || null;
    return analyzeWomensBasketball(data, { season: activeSeason, split: 'all' });
  }, [analytics, data, activeSeason]);

  // Active split analytics
  const activeReport = useMemo(() => {
    if (split === 'all') return seasonBaseline;
    if (!data) return seasonBaseline;
    return analyzeWomensBasketball(data, { season: activeSeason, split });
  }, [split, seasonBaseline, data, activeSeason]);

  // Fast raw player lookup by ID (fallback normalized name) for headshots & jersey metadata
  const rawPlayerById = useMemo(() => {
    const byId = new Map();
    const byName = new Map();
    const rawList = data?.seasons?.[activeSeason]?.players || [];
    for (const p of rawList) {
      if (!p) continue;
      if (p.id !== undefined && p.id !== null) byId.set(String(p.id), p);
      if (p.playerId !== undefined && p.playerId !== null) byId.set(String(p.playerId), p);
      const norm = normalizePlayerName(p.name);
      if (norm && !byName.has(norm)) byName.set(norm, p);
    }
    return {
      byId,
      byName,
      resolve(player) {
        if (!player) return null;
        if (player.id !== undefined && player.id !== null && byId.has(String(player.id))) {
          return byId.get(String(player.id));
        }
        if (player.playerId !== undefined && player.playerId !== null && byId.has(String(player.playerId))) {
          return byId.get(String(player.playerId));
        }
        const norm = normalizePlayerName(player.name);
        return norm ? byName.get(norm) || null : null;
      },
    };
  }, [data, activeSeason]);

  // Enrich analytics player rows with guaranteed headshot, jersey, and flattened 6-pillar evaluation fields
  const enrichedPlayers = useMemo(() => {
    const list = activeReport?.players || [];
    return list.map((p) => {
      const raw = rawPlayerById.resolve(p);
      const ev = p?.evaluation || null;
      const topStrength = ev?.strengths?.[0] || null;
      const stocksPg =
        isFiniteNum(p?.spg) || isFiniteNum(p?.bpg)
          ? Number(
              ((isFiniteNum(p?.spg) ? Number(p.spg) : 0) + (isFiniteNum(p?.bpg) ? Number(p.bpg) : 0)).toFixed(2)
            )
          : null;
      const totalGmSc =
        isFiniteNum(p?.gameScoreAvg) && isFiniteNum(p?.gp) ? Number(p.gameScoreAvg) * Number(p.gp) : 0;
      const effBonus =
        isFiniteNum(p?.tsPct) && isFiniteNum(p?.gp) ? (Number(p.tsPct) - 50.5) * 0.015 * Number(p.gp) : 0;
      const winShareProxy = isFiniteNum(p?.winShareProxy)
        ? Number(p.winShareProxy)
        : Number(Math.max(0, (totalGmSc + effBonus) / 28).toFixed(2));
      return {
        ...p,
        headshot: p?.headshot || raw?.headshot || null,
        jersey: p?.jersey ?? raw?.jersey ?? null,
        roleGroup: ev?.roleGroup || 'Wing',
        impactIndex: isFiniteNum(ev?.overallIndex) ? Number(ev.overallIndex) : null,
        tier: ev?.tier || 'Developing',
        topStrength,
        topStrengthLabel: topStrength?.label || '—',
        stocksPg,
        winShareProxy,
        scoringPillar: getPillarScore(ev, 'scoring'),
        playmakingPillar: getPillarScore(ev, 'playmaking'),
        reboundingPillar: getPillarScore(ev, 'rebounding'),
        defensePillar: getPillarScore(ev, 'defense'),
        creationPillar: getPillarScore(ev, 'creation'),
        reliabilityPillar: getPillarScore(ev, 'reliability'),
      };
    });
  }, [activeReport, rawPlayerById]);

  // Derive Opponent tactical radar profile from active split gameLog
  const radarConfig = useMemo(() => {
    const dd = activeReport?.defensiveDisruption;
    const syn = activeReport?.synergy;
    const ff = activeReport?.fourFactors;
    const log = activeReport?.gameLog || [];

    const axes = [
      {
        key: 'disruption',
        label: 'Disruption Idx',
        min: 10,
        max: 95,
        format: (v) => `${v.toFixed(1)}/100`,
      },
      {
        key: 'forcedTov',
        label: 'Forced TOV%',
        min: 8,
        max: 32,
        format: (v) => `${v.toFixed(1)}%`,
      },
      {
        key: 'stealRate',
        label: 'Steal Rate',
        min: 2,
        max: 18,
        format: (v) => `${v.toFixed(1)}%`,
      },
      {
        key: 'blockRate',
        label: 'Block Rate',
        min: 0,
        max: 18,
        format: (v) => `${v.toFixed(1)}%`,
      },
      {
        key: 'astFgm',
        label: 'AST / FGM%',
        min: 30,
        max: 75,
        format: (v) => `${v.toFixed(1)}%`,
      },
      {
        key: 'efgDef',
        label: 'eFG% Defense',
        min: 40,
        max: 70,
        // Value is 100 - oppEfgPct so outward = better defense; format reveals actual opp eFG%
        format: (v) => `${(100 - v).toFixed(1)}% Opp eFG`,
      },
    ];

    if (!log.length || !dd || dd.disruptionIndex === null) {
      return { axes, series: [] };
    }

    const totPoss = log.reduce((acc, g) => acc + (g.metrics?.possessions ?? 0), 0);
    const totOppStl = log.reduce((acc, g) => acc + (g.opp?.stl ?? 0), 0);
    const totOppBlk = log.reduce((acc, g) => acc + (g.opp?.blk ?? 0), 0);
    const totOppAst = log.reduce((acc, g) => acc + (g.opp?.ast ?? 0), 0);
    const totOppFgm = log.reduce((acc, g) => acc + (g.opp?.fgm ?? 0), 0);
    const totUsdFg2a = log.reduce((acc, g) => acc + (g.usd?.fg2a ?? 0), 0);

    const oppStealRate = totPoss > 0 ? (totOppStl / totPoss) * 100 : null;
    const oppBlockRate = totUsdFg2a > 0 ? (totOppBlk / totUsdFg2a) * 100 : null;
    const oppAstFgm = totOppFgm > 0 ? (totOppAst / totOppFgm) * 100 : null;
    const oppForcedTov = ff?.offense?.tovPct ?? null;
    const usdEfg = ff?.offense?.efgPct ?? null;

    // Mirror Disruption Index calibration for Opponents
    const oppParts = [];
    const oppWeights = [];
    if (isFiniteNum(oppForcedTov)) {
      oppParts.push(clamp(50 + (oppForcedTov - 21) * 4.2, 5, 98));
      oppWeights.push(0.35);
    }
    if (isFiniteNum(oppStealRate)) {
      oppParts.push(clamp(50 + (oppStealRate - 11) * 5.0, 5, 98));
      oppWeights.push(0.30);
    }
    if (isFiniteNum(oppBlockRate)) {
      oppParts.push(clamp(50 + (oppBlockRate - 7.5) * 4.5, 5, 98));
      oppWeights.push(0.15);
    }
    if (isFiniteNum(usdEfg)) {
      oppParts.push(clamp(50 + (46.5 - usdEfg) * 4.0, 5, 98));
      oppWeights.push(0.20);
    }
    const oppW = oppWeights.reduce((a, b) => a + b, 0);
    const oppDisruptionIdx =
      oppW > 0 ? oppParts.reduce((acc, p, i) => acc + p * (oppWeights[i] / oppW), 0) : null;

    const usdSeries = {
      label: 'USD Coyotes',
      color: 'var(--chart-series-1, #AD0000)',
      dashed: false,
      fillOpacity: 0.18,
      values: {
        disruption: dd.disruptionIndex,
        forcedTov: dd.forcedTovPct,
        stealRate: dd.stealRate,
        blockRate: dd.blockRate,
        astFgm: syn?.assistToFgmRatio ?? null,
        efgDef: isFiniteNum(dd.oppEfgPct) ? 100 - dd.oppEfgPct : null,
      },
    };

    const oppSeries = {
      label: 'Opponents',
      color: 'var(--chart-series-3, #6E737B)',
      dashed: true,
      fillOpacity: 0.08,
      values: {
        disruption: oppDisruptionIdx,
        forcedTov: oppForcedTov,
        stealRate: oppStealRate,
        blockRate: oppBlockRate,
        astFgm: oppAstFgm,
        efgDef: isFiniteNum(usdEfg) ? 100 - usdEfg : null,
      },
    };

    const d1Series = {
      label: 'D1 WBB Avg',
      color: 'var(--chart-series-4, #B4B4B4)',
      dashed: true,
      fillOpacity: 0.02,
      values: {
        disruption: 50,
        forcedTov: 21.0,
        stealRate: 11.0,
        blockRate: 7.5,
        astFgm: 55.0,
        efgDef: 53.5, // 100 - 46.5% opp eFG
      },
    };

    return { axes, series: [usdSeries, oppSeries, d1Series] };
  }, [activeReport]);

  // Game x Quarter Heatmap rows & columns
  const heatmapData = useMemo(() => {
    const log = activeReport?.gameLog || [];
    let filtered = log.filter((g) => g.quarters !== null);
    if (heatmapSort === 'clutch') {
      filtered = filtered.filter((g) => g.isClutch);
    } else if (heatmapSort === 'margin') {
      filtered = [...filtered].sort((a, b) => (b.pointDiff ?? 0) - (a.pointDiff ?? 0));
    }

    const columns = [
      { key: 'Q1', label: 'Q1' },
      { key: 'Q2', label: 'Q2' },
      { key: 'Q3', label: 'Q3' },
      { key: 'Q4', label: 'Q4' },
      { key: 'OT', label: 'OT' },
    ];

    const makeCell = (qObj, periodLabel) => {
      if (!qObj) return { value: null, display: '—', detail: `No ${periodLabel}` };
      const diff = qObj.diff;
      return {
        value: diff,
        display: `${diff > 0 ? '+' : ''}${diff}`,
        detail: `USD ${qObj.usd} – Opp ${qObj.opp}`,
      };
    };

    const rows = filtered.map((g) => ({
      id: g.id,
      label: `${locationPrefix(g.location)} ${g.opponentShort || g.opponent}`,
      sublabel: `${fmtDateShort(g.dateDisplay)} · ${g.result || '—'} ${g.usdScore ?? '—'}–${g.oppScore ?? '—'}${
        g.isClutch ? ' · CLUTCH' : ''
      }`,
      Q1: makeCell(g.quarters?.q1, 'Q1'),
      Q2: makeCell(g.quarters?.q2, 'Q2'),
      Q3: makeCell(g.quarters?.q3, 'Q3'),
      Q4: makeCell(g.quarters?.q4, 'Q4'),
      OT: makeCell(g.quarters?.ot, 'OT'),
      _game: g,
    }));

    return { rows, columns };
  }, [activeReport, heatmapSort]);

  // Scatter plot points & archetype summary counts
  const { scatterPoints, archetypeCounts } = useMemo(() => {
    const counts = new Map();
    const pts = [];

    for (const p of enrichedPlayers) {
      const arch = p.archetype || 'Rotation Contributor';
      counts.set(arch, (counts.get(arch) || 0) + 1);
      const st = getArchetypeStyle(arch);
      pts.push({
        ...p,
        color: st.color,
        highlight: (p.impactIndex ?? 0) >= 62 || p.ppg >= 9.5 || (p.stocksPer40 ?? 0) >= 3.5,
      });
    }

    const countList = Array.from(counts.entries())
      .map(([name, count]) => ({ name, count, style: getArchetypeStyle(name) }))
      .sort((a, b) => b.count - a.count);

    return { scatterPoints: pts, archetypeCounts: countList };
  }, [enrichedPlayers]);

  const activeLensMeta =
    WBB_PLAYER_LENSES.find((l) => l.id === playerLens) || WBB_PLAYER_LENSES[0];
  const activeScatterCfg =
    WBB_SCATTER_MODES.find((m) => m.id === scatterMode) || WBB_SCATTER_MODES[0];

  // Multi-Dimensional 5-Lens Player StatTable columns
  const playerColumns = useMemo(() => {
    const playerCol = {
      key: 'name',
      label: 'Player',
      align: 'left',
      render: (_, row) => (
        <div className="wbb-player-cell">
          <PlayerAvatar
            src={row.headshot}
            name={row.name}
            jersey={row.jersey}
            size={32}
            team="usd"
          />
          <div className="wbb-player-cell__info">
            <div className="wbb-player-cell__top">
              {row.jersey !== null && row.jersey !== undefined && String(row.jersey).trim() !== '' && (
                <span className="font-mono text-muted" style={{ fontSize: '0.72rem' }}>
                  #{row.jersey}
                </span>
              )}
              <strong className="wbb-player-cell__name">{row.name}</strong>
              {row.isPrimaryStarter && (
                <span
                  className="tag tag--brand"
                  style={{ fontSize: '0.58rem', padding: '1px 4px' }}
                  title="Primary Starter (GS >= 50% GP)"
                >
                  STR
                </span>
              )}
              {onSelectPlayer && (
                <ArrowUpRight size={12} className="wbb-row-cue" aria-hidden="true" />
              )}
            </div>
            <div className="wbb-player-cell__sub">
              <span className="wbb-role-pill">{row.roleGroup}</span>
              <span className="font-mono text-muted" style={{ fontSize: '0.67rem' }}>
                {row.position || '—'}
                {row.year ? ` · ${row.year}` : ''}
              </span>
            </div>
          </div>
        </div>
      ),
    };

    const renderGaugeCell = (v, featured = false) => {
      if (!isFiniteNum(v)) return '—';
      const score = Number(v);
      const pct = clamp(score, 0, 100);
      return (
        <div className={`wbb-score-gauge ${featured ? 'wbb-score-gauge--featured' : ''}`}>
          <span className="wbb-score-gauge__val">{score.toFixed(1)}</span>
          <span className="wbb-score-gauge__track" aria-hidden="true">
            <span
              className="wbb-score-gauge__fill"
              style={{ width: `${pct}%`, background: wbbBarColor(score) }}
            />
          </span>
        </div>
      );
    };

    if (playerLens === 'scoring') {
      return [
        playerCol,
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
          tooltip: 'Points per 40 minutes (min 10 total minutes)',
          render: (v) => (
            <span
              style={{
                fontWeight: isFiniteNum(v) && Number(v) >= 16 ? 700 : 500,
                color: isFiniteNum(v) && Number(v) >= 16 ? 'var(--chart-positive)' : 'inherit',
              }}
            >
              {fmtNum(v, 1)}
            </span>
          ),
          csvFormat: (v) => fmtNum(v, 1),
        },
        {
          key: 'tsPct',
          label: 'TS%',
          align: 'right',
          tooltip: 'True Shooting Percentage',
          render: (v) => (
            <span
              style={{
                color:
                  isFiniteNum(v) && Number(v) >= 55
                    ? 'var(--chart-positive)'
                    : isFiniteNum(v) && Number(v) < 44
                      ? 'var(--chart-negative)'
                      : 'inherit',
                fontWeight: isFiniteNum(v) && Number(v) >= 55 ? 700 : 500,
              }}
            >
              {fmtPct(v, 1)}
            </span>
          ),
          csvFormat: (v) => fmtPct(v, 1),
        },
        { key: 'efgPct', label: 'eFG%', align: 'right', format: (v) => fmtPct(v, 1) },
        { key: 'fgPct', label: 'FG%', align: 'right', format: (v) => fmtPct(v, 1) },
        { key: 'threePct', label: '3P%', align: 'right', format: (v) => fmtPct(v, 1) },
        {
          key: 'threeRate',
          label: '3PA Rate',
          align: 'right',
          tooltip: '3-Point Attempt Share of Total FGA',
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
          tooltip: 'Possession Usage Rate',
          format: (v) => fmtPct(v, 1),
        },
        {
          key: 'scoringPillar',
          label: 'Scoring Pillar',
          align: 'right',
          tooltip: 'Role-calibrated Scoring Efficiency pillar (0–100)',
          render: (v) => renderGaugeCell(v, true),
          csvFormat: (v) => fmtNum(v, 1),
        },
      ];
    }

    if (playerLens === 'playmaking') {
      return [
        playerCol,
        {
          key: 'apg',
          label: 'APG',
          align: 'right',
          render: (v) => <strong>{fmtNum(v, 1)}</strong>,
        },
        { key: 'astPer40', label: 'AST/40', align: 'right', format: (v) => fmtNum(v, 1) },
        {
          key: 'astPct',
          label: 'AST%',
          align: 'right',
          tooltip: 'Estimated share of teammate FGM assisted while on floor',
          render: (v) => (
            <span
              style={{
                fontWeight: isFiniteNum(v) && Number(v) >= 18 ? 700 : 500,
                color: isFiniteNum(v) && Number(v) >= 18 ? 'var(--chart-positive)' : 'inherit',
              }}
            >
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
          tooltip: 'Turnovers per 40 minutes (lower is better)',
          format: (v) => fmtNum(v, 1),
        },
        {
          key: 'astToTov',
          label: 'AST/TOV',
          align: 'right',
          tooltip: 'Assist-to-Turnover Ratio',
          render: (v) => (
            <span
              style={{
                fontWeight: isFiniteNum(v) && Number(v) >= 1.3 ? 700 : 500,
                color: isFiniteNum(v) && Number(v) >= 1.3 ? 'var(--chart-positive)' : 'inherit',
              }}
            >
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
          render: (v) => renderGaugeCell(v, true),
          csvFormat: (v) => fmtNum(v, 1),
        },
      ];
    }

    if (playerLens === 'defenseGlass') {
      return [
        playerCol,
        { key: 'spg', label: 'STL/G', align: 'right', format: (v) => fmtNum(v, 1) },
        { key: 'stlPer40', label: 'STL/40', align: 'right', format: (v) => fmtNum(v, 1) },
        { key: 'bpg', label: 'BLK/G', align: 'right', format: (v) => fmtNum(v, 1) },
        { key: 'blkPer40', label: 'BLK/40', align: 'right', format: (v) => fmtNum(v, 1) },
        {
          key: 'stocksPer40',
          label: 'Stocks/40',
          align: 'right',
          tooltip: 'Steals + Blocks per 40 minutes',
          render: (v) => (
            <strong
              style={{
                color: isFiniteNum(v) && Number(v) >= 2.5 ? 'var(--chart-positive)' : 'inherit',
              }}
            >
              {fmtNum(v, 1)}
            </strong>
          ),
          csvFormat: (v) => fmtNum(v, 1),
        },
        {
          key: 'orbPer40',
          label: 'ORB/40',
          align: 'right',
          tooltip: 'Offensive Rebounds per 40 minutes',
          render: (v) => (
            <span style={{ color: isFiniteNum(v) && Number(v) >= 2.5 ? 'var(--chart-positive)' : 'inherit', fontWeight: isFiniteNum(v) && Number(v) >= 2.5 ? 700 : 500 }}>
              {fmtNum(v, 1)}
            </span>
          ),
          csvFormat: (v) => fmtNum(v, 1),
        },
        {
          key: 'drbPer40',
          label: 'DRB/40',
          align: 'right',
          tooltip: 'Defensive Rebounds per 40 minutes',
          format: (v) => fmtNum(v, 1),
        },
        {
          key: 'trbPct',
          label: 'TRB%',
          align: 'right',
          tooltip: 'Total Rebound Percentage of available boards while on floor',
          render: (v) => (
            <span
              style={{
                fontWeight: isFiniteNum(v) && Number(v) >= 13 ? 700 : 500,
                color: isFiniteNum(v) && Number(v) >= 13 ? 'var(--chart-positive)' : 'inherit',
              }}
            >
              {fmtPct(v, 1)}
            </span>
          ),
          csvFormat: (v) => fmtPct(v, 1),
        },
        {
          key: 'pfPer40',
          label: 'PF/40',
          align: 'right',
          tooltip: 'Personal Fouls per 40 minutes (lower reflects cleaner discipline)',
          format: (v) => fmtNum(v, 1),
        },
        {
          key: 'defensePillar',
          label: 'Defense Pillar',
          align: 'right',
          tooltip: 'Defensive Disruption & Foul Discipline pillar (0–100)',
          render: (v) => renderGaugeCell(v, true),
          csvFormat: (v) => fmtNum(v, 1),
        },
        {
          key: 'reboundingPillar',
          label: 'Glass Pillar',
          align: 'right',
          tooltip: 'Role-adjusted Rebounding & Glass Control pillar (0–100)',
          render: (v) => renderGaugeCell(v, false),
          csvFormat: (v) => fmtNum(v, 1),
        },
      ];
    }

    if (playerLens === 'per40') {
      return [
        playerCol,
        {
          key: 'gp',
          label: 'GP/GS',
          align: 'right',
          sortValue: (r) => r.gp,
          render: (_, r) => `${isFiniteNum(r.gp) ? r.gp : '—'}/${isFiniteNum(r.gs) ? r.gs : '—'}`,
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
          tooltip: 'Hollinger Game Score per 40 minutes',
          render: (v) => <strong>{fmtNum(v, 1)}</strong>,
          csvFormat: (v) => fmtNum(v, 1),
        },
        {
          key: 'consistencyScore',
          label: 'Consistency',
          align: 'right',
          tooltip: 'Game Score stability across per-game logs (0-100; higher = steadier nightly impact)',
          render: (v) => {
            if (!isFiniteNum(v)) return '—';
            const n = Number(v);
            const tone = n >= 70 ? 'tag--obsidian' : n >= 50 ? 'tag--steel' : 'tag--brand';
            return <span className={`tag ${tone}`}>{n.toFixed(0)}</span>;
          },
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
          render: (v) => renderGaugeCell(v, true),
          csvFormat: (v) => fmtNum(v, 1),
        },
      ];
    }

    // Default: All-Around Impact lens
    return [
      playerCol,
      {
        key: 'impactIndex',
        label: 'Impact Index',
        align: 'right',
        tooltip: 'Role-weighted 6-pillar composite impact score (0–100)',
        render: (v) => renderGaugeCell(v, true),
        csvFormat: (v) => fmtNum(v, 1),
      },
      {
        key: 'tier',
        label: 'Tier',
        align: 'left',
        render: (v) => <span className={`wbb-tier-pill ${wbbTierClass(v)}`}>{v || '—'}</span>,
        csvFormat: (v) => v || '—',
      },
      {
        key: 'topStrengthLabel',
        label: 'Top Strength',
        align: 'left',
        render: (v, r) => (
          <span
            className="wbb-strength-chip"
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
          <span
            style={{
              color:
                isFiniteNum(v) && Number(v) >= 55
                  ? 'var(--chart-positive)'
                  : isFiniteNum(v) && Number(v) < 44
                    ? 'var(--chart-negative)'
                    : 'inherit',
              fontWeight: isFiniteNum(v) && Number(v) >= 55 ? 700 : 500,
            }}
          >
            {fmtPct(v, 1)}
          </span>
        ),
        csvFormat: (v) => fmtPct(v, 1),
      },
      { key: 'astToTov', label: 'AST/TOV', align: 'right', format: (v) => fmtNum(v, 2) },
      {
        key: 'gameScoreAvg',
        label: 'GmSc',
        align: 'right',
        tooltip: 'Average Hollinger Game Score per game',
        format: (v) => fmtNum(v, 1),
      },
    ];
  }, [playerLens, onSelectPlayer]);

  // Game Log StatTable columns
  const gameLogColumns = useMemo(
    () => [
      {
        key: 'dateDisplay',
        label: 'Date',
        align: 'left',
        sortValue: (r) => r.date || r.dateDisplay || '',
        render: (v) => <span className="font-mono text-muted">{fmtDateShort(v)}</span>,
      },
      {
        key: 'opponent',
        label: 'Opponent',
        align: 'left',
        render: (_, r) => (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span className="font-mono text-muted" style={{ fontSize: '0.72rem', minWidth: '22px' }}>
              {locationPrefix(r.location)}
            </span>
            <strong style={{ color: 'var(--ink-primary)' }}>{r.opponent}</strong>
            {r.conference && (
              <span className="tag tag--steel" style={{ fontSize: '0.6rem', padding: '1px 5px' }}>
                SUMMIT
              </span>
            )}
            {r.isClutch && (
              <span className="tag tag--obsidian" style={{ fontSize: '0.6rem', padding: '1px 5px' }}>
                CLUTCH
              </span>
            )}
            {r.isOvertime && (
              <span className="tag tag--brand" style={{ fontSize: '0.6rem', padding: '1px 5px' }}>
                OT
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'pointDiff',
        label: 'Result',
        align: 'left',
        render: (_, r) => (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <span className={`result-badge result-badge--${r.result || 'U'}`}>{r.result || '—'}</span>
            <span className="font-mono" style={{ fontWeight: 700 }}>
              {r.usdScore ?? '—'}–{r.oppScore ?? '—'}
            </span>
          </div>
        ),
      },
      {
        key: 'quarters',
        label: 'Q1 · Q2 · Q3 · Q4 Line',
        align: 'left',
        sortable: false,
        render: (q) => {
          if (!q) return <span className="text-muted font-mono">—</span>;
          const frames = [
            { k: 'Q1', d: q.q1 },
            { k: 'Q2', d: q.q2 },
            { k: 'Q3', d: q.q3 },
            { k: 'Q4', d: q.q4 },
            ...(q.ot ? [{ k: 'OT', d: q.ot }] : []),
          ];
          return (
            <div className="wbb-q-mini-strip">
              {frames.map((f) => {
                const cls =
                  f.d.diff > 0
                    ? 'wbb-q-mini-cell--win'
                    : f.d.diff < 0
                      ? 'wbb-q-mini-cell--loss'
                      : '';
                return (
                  <span
                    key={f.k}
                    className={`wbb-q-mini-cell ${cls}`}
                    title={`${f.k}: USD ${f.d.usd} – Opp ${f.d.opp} (${fmtSigned(f.d.diff, 0)})`}
                  >
                    {f.d.usd}-{f.d.opp}
                  </span>
                );
              })}
            </div>
          );
        },
      },
      {
        key: 'metrics.disruptionIndex',
        label: 'Disruption',
        term: 'disruptionIndex',
        align: 'right',
        tooltip: 'Game Defensive Disruption Index (0-100)',
        render: (v) => {
          if (!isFiniteNum(v)) return '—';
          const n = Number(v);
          const color =
            n >= 60
              ? 'var(--chart-positive)'
              : n < 42
                ? 'var(--chart-negative-soft, #d44552)'
                : 'var(--ink-primary)';
          return <strong style={{ color }}>{n.toFixed(1)}</strong>;
        },
      },
      {
        key: 'metrics.netRtg',
        label: 'Net Rtg',
        term: 'netRtg',
        align: 'right',
        render: (v) => {
          if (!isFiniteNum(v)) return '—';
          const n = Number(v);
          return (
            <span
              style={{
                fontWeight: 700,
                color: n > 0 ? 'var(--chart-positive)' : n < 0 ? 'var(--chart-negative)' : 'inherit',
              }}
            >
              {fmtSigned(n, 1)}
            </span>
          );
        },
      },
      {
        key: 'metrics.assistToFgmRatio',
        label: 'AST/FGM',
        term: 'assistToFgm',
        align: 'right',
        csvFormat: (v) => fmtPct(v, 1),
        render: (v) => (
          <span className="wbb-game-trail">
            <span>{fmtPct(v, 1)}</span>
            {onSelectGame && (
              <ArrowUpRight size={12} className="wbb-row-cue" aria-hidden="true" />
            )}
          </span>
        ),
      },
    ],
    [onSelectGame]
  );

  // Rolling 5-game efficiency & defensive disruption trend series
  const trendData = useMemo(() => {
    const log = activeReport?.gameLog || [];
    return log.map((g, idx) => ({
      id: g.id,
      gameNum: idx + 1,
      label: g.opponentAbbr || g.opponentShort || `G${idx + 1}`,
      opponent: g.opponent,
      dateDisplay: g.dateDisplay,
      result: g.result,
      scoreText: isFiniteNum(g.usdScore) && isFiniteNum(g.oppScore) ? `${g.usdScore}-${g.oppScore}` : '—',
      ortg: g.metrics?.ortg,
      drtg: g.metrics?.drtg,
      netRtg: g.metrics?.netRtg,
      disruptionIndex: g.metrics?.disruptionIndex,
      ortg5: g.rolling?.ortg5,
      drtg5: g.rolling?.drtg5,
      netRtg5: g.rolling?.netRtg5,
      disruption5: g.rolling?.disruption5,
      raw: g.raw || g,
    }));
  }, [activeReport]);

  const trendSeriesConfig = useMemo(() => {
    if (trendMode === 'disruption') {
      return {
        series: [
          { key: 'disruption5', label: '5-Gm Roll Disruption', color: 'var(--chart-series-1, #AD0000)', area: true },
          { key: 'disruptionIndex', label: 'Game Disruption', color: 'var(--chart-series-3, #374151)', dashed: true },
        ],
        yLabel: 'Disruption Index (0–100)',
        refLine: { value: 50, label: 'D1 Avg (50)', color: 'var(--chart-crosshair)' },
      };
    }
    return {
      series: [
        { key: 'ortg5', label: '5-Gm Roll ORtg', color: 'var(--chart-series-1, #AD0000)', area: true },
        { key: 'drtg5', label: '5-Gm Roll DRtg', color: 'var(--chart-series-3, #374151)' },
      ],
      yLabel: 'Pts / 100 Poss',
      refLine: { value: 94, label: 'D1 WBB Avg (94)', color: 'var(--chart-crosshair)' },
    };
  }, [trendMode]);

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
    const up = activeReport?.upcomingGames || [];
    if (up.length > 0) {
      const next = up[0];
      const oppLabel = next.opponent?.shortName || next.opponent?.name || 'Next';
      const prefix = next.location === 'away' ? '@' : 'vs';
      return `${prefix} ${oppLabel}`;
    }
    return null;
  }, [matchup, activeReport]);

  const subTabs = useMemo(() => {
    const completedLen = activeReport?.gameLog?.length ?? 0;
    return [
      {
        id: 'overview',
        label: 'Overview',
        description:
          'Quarter-by-quarter scoring heatmap, defense and ball-movement profile, and season takeaways.',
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
          'Rotation depth and minutes share, player efficiency chart, and 5-view roster statistics.',
      },
      {
        id: 'games-trends',
        label: 'Games & Trends',
        badge: completedLen,
        description:
          'Rolling efficiency and defense trend, game log with quarter splits, and upcoming schedule.',
      },
      {
        id: 'season',
        label: 'Season',
        description: 'Risers and fallers, defense splits, trend charts, and share cards.',
      },
    ];
  }, [nextGameBadge, enrichedPlayers.length, activeReport]);

  void onSeasonChange;
  void onSyncSport;
  void onOpenGlossary;

  if (!data || !activeReport) {
    return (
      <div className="sport-page theme-wbb">
        <div className="panel" style={{ textAlign: 'center', padding: 'var(--space-10)' }}>
          <h2 className="panel__title">Women&apos;s Basketball</h2>
          <p className="text-muted" style={{ marginTop: '8px' }}>
            Loading quarter-by-quarter game logs and team statistics…
          </p>
        </div>
      </div>
    );
  }

  const {
    summary,
    quarterMatrix,
    defensiveDisruption,
    synergy,
    rotationDepth,
    clutch,
    momentum,
    gameLog,
    upcomingGames,
    insights,
    meta,
  } = activeReport;

  const rec = summary?.record;
  const confRec = summary?.conferenceRecord;
  const eff = summary?.efficiency;
  const completedCount = rec?.games ?? 0;

  // Accurate per-game bench PPG (use full-season baseline when filtering a game split because player box totals are season-level)
  const displayBenchPpg =
    split === 'all'
      ? rotationDepth?.benchPpg
      : seasonBaseline?.rotationDepth?.benchPpg ?? rotationDepth?.benchPpg;

  // Compute max absolute quarter margin for scaling the 4-quarter ribbon bars
  const qPeriods = ['Q1', 'Q2', 'Q3', 'Q4'].map((k) => quarterMatrix?.byPeriod?.[k] || { period: k });
  const maxQAbs = Math.max(
    ...qPeriods.map((q) => (isFiniteNum(q.avgMargin) ? Math.abs(Number(q.avgMargin)) : 0)),
    4
  );
  const otSummary = quarterMatrix?.byPeriod?.OT;

  // Situational Win-Rate Pills (Unified Coyote Red #AD0000 bars on cool Alabaster #ECEEF2 tracks)
  const sit = quarterMatrix?.situational || {};
  const clutchWinPct =
    clutch?.record?.games > 0 ? Number(((clutch.record.wins / clutch.record.games) * 100).toFixed(1)) : null;

  const situationalPills = [
    {
      key: 'q1',
      label: 'Leading After Q1',
      record: sit.leadingAfterQ1?.label || '0-0',
      winPct: sit.leadingAfterQ1?.winPct ?? null,
      games: sit.leadingAfterQ1?.games ?? 0,
      note: sit.trailingAfterQ1?.games ? `Trailing: ${sit.trailingAfterQ1.label}` : 'No trailing Q1',
    },
    {
      key: 'half',
      label: 'Leading at Half',
      record: sit.leadingAtHalf?.label || '0-0',
      winPct: sit.leadingAtHalf?.winPct ?? null,
      games: sit.leadingAtHalf?.games ?? 0,
      note: sit.trailingAtHalf?.games ? `Trailing: ${sit.trailingAtHalf.label}` : 'No trailing Half',
    },
    {
      key: 'q3',
      label: 'Leading After Q3',
      record: sit.leadingAfterQ3?.label || '0-0',
      winPct: sit.leadingAfterQ3?.winPct ?? null,
      games: sit.leadingAfterQ3?.games ?? 0,
      note: sit.trailingAfterQ3?.games ? `Trailing: ${sit.trailingAfterQ3.label}` : 'No trailing Q3',
    },
    {
      key: 'clutch',
      label: `Close Games (≤${clutch?.marginThreshold ?? 8} pts)`,
      term: 'clutchRecord',
      record: clutch?.record?.label || '0-0',
      winPct: clutchWinPct,
      games: clutch?.record?.games ?? 0,
      note:
        isFiniteNum(clutch?.q4AvgMargin)
          ? `Close-Game Q4: ${fmtSigned(clutch.q4AvgMargin)}`
          : 'No close finishes yet',
    },
  ];

  // Paint Duel math
  const usdPaint = synergy?.pointsInPaintPerGame;
  const oppPaint = synergy?.oppPointsInPaintPerGame;
  const paintDiff =
    isFiniteNum(usdPaint) && isFiniteNum(oppPaint) ? Number(usdPaint) - Number(oppPaint) : null;
  const paintScaleMax = Math.max(Number(usdPaint || 0), Number(oppPaint || 0), 40);

  // Entropy profile label
  const minEntropyPct = isFiniteNum(rotationDepth?.minutesEntropyNormalized)
    ? rotationDepth.minutesEntropyNormalized * 100
    : null;
  const ptsEntropyPct = isFiniteNum(rotationDepth?.scoringEntropyNormalized)
    ? rotationDepth.scoringEntropyNormalized * 100
    : null;
  const balanceProfile =
    minEntropyPct === null
      ? 'Insufficient Sample'
      : minEntropyPct >= 88
        ? 'Deep & Balanced'
        : minEntropyPct >= 78
          ? 'Structured Core'
          : 'Top-Heavy Core';

  const visibleUpcoming = showAllUpcoming ? upcomingGames : upcomingGames.slice(0, 12);

  return (
    <div className="wbb-lab theme-wbb">
      {/* =====================================================================
          1. SIGNATURE SPLIT EDITORIAL HERO (LIGHT-WHITE LEFT + OBSIDIAN/RED RIGHT)
         ===================================================================== */}
      <section className="wbb-masthead" aria-label="USD Women's Basketball Season Overview Header">
        {/* Top Obsidian Masthead Bar (Integrated Split Filter Only — Season & Sync live in Navbar) */}
        <div className="wbb-masthead__topbar">
          <div className="wbb-masthead__dateline">
            <span className="wbb-masthead__dateline-bar" aria-hidden="true" />
            <BrandMark variant="summit" height={15} decorative />
            <span>4-Quarter Scoring &amp; Defense Profile</span>
          </div>

          <div className="wbb-masthead__controls">
            <span className="wbb-control-label">Split</span>
            <div className="wbb-split-bar" role="group" aria-label="Game split filter">
              {SPLIT_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className={`wbb-split-btn ${split === opt.key ? 'wbb-split-btn--active' : ''}`}
                  onClick={() => setSplit(opt.key)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Main Split Editorial Body: Crisp White Left Identity | Obsidian/Red Right 4-Quarter Ribbon */}
        <div className="wbb-masthead__body">
          <div className="wbb-masthead__identity">
            <div>
              {/* Official USD SD Paw + Sanford Coyote Sports Center Lockup */}
              <div className="wbb-brand-lockup">
                <BrandMark variant="paw" height={42} />
                <div className="wbb-brand-lockup__meta">
                  <span className="wbb-venue-eyebrow">
                    Sanford Coyote Sports Center · The Summit League
                  </span>
                  <div className="wbb-masthead__kicker-row">
                    <span className="tag tag--obsidian">{activeReport.label || activeSeason}</span>
                    {(() => {
                      const note = conferenceStandingText(
                        data?.seasons?.[activeSeason]?.record,
                        leagueOpenerText(data?.seasons?.[activeSeason]?.games, charlie?.wbb?.games, 'Summit')
                      );
                      return note ? <span className="tag tag--steel">{note}</span> : null;
                    })()}
                    {split !== 'all' && (
                      <span className="tag tag--brand">
                        {SPLIT_OPTIONS.find((o) => o.key === split)?.label}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <h1 className="wbb-masthead__title font-monument">Women&apos;s Basketball</h1>
              <p className="wbb-masthead__subtitle">
                Quarter-by-quarter scoring margins, defensive pressure, ball movement, and rotation depth across the{' '}
                {activeReport.label || `${activeSeason} Season`}.
              </p>
            </div>

            <div className="wbb-record-deck">
              <div className="wbb-record-primary">
                <div className="wbb-record-primary__label">
                  {split === 'all' ? 'Overall Record' : `${SPLIT_OPTIONS.find((o) => o.key === split)?.label} Record`}
                </div>
                <div className="wbb-record-primary__value font-monument">{rec?.label || '0-0'}</div>
                <div className="wbb-record-primary__meta">
                  Summit {confRec?.label || '0-0'}
                  {rec?.streak ? ` · Streak ${rec.streak}` : ''}
                </div>
              </div>

              <div className="wbb-eff-tape">
                <div className="wbb-eff-cell">
                  <span className="wbb-eff-cell__label">
                    <StatTerm term="ortg" sport="wbb">ORtg</StatTerm>
                  </span>
                  <span className="wbb-eff-cell__val font-monument">{fmtNum(eff?.ortg)}</span>
                </div>
                <div className="wbb-eff-cell">
                  <span className="wbb-eff-cell__label">
                    <StatTerm term="drtg" sport="wbb">DRtg</StatTerm>
                  </span>
                  <span className="wbb-eff-cell__val font-monument">{fmtNum(eff?.drtg)}</span>
                </div>
                <div className="wbb-eff-cell">
                  <span className="wbb-eff-cell__label">
                    <StatTerm term="netRtg" sport="wbb">Net Rtg</StatTerm>
                  </span>
                  <span
                    className={`wbb-eff-cell__val font-monument ${
                      isFiniteNum(eff?.netRtg)
                        ? eff.netRtg > 0
                          ? 'wbb-eff-cell__val--pos'
                          : eff.netRtg < 0
                            ? 'wbb-eff-cell__val--neg'
                            : ''
                        : ''
                    }`}
                  >
                    {fmtSigned(eff?.netRtg)}
                  </span>
                </div>
                <div className="wbb-eff-cell">
                  <span className="wbb-eff-cell__label">
                    <StatTerm term="pace" sport="wbb">Pace</StatTerm>
                  </span>
                  <span className="wbb-eff-cell__val font-monument">{fmtNum(eff?.pace)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Obsidian/Red 4-Quarter Progression Ribbon + Quarter Summary Strip */}
          <div className="wbb-masthead__quarters">
            <div className="wbb-ribbon-head">
              <div className="row-wrap">
                <span className="wbb-ribbon-title">Quarter-by-Quarter Averages</span>
                {otSummary?.games > 0 && (
                  <span className="wbb-ot-pill">
                    OT ({otSummary.games}G): {fmtSigned(otSummary.avgMargin)}
                  </span>
                )}
              </div>
              <span className="wbb-ribbon-meta">
                {quarterMatrix?.gamesTracked ?? 0} games tracked · Avg margin per 10-min quarter
              </span>
            </div>

            <div className="wbb-quarter-grid">
              {qPeriods.map((q) => {
                const isStrongest = quarterMatrix?.strongestQuarter === q.period && q.games > 0;
                const isWeakest =
                  quarterMatrix?.weakestQuarter === q.period &&
                  q.games > 0 &&
                  quarterMatrix?.strongestQuarter !== q.period;
                const margin = q.avgMargin;
                const marginCls = !isFiniteNum(margin)
                  ? 'wbb-q-col__margin--flat'
                  : isStrongest
                    ? 'wbb-q-col__margin--strongest'
                    : margin > 0
                      ? 'wbb-q-col__margin--pos'
                      : margin < 0
                        ? 'wbb-q-col__margin--neg'
                        : 'wbb-q-col__margin--flat';

                const halfPct = isFiniteNum(margin)
                  ? clamp((Math.abs(Number(margin)) / maxQAbs) * 50, 2, 50)
                  : 0;
                const barLeft = isFiniteNum(margin) && margin < 0 ? `${50 - halfPct}%` : '50%';
                const barColor =
                  isStrongest
                    ? CHART_POSITIVE
                    : isFiniteNum(margin) && margin > 0
                      ? CHART_POSITIVE
                      : isFiniteNum(margin) && margin < 0
                        ? CHART_NEGATIVE
                        : CHART_NEUTRAL;

                return (
                  <div
                    key={q.period}
                    className={`wbb-q-col ${
                      isStrongest
                        ? 'wbb-q-col--strongest'
                        : isWeakest
                          ? 'wbb-q-col--weakest'
                          : 'wbb-q-col--standard'
                    }`}
                  >
                    <div className="wbb-q-col__top">
                      <span className="wbb-q-col__period">{q.period}</span>
                      {isStrongest && <span className="wbb-q-stamp wbb-q-stamp--peak">Strongest</span>}
                      {isWeakest && <span className="wbb-q-stamp wbb-q-stamp--watch">Lowest</span>}
                    </div>

                    <div className={`wbb-q-col__margin font-monument ${marginCls}`}>
                      {fmtSigned(margin)}
                    </div>

                    <div className="wbb-q-bar-track" aria-hidden="true">
                      <div className="wbb-q-bar-center" />
                      {isFiniteNum(margin) && Math.abs(margin) > 0 && (
                        <div
                          className="wbb-q-bar-fill"
                          style={{ left: barLeft, width: `${halfPct.toFixed(1)}%`, background: barColor }}
                        />
                      )}
                    </div>

                    <div className="wbb-q-col__scores">
                      <span>USD {fmtNum(q.avgUsd)}</span>
                      <span>OPP {fmtNum(q.avgOpp)}</span>
                    </div>

                    <div className="wbb-q-col__wl">
                      <span>
                        {q.games > 0 ? `${q.wins}-${q.losses}${q.ties ? `-${q.ties}` : ''}` : '0-0'}
                      </span>
                      <span>{fmtPct(q.winPct, 0)}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 3 Quarter Scoring Summaries */}
            <div className="wbb-index-strip">
              <div className="wbb-index-card">
                <div>
                  <div className="wbb-index-card__label">1st-Quarter Margin</div>
                  <div className="wbb-index-card__sub">Avg Q1 point differential</div>
                </div>
                <span
                  className={`wbb-index-card__val font-monument ${
                    isFiniteNum(quarterMatrix?.fastStartIndex) && quarterMatrix.fastStartIndex < 0
                      ? 'wbb-index-card__val--neg'
                      : ''
                  }`}
                >
                  {fmtSigned(quarterMatrix?.fastStartIndex)}
                </span>
              </div>

              <div className="wbb-index-card">
                <div>
                  <div className="wbb-index-card__label">
                    <StatTerm term="q3Surge" sport="wbb">3rd-Quarter Margin</StatTerm>
                  </div>
                  <div className="wbb-index-card__sub">Q3 vs. 1st-half avg quarter</div>
                </div>
                <span
                  className={`wbb-index-card__val font-monument ${
                    isFiniteNum(quarterMatrix?.thirdQuarterSurgeIndex) &&
                    quarterMatrix.thirdQuarterSurgeIndex < 0
                      ? 'wbb-index-card__val--neg'
                      : ''
                  }`}
                >
                  {fmtSigned(quarterMatrix?.thirdQuarterSurgeIndex)}
                </span>
              </div>

              <div className="wbb-index-card wbb-index-card--featured">
                <div>
                  <div className="wbb-index-card__label">4th-Quarter Margin</div>
                  <div className="wbb-index-card__sub">Avg Q4 point differential</div>
                </div>
                <span
                  className={`wbb-index-card__val font-monument ${
                    isFiniteNum(quarterMatrix?.closingPowerIndex) && quarterMatrix.closingPowerIndex < 0
                      ? 'wbb-index-card__val--neg'
                      : ''
                  }`}
                >
                  {fmtSigned(quarterMatrix?.closingPowerIndex)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Situational Win-Rate Strip — Crisp Coyote Red #AD0000 on Cool Alabaster #ECEEF2 */}
        <div className="wbb-situational-strip">
          {situationalPills.map((pill) => {
            const pctVal = isFiniteNum(pill.winPct) ? clamp(Number(pill.winPct), 0, 100) : 0;
            return (
              <div key={pill.key} className="wbb-sit-pill">
                <div className="wbb-sit-pill__top">
                  <span className="wbb-sit-pill__label">
                    {pill.term ? (
                      <StatTerm term={pill.term} sport="wbb">{pill.label}</StatTerm>
                    ) : (
                      pill.label
                    )}
                  </span>
                  <span
                    className="wbb-sit-pill__pct"
                    style={{
                      color:
                        pill.games > 0 && pctVal >= 50
                          ? 'var(--chart-positive)'
                          : pill.games > 0
                            ? 'var(--chart-negative)'
                            : undefined,
                    }}
                  >
                    {pill.games > 0 ? fmtPct(pill.winPct, 1) : '—'}
                  </span>
                </div>
                <div className="wbb-sit-pill__main">
                  <span className="wbb-sit-pill__record font-monument">{pill.record}</span>
                  <span className="wbb-sit-pill__note">{pill.note}</span>
                </div>
                <div className="wbb-sit-track">
                  <div
                    className="wbb-sit-fill"
                    style={{
                      width: `${pill.games > 0 ? pctVal : 0}%`,
                      background: 'var(--chart-positive)',
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          STICKY 4-TAB WORKSPACE NAVIGATION
         ===================================================================== */}
      <SportSubNav
        tabs={subTabs}
        activeTab={resolvedSubTab}
        onChange={onSubTabChange}
        sportLabel="Women's Basketball"
      />

      {resolvedSubTab === 'season' && (
        <BasketballSeason
          side="women"
          seasonKey="2026-27"
          activeSeason={activeSeason}
          seasonFile={charlie?.wbb}
          gamelogs={charlie?.wbbLogs}
          cards={charlie?.cards?.wbb || []}
          siteGames={data?.seasons?.[activeSeason]?.games || []}
        />
      )}

      {/* Helpful notice when a split has 0 completed games (e.g. Summit League early in 2026-27) */}
      {completedCount === 0 && resolvedSubTab !== 'next-game' && resolvedSubTab !== 'season' && (
        <div className="wbb-empty-split" role="status">
          <div>
            <strong>
              No completed games recorded in the {SPLIT_OPTIONS.find((o) => o.key === split)?.label} split yet for{' '}
              {activeReport.label || activeSeason}.
            </strong>
            <p className="text-muted" style={{ fontSize: '0.84rem', marginTop: '4px' }}>
              {upcomingGames?.length > 0
                ? `${upcomingGames.length} upcoming games are scheduled in this split (see Games & Trends). Season player stats remain available in the Players tab.`
                : 'Switch to All Games or select the 2025-26 season in the top bar to explore completed quarter-by-quarter stats.'}
            </p>
          </div>
          <button type="button" className="btn btn--primary btn--sm" onClick={() => setSplit('all')}>
            Reset to All Games
          </button>
        </div>
      )}

      {/* =====================================================================
          TAB 1: OVERVIEW — Quarter Heatmap + Defense & Ball Movement + Takeaways
         ===================================================================== */}
      {resolvedSubTab === 'overview' && (
        <>
          <section aria-label="Quarter-by-Quarter Scoring Margins">
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker kicker--accent">Quarter Scoring Breakdown</span>
                <h2>Quarter-by-Quarter Scoring Margins</h2>
                <p className="section-header__desc">
                  Shows South Dakota&apos;s scoring margin in every 10-minute quarter of each completed game — click any row to inspect the full box score.
                </p>
              </div>

              <div className="segmented" role="group" aria-label="Heatmap order">
                <button
                  type="button"
                  className={`segmented__btn ${heatmapSort === 'chrono' ? 'segmented__btn--active' : ''}`}
                  onClick={() => setHeatmapSort('chrono')}
                >
                  Chronological
                </button>
                <button
                  type="button"
                  className={`segmented__btn ${heatmapSort === 'margin' ? 'segmented__btn--active' : ''}`}
                  onClick={() => setHeatmapSort('margin')}
                >
                  By Margin
                </button>
                <button
                  type="button"
                  className={`segmented__btn ${heatmapSort === 'clutch' ? 'segmented__btn--active' : ''}`}
                  onClick={() => setHeatmapSort('clutch')}
                >
                  Close Games ({clutch?.record?.games ?? 0})
                </button>
              </div>
            </div>

            <div className="panel wbb-heatmap-panel">
              <HeatmapGrid
                rows={heatmapData.rows}
                columns={heatmapData.columns}
                mode="diverging"
                valueFormat={(v) => (isFiniteNum(v) ? fmtSigned(v, 0) : '—')}
                onCellClick={({ row }) => {
                  const target = row?._game?.raw || row?._game;
                  if (target && onSelectGame) {
                    onSelectGame(target);
                  }
                }}
                emptyMessage={
                  heatmapSort === 'clutch'
                    ? 'No close games (≤8 pts or OT) in this split yet.'
                    : 'No completed games with quarter line scores available for this split.'
                }
              />

              <div className="wbb-heatmap-legend">
                <div className="wbb-swatch-pair">
                  <span className="wbb-swatch-item">
                    <span className="wbb-swatch-box" style={{ background: 'rgba(20, 108, 67, 0.76)' }} />
                    USD Quarter Edge (+)
                  </span>
                  <span className="wbb-swatch-item">
                    <span className="wbb-swatch-box" style={{ background: 'var(--chart-empty-cell-bg)', border: '1px solid var(--border-strong)' }} />
                    Even Quarter (0)
                  </span>
                  <span className="wbb-swatch-item">
                    <span className="wbb-swatch-box" style={{ background: 'rgba(173, 0, 0, 0.76)' }} />
                    Opponent Quarter Edge (–)
                  </span>
                </div>
                <span>Click any cell to open full game flow, scoring runs, and team box scores</span>
              </div>
            </div>
          </section>

          <section aria-label="Defense and Ball Movement">
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker kicker--accent">Defense &amp; Passing Profile</span>
                <h2>Defense &amp; Ball Movement</h2>
                <p className="section-header__desc">
                  Compares South Dakota&apos;s forced turnovers, steals, blocks, and assisted baskets against opponents and Division I averages.
                </p>
              </div>
              <div className="row-wrap">
                <span className="tag tag--obsidian">
                  <ShieldAlert size={11} />{' '}
                  <StatTerm term="drtg" sport="wbb">DRtg</StatTerm> {fmtNum(defensiveDisruption?.drtg)}
                </span>
                <span className="tag tag--steel">
                  <Activity size={11} />{' '}
                  <StatTerm term="assistToFgm" sport="wbb">AST/FGM</StatTerm> {fmtPct(synergy?.assistToFgmRatio)}
                </span>
              </div>
            </div>

            <div className="wbb-identity-grid">
              {/* Left: Defense & Passing Profile Radar */}
              <div className="panel" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <div className="panel__header">
                    <div>
                      <h3 className="panel__title">Team Profile Radar</h3>
                      <p className="panel__subtitle">
                        Further from center means stronger defense and passing · Hover spokes for exact values
                      </p>
                    </div>
                  </div>

                  <RadarChart
                    axes={radarConfig.axes}
                    series={radarConfig.series}
                    size={316}
                    levels={4}
                    emptyMessage="Complete games in this split to render the 6-axis team radar."
                  />
                </div>

                <div className="wbb-radar-footer">
                  <div className="wbb-mini-stat">
                    <div className="wbb-mini-stat__label">
                      <StatTerm term="efgPct" sport="wbb">Opp eFG%</StatTerm>
                    </div>
                    <div className="wbb-mini-stat__val">{fmtPct(defensiveDisruption?.oppEfgPct)}</div>
                    <div className="wbb-mini-stat__sub">D1 avg ~46.5%</div>
                  </div>
                  <div className="wbb-mini-stat">
                    <div className="wbb-mini-stat__label">
                      <StatTerm term="tovPct" sport="wbb">Forced TOV%</StatTerm>
                    </div>
                    <div className="wbb-mini-stat__val">{fmtPct(defensiveDisruption?.forcedTovPct)}</div>
                    <div className="wbb-mini-stat__sub">D1 avg ~21.0%</div>
                  </div>
                  <div className="wbb-mini-stat">
                    <div className="wbb-mini-stat__label">TOV Margin / G</div>
                    <div
                      className="wbb-mini-stat__val"
                      style={{
                        color:
                          isFiniteNum(defensiveDisruption?.turnoverMarginPerGame) &&
                          defensiveDisruption.turnoverMarginPerGame >= 0
                            ? 'var(--chart-positive)'
                            : isFiniteNum(defensiveDisruption?.turnoverMarginPerGame)
                              ? 'var(--chart-negative)'
                              : 'inherit',
                      }}
                    >
                      {fmtSigned(defensiveDisruption?.turnoverMarginPerGame)}
                    </div>
                    <div className="wbb-mini-stat__sub">Opp TOV − USD TOV</div>
                  </div>
                </div>
              </div>

              {/* Right: Defensive Pressure, Paint Scoring & Close Games */}
              <div className="panel">
                <div className="panel__header">
                  <div>
                    <h3 className="panel__title">Defensive Pressure, Paint Scoring &amp; Close Games</h3>
                    <p className="panel__subtitle">
                      Steals and blocks per game, paint scoring edge, shot mix, and close-game numbers (≤8 pts).
                    </p>
                  </div>
                </div>

                {/* Disruption Gauge + 4 Pressure Metrics */}
                <div className="wbb-disruption-top">
                  <DisruptionGauge value={defensiveDisruption?.disruptionIndex} />

                  <div className="wbb-disruption-kpis">
                    <div className="wbb-mini-stat wbb-mini-stat--accent">
                      <div className="wbb-mini-stat__label">
                        <StatTerm term="stocks" sport="wbb">Stocks / Game</StatTerm>
                      </div>
                      <div className="wbb-mini-stat__val" style={{ color: 'var(--chart-positive)' }}>
                        {fmtNum(defensiveDisruption?.stocksPerGame)}
                      </div>
                      <div className="wbb-mini-stat__sub">
                        {fmtNum(defensiveDisruption?.stealsPerGame)} STL + {fmtNum(defensiveDisruption?.blocksPerGame)} BLK
                      </div>
                    </div>

                    <div className="wbb-mini-stat">
                      <div className="wbb-mini-stat__label">Forced TOV / G</div>
                      <div className="wbb-mini-stat__val">{fmtNum(defensiveDisruption?.forcedTurnoversPerGame)}</div>
                      <div className="wbb-mini-stat__sub">
                        STL {fmtPct(defensiveDisruption?.stealRate)} · BLK {fmtPct(defensiveDisruption?.blockRate)}
                      </div>
                    </div>

                    <div className="wbb-mini-stat">
                      <div className="wbb-mini-stat__label">Pts Off Turnovers</div>
                      <div className="wbb-mini-stat__val">{fmtNum(defensiveDisruption?.turnoverPointsPerGame)}</div>
                      <div className="wbb-mini-stat__sub">
                        {defensiveDisruption?.turnoverPointsIsProxy ? 'Estimated per game' : 'Per game'}
                      </div>
                    </div>

                    <div className="wbb-mini-stat">
                      <div className="wbb-mini-stat__label">Fast Break PPG</div>
                      <div className="wbb-mini-stat__val">{fmtNum(synergy?.fastBreakPerGame)}</div>
                      <div className="wbb-mini-stat__sub">
                        <StatTerm term="ftr" sport="wbb">FTr</StatTerm> {fmtPct(synergy?.ftRate)} · FT {fmtPct(synergy?.ftPct)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Ball-Movement & Paint Synergy Meters */}
                <div className="wbb-synergy-block">
                  {/* Assist-to-FGM Ratio Meter */}
                  <div className="wbb-meter-row">
                    <div className="wbb-meter-head">
                      <span className="wbb-meter-label">
                        <StatTerm term="assistToFgm" sport="wbb">Assisted Basket Rate (AST/FGM)</StatTerm>
                      </span>
                      <span className="wbb-meter-value">
                        {fmtPct(synergy?.assistToFgmRatio)}{' '}
                        <span className="text-muted" style={{ fontWeight: 500 }}>
                          · {fmtNum(synergy?.assistsPerGame)} APG · {fmtNum(synergy?.astToTov, 2)}{' '}
                          <StatTerm term="astToTov" sport="wbb">AST/TOV</StatTerm>
                        </span>
                      </span>
                    </div>
                    <div className="wbb-meter-track">
                      <div
                        className="wbb-meter-fill"
                        style={{
                          width: `${isFiniteNum(synergy?.assistToFgmRatio) ? clamp(synergy.assistToFgmRatio, 0, 100) : 0}%`,
                          background: 'var(--coyote-red)',
                        }}
                      />
                      <div className="wbb-meter-benchmark" style={{ left: '55%' }} title="D1 Benchmark: 55%" />
                    </div>
                  </div>

                  {/* Paint PPG vs Opp Paint PPG Duel */}
                  <div className="wbb-paint-duel">
                    <div className="wbb-paint-side">
                      <div className="wbb-meter-head">
                        <span className="wbb-meter-label">USD Paint PPG</span>
                        <span className="wbb-meter-value">{fmtNum(usdPaint)}</span>
                      </div>
                      <div className="wbb-paint-bar-wrap">
                        <div
                          style={{
                            width: `${isFiniteNum(usdPaint) ? clamp((usdPaint / paintScaleMax) * 100, 0, 100) : 0}%`,
                            background: 'var(--coyote-red)',
                            height: '100%',
                          }}
                        />
                      </div>
                    </div>

                    <div
                      className="wbb-paint-badge"
                      style={{
                        background:
                          paintDiff === null
                            ? 'var(--bg-recessed)'
                            : paintDiff >= 0
                              ? 'var(--chart-positive-bg)'
                              : 'var(--chart-negative-bg)',
                        color:
                          paintDiff === null
                            ? 'var(--ink-muted)'
                            : paintDiff >= 0
                              ? 'var(--chart-positive)'
                              : 'var(--chart-negative)',
                      }}
                    >
                      {paintDiff !== null ? `${fmtSigned(paintDiff)} PAINT` : 'PAINT —'}
                    </div>

                    <div className="wbb-paint-side wbb-paint-side--opp">
                      <div className="wbb-meter-head">
                        <span className="wbb-meter-value">{fmtNum(oppPaint)}</span>
                        <span className="wbb-meter-label">Opp Paint PPG</span>
                      </div>
                      <div className="wbb-paint-bar-wrap wbb-paint-bar-wrap--opp">
                        <div
                          style={{
                            width: `${isFiniteNum(oppPaint) ? clamp((oppPaint / paintScaleMax) * 100, 0, 100) : 0}%`,
                            background: 'var(--chart-series-3)',
                            height: '100%',
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Scoring Mix Ribbon — USD Coyote Red (2PT) / Obsidian (3PT) / Pewter (FT) */}
                  <div className="wbb-meter-row">
                    <div className="wbb-meter-head">
                      <span className="wbb-meter-label">Scoring Mix (2PT / 3PT / FT)</span>
                      <span className="font-mono text-muted" style={{ fontSize: '0.68rem' }}>
                        2P {fmtPct(synergy?.twoPointPct)} · 3P {fmtPct(synergy?.threePointPct)} ({fmtPct(synergy?.threePointRate)} 3PA rate)
                      </span>
                    </div>
                    <div className="wbb-mix-bar" aria-label="Scoring mix breakdown">
                      <div
                        className="wbb-mix-seg"
                        style={{ width: `${synergy?.scoringMix?.twoPtPct || 0}%`, background: 'var(--coyote-red)' }}
                        title={`2-Pointers: ${fmtPct(synergy?.scoringMix?.twoPtPct)} of points`}
                      />
                      <div
                        className="wbb-mix-seg"
                        style={{ width: `${synergy?.scoringMix?.threePtPct || 0}%`, background: 'var(--chart-series-2)' }}
                        title={`3-Pointers: ${fmtPct(synergy?.scoringMix?.threePtPct)} of points`}
                      />
                      <div
                        className="wbb-mix-seg"
                        style={{ width: `${synergy?.scoringMix?.ftPct || 0}%`, background: 'var(--chart-series-3)' }}
                        title={`Free Throws: ${fmtPct(synergy?.scoringMix?.ftPct)} of points`}
                      />
                    </div>
                    <div className="wbb-mix-legend">
                      <span>
                        <strong style={{ color: 'var(--chart-series-1, #AD0000)' }}>2PT</strong> {fmtPct(synergy?.scoringMix?.twoPtPct)}
                      </span>
                      <span>
                        <strong style={{ color: 'var(--chart-series-2, #14161A)' }}>3PT</strong> {fmtPct(synergy?.scoringMix?.threePtPct)}
                      </span>
                      <span>
                        <strong style={{ color: 'var(--chart-series-3, #6E737B)' }}>FT</strong> {fmtPct(synergy?.scoringMix?.ftPct)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Close Games Summary (<= 8 pts) */}
                <div className="wbb-clutch-pod">
                  <div className="wbb-clutch-pod__head">
                    <span className="wbb-clutch-pod__title">
                      <Flame size={13} style={{ color: 'var(--coyote-red-text)', flexShrink: 0 }} />
                      <span>
                        <StatTerm term="clutchRecord" sport="wbb">
                          Close Games (≤{clutch?.marginThreshold ?? 8} Pts)
                        </StatTerm>
                      </span>
                      <span className="wbb-clutch-pod__chip">OR OT</span>
                    </span>
                    <span className="wbb-clutch-pod__meta">
                      {clutch?.record?.games ?? 0} close games · Other games {clutch?.nonClutchRecord?.label || '0-0'}
                    </span>
                  </div>

                  <div className="wbb-clutch-pod__grid">
                    <div className="wbb-clutch-cell">
                      <div className="wbb-clutch-cell__label">Close-Game Rec</div>
                      <div className="wbb-clutch-cell__val font-monument">{clutch?.record?.label || '0-0'}</div>
                    </div>
                    <div className="wbb-clutch-cell">
                      <div className="wbb-clutch-cell__label">
                        <StatTerm term="netRtg" sport="wbb">Close Net Rtg</StatTerm>
                      </div>
                      <div
                        className={`wbb-clutch-cell__val font-monument ${
                          isFiniteNum(clutch?.netRtg) && clutch.netRtg < 0 ? 'wbb-clutch-cell__val--neg' : ''
                        }`}
                      >
                        {fmtSigned(clutch?.netRtg)}
                      </div>
                    </div>
                    <div className="wbb-clutch-cell">
                      <div className="wbb-clutch-cell__label">Close Q4 Diff</div>
                      <div
                        className={`wbb-clutch-cell__val font-monument ${
                          isFiniteNum(clutch?.q4AvgMargin) && clutch.q4AvgMargin < 0 ? 'wbb-clutch-cell__val--neg' : ''
                        }`}
                      >
                        {fmtSigned(clutch?.q4AvgMargin)}
                      </div>
                    </div>
                    <div className="wbb-clutch-cell">
                      <div className="wbb-clutch-cell__label">
                        <StatTerm term="ftPct" sport="wbb">Close FT%</StatTerm>
                      </div>
                      <div className="wbb-clutch-cell__val font-monument">{fmtPct(clutch?.ftPct)}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Season Takeaways */}
          <section aria-label="Season Takeaways">
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker kicker--accent">Season Summary</span>
                <h2>Season Takeaways</h2>
                <p className="section-header__desc">
                  Key scoring, quarter-margin, defensive, and bench takeaways from South Dakota&apos;s completed games.
                </p>
              </div>
              <span className="kicker">{insights.length} Takeaways</span>
            </div>

            <div className="grid-2">
              {insights.map((ins, i) => (
                <InsightCard key={ins.id || i} insight={ins} sport="wbb" />
              ))}
            </div>
          </section>
        </>
      )}

      {/* =====================================================================
          TAB 2: NEXT GAME — Dedicated Matchup Preview Room
         ===================================================================== */}
      {resolvedSubTab === 'next-game' && (
        <section aria-label="Next Game Preview">
          {matchup?.available ? (
            <NextGameScout
              matchup={matchup}
              sport="wbb"
              onSelectPlayer={onSelectPlayer}
              onOpenGame={onSelectGame}
            />
          ) : (
            <div className="panel wbb-empty-nextgame">
              <div className="panel__header">
                <div>
                  <span className="kicker kicker--accent">Schedule Status</span>
                  <h2 className="panel__title" style={{ marginTop: '4px' }}>
                    No Upcoming Matchup Available for {activeReport.label || activeSeason}
                  </h2>
                  <p className="panel__subtitle" style={{ marginTop: '6px' }}>
                    All games in this season archive are final, or the next opponent matchup preview is not yet available.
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

      {/* =====================================================================
          TAB 3: PLAYERS — Rotation Depth + 4-Mode Scatter + 5-Lens Roster Table
         ===================================================================== */}
      {resolvedSubTab === 'players' && (
        <>
          <section aria-label="Rotation Depth and Minutes Share">
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker kicker--accent">Lineup Depth &amp; Workload</span>
                <h2>Rotation Depth &amp; Minutes Share</h2>
                <p className="section-header__desc">
                  Shows how evenly South Dakota distributes playing time and scoring across starters and bench reserves.
                </p>
              </div>
              <div className="row-wrap">
                <span className="tag tag--obsidian">
                  <Users size={11} /> {balanceProfile}
                </span>
                {split !== 'all' && <span className="tag tag--steel">Season Roster Totals</span>}
              </div>
            </div>

            <div className="wbb-rotation-grid">
              {/* Left: Bespoke Custom SVG Horizontal Concentration Visual */}
              <div className="panel">
                <div className="panel__header">
                  <div>
                    <h3 className="panel__title">Minutes &amp; Scoring Share by Player</h3>
                    <p className="panel__subtitle">
                      Top bars show team share concentration · Individual rows compare Minutes% (top) vs. Scoring% (bottom)
                    </p>
                  </div>
                </div>

                <RotationConcentrationStudio
                  players={enrichedPlayers}
                  rotationDepth={rotationDepth}
                  onSelectPlayer={onSelectPlayer}
                />
              </div>

              {/* Right: Rotation Depth Summary */}
              <div className="panel">
                <div className="panel__header">
                  <div>
                    <h3 className="panel__title">Rotation Depth Summary</h3>
                    <p className="panel__subtitle">
                      Effective rotation size, bench production, and lineup balance across the roster.
                    </p>
                  </div>
                </div>

                <div className="wbb-depth-stats">
                  <div className="wbb-mini-stat wbb-mini-stat--accent">
                    <div className="wbb-mini-stat__label">
                      <StatTerm term="effectiveRotation" sport="wbb">Effective Rotation</StatTerm>
                    </div>
                    <div className="wbb-mini-stat__val" style={{ color: 'var(--coyote-red)' }}>
                      {fmtNum(rotationDepth?.effectiveRotationSize, 1)}
                    </div>
                    <div className="wbb-mini-stat__sub">
                      {rotationDepth?.regularRotationCount ?? 0} players ≥10 MPG ·{' '}
                      <StatTerm term="hhi" sport="wbb">HHI</StatTerm> {fmtNum(rotationDepth?.minutesHhi, 3)}
                    </div>
                  </div>

                  <div className="wbb-mini-stat">
                    <div className="wbb-mini-stat__label">Bench Output</div>
                    <div className="wbb-mini-stat__val">
                      {fmtNum(displayBenchPpg)} PPG
                    </div>
                    <div className="wbb-mini-stat__sub">
                      {fmtPct(rotationDepth?.benchMinutesSharePct)} Min · {fmtPct(rotationDepth?.benchPointsSharePct)} Pts
                    </div>
                  </div>

                  <div className="wbb-mini-stat">
                    <div className="wbb-mini-stat__label">Top-3 Scoring Share</div>
                    <div className="wbb-mini-stat__val">{fmtPct(rotationDepth?.top3ScoringShare)}</div>
                    <div className="wbb-mini-stat__sub">
                      Top-3 Min Share {fmtPct(rotationDepth?.top3MinutesShare)}
                    </div>
                  </div>

                  <div className="wbb-mini-stat">
                    <div className="wbb-mini-stat__label">Double-Digit Scorers</div>
                    <div className="wbb-mini-stat__val">{rotationDepth?.doubleDigitScorers ?? 0}</div>
                    <div className="wbb-mini-stat__sub">
                      {fmtNum(rotationDepth?.effectiveScorers, 1)} effective scorers
                    </div>
                  </div>
                </div>

                {/* Minutes & Scoring Balance Bars */}
                <div className="wbb-entropy-box">
                  <div className="wbb-meter-row">
                    <div className="wbb-meter-head">
                      <span className="wbb-meter-label">
                        <StatTerm term="shannonEntropy" sport="wbb">Minutes Balance</StatTerm>
                      </span>
                      <span className="wbb-meter-value">{fmtPct(minEntropyPct)}</span>
                    </div>
                    <div className="wbb-meter-track">
                      <div
                        className="wbb-meter-fill"
                        style={{
                          width: `${minEntropyPct !== null ? clamp(minEntropyPct, 0, 100) : 0}%`,
                          background: 'var(--coyote-red)',
                        }}
                      />
                    </div>
                  </div>

                  <div className="wbb-meter-row">
                    <div className="wbb-meter-head">
                      <span className="wbb-meter-label">
                        <StatTerm term="shannonEntropy" sport="wbb">Scoring Balance</StatTerm>
                      </span>
                      <span className="wbb-meter-value">{fmtPct(ptsEntropyPct)}</span>
                    </div>
                    <div className="wbb-meter-track">
                      <div
                        className="wbb-meter-fill"
                        style={{
                          width: `${ptsEntropyPct !== null ? clamp(ptsEntropyPct, 0, 100) : 0}%`,
                          background: 'var(--chart-series-2)',
                        }}
                      />
                    </div>
                  </div>

                  <p className="text-muted" style={{ fontSize: '0.76rem', lineHeight: 1.5, marginTop: '4px' }}>
                    Balance runs from 0% (one player carrying the load) to 100% (even distribution across the roster). Staying above 80% helps USD keep defensive pressure fresh through all four quarters.
                  </p>
                </div>
              </div>
            </div>
          </section>

          <section aria-label="Player Impact and Roster Statistics">
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker kicker--accent">Roster Profiles · 5 Stat Views</span>
                <h2>Player Impact &amp; Roster Statistics</h2>
                <p className="section-header__desc">
                  Compare every Coyote across overall impact, scoring consistency, two-way play, and passing/rebounding — click any dot or row for full player stats.
                </p>
              </div>

              <div className="segmented wbb-segmented-wrap" role="group" aria-label="Scatter plot axes toggle">
                {WBB_SCATTER_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`segmented__btn ${scatterMode === m.id ? 'segmented__btn--active' : ''}`}
                    onClick={() => setScatterMode(m.id)}
                  >
                    {m.id === 'impact' && (
                      <Compass size={12} style={{ marginRight: '4px', verticalAlign: '-1px' }} />
                    )}
                    {m.id === 'consistency' && (
                      <Crosshair size={12} style={{ marginRight: '4px', verticalAlign: '-1px' }} />
                    )}
                    {m.id === 'twoway' && (
                      <ShieldAlert size={12} style={{ marginRight: '4px', verticalAlign: '-1px' }} />
                    )}
                    {m.id === 'playGlass' && (
                      <Activity size={12} style={{ marginRight: '4px', verticalAlign: '-1px' }} />
                    )}
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="stack-md">
              <div className="panel">
                {/* Role Legend Badges + Active Mode Readout */}
                <div className="wbb-scatter-meta-row">
                  <div className="wbb-archetype-strip" style={{ marginBottom: 0 }}>
                    {archetypeCounts.map((item) => (
                      <span
                        key={item.name}
                        className="wbb-arch-badge"
                        style={{
                          color: item.style.color,
                          background: item.style.bg,
                          borderColor: item.style.border,
                        }}
                      >
                        <span className="wbb-arch-dot" style={{ background: item.style.color }} />
                        {item.name} ({item.count})
                      </span>
                    ))}
                  </div>
                  <span className="wbb-scatter-caption">{activeScatterCfg.caption}</span>
                </div>

                <ScatterPlot
                  data={scatterPoints}
                  xKey={activeScatterCfg.xKey}
                  yKey={activeScatterCfg.yKey}
                  labelKey="name"
                  sizeKey={activeScatterCfg.sizeKey}
                  colorKey="color"
                  xLabel={activeScatterCfg.xLabel}
                  yLabel={activeScatterCfg.yLabel}
                  xFormat={activeScatterCfg.xFormat}
                  yFormat={activeScatterCfg.yFormat}
                  xBenchmark={activeScatterCfg.xBenchmark}
                  yBenchmark={activeScatterCfg.yBenchmark}
                  quadrants={activeScatterCfg.quadrants}
                  height={375}
                  showLabels={true}
                  onPointClick={(pt) => onSelectPlayer?.(pt)}
                  renderTooltip={(p) => (
                    <>
                      <div className="chart-tooltip__title">
                        {p.jersey ? `#${p.jersey} ` : ''}
                        {p.name} ({p.position}) · {p.roleGroup}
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
                      <div className="chart-tooltip__row">
                        <span className="chart-tooltip__key">Role</span>
                        <span className="chart-tooltip__val">{p.archetype}</span>
                      </div>
                      {scatterMode === 'impact' && (
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">MPG / PPG / GmSc40</span>
                          <span className="chart-tooltip__val">
                            {fmtNum(p.mpg)}m / {fmtNum(p.ppg)} / {fmtNum(p.gameScorePer40)}
                          </span>
                        </div>
                      )}
                      {scatterMode === 'consistency' && (
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Pts/40 · Consistency</span>
                          <span className="chart-tooltip__val">
                            {fmtNum(p.ptsPer40)} · {fmtNum(p.consistencyScore, 1)}
                          </span>
                        </div>
                      )}
                      {scatterMode === 'twoway' && (
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">TS% · Stocks/40</span>
                          <span className="chart-tooltip__val">
                            {fmtPct(p.tsPct)} · {fmtNum(p.stocksPer40)}
                          </span>
                        </div>
                      )}
                      {scatterMode === 'playGlass' && (
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">AST/40 · REB/40</span>
                          <span className="chart-tooltip__val">
                            {fmtNum(p.astPer40)} · {fmtNum(p.rebPer40)} (TRB {fmtPct(p.trbPct)})
                          </span>
                        </div>
                      )}
                      <div className="chart-tooltip__row">
                        <span className="chart-tooltip__key">PPG / RPG / APG</span>
                        <span className="chart-tooltip__val">
                          {fmtNum(p.ppg)} / {fmtNum(p.rpg)} / {fmtNum(p.apg)}
                        </span>
                      </div>
                      {onSelectPlayer && (
                        <div className="wbb-tooltip-cta">Click bubble for full player profile →</div>
                      )}
                    </>
                  )}
                />
              </div>

              {/* 5-Lens Stat View Switcher above Roster StatTable */}
              <div className="wbb-lens-bar">
                <div className="wbb-lens-bar__head">
                  <div className="wbb-lens-bar__label">
                    <Layers size={13} aria-hidden="true" />
                    <span>Stat View</span>
                  </div>
                  <div
                    className="wbb-lens-tabs"
                    role="tablist"
                    aria-label="Women's Basketball player stat views"
                  >
                    {WBB_PLAYER_LENSES.map((lens) => {
                      const isActive = playerLens === lens.id;
                      return (
                        <button
                          key={lens.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          className={`wbb-lens-btn ${isActive ? 'wbb-lens-btn--active' : ''}`}
                          onClick={() => setPlayerLens(lens.id)}
                        >
                          {lens.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <p className="wbb-lens-bar__desc">{activeLensMeta.desc}</p>
              </div>

              {/* Sortable Multi-Lens Player Table */}
              <StatTable
                key={`wbb-matrix-${playerLens}-${activeSeason}`}
                sport="wbb"
                caption={`${activeLensMeta.label} (${activeReport.label || activeSeason})`}
                columns={playerColumns}
                rows={enrichedPlayers}
                defaultSort={activeLensMeta.defaultSort}
                searchKeys={['name', 'position', 'roleGroup', 'tier', 'topStrengthLabel', 'archetype', 'jersey']}
                searchPlaceholder="Search player, role, tier, or strength…"
                filterKey="archetype"
                filterLabel="All Roles"
                highlightTopN={3}
                onRowClick={(row) => onSelectPlayer?.(row)}
                exportFileName={`usd-wbb-${activeSeason}-players-${playerLens}.csv`}
                emptyMessage="No player statistics available for this season."
              />
            </div>
          </section>
        </>
      )}

      {/* =====================================================================
          TAB 4: GAMES & TRENDS — Rolling Trend + Game Log + Upcoming Schedule
         ===================================================================== */}
      {resolvedSubTab === 'games-trends' && (
        <>
          <section aria-label="Rolling Efficiency and Defense Trend">
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker kicker--accent">Season Progression</span>
                <h2>Rolling Efficiency &amp; Defense Trend</h2>
                <p className="section-header__desc">
                  Tracks South Dakota&apos;s 5-game rolling offensive rating, defensive rating, and defensive disruption across the season — click any game point for full box scores.
                </p>
              </div>

              <div className="segmented" role="group" aria-label="Select trend series">
                <button
                  type="button"
                  className={`segmented__btn ${trendMode === 'efficiency' ? 'segmented__btn--active' : ''}`}
                  onClick={() => setTrendMode('efficiency')}
                >
                  Rolling ORtg / DRtg
                </button>
                <button
                  type="button"
                  className={`segmented__btn ${trendMode === 'disruption' ? 'segmented__btn--active' : ''}`}
                  onClick={() => setTrendMode('disruption')}
                >
                  Defensive Disruption
                </button>
              </div>
            </div>

            <div className="panel">
              <div className="panel__header">
                <div>
                  <h3 className="panel__title">
                    {trendMode === 'efficiency'
                      ? 'Rolling 5-Game Offensive vs. Defensive Rating'
                      : 'Defensive Disruption Index by Game'}
                  </h3>
                  <p className="panel__subtitle">
                    {trendMode === 'efficiency' ? (
                      <>
                        Higher <StatTerm term="ortg" sport="wbb">ORtg</StatTerm> (red) and lower{' '}
                        <StatTerm term="drtg" sport="wbb">DRtg</StatTerm> (slate) indicate stronger play · Click any point for box scores.
                      </>
                    ) : (
                      <>
                        Tracks 5-game rolling and single-game{' '}
                        <StatTerm term="disruptionIndex" sport="wbb">Disruption Index</StatTerm> (D1 average = 50).
                      </>
                    )}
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
                height={305}
                onPointClick={(row) => row && onSelectGame?.(row.raw || row)}
                emptyMessage={`No completed games in the ${SPLIT_OPTIONS.find((o) => o.key === split)?.label} split to chart trend lines.`}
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
                      <span className="chart-tooltip__key">Disruption (5-Gm Roll)</span>
                      <span className="chart-tooltip__val">
                        {fmtNum(row.disruptionIndex, 1)} ({fmtNum(row.disruption5, 1)})
                      </span>
                    </div>
                    {onSelectGame && (
                      <div className="wbb-tooltip-cta">Click point for full game breakdown →</div>
                    )}
                  </div>
                )}
              />

              <div className="wbb-trend-strip">
                <span className="wbb-trend-item">
                  <StatTerm term="netRtg" sport="wbb">Net Rtg</StatTerm> Trend:{' '}
                  <strong>
                    {momentum?.netRtgTrend?.n >= 3 ? `${fmtSigned(momentum.netRtgTrend.slope, 2)}/gm` : '—'}
                  </strong>
                </span>
                <span className="wbb-trend-item">
                  <StatTerm term="disruptionIndex" sport="wbb">Disruption</StatTerm> Trend:{' '}
                  <strong>
                    {momentum?.disruptionTrend?.n >= 3 ? `${fmtSigned(momentum.disruptionTrend.slope, 2)}/gm` : '—'}
                  </strong>
                </span>
                <span className="wbb-trend-item">
                  Q4 Margin Trend:{' '}
                  <strong>
                    {momentum?.q4MarginTrend?.n >= 3 ? `${fmtSigned(momentum.q4MarginTrend.slope, 2)}/gm` : '—'}
                  </strong>
                </span>
              </div>
            </div>
          </section>

          <section aria-label="Game Log and Upcoming Schedule">
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker kicker--accent">Completed Games &amp; Schedule</span>
                <h2>Game-by-Game Results &amp; Quarter Splits</h2>
                <p className="section-header__desc">
                  Quarter-by-quarter scores, defensive disruption, net rating, and assisted basket rate for every game — click any row for full box scores.
                </p>
              </div>
              <span className="tag tag--obsidian">
                {gameLog.length} Completed · {upcomingGames.length} Upcoming
              </span>
            </div>

            <div className="stack-md">
              <StatTable
                sport="wbb"
                caption={`Completed Game Log · ${SPLIT_OPTIONS.find((o) => o.key === split)?.label}`}
                columns={gameLogColumns}
                rows={gameLog}
                defaultSort={{ key: 'dateDisplay', dir: 'desc' }}
                searchKeys={['opponent', 'opponentShort', 'dateDisplay']}
                searchPlaceholder="Filter opponent or date…"
                onRowClick={(row) => row && onSelectGame?.(row.raw || row)}
                exportFileName={`usd-wbb-${activeSeason}-${split}-gamelog.csv`}
                emptyMessage={`No completed games found for the ${SPLIT_OPTIONS.find((o) => o.key === split)?.label} split.`}
              />

              {/* Upcoming Schedule Ledger */}
              <div className="panel panel--flush wbb-upcoming-panel">
                <div className="wbb-upcoming-head">
                  <div>
                    <h3 className="panel__title" style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                      <Calendar size={14} style={{ color: 'var(--coyote-red)' }} />
                      Upcoming Schedule
                    </h3>
                    <p className="panel__subtitle">
                      {upcomingGames.length > 0
                        ? `${upcomingGames.length} remaining games in current filter · Select any matchup to preview`
                        : 'Season schedule completed'}
                    </p>
                  </div>
                  {upcomingGames.length > 0 && (
                    <span className="tag tag--brand">{upcomingGames.length} Left</span>
                  )}
                </div>

                {upcomingGames.length === 0 ? (
                  <div style={{ padding: 'var(--space-6)', textAlign: 'center' }}>
                    <p className="text-muted" style={{ fontSize: '0.86rem' }}>
                      All scheduled games in this season filter are final ({gameLog.length} completed).
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="wbb-upcoming-grid">
                      {visibleUpcoming.map((u) => {
                        const oppName = u?.opponent?.name || u?.opponent?.shortName || 'TBD Opponent';
                        const isHome = u.location === 'home';
                        return (
                          <div
                            key={u.id || `${u.dateDisplay}-${oppName}`}
                            className="wbb-upcoming-row"
                            onClick={() => onSelectGame && onSelectGame(u)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onSelectGame && onSelectGame(u);
                              }
                            }}
                          >
                            <div className="wbb-upcoming-row__left">
                              <span className="wbb-upcoming-date">{fmtDateShort(u.dateDisplay || u.date)}</span>
                              <div style={{ minWidth: 0 }}>
                                <div className="wbb-upcoming-opp">
                                  <span
                                    className={`wbb-upcoming-loc ${isHome ? 'wbb-upcoming-loc--home' : ''}`}
                                  >
                                    {locationPrefix(u.location)}
                                  </span>
                                  <span className="wbb-upcoming-name">{oppName}</span>
                                </div>
                                {u.venue && <div className="wbb-upcoming-venue">{u.venue}</div>}
                              </div>
                            </div>

                            <div className="wbb-upcoming-row__right">
                              {u.isConference && <span className="tag tag--steel">SUMMIT</span>}
                              <ArrowUpRight size={14} className="wbb-upcoming-arrow" />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {upcomingGames.length > 12 && (
                      <button
                        type="button"
                        className="wbb-upcoming-toggle"
                        onClick={() => setShowAllUpcoming((v) => !v)}
                      >
                        {showAllUpcoming
                          ? 'Show fewer games'
                          : `View all ${upcomingGames.length} scheduled games (+${upcomingGames.length - 12} more)`}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
