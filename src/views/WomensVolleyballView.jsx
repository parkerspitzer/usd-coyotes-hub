import React, { useMemo, useState } from 'react';
import { ChevronRight, RefreshCw } from 'lucide-react';
import { analyzeWomensVolleyball } from '../analytics/index.js';
import {
  ScatterPlot,
  TrendLineChart,
  CHART_POSITIVE,
  CHART_POSITIVE_SOFT,
  CHART_CAUTION,
  CHART_NEGATIVE_SOFT,
  CHART_NEGATIVE,
  CHART_NEGATIVE_STRONG,
} from '../components/charts/index.js';
import StatTable from '../components/StatTable.jsx';
import InsightCard from '../components/InsightCard.jsx';
import BrandMark from '../components/BrandMark.jsx';
import PlayerAvatar from '../components/PlayerAvatar.jsx';
import NextGameScout from '../components/NextGameScout.jsx';
import SportSubNav from '../components/SportSubNav.jsx';
import StatTerm from '../components/StatTerm.jsx';
import './WomensVolleyballView.css';

const VALID_SUBTABS = new Set(['overview', 'next-game', 'players', 'games-trends']);

const SPLIT_OPTIONS = [
  { id: 'all', label: 'All Matches' },
  { id: 'conference', label: 'Summit League' },
  { id: 'home', label: 'Home' },
  { id: 'away', label: 'Away' },
];

/* USD Native Positional Tonal Palette */
const ARCHETYPE_COLORS = {
  OH: 'var(--chart-series-1, #AD0000)',
  MB: 'var(--chart-series-2, #14161A)',
  OPP: 'var(--chart-negative, #82000B)',
  S: 'var(--chart-series-3, #6E737B)',
  'L/DS': 'var(--chart-series-4, #B4B4B4)',
  UTIL: 'var(--chart-neutral, #9CA3AF)',
};

const ARCHETYPE_LABELS = {
  OH: 'Outside Hitter (OH)',
  MB: 'Middle Blocker (MB)',
  OPP: 'Opposite (OPP)',
  S: 'Setter (S)',
  'L/DS': 'Libero / DS',
};

/* Win→Loss scoreline ramp: green wins, amber narrow, Coyote Red losses */
const SCORELINE_META = [
  { key: '3-0', label: '3–0', tag: 'Sweep W', segClass: 'wvb-scoreline-seg--30', color: CHART_POSITIVE },
  { key: '3-1', label: '3–1', tag: '4-Set W', segClass: 'wvb-scoreline-seg--31', color: CHART_POSITIVE_SOFT },
  { key: '3-2', label: '3–2', tag: '5-Set W', segClass: 'wvb-scoreline-seg--32', color: CHART_CAUTION },
  { key: '2-3', label: '2–3', tag: '5-Set L', segClass: 'wvb-scoreline-seg--23', color: CHART_NEGATIVE_SOFT },
  { key: '1-3', label: '1–3', tag: '4-Set L', segClass: 'wvb-scoreline-seg--13', color: CHART_NEGATIVE },
  { key: '0-3', label: '0–3', tag: 'Sweep L', segClass: 'wvb-scoreline-seg--03', color: CHART_NEGATIVE_STRONG },
];

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function isFin(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function fmtHitPct(v) {
  if (!isFin(v)) return '—';
  const rounded = Math.round(v * 1000);
  if (rounded >= 1000) return (rounded / 1000).toFixed(3);
  if (rounded < 0) return `-.${String(Math.abs(rounded)).padStart(3, '0')}`;
  return `.${String(rounded).padStart(3, '0')}`;
}

function fmtHitDiff(v) {
  if (!isFin(v)) return '—';
  const sign = v > 0 ? '+' : v < 0 ? '-' : '';
  const abs = Math.round(Math.abs(v) * 1000);
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(3)}`;
  return `${sign}.${String(abs).padStart(3, '0')}`;
}

function fmtPct(v, digits = 1) {
  return isFin(v) ? `${v.toFixed(digits)}%` : '—';
}

function fmtNum(v, digits = 2) {
  return isFin(v) ? v.toFixed(digits) : '—';
}

function fmtInt(v) {
  return isFin(v) ? Math.round(v).toLocaleString('en-US') : '—';
}

function fmtSigned(v, digits = 1) {
  if (!isFin(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;
}

function fmtDateShort(dateStr) {
  if (!dateStr) return '—';
  const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(dateStr).slice(0, 10);
  const mIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  return `${MONTH_SHORT[mIdx] || match[2]} ${day}`;
}

function formatSeasonLabel(label, fallback) {
  const raw = String(label || fallback || '').trim();
  if (!raw) return 'Current Season';
  return /\bseason\b/i.test(raw) ? raw : `${raw} Season`;
}

function archetypeClass(arch) {
  if (arch === 'OH') return 'wvb-pos-pill--OH';
  if (arch === 'MB') return 'wvb-pos-pill--MB';
  if (arch === 'OPP') return 'wvb-pos-pill--OPP';
  if (arch === 'S') return 'wvb-pos-pill--S';
  return 'wvb-pos-pill--LDS';
}

const ROSTER_LENSES = [
  {
    key: 'allAround',
    label: 'All-Around Impact',
    desc: 'Role-weighted score so setters, liberos, middles, and pin hitters are evaluated on their actual jobs.',
  },
  {
    key: 'attack',
    label: 'Attack',
    desc: 'Hitting percentage, kill rate, error rate, swing volume, and share of team attacks.',
  },
  {
    key: 'servePass',
    label: 'Serve & Receive',
    desc: 'Service aces, ace-to-error ratio, serve-receive attempts, and reception accuracy.',
  },
  {
    key: 'defense',
    label: 'Blocking & Floor Defense',
    desc: 'Front-row blocking production paired with back-row dig totals.',
  },
  {
    key: 'setting',
    label: 'Setting',
    desc: 'Assists per set, defensive support, and scoring contributions from the setter position.',
  },
];

const TIER_RANK = {
  Elite: 5,
  'High Impact': 4,
  'Solid Contributor': 3,
  Developing: 2,
  'Limited Sample': 1,
};

function tierBadgeClass(tier) {
  if (tier === 'Elite') return 'wvb-tier-badge--elite';
  if (tier === 'High Impact') return 'wvb-tier-badge--high';
  if (tier === 'Solid Contributor') return 'wvb-tier-badge--solid';
  return 'wvb-tier-badge--muted';
}

function getPillar(row, key) {
  const list = row?.evaluation?.pillars;
  if (!Array.isArray(list)) return null;
  return list.find((p) => p?.key === key) || null;
}

function shortLastName(fullName) {
  if (!fullName) return '';
  const parts = String(fullName).trim().split(/\s+/);
  if (parts.length <= 1) return parts[0];
  return parts[parts.length - 1];
}

function clampPct(v) {
  if (!isFin(v)) return 0;
  return Math.max(0, Math.min(100, v));
}

function normalizePlayerName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatShortDefIdentity(identity) {
  if (!identity) return '—';
  const s = String(identity);
  if (s === 'Balanced Net & Floor Defense') return 'Balanced';
  if (s === 'Strong Net & Floor Defense') return 'Net & Floor';
  if (s === 'Front-Row Blocking Defense') return 'Front-Row';
  if (s === 'Back-Row Floor Defense') return 'Floor Defense';
  return s.length > 14 ? `${s.slice(0, 13)}…` : s;
}

/**
 * 4-Stage Volleyball Rally Flow SVG ("Serve -> Pass -> Attack -> Block")
 * Authoritative USD Monochrome + Coyote Red Active State
 */
function RallyChainDiagram({
  servePass,
  attack,
  netDefense,
  activeStage,
  onSelectStage,
}) {
  const stages = [
    {
      idx: 0,
      num: '01',
      zone: 'SERVICE LINE',
      title: 'SERVING',
      primaryLabel: 'Aces / Set',
      primaryVal: fmtNum(servePass?.acesPerSet, 2),
      indexVal: servePass?.servicePressureIndex,
      rows: [
        { k: 'SE / Set', v: fmtNum(servePass?.serviceErrorsPerSet, 2) },
        { k: 'Ace : SE', v: fmtNum(servePass?.aceToErrorRatio, 2) },
        {
          k: 'Serve Score',
          v: isFin(servePass?.servicePressureIndex)
            ? `${servePass.servicePressureIndex.toFixed(1)}/100`
            : '—',
        },
      ],
    },
    {
      idx: 1,
      num: '02',
      zone: 'FIRST CONTACT',
      title: 'PASS & DEFENSE',
      primaryLabel: 'Reception %',
      primaryVal: fmtPct(servePass?.teamReceptionPct, 1),
      indexVal: servePass?.teamReceptionPct,
      rows: [
        { k: 'Digs / Set', v: fmtNum(servePass?.digsPerSet, 2) },
        { k: 'Assists / Set', v: fmtNum(servePass?.assistsPerSet, 2) },
        { k: 'Ast : Kill', v: fmtPct(servePass?.assistToKillRatio, 1) },
      ],
    },
    {
      idx: 2,
      num: '03',
      zone: '3-METER LINE',
      title: 'ATTACKING',
      primaryLabel: 'Hitting %',
      primaryVal: fmtHitPct(attack?.hitPct),
      indexVal: isFin(attack?.hitPct)
        ? Math.min(100, Math.max(0, (attack.hitPct / 0.35) * 100))
        : null,
      rows: [
        { k: 'Kill %', v: fmtPct(attack?.killPct, 1) },
        { k: 'Error %', v: fmtPct(attack?.errorPct, 1) },
        { k: 'Kills / Set', v: fmtNum(attack?.killsPerSet, 2) },
      ],
    },
    {
      idx: 3,
      num: '04',
      zone: '2.24M NET TAPE',
      title: 'NET BLOCKING',
      primaryLabel: 'Blocks / Set',
      primaryVal: fmtNum(netDefense?.blocksPerSet, 2),
      indexVal: netDefense?.wallIndex,
      rows: [
        { k: 'Blk Margin/S', v: fmtSigned(netDefense?.blockMarginPerSet, 2) },
        {
          k: 'Block Score',
          v: isFin(netDefense?.wallIndex) ? `${netDefense.wallIndex.toFixed(1)}/100` : '—',
        },
        {
          k: 'Def. Style',
          v: formatShortDefIdentity(netDefense?.defensiveIdentity),
        },
      ],
    },
  ];

  // Layout geometry across a crisp 1040 x 246 schematic court diagram
  const cardW = 220;
  const cardH = 196;
  const cardY = 26;
  const xCoords = [14, 276, 538, 806];

  return (
    <div className="wvb-rally-svg-wrap">
      <svg
        className="wvb-rally-svg"
        viewBox="0 0 1040 246"
        role="img"
        aria-label="Serve to Pass to Attack to Block four-stage volleyball rally chain"
      >
        {/* Architectural Alabaster Court Schematic Floor */}
        <rect
          x="4"
          y="8"
          width="1032"
          height="230"
          rx="4"
          fill="var(--blueprint-frame)"
          stroke="var(--border-hairline)"
          strokeWidth="1"
        />

        {/* Court 3-Meter Attack Line */}
        <line
          x1="518"
          y1="8"
          x2="518"
          y2="238"
          stroke="rgba(15,17,21,0.22)"
          strokeDasharray="4 4"
          strokeWidth="1"
        />
        <text
          x="512"
          y="21"
          textAnchor="end"
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '8.5px',
            letterSpacing: '0.09em',
            fill: 'var(--ink-muted)',
            fontWeight: 600,
          }}
        >
          3M ATTACK LINE
        </text>

        {/* Connectors between Stages 1->2 and 2->3 */}
        {[0, 1].map((i) => {
          const x1 = xCoords[i] + cardW;
          const x2 = xCoords[i + 1];
          const midY = cardY + cardH / 2;
          const isHot = activeStage === i || activeStage === i + 1;
          const lineStroke = isHot ? 'var(--coyote-red)' : 'var(--chart-axis)';
          return (
            <g key={`conn-${i}`}>
              <line
                x1={x1 + 4}
                y1={midY}
                x2={x2 - 9}
                y2={midY}
                stroke={lineStroke}
                strokeWidth={isHot ? '2' : '1.5'}
              />
              <polygon
                points={`${x2 - 10},${midY - 4.5} ${x2 - 2},${midY} ${x2 - 10},${midY + 4.5}`}
                fill={isHot ? 'var(--coyote-red)' : 'var(--ink-muted)'}
              />
            </g>
          );
        })}

        {/* Vertical Volleyball Net Mesh Divider between Stage 3 (Attack) and Stage 4 (Block) */}
        <g aria-hidden="true">
          <rect x="774" y="14" width="16" height="218" fill="var(--bg-obsidian)" rx="2" />
          {/* White Net Top Tape */}
          <rect x="773" y="14" width="18" height="7" fill="#FFFFFF" stroke="var(--bg-obsidian)" strokeWidth="1" />
          {/* Net Mesh Grid */}
          {Array.from({ length: 13 }, (_, idx) => (
            <line
              key={`nh-${idx}`}
              x1="775"
              x2="789"
              y1={28 + idx * 16}
              y2={28 + idx * 16}
              stroke="rgba(255,255,255,0.26)"
              strokeWidth="1"
            />
          ))}
          <line x1="782" y1="21" x2="782" y2="232" stroke="rgba(255,255,255,0.26)" strokeWidth="1" />
          {/* Coyote Red Net Antenna Tip */}
          <rect x="780" y="6" width="4" height="8" fill="var(--coyote-red)" />
          {/* Attack-to-Block Arrow Crossing Net */}
          <line
            x1="758"
            y1={cardY + cardH / 2}
            x2="797"
            y2={cardY + cardH / 2}
            stroke="var(--coyote-red)"
            strokeWidth="2.2"
          />
          <polygon
            points={`795,${cardY + cardH / 2 - 5} 804,${cardY + cardH / 2} 795,${cardY + cardH / 2 + 5}`}
            fill="var(--coyote-red)"
          />
        </g>

        {/* Four Interactive Rally Stage Nodes */}
        {stages.map((st, idx) => {
          const x = xCoords[idx];
          const isSelected = activeStage === idx;
          const barPct = clampPct(st.indexVal);
          const accentColor = isSelected ? '#AD0000' : '#14161A';
          const barColor = isSelected ? '#AD0000' : '#525866';
          return (
            <g
              key={st.num}
              className="wvb-rally-node"
              onClick={() => onSelectStage(idx)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectStage(idx);
                }
              }}
              aria-pressed={isSelected}
            >
              {/* Card Frame */}
              <rect
                className="wvb-rally-node__box"
                x={x}
                y={cardY}
                width={cardW}
                height={cardH}
                rx="4"
                fill={isSelected ? 'var(--blueprint-card-selected)' : 'var(--blueprint-card-bg)'}
                stroke={isSelected ? 'var(--coyote-red)' : 'var(--border-hairline)'}
                strokeWidth={isSelected ? '1.6' : '1.1'}
              />

              {/* Top Accent Rule (2px Coyote Red when active; subtle Obsidian hairline when inactive) */}
              <rect
                x={x}
                y={cardY}
                width={cardW}
                height={isSelected ? '3' : '2'}
                rx="1"
                fill={isSelected ? 'var(--coyote-red)' : 'var(--bg-obsidian)'}
                opacity={isSelected ? '1' : '0.16'}
              />

              {/* Stage Number Node Badge & Court Zone */}
              <rect
                x={x + 12}
                y={cardY + 14}
                width="24"
                height="16"
                rx="2"
                fill={isSelected ? 'var(--coyote-red)' : 'var(--bg-obsidian)'}
              />
              <text
                x={x + 24}
                y={cardY + 25.5}
                textAnchor="middle"
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '9.5px',
                  fontWeight: 700,
                  fill: '#FFFFFF',
                }}
              >
                {st.num}
              </text>
              <text
                x={x + 42}
                y={cardY + 25.5}
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '8.5px',
                  fontWeight: 600,
                  letterSpacing: '0.08em',
                  fill: isSelected ? 'var(--coyote-red-text)' : 'var(--ink-muted)',
                }}
              >
                {st.zone}
              </text>

              {/* Stage Title */}
              <text
                x={x + 12}
                y={cardY + 47}
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: '15.5px',
                  fontWeight: 800,
                  letterSpacing: '0.03em',
                  fill: 'var(--ink-primary)',
                }}
              >
                {st.title}
              </text>

              {/* Primary Hero Value */}
              <text
                x={x + 12}
                y={cardY + 85}
                style={{
                  fontFamily: 'var(--font-monument)',
                  fontSize: '36px',
                  fontWeight: 400,
                  letterSpacing: '0.02em',
                  fill: accentColor,
                }}
              >
                {st.primaryVal}
              </text>
              <text
                x={x + cardW - 12}
                y={cardY + 80}
                textAnchor="end"
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '8.8px',
                  fontWeight: 700,
                  letterSpacing: '0.06em',
                  fill: 'var(--ink-muted)',
                  textTransform: 'uppercase',
                }}
              >
                {st.primaryLabel}
              </text>

              {/* Index Progress Bar */}
              <rect x={x + 12} y={cardY + 95} width={cardW - 24} height="5" rx="2" fill="var(--bg-recessed)" />
              <rect
                x={x + 12}
                y={cardY + 95}
                width={((cardW - 24) * barPct) / 100}
                height="5"
                rx="2"
                fill={barColor}
              />

              {/* Divider */}
              <line
                x1={x + 12}
                x2={x + cardW - 12}
                y1={cardY + 111}
                y2={cardY + 111}
                stroke={isSelected ? 'var(--coyote-crimson-soft)' : 'var(--border-hairline)'}
                strokeWidth="1"
              />

              {/* 3 Sub-Metrics */}
              {st.rows.map((r, rIdx) => {
                const ry = cardY + 130 + rIdx * 23;
                return (
                  <g key={r.k}>
                    <text
                      x={x + 12}
                      y={ry}
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: '10px',
                        fill: 'var(--ink-muted)',
                      }}
                    >
                      {r.k}
                    </text>
                    <text
                      x={x + cardW - 12}
                      y={ry}
                      textAnchor="end"
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: '10.5px',
                        fontWeight: 700,
                        fill: 'var(--ink-primary)',
                      }}
                    >
                      {r.v}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * Women's Volleyball View — 4-Tab Workspace (Overview, Next Match, Players, Matches & Trends).
 * Prop signature: { data, analytics, season, onSeasonChange, onSyncSport, onSelectGame, matchup, onSelectPlayer, activeSubTab, onSubTabChange, onOpenGlossary }
 */
export default function WomensVolleyballView({
  data,
  analytics,
  season,
  onSeasonChange: _onSeasonChange,
  onSyncSport,
  onSelectGame,
  matchup,
  onSelectPlayer,
  activeSubTab = 'overview',
  onSubTabChange,
  onOpenGlossary,
}) {
  const [localSubTab, setLocalSubTab] = useState('overview');
  const [split, setSplit] = useState('all');
  const [activeRallyStage, setActiveRallyStage] = useState(2);
  const [trendMode, setTrendMode] = useState('hitPct');
  const [scatterMode, setScatterMode] = useState('killError'); // 'killError' | 'volumeHit' | 'defense'
  const [rosterLens, setRosterLens] = useState('allAround'); // 'allAround' | 'attack' | 'servePass' | 'defense' | 'setting'
  const [ledgerFilter, setLedgerFilter] = useState('ALL');

  const rawSubTab = onSubTabChange ? activeSubTab : localSubTab;
  const currentSubTab = VALID_SUBTABS.has(rawSubTab) ? rawSubTab : 'overview';
  const handleSubTabChange = (nextTab) => {
    const safe = VALID_SUBTABS.has(nextTab) ? nextTab : 'overview';
    if (onSubTabChange) {
      onSubTabChange(safe);
    } else {
      setLocalSubTab(safe);
    }
  };

  const availableSeasons = useMemo(() => {
    if (Array.isArray(analytics?.availableSeasons) && analytics.availableSeasons.length > 0) {
      return analytics.availableSeasons;
    }
    return Object.keys(data?.seasons || {}).sort().reverse();
  }, [analytics, data]);

  const activeSeason = season || data?.defaultSeason || availableSeasons[0] || '';

  // Fast raw player lookup (ID primary, normalized name fallback) for headshots & jersey metadata
  const rawPlayerLookup = useMemo(() => {
    const byId = new Map();
    const byName = new Map();
    const rawList = data?.seasons?.[activeSeason]?.players || [];
    rawList.forEach((p) => {
      if (!p) return;
      if (p.id) byId.set(String(p.id), p);
      if (p.playerId) byId.set(String(p.playerId), p);
      const norm = normalizePlayerName(p.name);
      if (norm && !byName.has(norm)) byName.set(norm, p);
    });
    return { byId, byName };
  }, [data, activeSeason]);

  const resolvePlayerMeta = useMemo(() => {
    return (player) => {
      if (!player) return { raw: null, headshot: null, jersey: null };
      const idKey =
        player.id != null
          ? String(player.id)
          : player.playerId != null
            ? String(player.playerId)
            : null;
      const raw =
        (idKey && rawPlayerLookup.byId.get(idKey)) ||
        rawPlayerLookup.byName.get(normalizePlayerName(player.name)) ||
        null;
      return {
        raw,
        headshot: player.headshot || raw?.headshot || null,
        jersey: player.jersey ?? raw?.jersey ?? null,
      };
    };
  }, [rawPlayerLookup]);

  // Compute split-specific report on demand; reuse passed-in analytics when split === 'all'
  const report = useMemo(() => {
    if (!data) return analytics || null;
    if (split === 'all' && analytics && analytics.season === activeSeason && analytics.split === 'all') {
      return analytics;
    }
    try {
      return analyzeWomensVolleyball(data, { season: activeSeason, split });
    } catch (err) {
      console.error('[WVB View] Failed to compute split analytics:', err);
      return analytics || null;
    }
  }, [data, analytics, activeSeason, split]);

  const summary = report?.summary || {};
  const attack = report?.attack || {};
  const rallyModel = report?.rallyModel || {};
  const servePass = report?.servePass || {};
  const netDefense = report?.netDefense || {};
  const setDominance = report?.setDominance || {};
  const offensiveDistribution = report?.offensiveDistribution || {};
  const gameLog = Array.isArray(report?.gameLog) ? report.gameLog : [];
  const upcomingGames = Array.isArray(report?.upcomingGames) ? report.upcomingGames : [];
  const players = Array.isArray(report?.players) ? report.players : [];
  const insights = Array.isArray(report?.insights) ? report.insights : [];

  const rec = summary.record || {};
  const confRec = summary.conferenceRecord || {};
  const pyth = summary.pythagorean || {};
  const standing = report?.meta?.standing || data?.seasons?.[activeSeason]?.record?.standing || null;
  const seasonLabel = formatSeasonLabel(report?.label, activeSeason);

  // Correctly resolve opponent rally points (analytics engine exports totalPointsAgainst)
  const ptsFor = summary.totalPointsFor;
  const ptsAgainst = summary.totalPointsAgainst ?? summary.totalPointsAllowed;
  const hasRallyTotals = isFin(ptsFor) && isFin(ptsAgainst) && (ptsFor > 0 || ptsAgainst > 0);

  // 4-Tab Workspace Navigation config for <SportSubNav />
  const subNavTabs = useMemo(() => {
    let nextMatchBadge;
    if (matchup?.available) {
      const locPrefix = matchup.game?.location === 'away' ? '@' : 'vs';
      const oppTag =
        matchup.opponent?.abbr || matchup.opponent?.shortName || matchup.opponent?.name || '';
      if (oppTag) {
        nextMatchBadge = `${locPrefix} ${oppTag}`;
      }
    }

    return [
      {
        id: 'overview',
        label: 'Overview',
        description:
          'Rally breakdown from serve to block, sideout vs. break-point rates, set results, and season takeaways.',
      },
      {
        id: 'next-game',
        label: 'Next Match',
        badge: nextMatchBadge,
        description:
          'Side-by-side team comparison, win probability, and key matchups for the next match.',
      },
      {
        id: 'players',
        label: 'Players',
        badge: players.length > 0 ? players.length : undefined,
        description:
          'Attack and defense scatter plots, setter target distribution, and role-based roster stats.',
      },
      {
        id: 'games-trends',
        label: 'Matches & Trends',
        badge: gameLog.length > 0 ? gameLog.length : undefined,
        description:
          'Rolling 5-match hitting and sideout trends, match-by-match set scores, and upcoming schedule.',
      },
    ];
  }, [matchup, players.length, gameLog.length]);

  // Stage diagnostic details for the interactive Rally Flow diagram
  const stageDetails = useMemo(
    () => [
      {
        title: 'Stage 01 · Serving',
        desc: 'Measures direct scoring and opponent disruption from the service line, balancing aces against service errors.',
        stats: [
          { k: 'Total Aces', v: fmtInt(servePass.aces), term: 'acesPerSet' },
          { k: 'Service Errors', v: fmtInt(servePass.se), term: 'aceToError' },
          { k: 'Net Serve / Set', v: fmtSigned(servePass.netServeImpactPerSet, 2), term: 'servicePressure' },
          { k: 'Opp Aces / Set', v: fmtNum(servePass.oppAcesPerSet, 2), term: 'acesPerSet' },
          {
            k: 'Serve Pressure',
            v: isFin(servePass.servicePressureIndex)
              ? `${servePass.servicePressureIndex.toFixed(1)} / 100`
              : '—',
            term: 'servicePressure',
          },
        ],
      },
      {
        title: 'Stage 02 · Passing & Floor Defense',
        desc: 'Tracks serve-receive accuracy, back-row digs, and setter assist rate that keep the offense in system.',
        stats: [
          { k: 'Team Reception %', v: fmtPct(servePass.teamReceptionPct, 1), term: 'recPct' },
          { k: 'Rec Errors / Set', v: fmtNum(servePass.receptionErrorsPerSet, 2), term: 'recPct' },
          { k: 'Total Digs', v: fmtInt(servePass.digs), term: 'digsPerSet' },
          { k: 'Total Assists', v: fmtInt(servePass.assists), term: 'assistsPerSet' },
          { k: 'Assist : Kill %', v: fmtPct(servePass.assistToKillRatio, 1), term: 'assistsPerSet' },
        ],
      },
      {
        title: 'Stage 03 · Attacking Efficiency',
        desc: 'Hitting percentage (Kills minus Errors divided by Attempts) alongside kill rate and attack error rate.',
        stats: [
          {
            k: 'Kills / Errors / TA',
            v: `${fmtInt(attack.kills)} / ${fmtInt(attack.errors)} / ${fmtInt(attack.ta)}`,
            term: 'killPct',
          },
          {
            k: 'USD Hit% vs Opp',
            v: `${fmtHitPct(attack.hitPct)} vs ${fmtHitPct(attack.oppHitPct)}`,
            term: 'hitPct',
          },
          { k: 'Hit% Differential', v: fmtHitDiff(attack.hitPctDiff), term: 'hitPct' },
          { k: 'Swings / Set', v: fmtNum(attack.taPerSet, 1), term: 'errorPct' },
          { k: 'Opp Kills / Set', v: fmtNum(attack.oppKillsPerSet, 2), term: 'killPct' },
        ],
      },
      {
        title: `Stage 04 · Blocking & Net Defense (${netDefense.defensiveIdentity || 'Net & Floor Defense'})`,
        desc: 'Front-row blocking production (Solo Blocks + 0.5 × Block Assists), margin over opponents, and block-to-dig balance.',
        stats: [
          { k: 'Total Blocks', v: fmtNum(netDefense.totalBlocks, 1), term: 'totalBlocks' },
          {
            k: 'Solo / Assist / Err',
            v: `${fmtInt(netDefense.soloBlocks)} / ${fmtInt(netDefense.blockAssists)} / ${fmtInt(netDefense.blockErrors)}`,
            term: 'totalBlocks',
          },
          { k: 'Opp Blocks / Set', v: fmtNum(netDefense.oppBlocksPerSet, 2), term: 'blocksPerSet' },
          { k: 'Block : Dig Ratio', v: fmtNum(netDefense.blockToDigRatio, 3), term: 'blockToDig' },
          {
            k: 'Net Block Score',
            v: isFin(netDefense.wallIndex) ? `${netDefense.wallIndex.toFixed(1)} / 100` : '—',
            term: 'blocksPerSet',
          },
        ],
      },
    ],
    [servePass, attack, netDefense]
  );

  // Rolling 5-match trend series rows
  const trendRows = useMemo(
    () =>
      gameLog.map((m, i) => ({
        id: m.id,
        index: i,
        label: m.opponentAbbr || m.opponentShort || `M${i + 1}`,
        opponent: m.opponent,
        dateDisplay: m.dateDisplay,
        result: m.result,
        score: `${m.usdScore ?? '—'}-${m.oppScore ?? '—'}`,
        hitPct: m.metrics?.hitPct,
        hitPct5: m.rolling?.hitPct5,
        oppHitPct: m.metrics?.oppHitPct,
        sideoutPct: m.metrics?.sideoutPct,
        sideout5: m.rolling?.sideout5,
        breakPointPct: m.metrics?.breakPointPct,
        raw: m.raw,
        match: m,
      })),
    [gameLog]
  );

  // Active attackers for Terminal Efficiency ScatterPlot
  const attackerScatterData = useMemo(() => {
    const highVol = players.filter(
      (p) => isFin(p.ta) && p.ta >= 15 && isFin(p.killPct) && isFin(p.errorPct)
    );
    const pool =
      highVol.length >= 3
        ? highVol
        : players.filter((p) => isFin(p.ta) && p.ta > 0 && isFin(p.killPct));
    return pool.map((p) => {
      const meta = resolvePlayerMeta(p);
      return {
        id: p.id || meta.raw?.id,
        playerId: p.id || meta.raw?.id,
        name: p.name,
        shortName: shortLastName(p.name),
        jersey: meta.jersey,
        headshot: meta.headshot,
        position: p.positionalArchetype,
        color: ARCHETYPE_COLORS[p.positionalArchetype] || ARCHETYPE_COLORS.UTIL,
        ta: p.ta,
        kills: p.kills,
        errors: p.errors,
        hitPct: p.hitPct,
        killPct: p.killPct,
        errorPct: p.errorPct,
        pointsPerSet: p.pointsPerSet,
        attackSharePct: p.attackSharePct,
      };
    });
  }, [players, resolvePlayerMeta]);

  // Active rotation players for Floor & Net Defense ScatterPlot (Digs/Set vs Blocks/Set)
  const defenseScatterData = useMemo(() => {
    const qualified = players.filter(
      (p) => isFin(p.sp) && p.sp >= 10 && isFin(p.digsPerSet) && isFin(p.blocksPerSet)
    );
    const pool =
      qualified.length >= 3
        ? qualified
        : players.filter((p) => isFin(p.sp) && p.sp > 0 && isFin(p.digsPerSet) && isFin(p.blocksPerSet));
    return pool.map((p) => {
      const meta = resolvePlayerMeta(p);
      return {
        id: p.id || meta.raw?.id,
        playerId: p.id || meta.raw?.id,
        name: p.name,
        shortName: shortLastName(p.name),
        jersey: meta.jersey,
        headshot: meta.headshot,
        position: p.positionalArchetype,
        color: ARCHETYPE_COLORS[p.positionalArchetype] || ARCHETYPE_COLORS.UTIL,
        sp: p.sp,
        digs: p.digs,
        digsPerSet: p.digsPerSet,
        totalBlocks: p.totalBlocks,
        blocksPerSet: p.blocksPerSet,
        recAtt: p.recAtt,
        recPct: p.recPct,
        overallIndex: p.evaluation?.overallIndex,
        tier: p.evaluation?.tier,
      };
    });
  }, [players, resolvePlayerMeta]);

  const defenseBenchmarks = useMemo(() => {
    if (!defenseScatterData.length) return { digsAvg: undefined, blocksAvg: undefined };
    const digsSum = defenseScatterData.reduce((acc, d) => acc + (d.digsPerSet || 0), 0);
    const blkSum = defenseScatterData.reduce((acc, d) => acc + (d.blocksPerSet || 0), 0);
    return {
      digsAvg: digsSum / defenseScatterData.length,
      blocksAvg: blkSum / defenseScatterData.length,
    };
  }, [defenseScatterData]);

  const taMedianBenchmark = useMemo(() => {
    if (!attackerScatterData.length) return undefined;
    const sorted = attackerScatterData.map((d) => d.ta).sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  }, [attackerScatterData]);

  // 5-Lens Multi-Facet Positional Roster StatTable definitions
  const rosterLensConfig = useMemo(() => {
    const playerCol = {
      key: 'name',
      label: 'Player',
      align: 'left',
      render: (_, row) => {
        const { headshot, jersey } = resolvePlayerMeta(row);
        const metaLine = [jersey ? `#${jersey}` : null, row.year, row.height]
          .filter(Boolean)
          .join(' · ');
        return (
          <div className="wvb-player-cell">
            <PlayerAvatar
              src={headshot}
              name={row.name}
              jersey={jersey}
              size={32}
              team="usd"
            />
            <div className="wvb-player-cell__info">
              <div className="wvb-player-name">
                <span>{row.name}</span>
                {onSelectPlayer && (
                  <ChevronRight size={13} className="wvb-player-cell__chevron" aria-hidden="true" />
                )}
              </div>
              <div className="wvb-player-meta">{metaLine || 'USD Roster'}</div>
            </div>
          </div>
        );
      },
    };

    const roleCol = {
      key: 'positionalArchetype',
      label: 'Role',
      align: 'left',
      tooltip: 'Positional Archetype (OH, MB, OPP, S, L/DS)',
      render: (val) => <span className={`wvb-pos-pill ${archetypeClass(val)}`}>{val || '—'}</span>,
    };

    const renderScoreBar = (score, labelTitle) => {
      if (!isFin(score)) return <span className="text-muted">—</span>;
      const pct = clampPct(score);
      const fillCls =
        score >= 72
          ? 'wvb-impact-bar__fill--elite'
          : score >= 56
            ? 'wvb-impact-bar__fill--solid'
            : 'wvb-impact-bar__fill--muted';
      const scoreCls = score >= 72 ? 'wvb-impact-score--elite' : '';
      return (
        <div className="wvb-impact-cell" title={labelTitle || `${score.toFixed(1)} / 100`}>
          <div className="wvb-impact-bar" aria-hidden="true">
            <div className={`wvb-impact-bar__fill ${fillCls}`} style={{ width: `${pct}%` }} />
          </div>
          <span className={`wvb-impact-score ${scoreCls}`}>{score.toFixed(1)}</span>
        </div>
      );
    };

    const makePillarCol = (pillarKey, label, tooltip) => ({
      key: `pillar_${pillarKey}`,
      label,
      align: 'right',
      tooltip,
      accessor: (r) => {
        const pil = getPillar(r, pillarKey);
        return isFin(pil?.score) ? pil.score : null;
      },
      sortValue: (r) => {
        const pil = getPillar(r, pillarKey);
        return isFin(pil?.score) ? pil.score : -1;
      },
      csvFormat: (v) => (isFin(v) ? v.toFixed(1) : '—'),
      render: (v, row) => {
        const pil = getPillar(row, pillarKey);
        const title = pil
          ? `${pil.label}: ${isFin(pil.score) ? pil.score.toFixed(1) : '—'}/100 · ${pil.detail || pil.rawDisplay || ''}`
          : undefined;
        return renderScoreBar(v, title);
      },
    });

    const impactCol = {
      key: 'overallIndex',
      label: 'Impact Index',
      term: 'impactIndex',
      align: 'right',
      tooltip: 'Role-Weighted Impact Index (0–100)',
      accessor: (r) => r?.evaluation?.overallIndex ?? null,
      sortValue: (r) => (isFin(r?.evaluation?.overallIndex) ? r.evaluation.overallIndex : -1),
      csvFormat: (v) => (isFin(v) ? v.toFixed(1) : '—'),
      render: (v) => renderScoreBar(v, isFin(v) ? `All-Around Role Impact: ${v.toFixed(1)} / 100` : undefined),
    };

    const tierCol = {
      key: 'evalTier',
      label: 'Tier',
      align: 'left',
      tooltip: 'Role-Adjusted Performance Tier',
      accessor: (r) => r?.evaluation?.tier || null,
      sortValue: (r) => TIER_RANK[r?.evaluation?.tier] ?? 0,
      csvFormat: (v) => v || '—',
      render: (v) =>
        v ? <span className={`wvb-tier-badge ${tierBadgeClass(v)}`}>{v}</span> : <span className="text-muted">—</span>,
    };

    const strengthCol = {
      key: 'topStrength',
      label: 'Top Strength',
      align: 'left',
      tooltip: 'Highest-Rated Individual Volleyball Skill',
      accessor: (r) => r?.evaluation?.strengths?.[0]?.label || null,
      sortValue: (r) => r?.evaluation?.strengths?.[0]?.label || '',
      csvFormat: (v) => v || '—',
      render: (_, row) => {
        const top = row?.evaluation?.strengths?.[0];
        if (!top?.label) return <span className="text-muted">—</span>;
        const tip = [top.label, top.value, top.detail].filter(Boolean).join(' · ');
        return (
          <span className="wvb-strength-chip" title={tip}>
            {top.label}
          </span>
        );
      },
    };

    const hitPctCol = {
      key: 'hitPct',
      label: 'Hit%',
      term: 'hitPct',
      align: 'right',
      tooltip: 'Hitting Percentage: (K - E) / TA',
      csvFormat: (v) => fmtHitPct(v),
      render: (v) => {
        if (!isFin(v)) return '—';
        const cls = v >= 0.25 ? 'wvb-val-pos' : v < 0.1 ? 'wvb-val-neg' : 'wvb-val-strong';
        return <span className={cls}>{fmtHitPct(v)}</span>;
      },
    };

    const spCol = { key: 'sp', label: 'SP', term: 'setsPlayed', align: 'right', format: (v) => fmtInt(v), tooltip: 'Sets Played' };
    const kpsCol = { key: 'killsPerSet', label: 'K/S', term: 'killPct', align: 'right', format: (v) => fmtNum(v, 2), tooltip: 'Kills per Set' };
    const apsCol = { key: 'assistsPerSet', label: 'A/S', term: 'assistsPerSet', align: 'right', format: (v) => fmtNum(v, 2), tooltip: 'Assists per Set' };
    const digsPsCol = { key: 'digsPerSet', label: 'Digs/S', term: 'digsPerSet', align: 'right', format: (v) => fmtNum(v, 2), tooltip: 'Digs per Set' };
    const blkPsCol = { key: 'blocksPerSet', label: 'Blk/S', term: 'blocksPerSet', align: 'right', format: (v) => fmtNum(v, 2), tooltip: 'Total Blocks (BS + 0.5 BA) per Set' };
    const acesPsCol = { key: 'acesPerSet', label: 'SA/S', term: 'acesPerSet', align: 'right', format: (v) => fmtNum(v, 2), tooltip: 'Service Aces per Set' };
    const ptsPsCol = {
      key: 'pointsPerSet',
      label: 'Pts/S',
      term: 'pointsPerSet',
      align: 'right',
      tooltip: 'Points per Set: (K + Aces + BS + 0.5 BA) / SP',
      csvFormat: (v) => fmtNum(v, 2),
      render: (v) => <span className="wvb-val-strong">{fmtNum(v, 2)}</span>,
    };

    return {
      allAround: {
        defaultSort: { key: 'overallIndex', dir: 'desc' },
        caption: `${seasonLabel} · All-Around Role Impact (${players.length})`,
        columns: [
          playerCol,
          roleCol,
          impactCol,
          tierCol,
          strengthCol,
          spCol,
          kpsCol,
          hitPctCol,
          apsCol,
          digsPsCol,
          blkPsCol,
          acesPsCol,
          ptsPsCol,
        ],
      },
      attack: {
        defaultSort: { key: 'killsPerSet', dir: 'desc' },
        caption: `${seasonLabel} · Attacking Stats (${players.length})`,
        columns: [
          playerCol,
          roleCol,
          spCol,
          { key: 'kills', label: 'K', term: 'killPct', align: 'right', format: (v) => fmtInt(v), tooltip: 'Total Kills' },
          kpsCol,
          { key: 'errors', label: 'E', term: 'errorPct', align: 'right', format: (v) => fmtInt(v), tooltip: 'Attack Errors' },
          { key: 'ta', label: 'TA', term: 'errorPct', align: 'right', format: (v) => fmtInt(v), tooltip: 'Total Attack Attempts' },
          hitPctCol,
          { key: 'killPct', label: 'Kill%', term: 'killPct', align: 'right', format: (v) => fmtPct(v, 1), tooltip: 'Kills / Total Attempts' },
          { key: 'errorPct', label: 'Err%', term: 'errorPct', align: 'right', format: (v) => fmtPct(v, 1), tooltip: 'Attack Errors / Total Attempts' },
          { key: 'attackSharePct', label: 'Atk Share%', term: 'attackShare', align: 'right', format: (v) => fmtPct(v, 1), tooltip: 'Share of Team Attack Attempts' },
          makePillarCol('attack', 'Attack Rating', 'Attack Rating (0–100)'),
        ],
      },
      servePass: {
        defaultSort: { key: 'pillar_serve', dir: 'desc' },
        caption: `${seasonLabel} · Serve & Receive (${players.length})`,
        columns: [
          playerCol,
          roleCol,
          spCol,
          { key: 'aces', label: 'Aces', term: 'acesPerSet', align: 'right', format: (v) => fmtInt(v), tooltip: 'Service Aces' },
          acesPsCol,
          { key: 'se', label: 'SE', term: 'aceToError', align: 'right', format: (v) => fmtInt(v), tooltip: 'Service Errors' },
          { key: 'aceToError', label: 'Ace:SE', term: 'aceToError', align: 'right', format: (v) => fmtNum(v, 2), tooltip: 'Service Aces to Service Errors Ratio' },
          { key: 'recAtt', label: 'Rec Att', term: 'recPct', align: 'right', format: (v) => fmtInt(v), tooltip: 'Serve Reception Attempts' },
          { key: 're', label: 'RE', term: 'recPct', align: 'right', format: (v) => fmtInt(v), tooltip: 'Reception Errors' },
          {
            key: 'recPct',
            label: 'Rec%',
            term: 'recPct',
            align: 'right',
            tooltip: 'Serve Reception Success Percentage',
            csvFormat: (v) => fmtPct(v, 1),
            render: (v) => {
              if (!isFin(v)) return <span className="text-muted">—</span>;
              const cls = v >= 95 ? 'wvb-val-pos' : v < 90 ? 'wvb-val-neg' : 'wvb-val-strong';
              return <span className={cls}>{fmtPct(v, 1)}</span>;
            },
          },
          digsPsCol,
          makePillarCol('serve', 'Serve Rating', 'Service Pressure Rating (0–100)'),
          makePillarCol('floorDefense', 'Floor Defense', 'Pass & Floor Defense Rating (0–100)'),
        ],
      },
      defense: {
        defaultSort: { key: 'digsPerSet', dir: 'desc' },
        caption: `${seasonLabel} · Blocking & Floor Defense (${players.length})`,
        columns: [
          playerCol,
          roleCol,
          spCol,
          { key: 'digs', label: 'Digs', term: 'digsPerSet', align: 'right', format: (v) => fmtInt(v), tooltip: 'Total Digs' },
          digsPsCol,
          { key: 'bs', label: 'BS', term: 'totalBlocks', align: 'right', format: (v) => fmtInt(v), tooltip: 'Block Solos' },
          { key: 'ba', label: 'BA', term: 'totalBlocks', align: 'right', format: (v) => fmtInt(v), tooltip: 'Block Assists' },
          { key: 'totalBlocks', label: 'Total Blk', term: 'totalBlocks', align: 'right', format: (v) => fmtNum(v, 1), tooltip: 'Total Blocks (BS + 0.5 BA)' },
          blkPsCol,
          { key: 'be', label: 'BE', term: 'totalBlocks', align: 'right', format: (v) => fmtInt(v), tooltip: 'Blocking Errors' },
          makePillarCol('netWall', 'Net Blocking', 'Front-Row Blocking Rating (0–100)'),
          makePillarCol('floorDefense', 'Floor Defense', 'Back-Row Floor Defense Rating (0–100)'),
        ],
      },
      setting: {
        defaultSort: { key: 'assistsPerSet', dir: 'desc' },
        caption: `${seasonLabel} · Setting (${players.length})`,
        columns: [
          playerCol,
          roleCol,
          spCol,
          { key: 'assists', label: 'Assists', term: 'assistsPerSet', align: 'right', format: (v) => fmtInt(v), tooltip: 'Total Assists' },
          apsCol,
          digsPsCol,
          blkPsCol,
          acesPsCol,
          kpsCol,
          ptsPsCol,
          makePillarCol('orchestration', 'All-Around', 'Setting & All-Around Contribution Rating (0–100)'),
        ],
      },
    };
  }, [resolvePlayerMeta, onSelectPlayer, seasonLabel, players.length]);

  const currentRosterLens = rosterLensConfig[rosterLens] || rosterLensConfig.allAround;
  const activeLensMeta = ROSTER_LENSES.find((l) => l.key === rosterLens) || ROSTER_LENSES[0];

  // Match-by-Match Set Ledger filtered list (most recent first)
  const filteredLedger = useMemo(() => {
    const reversed = [...gameLog].reverse();
    if (ledgerFilter === 'W') return reversed.filter((m) => m.result === 'W');
    if (ledgerFilter === 'L') return reversed.filter((m) => m.result === 'L');
    if (ledgerFilter === 'CONF') return reversed.filter((m) => m.conference);
    if (ledgerFilter === 'SWEEP') return reversed.filter((m) => m.usdScore === 3 && m.oppScore === 0);
    if (ledgerFilter === '5SET') return reversed.filter((m) => m.setsPlayed === 5);
    return reversed;
  }, [gameLog, ledgerFilter]);

  if (!report) {
    return (
      <div className="sport-page theme-wvb wvb-deck">
        <div className="panel row-between">
          <span className="text-muted">Women&apos;s Volleyball analytics data is loading or unavailable.</span>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            onClick={() => onSyncSport && onSyncSport('wvb')}
          >
            <RefreshCw size={13} /> Sync WVB Data
          </button>
        </div>
      </div>
    );
  }

  const activeStageInfo = stageDetails[activeRallyStage] || stageDetails[0];
  const scorelines = setDominance.scorelines || {};
  const totalScoredMatches = SCORELINE_META.reduce((acc, s) => acc + (scorelines[s.key] || 0), 0);
  const bySet = Array.isArray(setDominance.bySet) ? setDominance.bySet : [];
  const attackerShares = Array.isArray(offensiveDistribution.attackerShares)
    ? offensiveDistribution.attackerShares
    : [];
  const maxAttackerShare = attackerShares.reduce((m, a) => Math.max(m, a.attackSharePct || 0), 1);

  const sideoutEdge =
    isFin(rallyModel.sideoutPct) && isFin(rallyModel.oppSideoutPct)
      ? rallyModel.sideoutPct - rallyModel.oppSideoutPct
      : null;
  const breakEdge =
    isFin(rallyModel.breakPointPct) && isFin(rallyModel.oppBreakPointPct)
      ? rallyModel.breakPointPct - rallyModel.oppBreakPointPct
      : null;

  const earnedPointsTotal =
    (attack.kills || 0) + (servePass.aces || 0) + Math.round(netDefense.totalBlocks || 0);

  const matchLengths = [
    {
      label: '3-Set Matches',
      wins: scorelines['3-0'] || 0,
      losses: scorelines['0-3'] || 0,
      toneClass: 'wvb-clutch-tile--coyote',
    },
    {
      label: '4-Set Matches',
      wins: scorelines['3-1'] || 0,
      losses: scorelines['1-3'] || 0,
      toneClass: 'wvb-clutch-tile--obsidian',
    },
    {
      label: '5-Set Matches',
      wins: scorelines['3-2'] || 0,
      losses: scorelines['2-3'] || 0,
      toneClass: 'wvb-clutch-tile--pewter',
    },
  ];

  const activeSplitLabel = SPLIT_OPTIONS.find((s) => s.id === split)?.label || 'All Matches';

  return (
    <div className="sport-page theme-wvb wvb-deck">
      {/* ====================================================================
          1. WOMEN'S VOLLEYBALL OBSIDIAN HERO
         ==================================================================== */}
      <section className="wvb-hero" aria-label="USD Women's Volleyball Summary">
        {/* Architectural Volleyball Net-Grid & 3-Meter Attack Line Motif */}
        <svg
          className="wvb-hero__court-bg"
          viewBox="0 0 1200 320"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {/* Baseline & 3-meter attack hairlines */}
          <line x1="0" y1="268" x2="1200" y2="268" stroke="#FFFFFF" strokeWidth="1" strokeOpacity="0.45" />
          <line x1="410" y1="0" x2="410" y2="320" stroke="#FFFFFF" strokeWidth="1" strokeDasharray="4 6" strokeOpacity="0.4" />
          <line x1="790" y1="0" x2="790" y2="320" stroke="#FFFFFF" strokeWidth="1" strokeDasharray="4 6" strokeOpacity="0.4" />
          {/* Center net vertical band with delicate mesh grid */}
          <line x1="600" y1="0" x2="600" y2="320" stroke="#FFFFFF" strokeWidth="1.5" strokeOpacity="0.55" />
          <line x1="600" y1="0" x2="600" y2="32" stroke="#C8102E" strokeWidth="2.5" strokeOpacity="0.85" />
          {Array.from({ length: 10 }, (_, idx) => (
            <line
              key={`hero-mesh-h-${idx}`}
              x1="572"
              x2="628"
              y1={28 + idx * 28}
              y2={28 + idx * 28}
              stroke="#FFFFFF"
              strokeWidth="0.75"
              strokeOpacity="0.32"
            />
          ))}
          <line x1="572" y1="0" x2="572" y2="320" stroke="#FFFFFF" strokeWidth="0.75" strokeOpacity="0.25" />
          <line x1="628" y1="0" x2="628" y2="320" stroke="#FFFFFF" strokeWidth="0.75" strokeOpacity="0.25" />
        </svg>

        {/* Official Coyote Head Masked Right-Edge Watermark */}
        <BrandMark
          variant="coyote-dark"
          height={330}
          decorative
          className="wvb-hero__watermark"
        />

        <div className="wvb-hero__inner">
          <div className="wvb-hero__topbar">
            <div className="wvb-hero__eyebrow">
              <BrandMark variant="summit" height={20} className="wvb-hero__league-mark" />
              <span className="wvb-hero__eyebrow-rule" aria-hidden="true" />
              <span className="wvb-hero__kicker">
                SANFORD COYOTE SPORTS CENTER · VERMILLION, S.D.
              </span>
            </div>

            <div className="wvb-hero__controls">
              <div className="segmented segmented--dark" role="group" aria-label="Filter Match Split">
                {SPLIT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`segmented__btn ${split === opt.id ? 'segmented__btn--active' : ''}`}
                    onClick={() => setSplit(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="wvb-hero__main">
            <div>
              <h1 className="wvb-hero__title font-monument">Women&apos;s Volleyball</h1>
              <div className="wvb-hero__meta-row">
                <span className="wvb-hero__chip wvb-hero__chip--brand">
                  Summit League: {confRec.label || '0-0'}
                  {isFin(confRec.winPct) && confRec.games > 0
                    ? ` (${(confRec.winPct * 100).toFixed(1)}%)`
                    : ''}
                </span>
                {standing && <span className="wvb-hero__chip">Standing: {standing}</span>}
                <span className="wvb-hero__chip">Split: {activeSplitLabel}</span>
                {isFin(pyth.expectedWins) && rec.games > 0 && (
                  <span className="wvb-hero__chip">
                    <StatTerm term="pythagorean" sport="wvb" onOpenGlossary={onOpenGlossary}>
                      Pyth Exp
                    </StatTerm>
                    : {pyth.expectedWins.toFixed(1)}W ({fmtSigned(pyth.luckDelta, 1)}{' '}
                    <StatTerm term="luckDelta" sport="wvb" onOpenGlossary={onOpenGlossary}>
                      vs. Exp
                    </StatTerm>
                    )
                  </span>
                )}
                {rec.streak && rec.streak !== '—' && (
                  <span className="wvb-hero__chip">
                    <StatTerm term="streak" sport="wvb" onOpenGlossary={onOpenGlossary}>
                      Streak
                    </StatTerm>
                    : {rec.streak} · L5: {rec.last5?.label || '—'}
                  </span>
                )}
              </div>
              <p className="wvb-hero__lead">
                {seasonLabel} summary across {fmtInt(summary.setsPlayed)} sets and{' '}
                {fmtInt(rec.games)} completed matches — tracking serving, serve receive, hitting
                percentage, and front-row blocking.
              </p>
            </div>

            {/* Courtside Match & Set Scoreboard */}
            <div className="wvb-scoreboard">
              <div className="wvb-scoreboard__cell">
                <span className="wvb-scoreboard__label">Match Record</span>
                <span className="wvb-scoreboard__val font-monument">{rec.label || '0-0'}</span>
                <span className="wvb-scoreboard__sub">
                  {isFin(rec.winPct) && rec.games > 0
                    ? `${(rec.winPct * 100).toFixed(1)}% Win`
                    : 'No matches'}{' '}
                  · L10 {rec.last10?.label || '—'}
                </span>
              </div>

              <div className="wvb-scoreboard__cell">
                <span className="wvb-scoreboard__label">Set Record</span>
                <span className="wvb-scoreboard__val font-monument">
                  {fmtInt(summary.setsWon)}–{fmtInt(summary.setsLost)}
                </span>
                <span className="wvb-scoreboard__sub">
                  {fmtPct(summary.setWinPct, 1)} Sets · {fmtInt(summary.setsPlayed)}{' '}
                  <StatTerm term="setsPlayed" sport="wvb" onOpenGlossary={onOpenGlossary}>
                    SP
                  </StatTerm>
                </span>
              </div>

              <div className="wvb-scoreboard__cell">
                <span className="wvb-scoreboard__label">Point Differential</span>
                <span
                  className={`wvb-scoreboard__val font-monument ${
                    isFin(summary.pointsDiff) && summary.pointsDiff < 0
                      ? 'wvb-scoreboard__val--negative'
                      : ''
                  }`}
                >
                  {isFin(summary.pointsDiff)
                    ? `${summary.pointsDiff > 0 ? '+' : ''}${summary.pointsDiff}`
                    : '—'}
                </span>
                <span className="wvb-scoreboard__sub">
                  {fmtSigned(summary.avgPointDiffPerSet, 2)}/set
                  {hasRallyTotals ? ` (${fmtInt(ptsFor)} – ${fmtInt(ptsAgainst)})` : ''}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6 Core Volleyball KPIs — Hitting % Featured */}
      <section className="wvb-kpi-strip" aria-label="Core Volleyball Metrics">
        <div className="wvb-kpi-card kpi-tile--featured">
          <div className="wvb-kpi-card__top">
            <span className="wvb-kpi-card__label">
              <StatTerm term="hitPct" sport="wvb" onOpenGlossary={onOpenGlossary}>
                Hitting %
              </StatTerm>
            </span>
            <span
              className={`tag ${
                isFin(attack.hitPctDiff)
                  ? attack.hitPctDiff >= 0
                    ? 'tag--positive'
                    : 'tag--negative'
                  : 'tag--steel'
              }`}
            >
              {fmtHitDiff(attack.hitPctDiff)}
            </span>
          </div>
          <div className="wvb-kpi-card__val font-monument">{fmtHitPct(attack.hitPct)}</div>
          <div className="wvb-kpi-card__sub">
            <StatTerm term="killPct" sport="wvb" onOpenGlossary={onOpenGlossary}>
              Kill
            </StatTerm>{' '}
            {fmtPct(attack.killPct, 1)} ·{' '}
            <StatTerm term="errorPct" sport="wvb" onOpenGlossary={onOpenGlossary}>
              Err
            </StatTerm>{' '}
            {fmtPct(attack.errorPct, 1)}
          </div>
        </div>

        <div className="wvb-kpi-card">
          <div className="wvb-kpi-card__top">
            <span className="wvb-kpi-card__label">
              <StatTerm term="hitPct" sport="wvb" onOpenGlossary={onOpenGlossary}>
                Opp Hitting %
              </StatTerm>
            </span>
            <span className="tag tag--steel">DEF</span>
          </div>
          <div className="wvb-kpi-card__val font-monument">{fmtHitPct(attack.oppHitPct)}</div>
          <div className="wvb-kpi-card__sub">
            Opp Kill {fmtPct(attack.oppKillPct, 1)} · Err {fmtPct(attack.oppErrorPct, 1)}
          </div>
        </div>

        <div className="wvb-kpi-card">
          <div className="wvb-kpi-card__top">
            <span className="wvb-kpi-card__label">
              <StatTerm term="sideoutPct" sport="wvb" onOpenGlossary={onOpenGlossary}>
                Sideout %
              </StatTerm>
            </span>
            <span
              className={`tag ${
                isFin(sideoutEdge)
                  ? sideoutEdge >= 0
                    ? 'tag--positive'
                    : 'tag--negative'
                  : 'tag--steel'
              }`}
            >
              {isFin(sideoutEdge) ? `${fmtSigned(sideoutEdge, 1)} pp` : '—'}
            </span>
          </div>
          <div className="wvb-kpi-card__val font-monument">{fmtPct(rallyModel.sideoutPct, 1)}</div>
          <div className="wvb-kpi-card__sub">Opp Sideout {fmtPct(rallyModel.oppSideoutPct, 1)}</div>
        </div>

        <div className="wvb-kpi-card">
          <div className="wvb-kpi-card__top">
            <span className="wvb-kpi-card__label">
              <StatTerm term="breakPointPct" sport="wvb" onOpenGlossary={onOpenGlossary}>
                Break-Point %
              </StatTerm>
            </span>
            <span
              className={`tag ${
                isFin(breakEdge)
                  ? breakEdge >= 0
                    ? 'tag--positive'
                    : 'tag--negative'
                  : 'tag--steel'
              }`}
            >
              {isFin(breakEdge) ? `${fmtSigned(breakEdge, 1)} pp` : '—'}
            </span>
          </div>
          <div className="wvb-kpi-card__val font-monument">
            {fmtPct(rallyModel.breakPointPct, 1)}
          </div>
          <div className="wvb-kpi-card__sub">
            Opp BP {fmtPct(rallyModel.oppBreakPointPct, 1)} · {fmtPct(rallyModel.earnedPointPct, 1)}{' '}
            Earned
          </div>
        </div>

        <div className="wvb-kpi-card">
          <div className="wvb-kpi-card__top">
            <span className="wvb-kpi-card__label">
              <StatTerm term="blocksPerSet" sport="wvb" onOpenGlossary={onOpenGlossary}>
                Blocks / Set
              </StatTerm>
            </span>
            <span className="tag tag--steel">
              Net {isFin(netDefense.wallIndex) ? netDefense.wallIndex.toFixed(0) : '—'}
            </span>
          </div>
          <div className="wvb-kpi-card__val font-monument">{fmtNum(netDefense.blocksPerSet, 2)}</div>
          <div className="wvb-kpi-card__sub">
            {fmtNum(netDefense.totalBlocks, 1)}{' '}
            <StatTerm term="totalBlocks" sport="wvb" onOpenGlossary={onOpenGlossary}>
              TB
            </StatTerm>{' '}
            · Margin {fmtSigned(netDefense.blockMarginPerSet, 2)}/S
          </div>
        </div>

        <div className="wvb-kpi-card">
          <div className="wvb-kpi-card__top">
            <span className="wvb-kpi-card__label">
              <StatTerm term="acesPerSet" sport="wvb" onOpenGlossary={onOpenGlossary}>
                Aces / Set
              </StatTerm>
            </span>
            <span className="tag tag--steel">
              <StatTerm term="servicePressure" sport="wvb" onOpenGlossary={onOpenGlossary}>
                SPI
              </StatTerm>{' '}
              {isFin(servePass.servicePressureIndex) ? servePass.servicePressureIndex.toFixed(0) : '—'}
            </span>
          </div>
          <div className="wvb-kpi-card__val font-monument">{fmtNum(servePass.acesPerSet, 2)}</div>
          <div className="wvb-kpi-card__sub">
            {fmtInt(servePass.aces)} SA ·{' '}
            <StatTerm term="aceToError" sport="wvb" onOpenGlossary={onOpenGlossary}>
              Ace:SE
            </StatTerm>{' '}
            {fmtNum(servePass.aceToErrorRatio, 2)}
          </div>
        </div>
      </section>

      {/* ====================================================================
          STICKY 4-TAB WORKSPACE SUB-NAVIGATION
         ==================================================================== */}
      <SportSubNav
        tabs={subNavTabs}
        activeTab={currentSubTab}
        onChange={handleSubTabChange}
        sportLabel="Women's Volleyball"
      />

      {/* ====================================================================
          TAB 1: OVERVIEW (Rally Flow, Set-by-Set Results & Season Takeaways)
         ==================================================================== */}
      {currentSubTab === 'overview' && (
        <div
          className="wvb-tab-panel"
          role="tabpanel"
          aria-labelledby="sport-subtab-overview"
        >

          {/* ----------------------------------------------------------------
              1A. RALLY BREAKDOWN: SERVE -> PASS -> ATTACK -> BLOCK
             ---------------------------------------------------------------- */}
          <section className="wvb-rally-deck" aria-label="Rally Breakdown: Serve, Pass, Attack, and Block">
            <div className="wvb-rally-deck__head">
              <div>
                <div className="kicker">Four Stages of a Rally · Click any stage to inspect</div>
                <h2 className="panel__title" style={{ marginTop: '3px' }}>
                  Rally Breakdown: Serve, Pass, Attack &amp; Block
                </h2>
                <p className="panel__subtitle">
                  Follow how USD scores and defends across each phase of a point, from the service line to the front-row block.
                </p>
              </div>
              <div className="row-wrap">
                <span className="tag tag--steel">
                  Defense Style: {netDefense.defensiveIdentity || '—'}
                </span>
                <span className="tag tag--brand">Kills/Set: {fmtNum(attack.killsPerSet, 2)}</span>
              </div>
            </div>

            <RallyChainDiagram
              servePass={servePass}
              attack={attack}
              netDefense={netDefense}
              activeStage={activeRallyStage}
              onSelectStage={setActiveRallyStage}
            />

            {/* Interactive Stage Diagnostic Strip */}
            <div className="wvb-stage-detail">
              <div>
                <div className="wvb-stage-detail__title">{activeStageInfo.title}</div>
                <p className="wvb-stage-detail__desc">{activeStageInfo.desc}</p>
              </div>
              <div className="wvb-stage-detail__metrics">
                {activeStageInfo.stats.map((st) => (
                  <div key={st.k} className="wvb-mini-stat">
                    <span className="wvb-mini-stat__k">
                      {st.term ? (
                        <StatTerm term={st.term} sport="wvb" onOpenGlossary={onOpenGlossary}>
                          {st.k}
                        </StatTerm>
                      ) : (
                        st.k
                      )}
                    </span>
                    <span className="wvb-mini-stat__v">{st.v}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Dual Sideout % vs. Break-Point % Comparison */}
            <div className="wvb-conversion-strip">
              {/* Sideout Conversion Gauge */}
              <div className="wvb-gauge-box">
                <div className="wvb-gauge-box__head">
                  <div>
                    <div className="kicker">When Receiving Serve</div>
                    <div className="wvb-gauge-box__title">
                      <StatTerm term="sideoutPct" sport="wvb" onOpenGlossary={onOpenGlossary}>
                        Sideout %
                      </StatTerm>{' '}
                      (USD vs. Opponents)
                    </div>
                  </div>
                  <span
                    className={`tag ${
                      isFin(sideoutEdge)
                        ? sideoutEdge >= 0
                          ? 'tag--positive'
                          : 'tag--negative'
                        : 'tag--steel'
                    }`}
                  >
                    {isFin(sideoutEdge) ? `${fmtSigned(sideoutEdge, 1)} pp` : '—'}
                  </span>
                </div>

                <p className="wvb-gauge-note">
                  How often USD wins the point when receiving the opponent&apos;s serve.
                </p>

                <div className="wvb-gauge-bars">
                  <div className="wvb-gauge-row">
                    <span className="wvb-gauge-row__lbl">USD Yotes</span>
                    <div className="wvb-gauge-track" title="60% D1 Benchmark marked">
                      <div
                        className="wvb-gauge-fill wvb-gauge-fill--coyote"
                        style={{ width: `${clampPct(rallyModel.sideoutPct)}%` }}
                      />
                      <div className="wvb-gauge-bench" style={{ left: '60%' }} />
                    </div>
                    <span className="wvb-gauge-row__val">{fmtPct(rallyModel.sideoutPct, 1)}</span>
                  </div>

                  <div className="wvb-gauge-row">
                    <span className="wvb-gauge-row__lbl">Opponents</span>
                    <div className="wvb-gauge-track">
                      <div
                        className="wvb-gauge-fill wvb-gauge-fill--pewter"
                        style={{ width: `${clampPct(rallyModel.oppSideoutPct)}%` }}
                      />
                      <div className="wvb-gauge-bench" style={{ left: '60%' }} />
                    </div>
                    <span className="wvb-gauge-row__val">{fmtPct(rallyModel.oppSideoutPct, 1)}</span>
                  </div>
                </div>

                <div className="wvb-gauge-foot">
                  <span>Est. Sideouts Won: {fmtInt(rallyModel.estSideouts)}</span>
                  <span>Vertical Rule = 60% D1 Benchmark</span>
                </div>
              </div>

              {/* Break-Point Conversion Gauge */}
              <div className="wvb-gauge-box">
                <div className="wvb-gauge-box__head">
                  <div>
                    <div className="kicker">When Serving</div>
                    <div className="wvb-gauge-box__title">
                      <StatTerm term="breakPointPct" sport="wvb" onOpenGlossary={onOpenGlossary}>
                        Break-Point %
                      </StatTerm>{' '}
                      (USD vs. Opponents)
                    </div>
                  </div>
                  <span
                    className={`tag ${
                      isFin(breakEdge)
                        ? breakEdge >= 0
                          ? 'tag--positive'
                          : 'tag--negative'
                        : 'tag--steel'
                    }`}
                  >
                    {isFin(breakEdge) ? `${fmtSigned(breakEdge, 1)} pp` : '—'}
                  </span>
                </div>

                <p className="wvb-gauge-note">
                  How often USD scores a point while serving to build multi-point runs.
                </p>

                <div className="wvb-gauge-bars">
                  <div className="wvb-gauge-row">
                    <span className="wvb-gauge-row__lbl">USD Yotes</span>
                    <div className="wvb-gauge-track" title="38% Strong Break-Point Benchmark marked">
                      <div
                        className="wvb-gauge-fill wvb-gauge-fill--coyote"
                        style={{ width: `${clampPct(rallyModel.breakPointPct)}%` }}
                      />
                      <div className="wvb-gauge-bench" style={{ left: '38%' }} />
                    </div>
                    <span className="wvb-gauge-row__val">{fmtPct(rallyModel.breakPointPct, 1)}</span>
                  </div>

                  <div className="wvb-gauge-row">
                    <span className="wvb-gauge-row__lbl">Opponents</span>
                    <div className="wvb-gauge-track">
                      <div
                        className="wvb-gauge-fill wvb-gauge-fill--pewter"
                        style={{ width: `${clampPct(rallyModel.oppBreakPointPct)}%` }}
                      />
                      <div className="wvb-gauge-bench" style={{ left: '38%' }} />
                    </div>
                    <span className="wvb-gauge-row__val">{fmtPct(rallyModel.oppBreakPointPct, 1)}</span>
                  </div>
                </div>

                <div className="wvb-gauge-foot">
                  <span>Est. Break Points: {fmtInt(rallyModel.estBreakPoints)}</span>
                  <span>Vertical Rule = 38% Strong Target</span>
                </div>
              </div>

              {/* Earned Point Share Callout */}
              <div className="wvb-earned-box">
                <div>
                  <div className="kicker kicker--accent">Earned Points Share</div>
                  <div className="wvb-earned-box__big font-monument" style={{ marginTop: '6px' }}>
                    {fmtPct(rallyModel.earnedPointPct, 1)}
                  </div>
                  <p className="wvb-gauge-note" style={{ marginTop: '6px' }}>
                    Share of USD points won directly via kills, aces, and blocks rather than opponent errors.
                  </p>
                </div>
                <div className="wvb-mini-stat">
                  <span className="wvb-mini-stat__k">Kills + Aces + Blocks / Pts</span>
                  <span className="wvb-mini-stat__v">
                    {fmtInt(earnedPointsTotal)} / {fmtInt(ptsFor)} pts
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* ----------------------------------------------------------------
              1B. SET-BY-SET RESULTS & MATCH LENGTHS (2-COLUMN LAYOUT)
             ---------------------------------------------------------------- */}
          <section aria-label="Set-by-Set Results and Match Lengths">
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker">Set Performance &amp; Match Length</span>
                <h2>Set-by-Set Results &amp; Match Lengths</h2>
              </div>
              <span className="section-header__desc">
                Win rates across Sets 1–5, how often winning Set 1 decides the match, extended deuce-set record, and 3-, 4-, and 5-set outcomes.
              </span>
            </div>

            <div className="grid-2">
              {/* Left Column: Set 1-5 Matrix + Set 1 Impact & Deuce/5-Set */}
              <div className="panel">
                <div className="panel__header">
                  <div>
                    <h3 className="panel__title">Set-by-Set Results (Sets 1–5)</h3>
                    <p className="panel__subtitle">
                      Win rate, record, average score, and point margin from opening sets through fifth-set deciders.
                    </p>
                  </div>
                  <span className="tag tag--steel">{fmtInt(summary.setsPlayed)} Total Sets</span>
                </div>

                <div className="wvb-set-grid">
                  {bySet.map((st) => {
                    const fillClass =
                      !isFin(st.winPct)
                        ? 'wvb-set-bar__fill--low'
                        : st.winPct >= 65
                          ? 'wvb-set-bar__fill--strong'
                          : st.winPct >= 50
                            ? 'wvb-set-bar__fill--mid'
                            : 'wvb-set-bar__fill--low';
                    return (
                      <div key={st.setNumber} className="wvb-set-card">
                        <div className="wvb-set-card__head">
                          <span className="wvb-set-card__name">{st.label}</span>
                          <span className="wvb-set-card__rec">
                            {st.played > 0 ? `${st.wins}-${st.losses}` : '0-0'}
                          </span>
                        </div>

                        <div className="wvb-set-card__pct font-monument">
                          {st.played > 0 ? fmtPct(st.winPct, 0) : '—'}
                        </div>

                        <div className="wvb-set-bar">
                          <div
                            className={`wvb-set-bar__fill ${fillClass}`}
                            style={{ width: `${st.played > 0 ? clampPct(st.winPct) : 0}%` }}
                          />
                        </div>

                        <div className="wvb-set-card__avg">
                          <span>
                            {st.played > 0 && isFin(st.avgUsd) && isFin(st.avgOpp)
                              ? `${st.avgUsd.toFixed(1)}–${st.avgOpp.toFixed(1)}`
                              : 'No sets'}
                          </span>
                          <span
                            className={
                              isFin(st.avgDiff)
                                ? st.avgDiff >= 0
                                  ? 'wvb-val-pos'
                                  : 'wvb-val-neg'
                                : ''
                            }
                          >
                            {st.played > 0 ? fmtSigned(st.avgDiff, 1) : '—'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Set 1 Impact + Deuce & 5-Set Record */}
                <div className="wvb-clutch-strip">
                  <div className="wvb-clutch-tile wvb-clutch-tile--coyote">
                    <span className="wvb-clutch-tile__k">After Winning Set 1</span>
                    <span className="wvb-clutch-tile__v font-monument">
                      {setDominance.set1Impact?.whenWinningSet1?.label || '0-0'}
                    </span>
                    <span className="wvb-clutch-tile__sub">
                      {fmtPct(setDominance.set1Impact?.whenWinningSet1?.winPct, 1)} match win rate
                    </span>
                  </div>

                  <div className="wvb-clutch-tile wvb-clutch-tile--obsidian">
                    <span className="wvb-clutch-tile__k">After Losing Set 1</span>
                    <span className="wvb-clutch-tile__v font-monument">
                      {setDominance.set1Impact?.whenLosingSet1?.label || '0-0'}
                    </span>
                    <span className="wvb-clutch-tile__sub">
                      {fmtPct(setDominance.set1Impact?.whenLosingSet1?.winPct, 1)} comeback rate
                    </span>
                  </div>

                  <div className="wvb-clutch-tile wvb-clutch-tile--pewter">
                    <span className="wvb-clutch-tile__k">
                      <StatTerm term="deuceSets" sport="wvb" onOpenGlossary={onOpenGlossary}>
                        Deuce
                      </StatTerm>{' '}
                      &amp; 5-Set Record
                    </span>
                    <span className="wvb-clutch-tile__v font-monument">
                      {setDominance.deuceSets?.label || '0-0'} · {setDominance.fiveSet?.label || '0-0'}
                    </span>
                    <span className="wvb-clutch-tile__sub">
                      Deuce {fmtPct(setDominance.deuceSets?.winPct, 0)} · 5th-Set {fmtPct(setDominance.fiveSet?.winPct, 0)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Right Column: Match Scoreline Distribution + Match Length Breakdown */}
              <div className="panel">
                <div className="panel__header">
                  <div>
                    <h3 className="panel__title">Match Scoreline Distribution</h3>
                    <p className="panel__subtitle">
                      How often matches end in 3, 4, or 5 sets.{' '}
                      <StatTerm term="sweepRate" sport="wvb" onOpenGlossary={onOpenGlossary}>
                        Sweep Rate
                      </StatTerm>
                      : <strong>{fmtPct(setDominance.sweepRateOfMatches, 1)}</strong> of matches (
                      <strong>{fmtPct(setDominance.sweepRateOfWins, 1)}</strong> of wins)
                    </p>
                  </div>
                  <span className="tag tag--brand">
                    {fmtInt(setDominance.sweepsWon)} Sweeps (3–0)
                  </span>
                </div>

                {totalScoredMatches > 0 ? (
                  <>
                    <div className="wvb-scoreline-bar" role="img" aria-label="Match scoreline distribution bar">
                      {SCORELINE_META.map((s) => {
                        const count = scorelines[s.key] || 0;
                        if (count <= 0) return null;
                        const pct = (count / totalScoredMatches) * 100;
                        const onLight =
                          s.key === '3-2' || s.key === '2-3' || s.key === '3-1';
                        return (
                          <div
                            key={s.key}
                            className={`wvb-scoreline-seg ${s.segClass}`}
                            style={{
                              width: `${pct}%`,
                              background: s.color,
                              color: onLight ? '#0F1115' : '#FFFFFF',
                            }}
                            title={`${s.label} (${s.tag}): ${count} matches (${pct.toFixed(1)}%)`}
                          >
                            {pct >= 12 ? `${s.label} (${count})` : count}
                          </div>
                        );
                      })}
                    </div>

                    <div className="wvb-scoreline-legend">
                      {SCORELINE_META.map((s) => (
                        <div key={s.key} className="wvb-scoreline-chip">
                          <span className="wvb-scoreline-chip__head">
                            <span className="wvb-scoreline-dot" style={{ background: s.color }} />
                            {s.label}
                          </span>
                          <span className="wvb-scoreline-chip__n font-monument">{scorelines[s.key] || 0}</span>
                        </div>
                      ))}
                    </div>

                    <div className="wvb-clutch-strip">
                      {matchLengths.map((ml) => {
                        const played = ml.wins + ml.losses;
                        const share = totalScoredMatches > 0 ? (played / totalScoredMatches) * 100 : 0;
                        return (
                          <div key={ml.label} className={`wvb-clutch-tile ${ml.toneClass}`}>
                            <span className="wvb-clutch-tile__k">{ml.label}</span>
                            <span className="wvb-clutch-tile__v font-monument">
                              {ml.wins}–{ml.losses}
                            </span>
                            <span className="wvb-clutch-tile__sub">
                              {played} {played === 1 ? 'match' : 'matches'} ({share.toFixed(0)}%)
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className="wvb-empty">No completed match scorelines for this split.</div>
                )}
              </div>
            </div>
          </section>

          {/* ----------------------------------------------------------------
              1C. SEASON TAKEAWAYS
             ---------------------------------------------------------------- */}
          <section aria-label="Season Takeaways">
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker">Key Numbers &amp; Trends</span>
                <h2>Season Takeaways</h2>
              </div>
              <span className="section-header__desc">
                Plain-English highlights from {seasonLabel} ({activeSplitLabel}) match and player stats.
              </span>
            </div>

            {insights.length > 0 ? (
              <div className="wvb-insights-grid">
                {insights.map((ins, idx) => (
                  <InsightCard key={ins.id || idx} insight={ins} sport="wvb" />
                ))}
              </div>
            ) : (
              <div className="wvb-empty">No season takeaways available for the selected split.</div>
            )}
          </section>
        </div>
      )}

      {/* ====================================================================
          TAB 2: NEXT MATCH (Dedicated Matchup Preview Room)
         ==================================================================== */}
      {currentSubTab === 'next-game' && (
        <div
          className="wvb-tab-panel"
          role="tabpanel"
          aria-labelledby="sport-subtab-next-game"
        >
          {matchup?.available ? (
            <NextGameScout
              matchup={matchup}
              sport="wvb"
              onSelectPlayer={onSelectPlayer}
              onOpenGame={onSelectGame}
            />
          ) : (
            <section className="panel wvb-empty-room" aria-label="Next Match Unavailable">
              <div className="kicker">Next Match Preview</div>
              <h2 className="panel__title" style={{ marginTop: '4px' }}>
                No Upcoming Match Preview Available
              </h2>
              <p className="panel__subtitle" style={{ marginTop: '6px', maxWidth: '54ch' }}>
                No scheduled opponent or rivalry benchmark is available for {seasonLabel} right now. Review completed matches and rolling trends or refresh live data.
              </p>
              <div className="row-wrap" style={{ marginTop: 'var(--space-4)', gap: 'var(--space-2)' }}>
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  onClick={() => handleSubTabChange('games-trends')}
                >
                  View Matches &amp; Trends
                </button>
                {onSyncSport && (
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => onSyncSport('wvb')}
                  >
                    <RefreshCw size={13} /> Sync WVB Data
                  </button>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ====================================================================
          TAB 3: PLAYERS (Scatter Plots, Attack Distribution & 5-Lens Roster)
         ==================================================================== */}
      {currentSubTab === 'players' && (
        <div
          className="wvb-tab-panel"
          role="tabpanel"
          aria-labelledby="sport-subtab-players"
        >

          {/* ----------------------------------------------------------------
              3A. ATTACK & DEFENSE SCATTER + ATTACK DISTRIBUTION
             ---------------------------------------------------------------- */}
          <section aria-label="Attack and Defense Scatter and Attack Distribution">
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker">Attacking, Defense &amp; Setter Balance</span>
                <h2>Attack &amp; Defense Scatter · Attack Distribution</h2>
              </div>
              <span className="section-header__desc">
                Compare player hitting accuracy, error rate, and defense, and see how evenly setters spread swings across hitters.
              </span>
            </div>

            <div className="grid-asymmetric-main">
              {/* Left: Attack & Defense ScatterPlot */}
              <div className="panel">
                <div className="panel__header">
                  <div>
                    <h3 className="panel__title">
                      {scatterMode === 'defense'
                        ? 'Blocking & Floor Defense Scatter'
                        : 'Attack & Defense Scatter'}
                    </h3>
                    <p className="panel__subtitle">
                      {scatterMode === 'killError'
                        ? `Compares Kill % (higher is better) against Attack Error % (lower is cleaner) for ${attackerScatterData.length} attackers. Click any player for full profile.`
                        : scatterMode === 'volumeHit'
                          ? `Compares total swings (TA) against Hitting % for ${attackerScatterData.length} attackers — top-right players carry heavy volume cleanly. Click any player for full profile.`
                          : `Compares back-row Digs/Set against front-row Blocks/Set for ${defenseScatterData.length} players, sized by sets played. Click any player for full profile.`}
                    </p>
                  </div>
                  <div className="segmented wvb-scatter-segmented" role="group" aria-label="Scatter Plot Axes">
                    <button
                      type="button"
                      className={`segmented__btn ${scatterMode === 'killError' ? 'segmented__btn--active' : ''}`}
                      onClick={() => setScatterMode('killError')}
                    >
                      Error% vs. Kill%
                    </button>
                    <button
                      type="button"
                      className={`segmented__btn ${scatterMode === 'volumeHit' ? 'segmented__btn--active' : ''}`}
                      onClick={() => setScatterMode('volumeHit')}
                    >
                      Volume vs. Hit%
                    </button>
                    <button
                      type="button"
                      className={`segmented__btn ${scatterMode === 'defense' ? 'segmented__btn--active' : ''}`}
                      onClick={() => setScatterMode('defense')}
                    >
                      Digs/S vs. Blocks/S
                    </button>
                  </div>
                </div>

                <div className="wvb-pos-legend">
                  {['OH', 'MB', 'OPP', 'S', 'L/DS'].map((pos) => (
                    <span key={pos} className="wvb-pos-legend__item">
                      <span className="wvb-pos-swatch" style={{ background: ARCHETYPE_COLORS[pos] }} />
                      {ARCHETYPE_LABELS[pos]}
                    </span>
                  ))}
                </div>

                {scatterMode === 'killError' ? (
                  <ScatterPlot
                    data={attackerScatterData}
                    xKey="errorPct"
                    yKey="killPct"
                    labelKey="shortName"
                    sizeKey="ta"
                    colorKey="color"
                    xLabel="Attack Error % (Lower is Cleaner ←)"
                    yLabel="Kill % (Higher is Better →)"
                    xFormat={(v) => `${v.toFixed(0)}%`}
                    yFormat={(v) => `${v.toFixed(0)}%`}
                    xBenchmark={attack.errorPct}
                    yBenchmark={attack.killPct}
                    showLabels={true}
                    height={350}
                    onPointClick={onSelectPlayer ? (pt) => onSelectPlayer(pt) : undefined}
                    quadrants={{
                      topLeft: 'High Efficiency / Low Error',
                      topRight: 'High-Volume Scorer',
                      bottomLeft: 'Low-Error / Steady',
                      bottomRight: 'High-Error Risk',
                    }}
                    renderTooltip={(d) => (
                      <>
                        <div className="chart-tooltip__title">
                          {d.name} ({d.position})
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Hitting %</span>
                          <span className="chart-tooltip__val">{fmtHitPct(d.hitPct)}</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Kill% / Error%</span>
                          <span className="chart-tooltip__val">
                            {fmtPct(d.killPct, 1)} / {fmtPct(d.errorPct, 1)}
                          </span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Kills / TA</span>
                          <span className="chart-tooltip__val">
                            {fmtInt(d.kills)} / {fmtInt(d.ta)} ({fmtPct(d.attackSharePct, 1)})
                          </span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Points / Set</span>
                          <span className="chart-tooltip__val">{fmtNum(d.pointsPerSet, 2)}</span>
                        </div>
                        {onSelectPlayer && (
                          <div className="wvb-tooltip-cue">Click player for full profile →</div>
                        )}
                      </>
                    )}
                  />
                ) : scatterMode === 'volumeHit' ? (
                  <ScatterPlot
                    data={attackerScatterData}
                    xKey="ta"
                    yKey="hitPct"
                    labelKey="shortName"
                    sizeKey="ta"
                    colorKey="color"
                    xLabel="Attack Volume (Total Attempts)"
                    yLabel="Hitting % (Hit%)"
                    xFormat={(v) => Math.round(v).toLocaleString('en-US')}
                    yFormat={(v) => fmtHitPct(v)}
                    xBenchmark={taMedianBenchmark}
                    yBenchmark={attack.hitPct}
                    showLabels={true}
                    height={350}
                    onPointClick={onSelectPlayer ? (pt) => onSelectPlayer(pt) : undefined}
                    quadrants={{
                      topRight: 'High Efficiency / Low Error',
                      topLeft: 'Efficient Secondary Option',
                      bottomRight: 'High-Volume / Lower Hit%',
                      bottomLeft: 'Low-Volume / Lower Hit%',
                    }}
                    renderTooltip={(d) => (
                      <>
                        <div className="chart-tooltip__title">
                          {d.name} ({d.position})
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Hitting %</span>
                          <span className="chart-tooltip__val">{fmtHitPct(d.hitPct)}</span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Total Attempts</span>
                          <span className="chart-tooltip__val">
                            {fmtInt(d.ta)} ({fmtPct(d.attackSharePct, 1)} share)
                          </span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Kills / Errors</span>
                          <span className="chart-tooltip__val">
                            {fmtInt(d.kills)} K / {fmtInt(d.errors)} E
                          </span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Points / Set</span>
                          <span className="chart-tooltip__val">{fmtNum(d.pointsPerSet, 2)}</span>
                        </div>
                        {onSelectPlayer && (
                          <div className="wvb-tooltip-cue">Click player for full profile →</div>
                        )}
                      </>
                    )}
                  />
                ) : (
                  <ScatterPlot
                    data={defenseScatterData}
                    xKey="digsPerSet"
                    yKey="blocksPerSet"
                    labelKey="shortName"
                    sizeKey="sp"
                    colorKey="color"
                    xLabel="Floor Defense (Digs / Set)"
                    yLabel="Net Blocking (Blocks / Set)"
                    xFormat={(v) => v.toFixed(1)}
                    yFormat={(v) => v.toFixed(2)}
                    xBenchmark={defenseBenchmarks.digsAvg}
                    yBenchmark={defenseBenchmarks.blocksAvg}
                    showLabels={true}
                    height={350}
                    onPointClick={onSelectPlayer ? (pt) => onSelectPlayer(pt) : undefined}
                    quadrants={{
                      topRight: 'Strong Net & Floor Defense',
                      topLeft: 'Front-Row Blocker',
                      bottomRight: 'Back-Row Floor Defender',
                      bottomLeft: 'Rotational Support',
                    }}
                    renderTooltip={(d) => (
                      <>
                        <div className="chart-tooltip__title">
                          {d.name} ({d.position})
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Digs / Set</span>
                          <span className="chart-tooltip__val">
                            {fmtNum(d.digsPerSet, 2)} ({fmtInt(d.digs)} total)
                          </span>
                        </div>
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Blocks / Set</span>
                          <span className="chart-tooltip__val">
                            {fmtNum(d.blocksPerSet, 2)} ({fmtNum(d.totalBlocks, 1)} TB)
                          </span>
                        </div>
                        {isFin(d.recPct) && (
                          <div className="chart-tooltip__row">
                            <span className="chart-tooltip__key">Serve Receive</span>
                            <span className="chart-tooltip__val">
                              {fmtPct(d.recPct, 1)} ({fmtInt(d.recAtt)} att)
                            </span>
                          </div>
                        )}
                        <div className="chart-tooltip__row">
                          <span className="chart-tooltip__key">Impact Index</span>
                          <span className="chart-tooltip__val">
                            {isFin(d.overallIndex) ? `${d.overallIndex.toFixed(1)} / 100` : '—'}
                            {d.tier ? ` · ${d.tier}` : ''}
                          </span>
                        </div>
                        {onSelectPlayer && (
                          <div className="wvb-tooltip-cue">Click player for full profile →</div>
                        )}
                      </>
                    )}
                  />
                )}
              </div>

              {/* Right: Attack Distribution / Setter Balance */}
              <div className="panel">
                <div className="panel__header">
                  <div>
                    <h3 className="panel__title">Attack Distribution</h3>
                    <p className="panel__subtitle">
                      Shows how evenly setters spread swings across hitters — higher balance keeps opposing blockers guessing.
                    </p>
                  </div>
                  <span
                    className={`tag ${
                      (offensiveDistribution.normalizedEntropy ?? 0) >= 0.78
                        ? 'tag--brand'
                        : 'tag--steel'
                    }`}
                  >
                    {offensiveDistribution.distributionProfile || 'Balanced'}
                  </span>
                </div>

                <div className="wvb-entropy-kpis">
                  <div className="wvb-entropy-kpi">
                    <div className="wvb-entropy-kpi__k">
                      <StatTerm term="shannonEntropy" sport="wvb" onOpenGlossary={onOpenGlossary}>
                        Balance Score
                      </StatTerm>
                    </div>
                    <div className="wvb-entropy-kpi__v font-monument">
                      {fmtNum(offensiveDistribution.normalizedEntropy, 2)}
                    </div>
                    <div className="wvb-entropy-kpi__sub">
                      {fmtNum(offensiveDistribution.entropy, 2)} / {fmtNum(offensiveDistribution.maxEntropy, 2)} bits
                    </div>
                  </div>

                  <div className="wvb-entropy-kpi">
                    <div className="wvb-entropy-kpi__k">
                      <StatTerm term="attackBalance" sport="wvb" onOpenGlossary={onOpenGlossary}>
                        Eff. Attackers
                      </StatTerm>
                    </div>
                    <div className="wvb-entropy-kpi__v font-monument">
                      {fmtNum(offensiveDistribution.effectiveAttackers, 2)}
                    </div>
                    <div className="wvb-entropy-kpi__sub">
                      {fmtInt(offensiveDistribution.activeAttackersCount)} active hitters
                    </div>
                  </div>

                  <div className="wvb-entropy-kpi">
                    <div className="wvb-entropy-kpi__k">
                      <StatTerm term="attackShare" sport="wvb" onOpenGlossary={onOpenGlossary}>
                        Top-3 Share
                      </StatTerm>
                    </div>
                    <div className="wvb-entropy-kpi__v font-monument">
                      {fmtPct(offensiveDistribution.top3AttackerShare, 1)}
                    </div>
                    <div className="wvb-entropy-kpi__sub">
                      Top 1: {fmtPct(offensiveDistribution.topAttackerShare, 1)}
                    </div>
                  </div>
                </div>

                {/* Normalized Balance Continuum Scale */}
                <div className="wvb-entropy-meter">
                  <div className="row-between">
                    <span className="kicker">
                      <StatTerm term="attackBalance" sport="wvb" onOpenGlossary={onOpenGlossary}>
                        Setter Distribution Balance
                      </StatTerm>
                    </span>
                    <span className="font-mono" style={{ fontSize: '0.72rem', fontWeight: 700 }}>
                      <StatTerm term="hhi" sport="wvb" onOpenGlossary={onOpenGlossary}>
                        HHI
                      </StatTerm>
                      : {fmtNum(offensiveDistribution.hhi, 3)}
                    </span>
                  </div>
                  <div className="wvb-entropy-meter__track">
                    <div
                      className="wvb-entropy-meter__marker"
                      style={{
                        left: `${clampPct((offensiveDistribution.normalizedEntropy ?? 0) * 100)}%`,
                      }}
                      title={`Balance Score: ${fmtNum(offensiveDistribution.normalizedEntropy, 3)}`}
                    />
                  </div>
                  <div className="wvb-entropy-meter__scale">
                    <span>0.0 One Primary Hitter</span>
                    <span>0.5 Two Primary</span>
                    <span>1.0 Balanced Offense</span>
                  </div>
                </div>

                {/* Stacked Attack Share Ribbon */}
                {attackerShares.length > 0 && (
                  <div className="wvb-share-ribbon" aria-label="Attack share distribution stacked bar">
                    {attackerShares.map((a) => (
                      <div
                        key={a.id || a.name}
                        style={{
                          width: `${clampPct(a.attackSharePct)}%`,
                          background: ARCHETYPE_COLORS[a.position] || ARCHETYPE_COLORS.UTIL,
                        }}
                        title={`${a.name} (${a.position}): ${fmtPct(a.attackSharePct, 1)} (${fmtInt(a.ta)} TA)`}
                      />
                    ))}
                  </div>
                )}

                {/* Ranked Attacker Share Horizontal Bars */}
                {attackerShares.length > 0 ? (
                  <div className="wvb-share-list">
                    {attackerShares.map((a) => {
                      const barColor = ARCHETYPE_COLORS[a.position] || ARCHETYPE_COLORS.UTIL;
                      const relWidth =
                        maxAttackerShare > 0 ? ((a.attackSharePct || 0) / maxAttackerShare) * 100 : 0;
                      const { raw, headshot, jersey } = resolvePlayerMeta(a);
                      const clickable = Boolean(onSelectPlayer);
                      const handleSelect = clickable
                        ? () =>
                            onSelectPlayer({
                              ...a,
                              id: a.id || raw?.id,
                              playerId: a.id || raw?.id,
                              headshot,
                              jersey,
                            })
                        : undefined;
                      return (
                        <button
                          key={a.id || a.name}
                          type="button"
                          className={`wvb-share-row ${clickable ? 'wvb-share-row--clickable' : ''}`}
                          onClick={handleSelect}
                          disabled={!clickable}
                          aria-label={clickable ? `Open player profile for ${a.name}` : undefined}
                        >
                          <div className="wvb-share-row__top">
                            <span className="wvb-share-row__name">
                              <PlayerAvatar
                                src={headshot}
                                name={a.name}
                                jersey={jersey}
                                size={24}
                                team="usd"
                              />
                              <span className={`wvb-pos-pill ${archetypeClass(a.position)}`}>{a.position}</span>
                              <span className="wvb-share-row__label">{a.name}</span>
                              {clickable && (
                                <ChevronRight size={13} className="wvb-share-row__chevron" aria-hidden="true" />
                              )}
                            </span>
                            <span className="wvb-share-row__stats">
                              <strong>{fmtPct(a.attackSharePct, 1)}</strong> · {fmtInt(a.ta)} TA ·{' '}
                              {fmtHitPct(a.hitPct)} · {fmtNum(a.pointsPerSet, 2)} P/S
                            </span>
                          </div>
                          <div className="wvb-share-row__bar-bg">
                            <div
                              className="wvb-share-row__bar-fill"
                              style={{
                                width: `${clampPct(relWidth)}%`,
                                background: barColor,
                              }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="wvb-empty">No attacker volume records available for this season.</div>
                )}
              </div>
            </div>
          </section>

          {/* ----------------------------------------------------------------
              3B. 5-LENS ROLE-AWARE ROSTER TABLE
             ---------------------------------------------------------------- */}
          <section aria-label="Roster Statistics by Role">
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker">Role-Based Player Stats · Click any player for full profile</span>
                <h2>Roster Statistics by Role</h2>
              </div>
              <span className="section-header__desc">
                Switch views across All-Around Impact, Attack, Serve &amp; Receive, Blocking &amp; Floor Defense, or Setting — filterable by position (OH, MB, OPP, S, L/DS).
              </span>
            </div>

            <div className="wvb-lens-bar">
              <div className="wvb-lens-tabs" role="tablist" aria-label="Volleyball Player Stat Views">
                {ROSTER_LENSES.map((lens) => {
                  const isActive = rosterLens === lens.key;
                  return (
                    <button
                      key={lens.key}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`wvb-lens-tab ${isActive ? 'wvb-lens-tab--active' : ''}`}
                      onClick={() => setRosterLens(lens.key)}
                    >
                      <span className="wvb-lens-tab__dot" aria-hidden="true" />
                      <span>{lens.label}</span>
                    </button>
                  );
                })}
              </div>
              <span className="wvb-lens-desc">{activeLensMeta.desc}</span>
            </div>

            <StatTable
              key={`${activeSeason}-${rosterLens}`}
              sport="wvb"
              columns={currentRosterLens.columns}
              rows={players}
              defaultSort={currentRosterLens.defaultSort}
              searchKeys={['name', 'position', 'positionalArchetype', 'year', 'jersey', 'evaluation.tier']}
              searchPlaceholder="Search player, #, class, or tier…"
              filterKey="positionalArchetype"
              filterLabel="All"
              filterOptions={['OH', 'MB', 'OPP', 'S', 'L/DS']}
              highlightTopN={3}
              onRowClick={onSelectPlayer ? (row) => onSelectPlayer(row) : undefined}
              caption={currentRosterLens.caption}
              exportFileName={`usd-wvb-${activeSeason}-${rosterLens}.csv`}
              emptyMessage="No players match this position filter."
            />
          </section>
        </div>
      )}

      {/* ====================================================================
          TAB 4: MATCHES & TRENDS (Rolling Trend, Match Ledger & Schedule)
         ==================================================================== */}
      {currentSubTab === 'games-trends' && (
        <div
          className="wvb-tab-panel"
          role="tabpanel"
          aria-labelledby="sport-subtab-games-trends"
        >
          {/* ----------------------------------------------------------------
              4A. ROLLING 5-MATCH HITTING % & SIDEOUT TREND
             ---------------------------------------------------------------- */}
          <section className="panel" aria-label="Rolling 5-Match Hitting and Sideout Trend">
            <div className="panel__header" style={{ marginBottom: 'var(--space-4)' }}>
              <div>
                <span className="kicker">Season Progression · Click any match point to open box score</span>
                <h2 className="panel__title" style={{ marginTop: '3px' }}>
                  <StatTerm term="rollingForm" sport="wvb" onOpenGlossary={onOpenGlossary}>
                    Rolling 5-Match
                  </StatTerm>{' '}
                  Hitting &amp; Sideout Trend
                </h2>
                <p className="panel__subtitle">
                  Compares USD&apos;s 5-match moving average against single-match results to show whether form is rising or cooling.
                </p>
              </div>

              <div className="segmented" role="group" aria-label="Rolling Trend Metric">
                <button
                  type="button"
                  className={`segmented__btn ${trendMode === 'hitPct' ? 'segmented__btn--active' : ''}`}
                  onClick={() => setTrendMode('hitPct')}
                >
                  Hitting %
                </button>
                <button
                  type="button"
                  className={`segmented__btn ${trendMode === 'sideout' ? 'segmented__btn--active' : ''}`}
                  onClick={() => setTrendMode('sideout')}
                >
                  Sideout &amp; Break-Point %
                </button>
              </div>
            </div>

            {trendRows.length === 0 ? (
              <div className="wvb-empty">No completed match trend data available for this split.</div>
            ) : trendMode === 'hitPct' ? (
              <TrendLineChart
                data={trendRows}
                xKey="label"
                height={280}
                yLabel="Hit%"
                yFormat={(v) => fmtHitPct(v)}
                referenceLine={{ value: 0.22, label: '.220 Benchmark', color: 'var(--chart-series-3, #6E737B)' }}
                series={[
                  { key: 'hitPct5', label: '5-Match Rolling Hit%', color: 'var(--chart-series-1, #AD0000)', area: true },
                  { key: 'hitPct', label: 'Match Hit%', color: 'var(--chart-series-2, #14161A)', dashed: true },
                  { key: 'oppHitPct', label: 'Opp Hit%', color: 'var(--chart-series-3, #6E737B)' },
                ]}
                onPointClick={(row) => row && onSelectGame?.(row.raw || row.match || row)}
                renderTooltip={(row) => (
                  <>
                    <div className="chart-tooltip__title">
                      {row.result} {row.score} vs {row.opponent}
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">Date</span>
                      <span className="chart-tooltip__val">{fmtDateShort(row.dateDisplay)}</span>
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">5-Match Roll Hit%</span>
                      <span className="chart-tooltip__val">{fmtHitPct(row.hitPct5)}</span>
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">Match Hit% / Opp</span>
                      <span className="chart-tooltip__val">
                        {fmtHitPct(row.hitPct)} / {fmtHitPct(row.oppHitPct)}
                      </span>
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">Sideout%</span>
                      <span className="chart-tooltip__val">{fmtPct(row.sideoutPct, 1)}</span>
                    </div>
                    {onSelectGame && (
                      <div className="wvb-tooltip-cue">Click point for set scores &amp; box score →</div>
                    )}
                  </>
                )}
              />
            ) : (
              <TrendLineChart
                data={trendRows}
                xKey="label"
                height={280}
                yLabel="Rally %"
                yFormat={(v) => `${Math.round(v)}%`}
                referenceLine={{ value: 60, label: '60% Sideout Benchmark', color: 'var(--chart-series-3, #6E737B)' }}
                series={[
                  { key: 'sideout5', label: '5-Match Roll Sideout%', color: 'var(--chart-series-1, #AD0000)', area: true },
                  { key: 'sideoutPct', label: 'Match Sideout%', color: 'var(--chart-series-2, #14161A)', dashed: true },
                  { key: 'breakPointPct', label: 'Break-Point %', color: 'var(--chart-series-3, #6E737B)' },
                ]}
                onPointClick={(row) => row && onSelectGame?.(row.raw || row.match || row)}
                renderTooltip={(row) => (
                  <>
                    <div className="chart-tooltip__title">
                      {row.result} {row.score} vs {row.opponent}
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">5-Match Roll SO%</span>
                      <span className="chart-tooltip__val">{fmtPct(row.sideout5, 1)}</span>
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">Match Sideout%</span>
                      <span className="chart-tooltip__val">{fmtPct(row.sideoutPct, 1)}</span>
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">Break-Point%</span>
                      <span className="chart-tooltip__val">{fmtPct(row.breakPointPct, 1)}</span>
                    </div>
                    <div className="chart-tooltip__row">
                      <span className="chart-tooltip__key">Match Hit%</span>
                      <span className="chart-tooltip__val">{fmtHitPct(row.hitPct)}</span>
                    </div>
                    {onSelectGame && (
                      <div className="wvb-tooltip-cue">Click point for set scores &amp; box score →</div>
                    )}
                  </>
                )}
              />
            )}
          </section>

          {/* ----------------------------------------------------------------
              4B. MATCH-BY-MATCH SET RESULTS
             ---------------------------------------------------------------- */}
          <section aria-label="Match-by-Match Results">
            <div className="section-header">
              <div className="section-header__left">
                <span className="kicker">
                  Complete Match Log · Click any row for set scores and player box score
                </span>
                <h2>Match-by-Match Results</h2>
              </div>
              <span className="section-header__desc">
                Green pills mark sets won, red pills mark sets dropped, and underlined pills mark extended deuce sets.
              </span>
            </div>

            <div className="wvb-ledger-wrap">
              <div className="wvb-ledger-toolbar">
                <div className="segmented" role="group" aria-label="Filter Match Results">
                  {[
                    { id: 'ALL', label: `All (${gameLog.length})` },
                    { id: 'W', label: 'Wins' },
                    { id: 'L', label: 'Losses' },
                    { id: 'CONF', label: 'Summit League' },
                    { id: 'SWEEP', label: '3–0 Sweeps' },
                    { id: '5SET', label: '5-Setters' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`segmented__btn ${ledgerFilter === opt.id ? 'segmented__btn--active' : ''}`}
                      onClick={() => setLedgerFilter(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <span className="kicker">{filteredLedger.length} matches shown</span>
              </div>

              <div className="wvb-ledger-scroll">
                <table className="wvb-ledger-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Opponent</th>
                      <th>Score</th>
                      <th>Set-by-Set Scores</th>
                      <th className="is-num">
                        <StatTerm term="hitPct" sport="wvb" onOpenGlossary={onOpenGlossary}>
                          USD Hit%
                        </StatTerm>
                      </th>
                      <th className="is-num">
                        <StatTerm term="hitPct" sport="wvb" onOpenGlossary={onOpenGlossary}>
                          Opp Hit%
                        </StatTerm>
                      </th>
                      <th className="is-num">
                        <StatTerm term="sideoutPct" sport="wvb" onOpenGlossary={onOpenGlossary}>
                          SO%
                        </StatTerm>
                      </th>
                      <th className="is-num">
                        <StatTerm term="acesPerSet" sport="wvb" onOpenGlossary={onOpenGlossary}>
                          SA
                        </StatTerm>
                      </th>
                      <th className="is-num">
                        <StatTerm term="totalBlocks" sport="wvb" onOpenGlossary={onOpenGlossary}>
                          TB
                        </StatTerm>
                      </th>
                      <th className="is-num">
                        <StatTerm term="digsPerSet" sport="wvb" onOpenGlossary={onOpenGlossary}>
                          Digs
                        </StatTerm>
                      </th>
                      <th style={{ width: '58px' }} aria-label="Inspect match" />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLedger.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="stat-table__empty">
                          No matches match the selected split &amp; filter.
                        </td>
                      </tr>
                    ) : (
                      filteredLedger.map((m) => {
                        const locPrefix = m.location === 'home' ? 'vs' : m.location === 'away' ? '@' : 'N';
                        const usdHit = m.metrics?.hitPct;
                        const oppHit = m.metrics?.oppHitPct;
                        const hitEdge = isFin(usdHit) && isFin(oppHit) ? usdHit - oppHit : null;
                        return (
                          <tr
                            key={m.id}
                            onClick={() => onSelectGame?.(m.raw || m)}
                            tabIndex={0}
                            aria-label={`Inspect ${m.opponent} match box score`}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onSelectGame?.(m.raw || m);
                              }
                            }}
                          >
                            <td className="font-mono" style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                              {fmtDateShort(m.dateDisplay)}
                            </td>
                            <td>
                              <div className="wvb-match-opp">
                                <span
                                  className="font-mono"
                                  style={{ fontSize: '0.7rem', color: 'var(--ink-faint)', minWidth: '18px' }}
                                >
                                  {locPrefix}
                                </span>
                                <span className="wvb-match-opp__logo" aria-hidden="true">
                                  {(m.opponentAbbr || m.opponent || 'OPP').slice(0, 4).toUpperCase()}
                                </span>
                                <span className="wvb-match-opp__name">
                                  {m.opponentRank ? `#${m.opponentRank} ` : ''}
                                  {m.opponent}
                                </span>
                                {m.conference && <span className="tag tag--steel">SL</span>}
                                {m.isPostseason && <span className="tag tag--brand">POST</span>}
                              </div>
                            </td>
                            <td>
                              <div className="wvb-match-score">
                                <span className={`result-badge result-badge--${m.result || 'U'}`}>
                                  {m.result || '—'}
                                </span>
                                <span className="wvb-match-score__num">
                                  {m.usdScore ?? '—'}–{m.oppScore ?? '—'}
                                </span>
                              </div>
                            </td>
                            <td>
                              <div className="wvb-set-pills">
                                {Array.isArray(m.sets) && m.sets.length > 0 ? (
                                  m.sets.map((st) => (
                                    <span
                                      key={st.setNumber}
                                      className={`wvb-set-pill ${
                                        st.won ? 'wvb-set-pill--win' : 'wvb-set-pill--loss'
                                      } ${st.isDeuce ? 'wvb-set-pill--deuce' : ''}`}
                                      title={`${st.label}: USD ${st.usd} – Opp ${st.opp}${st.isDeuce ? ' (Deuce Set)' : ''}`}
                                    >
                                      {st.usd}–{st.opp}
                                    </span>
                                  ))
                                ) : (
                                  <span className="text-muted font-mono" style={{ fontSize: '0.74rem' }}>
                                    —
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="is-num">
                              <span
                                className={
                                  isFin(hitEdge)
                                    ? hitEdge >= 0.04
                                      ? 'wvb-val-pos'
                                      : hitEdge <= -0.04
                                        ? 'wvb-val-neg'
                                        : 'wvb-val-strong'
                                    : ''
                                }
                              >
                                {fmtHitPct(usdHit)}
                              </span>
                            </td>
                            <td className="is-num" style={{ color: 'var(--ink-secondary)' }}>
                              {fmtHitPct(oppHit)}
                            </td>
                            <td className="is-num">{fmtPct(m.metrics?.sideoutPct, 1)}</td>
                            <td className="is-num">{fmtInt(m.usd?.aces)}</td>
                            <td className="is-num">{fmtNum(m.usd?.totalBlocks, 1)}</td>
                            <td className="is-num">{fmtInt(m.usd?.digs)}</td>
                            <td className="wvb-ledger-drill">
                              <span className="wvb-ledger-drill__label">Box</span>
                              <ChevronRight size={14} className="wvb-ledger-drill__icon" aria-hidden="true" />
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Upcoming Matches strip if any remain on the schedule */}
            {upcomingGames.length > 0 && (
              <div className="panel" style={{ marginTop: 'var(--space-4)' }}>
                <div className="panel__header" style={{ marginBottom: 'var(--space-3)' }}>
                  <h3 className="panel__title" style={{ fontSize: '1rem' }}>
                    Upcoming Schedule ({upcomingGames.length})
                  </h3>
                </div>
                <div className="row-wrap" style={{ gap: 'var(--space-3)' }}>
                  {upcomingGames.slice(0, 6).map((ug, idx) => (
                    <button
                      key={ug.id || idx}
                      type="button"
                      className="btn btn--sm"
                      onClick={() => onSelectGame?.(ug.raw || ug)}
                    >
                      <span className="font-mono">{fmtDateShort(ug.dateDisplay || ug.date)}</span>
                      <span>{ug.opponent?.shortName || ug.opponent?.name || 'TBD'}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
