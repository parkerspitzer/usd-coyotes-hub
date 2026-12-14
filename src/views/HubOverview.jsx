import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  Database,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { formatCentralDate, formatCentralStamp, formatCentralTime } from '../analytics/centralTime.js';
import { conferenceStandingText, contestTag, leagueOpenerText } from '../analytics/contestLabel.js';
import BrandMark from '../components/BrandMark.jsx';
import { useCharlieData } from '../hooks/useCharlieData.js';
import StatTerm from '../components/StatTerm.jsx';
import { DivergingBarChart, Sparkline } from '../components/charts/index.js';
import './HubOverview.css';

const PROGRAM_META = {
  football: {
    key: 'football',
    name: 'Football',
    short: 'FB',
    venue: 'DakotaDome · MVFC',
    themeClass: 'theme-football',
    accent: '#AD0000',
  },
  mbb: {
    key: 'mbb',
    name: "Men's Basketball",
    short: 'MBB',
    venue: 'Sanford Coyote Sports Center · Summit League',
    themeClass: 'theme-mbb',
    accent: '#AD0000',
  },
  wbb: {
    key: 'wbb',
    name: "Women's Basketball",
    short: 'WBB',
    venue: 'Sanford Coyote Sports Center · Summit League',
    themeClass: 'theme-wbb',
    accent: '#AD0000',
  },
  wvb: {
    key: 'wvb',
    name: "Women's Volleyball",
    short: 'WVB',
    venue: 'Sanford Coyote Sports Center · Summit League',
    themeClass: 'theme-wvb',
    accent: '#AD0000',
  },
  wsoc: {
    key: 'wsoc',
    name: "Women's Soccer",
    short: 'WSOC',
    venue: 'First Bank & Trust Soccer Complex · Summit League',
    themeClass: 'theme-wsoc',
    accent: '#AD0000',
  },
};

function safeDiv(num, den) {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
  return num / den;
}

function fmtSigned(v, decimals = 1, suffix = '') {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  return `${n > 0 ? '+' : ''}${n.toFixed(decimals)}${suffix}`;
}

function fmtPct(v, decimals = 1) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  const scaled = Math.abs(n) <= 1.001 ? n * 100 : n;
  return `${scaled.toFixed(decimals)}%`;
}

function formatRecord(rec) {
  if (!rec) return '0-0';
  const base = `${rec.wins ?? 0}-${rec.losses ?? 0}`;
  return rec.ties ? `${base}-${rec.ties}` : base;
}

function formatConfRecord(rec) {
  if (!rec) return '0-0';
  const base = `${rec.conferenceWins ?? 0}-${rec.conferenceLosses ?? 0}`;
  return rec.conferenceTies ? `${base}-${rec.conferenceTies}` : base;
}

function computeStreak(games) {
  const completed = (games || []).filter((g) => g?.completed && g?.result);
  if (!completed.length) return '—';
  const last = completed[completed.length - 1].result;
  let count = 0;
  for (let i = completed.length - 1; i >= 0; i -= 1) {
    if (completed[i].result === last) count += 1;
    else break;
  }
  return `${last}${count}`;
}

function deriveSignatureMetric(sportKey, seasonObj, analyticsObj) {
  const games = (seasonObj?.games || []).filter((g) => g?.completed);
  const u = seasonObj?.teamStats?.usd || {};
  const o = seasonObj?.teamStats?.opp || {};

  if (sportKey === 'football') {
    const eff = analyticsObj?.summary?.efficiency;
    const havoc = analyticsObj?.summary?.havoc;
    if (eff && (Number.isFinite(eff.netEpaPerPlay) || Number.isFinite(eff.netYpp))) {
      const useEpa = Number.isFinite(eff.netEpaPerPlay);
      return {
        label: useEpa ? 'Net EPA / Play' : 'Net Yards / Play',
        termId: useEpa ? 'netEpa' : 'ypp',
        value: useEpa ? fmtSigned(eff.netEpaPerPlay, 3) : fmtSigned(eff.netYpp, 2),
        note:
          Number.isFinite(eff.offYpp) && Number.isFinite(eff.defYpp)
            ? `Off ${eff.offYpp.toFixed(2)} YPP vs Def ${eff.defYpp.toFixed(2)} YPP allowed`
            : 'Field-position and down-weighted efficiency margin',
        minis: [
          {
            label: 'Net YPP',
            termId: 'ypp',
            val: Number.isFinite(eff.netYpp) ? fmtSigned(eff.netYpp, 2) : '—',
          },
          {
            label: 'Havoc',
            termId: 'havocRate',
            val: Number.isFinite(havoc?.defHavocRate) ? `${havoc.defHavocRate.toFixed(1)}%` : '—',
          },
          {
            label: 'Streak',
            val: computeStreak(games),
          },
        ],
      };
    }

    const offYpp = safeDiv(u.totalYards, u.plays);
    const defYpp = safeDiv(o.totalYards, o.plays);
    const netYpp = offYpp != null && defYpp != null ? offYpp - defYpp : null;
    const ptsDiff = games.length
      ? games.reduce((acc, g) => acc + ((g.usdScore ?? 0) - (g.oppScore ?? 0)), 0) / games.length
      : null;

    return {
      label: netYpp != null ? 'Net Yards / Play' : 'Scoring Margin',
      termId: netYpp != null ? 'ypp' : undefined,
      value: netYpp != null ? fmtSigned(netYpp, 2) : fmtSigned(ptsDiff, 1, ' ppg'),
      note:
        offYpp != null && defYpp != null
          ? `Off ${offYpp.toFixed(2)} YPP vs Def ${defYpp.toFixed(2)} YPP allowed`
          : `${games.length} completed games analyzed`,
      minis: [
        { label: 'PPG Diff', val: fmtSigned(ptsDiff, 1) },
        {
          label: 'TO Margin',
          termId: 'turnoverMargin',
          val:
            u.turnovers != null && o.turnovers != null
              ? fmtSigned(o.turnovers - u.turnovers, 0)
              : '—',
        },
        { label: 'Streak', val: computeStreak(games) },
      ],
    };
  }

  if (sportKey === 'mbb') {
    const eff = analyticsObj?.summary?.efficiency;
    const netRtg = eff?.netRtg ?? analyticsObj?.summary?.netRating;
    const offRtg = eff?.ortg ?? analyticsObj?.summary?.offRating;
    const defRtg = eff?.drtg ?? analyticsObj?.summary?.defRating;
    if (Number.isFinite(netRtg)) {
      return {
        label: 'Net Efficiency (per 100)',
        termId: 'netRtg',
        value: fmtSigned(netRtg, 1),
        note:
          Number.isFinite(offRtg) && Number.isFinite(defRtg)
            ? `ORtg ${offRtg.toFixed(1)} · DRtg ${defRtg.toFixed(1)}`
            : 'Possession-adjusted rating margin',
        minis: [
          {
            label: 'eFG%',
            termId: 'efgPct',
            val: fmtPct(
              analyticsObj?.fourFactors?.offense?.efgPct ??
                analyticsObj?.fourFactors?.offense?.eFgPct ??
                safeDiv((u.fgm ?? 0) + 0.5 * (u.fg3m ?? 0), u.fga)
            ),
          },
          {
            label: 'Pace',
            termId: 'pace',
            val: Number.isFinite(eff?.pace) ? eff.pace.toFixed(1) : '—',
          },
          { label: 'Streak', val: computeStreak(games) },
        ],
      };
    }

    const efg = safeDiv((u.fgm ?? 0) + 0.5 * (u.fg3m ?? 0), u.fga);
    const ptsDiff = games.length
      ? games.reduce((acc, g) => acc + ((g.usdScore ?? 0) - (g.oppScore ?? 0)), 0) / games.length
      : null;

    return {
      label: 'Point Differential',
      value: fmtSigned(ptsDiff, 1, ' ppg'),
      note:
        efg != null
          ? `Team eFG% ${fmtPct(efg)} across ${games.length} games`
          : `${games.length} completed games`,
      minis: [
        { label: 'eFG%', termId: 'efgPct', val: fmtPct(efg) },
        { label: 'AST/TO', termId: 'astToTov', val: safeDiv(u.ast, u.tov)?.toFixed(2) ?? '—' },
        { label: 'Streak', val: computeStreak(games) },
      ],
    };
  }

  if (sportKey === 'wbb') {
    const disrupt = analyticsObj?.defensiveDisruption?.disruptionIndex;
    const netRtg = analyticsObj?.summary?.efficiency?.netRtg;
    const q3Surge = analyticsObj?.quarterMatrix?.thirdQuarterSurgeIndex;
    const ptsDiff = games.length
      ? games.reduce((acc, g) => acc + ((g.usdScore ?? 0) - (g.oppScore ?? 0)), 0) / games.length
      : null;
    const stocksPg = games.length ? safeDiv((u.stl ?? 0) + (u.blk ?? 0), games.length) : null;
    const astRate = safeDiv(u.ast, u.fgm);

    if (Number.isFinite(disrupt) || Number.isFinite(netRtg)) {
      return {
        label: Number.isFinite(netRtg) ? 'Net Rating (per 100)' : 'Defensive Disruption',
        termId: Number.isFinite(netRtg) ? 'netRtg' : 'disruptionIndex',
        value: Number.isFinite(netRtg) ? fmtSigned(netRtg, 1) : `${disrupt}`,
        note: Number.isFinite(disrupt)
          ? `Disruption ${disrupt} · 3Q Margin ${
              Number.isFinite(q3Surge) ? fmtSigned(q3Surge, 1) : '—'
            }`
          : `${stocksPg != null ? stocksPg.toFixed(1) : '—'} steals + blocks per game`,
        minis: [
          { label: 'Stocks/G', termId: 'stocks', val: stocksPg != null ? stocksPg.toFixed(1) : '—' },
          { label: 'AST/FGM', termId: 'assistToFgm', val: fmtPct(astRate) },
          { label: 'Streak', val: computeStreak(games) },
        ],
      };
    }

    return {
      label: 'Scoring Margin',
      value: fmtSigned(ptsDiff, 1, ' ppg'),
      note:
        stocksPg != null
          ? `${stocksPg.toFixed(1)} steals + blocks per game`
          : `${games.length} completed games`,
      minis: [
        { label: 'Stocks/G', termId: 'stocks', val: stocksPg != null ? stocksPg.toFixed(1) : '—' },
        { label: 'AST/FGM', termId: 'assistToFgm', val: fmtPct(astRate) },
        { label: 'Streak', val: computeStreak(games) },
      ],
    };
  }

  if (sportKey === 'wsoc') {
    const sum = analyticsObj?.summary || {};
    const netXg = sum.netXg;
    const goalsFor =
      sum.goalsFor ?? u.goals ?? games.reduce((acc, g) => acc + (Number(g.usdScore) || 0), 0);
    const goalsAgainst =
      sum.goalsAgainst ?? o.goals ?? games.reduce((acc, g) => acc + (Number(g.oppScore) || 0), 0);
    const goalDiff = sum.goalDiff ?? goalsFor - goalsAgainst;
    const shutouts =
      sum.cleanSheets ??
      analyticsObj?.goalkeeping?.cleanSheets ??
      u.shutouts ??
      games.filter((g) => g.oppScore === 0).length;
    const savePct =
      sum.savePct ??
      analyticsObj?.goalkeeping?.savePct ??
      u.savePct ??
      safeDiv(u.saves ?? 0, (u.saves ?? 0) + goalsAgainst);
    const shotsPg =
      analyticsObj?.attackAndControl?.shotsPerMatch ??
      (games.length && u.shots != null ? safeDiv(u.shots, games.length) : null);
    const gpg = sum.goalsPerMatch ?? (games.length ? goalsFor / games.length : null);
    const gapg = sum.gaa ?? (games.length ? goalsAgainst / games.length : null);

    return {
      label: Number.isFinite(netXg) ? 'Net xG Differential' : 'Goal Differential',
      termId: Number.isFinite(netXg) ? 'netXg' : undefined,
      value: Number.isFinite(netXg)
        ? fmtSigned(netXg, 2)
        : fmtSigned(goalDiff, 0),
      note:
        gpg != null && gapg != null
          ? `${Number(gpg).toFixed(2)} GF/M vs ${Number(gapg).toFixed(2)} GAA · ${shutouts} clean sheets`
          : `${games.length} completed matches analyzed`,
      minis: [
        { label: 'Clean Sheets', termId: 'cleanSheet', val: `${shutouts}` },
        {
          label: savePct != null ? 'Save %' : 'Shots / M',
          termId: savePct != null ? 'savePct' : 'sogPct',
          val:
            savePct != null
              ? fmtPct(savePct)
              : shotsPg != null
              ? Number(shotsPg).toFixed(1)
              : '—',
        },
        { label: 'Streak', val: computeStreak(games) },
      ],
    };
  }

  // wvb
  const hitPct =
    analyticsObj?.attack?.hitPct ?? u.hitPct ?? safeDiv((u.kills ?? 0) - (u.errors ?? 0), u.ta);
  const oppHitPct =
    analyticsObj?.attack?.oppHitPct ??
    o.hitPct ??
    safeDiv((o.kills ?? 0) - (o.errors ?? 0), o.ta);
  const sideout = analyticsObj?.rallyModel?.sideoutPct;
  const sweeps = games.filter((g) => g.result === 'W' && g.usdScore === 3 && g.oppScore === 0).length;
  const setsPlayed =
    u.setsPlayed || games.reduce((a, g) => a + (g.usdScore ?? 0) + (g.oppScore ?? 0), 0);
  const blkPerSet =
    analyticsObj?.netDefense?.blocksPerSet ??
    safeDiv(u.totalBlocks ?? (u.bs ?? 0) + 0.5 * (u.ba ?? 0), setsPlayed);

  return {
    label: 'Team Hitting %',
    termId: 'hitPct',
    value: hitPct != null && Number.isFinite(Number(hitPct)) ? Number(hitPct).toFixed(3) : '—',
    note: Number.isFinite(sideout)
      ? `Sideout ${sideout.toFixed(1)}% · Opp Hit ${
          oppHitPct != null && Number.isFinite(Number(oppHitPct))
            ? Number(oppHitPct).toFixed(3)
            : '—'
        }`
      : oppHitPct != null && Number.isFinite(Number(oppHitPct))
      ? `Holding opponents to ${Number(oppHitPct).toFixed(3)} (${fmtSigned(
          Number(hitPct) - Number(oppHitPct),
          3
        )} edge)`
      : `${games.length} completed matches analyzed`,
    minis: [
      { label: '3-0 Sweeps', termId: 'sweepRate', val: `${sweeps}` },
      { label: 'Blk / Set', termId: 'blocksPerSet', val: blkPerSet != null ? Number(blkPerSet).toFixed(2) : '—' },
      { label: 'Streak', val: computeStreak(games) },
    ],
  };
}

function formatDateShort(dateStr, isoDate) {
  const primary = isoDate && String(isoDate).includes('T') ? isoDate : dateStr;
  return formatCentralDate(primary, dateStr);
}

function SmallOppLogo({ abbr }) {
  return (
    <span className="hub-next-card__logo" aria-hidden="true">
      <span className="hub-next-card__logo-fb">{(abbr || 'OPP').slice(0, 4)}</span>
    </span>
  );
}

/**
 * Concise data-driven Watch tagline from real matchup fields
 * (streak/form, tape edges, projection, top opponent threat) — never filler copy.
 */
function buildWatchTagline(matchup) {
  const usd = matchup?.usd || {};
  const opp = matchup?.opponent || {};
  const proj = matchup?.projection || {};
  const tape = Array.isArray(matchup?.taleOfTheTape) ? matchup.taleOfTheTape : [];
  const topThreat = matchup?.opponentPlayersToWatch?.[0];
  const oppLabel = opp.abbr || opp.shortName || 'Opp';

  let formBit = null;
  if (usd.streak && usd.streak !== '—') {
    formBit = `USD ${usd.streak}`;
  } else if (Array.isArray(usd.recentForm) && usd.recentForm.length) {
    const form = usd.recentForm
      .slice(-5)
      .map((f) => (typeof f === 'string' ? f : f?.result))
      .filter(Boolean)
      .join('');
    if (form) formBit = `Form ${form}`;
  } else if (opp.streak && opp.streak !== '—') {
    formBit = `${oppLabel} ${opp.streak}`;
  }

  const usdEdges = tape
    .filter((r) => r?.edge === 'usd' && r.usdValue != null && r.oppValue != null)
    .sort((a, b) => (b.edgeStrength || 0) - (a.edgeStrength || 0));
  const oppEdges = tape
    .filter((r) => r?.edge === 'opp' && r.usdValue != null && r.oppValue != null)
    .sort((a, b) => (b.edgeStrength || 0) - (a.edgeStrength || 0));
  const bestUsd = usdEdges[0];
  const bestOpp = oppEdges[0];
  const oppStronger =
    bestOpp && (!bestUsd || (bestOpp.edgeStrength || 0) >= (bestUsd.edgeStrength || 0));

  let angleBit = null;
  if (oppStronger && bestOpp) {
    angleBit = `${oppLabel} leads ${bestOpp.label} (${bestOpp.oppFormatted} vs ${bestOpp.usdFormatted})`;
  } else if (bestUsd) {
    angleBit = `Edge in ${bestUsd.label}${
      bestUsd.formattedDiff ? ` (${bestUsd.formattedDiff})` : ''
    }`;
  } else if (Number.isFinite(Number(proj.usdWinProb))) {
    const p = Math.round(Number(proj.usdWinProb));
    if (p >= 60) angleBit = `Model lean USD ${p}%`;
    else if (p <= 40) angleBit = `Underdog · ${p}% win prob`;
    else angleBit = `Toss-up · ${p}% USD`;
  }

  let threatBit = null;
  if (topThreat?.name) {
    // primaryStatValue is already self-describing via formatPrimaryStat
    // (e.g. "3,624 pass yds") — do not append primaryStatLabel again.
    const statBit = topThreat.primaryStatValue || null;
    threatBit = statBit
      ? `Contain ${topThreat.name} (${statBit})`
      : `Contain ${topThreat.name}`;
  }

  // Prefer streak + (threat OR edge); fall back to edge + threat or records.
  const parts = [];
  if (formBit) parts.push(formBit);
  if (threatBit) parts.push(threatBit);
  else if (angleBit) parts.push(angleBit);
  if (parts.length < 2 && angleBit && !parts.includes(angleBit)) parts.push(angleBit);

  if (parts.length === 0) {
    const rec = usd.record && opp.record ? `${usd.record} vs ${opp.record}` : null;
    return rec || matchup?.game?.venue || 'Matchup preview';
  }

  return parts.slice(0, 2).join(' · ');
}

export default function HubOverview({
  meta,
  datasets,
  analyticsBySport,
  matchupsBySport,
  selectedSeasons,
  globalCycle,
  onGlobalCycleChange,
  onNavigateSport,
  onOpenScout,
  onSelectGame,
  onOpenSync,
  onOpenGlossary,
  onTriggerSync,
  serverStatus,
  syncState,
  loading,
}) {
  const [feedSport, setFeedSport] = useState('all');
  const { charlie } = useCharlieData();

  const programCards = useMemo(() => {
    return Object.keys(PROGRAM_META).map((key) => {
      const ds = datasets?.[key];
      const seasonKey = selectedSeasons?.[key] || ds?.defaultSeason;
      const seasonObj = ds?.seasons?.[seasonKey] || null;
      const analyticsObj = analyticsBySport?.[key] || null;
      const games = seasonObj?.games || [];
      const completed = games.filter((g) => g?.completed);
      const margins = completed.map((g) => (g.usdScore ?? 0) - (g.oppScore ?? 0));
      const rec = seasonObj?.record || {};
      const wins = rec.wins ?? completed.filter((g) => g.result === 'W').length;
      const losses = rec.losses ?? completed.filter((g) => g.result === 'L').length;
      const ties = rec.ties ?? completed.filter((g) => g.result === 'T' || g.result === 'D').length;
      const decided = wins + losses + ties;
      const winPct = decided > 0 ? ((wins + 0.5 * ties) / decided) * 100 : null;

      return {
        ...PROGRAM_META[key],
        seasonKey,
        seasonLabel: seasonObj?.label || seasonKey || '—',
        record: rec,
        wins,
        losses,
        ties,
        winPct,
        completedCount: completed.length,
        totalGames: games.length,
        playersCount: seasonObj?.players?.length ?? meta?.sports?.[key]?.playersCount ?? 0,
        lastUpdated: ds?.lastUpdated || meta?.sports?.[key]?.lastUpdated,
        margins,
        signature: deriveSignatureMetric(key, seasonObj, analyticsObj),
        standingNote: conferenceStandingText(rec, (() => {
          const played =
            Number(rec.conferenceWins || 0) +
            Number(rec.conferenceLosses || 0) +
            Number(rec.conferenceTies || 0);
          if (played > 0) return null;
          return leagueOpenerText(games, null, key === 'football' ? 'MVFC' : 'Summit');
        })()),
      };
    });
  }, [datasets, selectedSeasons, analyticsBySport, meta]);

  const totals = useMemo(() => {
    let wins = 0;
    let losses = 0;
    let ties = 0;
    let confWins = 0;
    let confLosses = 0;
    let confTies = 0;
    let games = 0;
    let players = 0;
    programCards.forEach((p) => {
      wins += p.wins;
      losses += p.losses;
      ties += p.ties ?? 0;
      confWins += p.record?.conferenceWins ?? 0;
      confLosses += p.record?.conferenceLosses ?? 0;
      confTies += p.record?.conferenceTies ?? 0;
      games += p.completedCount;
      players += p.playersCount;
    });
    const totalDecided = wins + losses + ties;
    const winPct = totalDecided > 0 ? (((wins + 0.5 * ties) / totalDecided) * 100).toFixed(1) : '—';
    return { wins, losses, ties, confWins, confLosses, confTies, games, players, winPct };
  }, [programCards]);

  const { recentResults, upcomingGames } = useMemo(() => {
    const allCompleted = [];
    const allUpcoming = [];

    Object.keys(PROGRAM_META).forEach((sportKey) => {
      const ds = datasets?.[sportKey];
      const seasonKey = selectedSeasons?.[sportKey] || ds?.defaultSeason;
      const games = ds?.seasons?.[seasonKey]?.games || [];
      games.forEach((g) => {
        const enriched = { ...g, _sport: sportKey, _sportCode: PROGRAM_META[sportKey].short };
        if (g.completed) allCompleted.push(enriched);
        else allUpcoming.push(enriched);
      });
    });

    allCompleted.sort((a, b) =>
      String(b.date || b.dateDisplay).localeCompare(String(a.date || a.dateDisplay))
    );
    allUpcoming.sort((a, b) =>
      String(a.date || a.dateDisplay).localeCompare(String(b.date || b.dateDisplay))
    );

    return {
      recentResults: allCompleted,
      upcomingGames: allUpcoming.slice(0, 7),
    };
  }, [datasets, selectedSeasons]);

  const filteredResults = useMemo(() => {
    if (feedSport === 'all') return recentResults.slice(0, 12);
    return recentResults.filter((g) => g._sport === feedSport).slice(0, 12);
  }, [recentResults, feedSport]);

  const momentumBars = useMemo(() => {
    return programCards
      .filter((p) => p.winPct !== null)
      .map((p) => {
        const recLabel = p.ties ? `${p.wins}-${p.losses}-${p.ties}` : `${p.wins}-${p.losses}`;
        return {
          id: p.key,
          label: p.name,
          value: p.winPct - 50,
          sublabel: `${recLabel} (${p.winPct.toFixed(1)}%)`,
          formattedDiff: `${p.winPct >= 50 ? '+' : ''}${(p.winPct - 50).toFixed(1)}%`,
          detail: `${p.name} (${p.seasonLabel}): ${recLabel} (${p.winPct.toFixed(
            1
          )}% win rate vs .500 benchmark)`,
        };
      });
  }, [programCards]);

  const nextUpCards = useMemo(() => {
    return Object.keys(PROGRAM_META)
      .map((key) => {
        const m = matchupsBySport?.[key];
        if (!m || !m.available) return null;
        return {
          sportKey: key,
          meta: PROGRAM_META[key],
          matchup: m,
        };
      })
      .filter(Boolean);
  }, [matchupsBySport]);

  return (
    <div className="sport-page">
      {/* Flagship USD Coyotes Obsidian Hero */}
      <section className="hub-hero" aria-label="USD Coyotes Athletics Overview">
        <BrandMark
          variant="coyote-dark"
          decorative
          className="hub-hero__watermark"
          height={340}
          width={340}
        />

        <div className="hub-hero__grid">
          <div>
            <div className="hub-hero__eyebrow">
              <BrandMark variant="wordmark" height={23} />
              <span className="hub-hero__eyebrow-rule" aria-hidden="true" />
              <span className="hub-hero__eyebrow-loc">
                Vermillion, S.D. · Division I Athletics
              </span>
            </div>

            <h1 className="hub-hero__title">Coyotes Athletics Analytics</h1>

            <p className="hub-hero__lead">
              Season statistics, player profiles, and upcoming game previews across USD Football,
              Basketball, Volleyball, and Soccer—hover any underlined stat for a plain-English
              definition or open the full Stat Guide.
            </p>

            <div className="hub-hero__actions">
              <div className="segmented segmented--dark" role="group" aria-label="Season cycle">
                <button
                  type="button"
                  className={`segmented__btn ${
                    globalCycle === 'current' ? 'segmented__btn--active' : ''
                  }`}
                  onClick={() => onGlobalCycleChange('current')}
                >
                  Current Season
                </button>
                <button
                  type="button"
                  className={`segmented__btn ${
                    globalCycle === 'previous' ? 'segmented__btn--active' : ''
                  }`}
                  onClick={() => onGlobalCycleChange('previous')}
                >
                  Prior Season
                </button>
              </div>

              {onOpenGlossary && (
                <button
                  type="button"
                  className="btn btn--inverse btn--sm"
                  onClick={() => onOpenGlossary(null, 'all')}
                >
                  <BookOpen size={13} aria-hidden="true" />
                  <span>Open Stat Guide</span>
                </button>
              )}

              {onOpenSync && (
                <button type="button" className="btn btn--inverse btn--sm" onClick={onOpenSync}>
                  <RefreshCw size={13} className={syncState?.loading ? 'is-spinning' : ''} />
                  <span>Manage Live Sync</span>
                </button>
              )}
            </div>
          </div>

          <div className="hub-hero__stats">
            <div className="hub-hero__stat">
              <span className="hub-hero__stat-label">Combined Record</span>
              <span className="hub-hero__stat-value">
                {loading
                  ? '—'
                  : `${totals.wins}-${totals.losses}${totals.ties ? `-${totals.ties}` : ''}`}
              </span>
              <span className="hub-hero__stat-meta">{totals.winPct}% across 5 sports</span>
            </div>

            <div className="hub-hero__stat">
              <span className="hub-hero__stat-label">Conference Play</span>
              <span className="hub-hero__stat-value">
                {loading
                  ? '—'
                  : `${totals.confWins}-${totals.confLosses}${
                      totals.confTies ? `-${totals.confTies}` : ''
                    }`}
              </span>
              <span className="hub-hero__stat-meta">MVFC &amp; Summit League</span>
            </div>

            <div className="hub-hero__stat">
              <span className="hub-hero__stat-label">Games Tracked</span>
              <span className="hub-hero__stat-value">{loading ? '—' : totals.games}</span>
              <span className="hub-hero__stat-meta">{totals.players} rostered athletes</span>
            </div>
          </div>
        </div>
      </section>

      {/* Next Up Across USD Athletics — Upcoming Matchups Strip */}
      {nextUpCards.length > 0 && (
        <section aria-labelledby="next-up-heading">
          <div className="section-header">
            <div className="section-header__left">
              <span className="kicker kicker--accent">Upcoming Matchups</span>
              <h2 id="next-up-heading" className="section-title">
                Next Up Across USD Athletics
              </h2>
            </div>
            <span className="section-header__desc">
              Projected win odds and featured opponents across all five USD programs—click any card
              to jump straight to that team&apos;s Next Game tab.
            </span>
          </div>

          <div className="hub-next-grid">
            {nextUpCards.map(({ sportKey, meta: pMeta, matchup }) => {
              const isRival = matchup.mode === 'rival_benchmark';
              const opp = matchup.opponent || {};
              const game = matchup.game || {};
              const proj = matchup.projection || {};
              const usdProb = Math.max(5, Math.min(95, Math.round(Number(proj.usdWinProb ?? 50))));
              const oppProb = 100 - usdProb;
              const watchTagline = buildWatchTagline(matchup);
              const handleJump = () =>
                onOpenScout ? onOpenScout(sportKey) : onNavigateSport && onNavigateSport(sportKey, 'next-game');

              return (
                <article
                  key={sportKey}
                  className={`hub-next-card ${isRival ? 'hub-next-card--rival' : ''}`}
                  onClick={handleJump}
                >
                  <div className="hub-next-card__top">
                    <div className="hub-next-card__sport">
                      <span className="hub-program-card__code">{pMeta.short}</span>
                      <span className={`tag ${isRival ? 'tag--obsidian' : 'tag--brand'}`}>
                        {isRival ? 'Rival' : 'Next'}
                      </span>
                    </div>
                    <span className="hub-next-card__date">
                      {game.date || game.dateDisplay
                        ? formatDateShort(game.date, game.dateDisplay)
                        : 'Rematch'}
                      {formatCentralTime(game.date) ? ` · ${formatCentralTime(game.date)}` : ''}
                    </span>
                  </div>

                  <div className="hub-next-card__opp">
                    <SmallOppLogo abbr={opp.abbr} />
                    <div className="hub-next-card__opp-info">
                      <h3 className="hub-next-card__opp-name" title={opp.name}>
                        {game.location === 'away' ? '@ ' : 'vs '}
                        {opp.rank ? `#${opp.rank} ` : ''}
                        {opp.shortName || opp.name}
                      </h3>
                      <div className="hub-next-card__opp-sub">
                        {opp.record || '—'}
                        {opp.conference ? ` · ${opp.conference}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="hub-next-card__prob">
                    <div className="hub-next-card__prob-row">
                      <span className="hub-next-card__prob-usd">
                        USD {usdProb}%{' '}
                        <StatTerm term="winProb" sport={sportKey} openOnClick={false}>
                          Win Prob
                        </StatTerm>
                      </span>
                      <span className="hub-next-card__prob-proj">
                        {proj.projectedUsdScore != null && proj.projectedOppScore != null
                          ? `Proj ${proj.projectedUsdScore}–${proj.projectedOppScore}`
                          : proj.confidence || 'Model'}
                      </span>
                    </div>
                    <div className="hub-next-card__bar" aria-hidden="true">
                      <div className="hub-next-card__bar-usd" style={{ width: `${usdProb}%` }} />
                      <div className="hub-next-card__bar-opp" style={{ width: `${oppProb}%` }} />
                    </div>
                  </div>

                  <div className="hub-next-card__foot">
                    <p className="hub-next-card__watch" title={watchTagline}>
                      <span className="hub-next-card__watch-label">Watch</span>
                      {watchTagline}
                    </p>
                    <button
                      type="button"
                      id={`hub-scout-${sportKey}`}
                      className="hub-next-card__cta"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleJump();
                      }}
                    >
                      <span>Scout</span>
                      <ArrowUpRight size={12} aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* 5-Program Snapshot Bento Grid */}
      <section aria-labelledby="programs-heading">
        <div className="section-header">
          <div className="section-header__left">
            <span className="kicker kicker--accent">Program Directory</span>
            <h2 id="programs-heading" className="section-title">
              USD Athletics Programs
            </h2>
          </div>
          <span className="section-header__desc">
            Select any sport for its workspace. Football and both basketball teams also have a Season desk.
          </span>
        </div>

        <div className="hub-programs-grid">
          {programCards.map((p) => (
            <article key={p.key} className={`hub-program-card ${p.themeClass}`}>
              <div className="hub-program-card__head">
                <div className="hub-program-card__identity">
                  <span className="hub-program-card__code">{p.short}</span>
                  <h3 className="hub-program-card__name">{p.name}</h3>
                  <span className="hub-program-card__season">{p.seasonLabel}</span>
                </div>

                <div className="hub-program-card__record">
                  <div className="hub-program-card__record-main">{formatRecord(p.record)}</div>
                  <div className="hub-program-card__record-conf">
                    Conf {formatConfRecord(p.record)}
                    {p.standingNote ? ` · ${p.standingNote}` : ''}
                  </div>
                </div>
              </div>

              <div className="hub-program-card__signature">
                <div className="hub-program-card__sig-main">
                  <div className="hub-program-card__sig-label">
                    <StatTerm term={p.signature.termId || p.signature.label} sport={p.key}>
                      {p.signature.label}
                    </StatTerm>
                  </div>
                  <div className="hub-program-card__sig-value">{p.signature.value}</div>
                </div>
                <Sparkline
                  data={p.margins.slice(-12)}
                  width={96}
                  height={28}
                  color="#AD0000"
                  referenceValue={0}
                />
              </div>

              <div className="hub-program-card__metrics">
                {p.signature.minis.map((m) => (
                  <div key={m.label} className="hub-program-card__mini">
                    <div className="hub-program-card__mini-label">
                      <StatTerm term={m.termId || m.label} sport={p.key}>
                        {m.label}
                      </StatTerm>
                    </div>
                    <div className="hub-program-card__mini-val">{m.val}</div>
                  </div>
                ))}
              </div>

              <div className="hub-program-card__foot">
                <span className="hub-program-card__corpus">
                  {p.completedCount}/{p.totalGames} · {p.playersCount} athletes
                </span>
                <button
                  type="button"
                  id={`enter-sport-${p.key}`}
                  className="hub-program-card__cta"
                  onClick={() => onNavigateSport(p.key, 'overview')}
                >
                  <span>View</span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Scoreboard & Win-Rate Band */}
      <section className="grid-asymmetric-main" aria-label="Results, Standings, and Upcoming Schedule">
        {/* Recent Results Ledger */}
        <div className="panel panel--flush">
          <div className="hub-panel-head">
            <div>
              <span className="kicker">Scoreboard</span>
              <h2 className="panel__title" style={{ marginTop: '2px' }}>
                Recent Results
              </h2>
              <p className="panel__subtitle">
                Click any completed game to open its box score and team stat breakdown.
              </p>
            </div>

            <div className="segmented" role="group" aria-label="Filter recent results by sport">
              {[
                { id: 'all', label: 'All' },
                { id: 'football', label: 'FB' },
                { id: 'mbb', label: 'MBB' },
                { id: 'wbb', label: 'WBB' },
                { id: 'wvb', label: 'WVB' },
                { id: 'wsoc', label: 'WSOC' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`segmented__btn ${feedSport === opt.id ? 'segmented__btn--active' : ''}`}
                  onClick={() => setFeedSport(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            {filteredResults.length === 0 ? (
              <div className="stat-table__empty">
                {loading
                  ? 'Loading verified USD Coyotes game results…'
                  : 'No completed games found for this selection.'}
              </div>
            ) : (
              filteredResults.map((game) => (
                <button
                  key={`${game._sport}-${game.id}`}
                  type="button"
                  className="game-feed-row"
                  onClick={() => onSelectGame && onSelectGame(game, game._sport)}
                >
                  <span className="game-feed-row__date">
                    {formatDateShort(game.date, game.dateDisplay)}
                  </span>
                  <span className={`result-badge result-badge--${game.result || 'U'}`}>
                    {game.result || '—'}
                  </span>
                  <span className="game-feed-row__opp">
                    <span className="game-feed-row__code">{game._sportCode}</span>
                    <span className="game-feed-row__opp-body">
                      <span className="game-feed-row__opp-name">
                        {game.location === 'away' ? '@ ' : 'vs '}
                        {game.opponent?.rank ? `#${game.opponent.rank} ` : ''}
                        {game.opponent?.name || game.opponent?.shortName || 'Opponent'}
                      </span>
                      <span className="game-feed-row__kind">
                        {contestTag(game, game._sport, charlie?.football)}
                      </span>
                    </span>
                  </span>
                  <span className="game-feed-row__meta" />
                  <span className="game-feed-row__score">
                    {game.usdScore ?? '—'}–{game.oppScore ?? '—'}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Right Rail: Win-Rate Comparison + Upcoming Schedule */}
        <div className="stack-md">
          <div className="panel">
            <div className="panel__header">
              <div>
                <span className="kicker">Season Standings</span>
                <h2 className="panel__title" style={{ marginTop: '2px' }}>
                  Win Rate vs. .500 Benchmark
                </h2>
                <p className="panel__subtitle">
                  Bars right of center show programs above .500; bars left show teams below .500.
                </p>
              </div>
              <TrendingUp size={17} color="var(--coyote-red)" aria-hidden="true" />
            </div>
            <DivergingBarChart
              data={momentumBars}
              leftLabel="Below .500"
              rightLabel="Above .500"
              maxAbs={50}
              emptyMessage="Run sync or wait for datasets to compare program win rates."
            />
          </div>

          <div className="panel panel--flush">
            <div className="hub-panel-head">
              <div>
                <span className="kicker">Schedule</span>
                <h2 className="panel__title" style={{ marginTop: '2px' }}>
                  Upcoming Games &amp; Matches
                </h2>
                <p className="panel__subtitle">
                  Next scheduled contests across all five USD programs.
                </p>
              </div>
              <CalendarClock size={17} color="var(--ink-muted)" aria-hidden="true" />
            </div>

            {upcomingGames.length === 0 ? (
              <div className="stat-table__empty" style={{ padding: '24px' }}>
                All scheduled games in the selected season cycle are complete.
              </div>
            ) : (
              upcomingGames.map((game) => (
                <button
                  key={`${game._sport}-${game.id}`}
                  type="button"
                  className="game-feed-row game-feed-row--upcoming"
                  onClick={() => onSelectGame && onSelectGame(game, game._sport)}
                >
                  <span className="game-feed-row__date">
                    {formatDateShort(game.date, game.dateDisplay)}
                  </span>
                  <span className="game-feed-row__code">{game._sportCode}</span>
                  <span className="game-feed-row__opp">
                    <span className="game-feed-row__opp-body">
                      <span className="game-feed-row__opp-name">
                        {game.location === 'away' ? '@ ' : 'vs '}
                        {game.opponent?.name || game.opponent?.shortName || 'Opponent'}
                      </span>
                      <span className="game-feed-row__kind">
                        {formatCentralTime(game.date) ? `${formatCentralTime(game.date)} · ` : ''}
                        {contestTag(game, game._sport, charlie?.football)}
                      </span>
                    </span>
                  </span>
                  <span className="game-feed-row__meta" />
                  <span className="kicker">{game.location?.toUpperCase()}</span>
                </button>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Sleek Single-Line Data Freshness Bar */}
      <section className="hub-freshness" aria-label="Data Freshness and Live Sync">
        <div className="hub-freshness__info">
          <div className="hub-freshness__icon" aria-hidden="true">
            <Database size={17} />
          </div>
          <div>
            <div className="kicker">Verified Stats Pipeline · ESPN &amp; GoYotes Sidearm</div>
            <div className="hub-freshness__stamp">
              {meta?.generatedAt
                ? `Snapshot generated ${formatCentralStamp(meta.generatedAt) || meta.generatedAt}`
                : 'Season snapshot'}
            </div>
          </div>
        </div>

        <div className="row-wrap">
          {onOpenSync ? (
            <>
              <span className={`tag ${serverStatus?.online ? 'tag--positive' : 'tag--steel'}`}>
                {serverStatus?.online ? 'Sync Server Live' : 'Static Snapshot'}
              </span>
              <button
                type="button"
                className="btn btn--sm"
                disabled={syncState?.loading}
                onClick={() => onTriggerSync && onTriggerSync('all')}
              >
                <RefreshCw size={12} className={syncState?.loading ? 'is-spinning' : ''} />
                <span>Quick Refresh</span>
              </button>
              <button type="button" className="btn btn--primary btn--sm" onClick={onOpenSync}>
                <span>Sync &amp; Import</span>
              </button>
            </>
          ) : (
            <span className="tag tag--steel">Refreshed daily</span>
          )}
        </div>
      </section>
    </div>
  );
}
