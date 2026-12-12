import React, { useEffect, useMemo } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  ChevronRight,
  Layers,
  MapPin,
  Minus,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import PlayerAvatar from './PlayerAvatar.jsx';
import StatTerm from './StatTerm.jsx';
import {
  RadarChart,
  Sparkline,
  CHART_BRAND,
  CHART_NEUTRAL,
} from './charts/index.js';
import './PlayerProfileDrawer.css';

function fmtDateShort(dateDisplay, isoDate) {
  const raw = dateDisplay || (isoDate ? String(isoDate).slice(0, 10) : '');
  if (!raw) return '—';
  const d = new Date(raw.includes('T') ? raw : `${raw}T12:00:00`);
  if (Number.isNaN(d.getTime())) return raw.slice(5, 10) || raw;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function fmtHit(v) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  if (n >= 0 && n < 1) return `.${String(Math.round(n * 1000)).padStart(3, '0')}`;
  return n.toFixed(3);
}

function fmtSavePct(sv, ga) {
  const s = Number(sv);
  const g = Number(ga);
  if (!Number.isFinite(s) || !Number.isFinite(g) || s + g <= 0) return '—';
  return `${((s / (s + g)) * 100).toFixed(1)}%`;
}

function getGameLogColumns(sport, unit, position, isGoalkeeper) {
  if (sport === 'football') {
    if (unit === 'QB') {
      return [
        { key: 'ca', label: 'C/ATT', render: (s) => `${s.passComp ?? 0}/${s.passAtt ?? 0}` },
        { key: 'pyds', label: 'P.YDS', accent: true, render: (s) => s.passYds ?? 0 },
        { key: 'ptd', label: 'TD/INT', render: (s) => `${s.passTd ?? 0}/${s.passInt ?? 0}` },
        { key: 'ryds', label: 'R.YDS', render: (s) => s.rushYds ?? 0 },
      ];
    }
    if (unit === 'RB') {
      return [
        { key: 'car', label: 'CAR', render: (s) => s.rushAtt ?? 0 },
        { key: 'ryds', label: 'R.YDS', accent: true, render: (s) => s.rushYds ?? 0 },
        { key: 'rtd', label: 'TD', render: (s) => (s.rushTd ?? 0) + (s.recTd ?? 0) },
        { key: 'rec', label: 'REC/YD', render: (s) => `${s.rec ?? 0}/${s.recYds ?? 0}` },
      ];
    }
    if (unit === 'WR/TE') {
      return [
        { key: 'rec', label: 'REC', render: (s) => s.rec ?? 0 },
        { key: 'yds', label: 'YDS', accent: true, render: (s) => s.recYds ?? 0 },
        { key: 'td', label: 'TD', render: (s) => s.recTd ?? 0 },
      ];
    }
    if (unit === 'DEF') {
      return [
        { key: 'tkl', label: 'TKL', accent: true, render: (s) => s.tackles ?? 0 },
        { key: 'tfl', label: 'TFL', render: (s) => s.tfl ?? 0 },
        { key: 'sck', label: 'SCK', render: (s) => s.sacks ?? 0 },
        { key: 'int', label: 'INT/PD', render: (s) => `${s.defInt ?? 0}/${s.pbu ?? 0}` },
      ];
    }
    return [
      { key: 'fg', label: 'FG', accent: true, render: (s) => `${s.fgm ?? 0}/${s.fga ?? 0}` },
      { key: 'xp', label: 'XP', render: (s) => `${s.xpm ?? 0}/${s.xpa ?? 0}` },
    ];
  }

  if (sport === 'mbb' || sport === 'wbb') {
    return [
      { key: 'min', label: 'MIN', render: (s) => s.min ?? 0 },
      { key: 'pts', label: 'PTS', accent: true, render: (s) => s.pts ?? 0 },
      { key: 'fg', label: 'FG', render: (s) => `${s.fgm ?? 0}-${s.fga ?? 0}` },
      { key: 'fg3', label: '3PT', render: (s) => `${s.fg3m ?? 0}-${s.fg3a ?? 0}` },
      { key: 'reb', label: 'REB', render: (s) => s.reb ?? 0 },
      { key: 'ast', label: 'AST', render: (s) => s.ast ?? 0 },
      { key: 'stl', label: 'STL', render: (s) => s.stl ?? 0 },
      { key: 'blk', label: 'BLK', render: (s) => s.blk ?? 0 },
    ];
  }

  if (sport === 'wsoc') {
    const posStr = String(unit || position || '').toUpperCase();
    const looksGk =
      isGoalkeeper === true ||
      posStr === 'GK' ||
      posStr === 'G' ||
      posStr.includes('GOALKEEPER');

    if (looksGk) {
      return [
        { key: 'min', label: 'MIN', render: (s) => s.minutes ?? s.min ?? 0 },
        { key: 'sv', label: 'SV', accent: true, render: (s) => s.saves ?? s.sv ?? 0 },
        { key: 'ga', label: 'GA', render: (s) => s.goalsAllowed ?? s.ga ?? s.goalsAgainst ?? 0 },
        {
          key: 'svPct',
          label: 'SV%',
          render: (s) =>
            s.savePct != null && Number.isFinite(Number(s.savePct))
              ? `${(Number(s.savePct) <= 1 ? Number(s.savePct) * 100 : Number(s.savePct)).toFixed(1)}%`
              : fmtSavePct(s.saves ?? s.sv ?? 0, s.goalsAllowed ?? s.ga ?? s.goalsAgainst ?? 0),
        },
        {
          key: 'sho',
          label: 'SHO',
          render: (s) => {
            if (s.shutout != null || s.shutouts != null) return s.shutouts ?? (s.shutout ? 1 : 0);
            const ga = Number(s.goalsAllowed ?? s.ga ?? s.goalsAgainst);
            const min = Number(s.minutes ?? s.min);
            return Number.isFinite(ga) && ga === 0 && (!Number.isFinite(min) || min >= 85) ? 1 : 0;
          },
        },
      ];
    }

    return [
      { key: 'min', label: 'MIN', render: (s) => s.minutes ?? s.min ?? 0 },
      { key: 'g', label: 'G', accent: true, render: (s) => s.goals ?? s.g ?? 0 },
      { key: 'a', label: 'A', render: (s) => s.assists ?? s.a ?? 0 },
      { key: 'sh', label: 'SH', render: (s) => s.shots ?? s.sh ?? 0 },
      { key: 'sog', label: 'SOG', render: (s) => s.sog ?? s.shotsOnGoal ?? 0 },
      {
        key: 'pts',
        label: 'PTS',
        render: (s) => s.points ?? s.pts ?? (s.goals ?? s.g ?? 0) * 2 + (s.assists ?? s.a ?? 0),
      },
      { key: 'yc', label: 'YC', render: (s) => s.yellowCards ?? s.yc ?? 0 },
    ];
  }

  // WVB
  return [
    { key: 'sp', label: 'SP', render: (s) => s.sp ?? 0 },
    { key: 'k', label: 'K', accent: true, render: (s) => s.kills ?? 0 },
    { key: 'hit', label: 'HIT%', render: (s) => fmtHit(s.hitPct) },
    { key: 'ast', label: 'AST', render: (s) => s.assists ?? 0 },
    { key: 'sa', label: 'SA', render: (s) => s.aces ?? 0 },
    { key: 'dig', label: 'DIG', render: (s) => s.digs ?? 0 },
    { key: 'blk', label: 'BLK', render: (s) => Number(s.totalBlocks ?? 0).toFixed(1) },
    { key: 'pts', label: 'PTS', render: (s) => Number(s.points ?? 0).toFixed(1) },
  ];
}

function FormPill({ trend, label }) {
  const normalized = String(trend || 'steady').toLowerCase();
  const display = label || normalized.toUpperCase();
  if (normalized === 'rising') {
    return (
      <span className="ppd-pill ppd-pill--rising">
        <TrendingUp size={11} /> {display}
      </span>
    );
  }
  if (normalized === 'cooling') {
    return (
      <span className="ppd-pill ppd-pill--cooling">
        <TrendingDown size={11} /> {display}
      </span>
    );
  }
  return (
    <span className="ppd-pill ppd-pill--steady">
      <Minus size={11} /> {display}
    </span>
  );
}

function tierBadgeClass(tier) {
  const t = String(tier || '').toLowerCase();
  if (t.includes('elite') || t.includes('all-')) return 'ppd-tier-badge--elite';
  if (t.includes('high') || t.includes('impact') || t.includes('starter')) return 'ppd-tier-badge--high';
  return 'ppd-tier-badge--solid';
}

function renderFacetItems(items, emptyText) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) {
    return <span className="ppd-facet-empty">{emptyText}</span>;
  }
  return (
    <ul className="ppd-facet-list">
      {list.slice(0, 3).map((item, idx) => {
        if (item && typeof item === 'object') {
          return (
            <li key={item.label || idx} className="ppd-facet-item" title={item.detail || ''}>
              <span className="ppd-facet-item__label">{item.label}</span>
              {item.value && <span className="ppd-facet-item__val">{item.value}</span>}
            </li>
          );
        }
        return (
          <li key={idx} className="ppd-facet-item">
            <span className="ppd-facet-item__label">{String(item)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Slide-Over Player Scouting Dossier Drawer.
 * Features Back/Breadcrumb navigation, bio + remote headshot, headline metrics,
 * full-picture multi-dimensional Radar & Pillar evaluation, splits, sparkline,
 * scouting notes, and clickable game-by-game log.
 */
export default function PlayerProfileDrawer({
  profile,
  sport,
  breadcrumbs = [],
  backLabel = '',
  onBack,
  onJumpToBreadcrumb,
  onClose,
  onSelectGame,
}) {
  useEffect(() => {
    if (!profile) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (onBack) onBack();
        else if (onClose) onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [profile, onBack, onClose]);

  const resolvedSport = sport || profile?.sport || 'football';
  const bio = profile?.bio || {};
  const logs = useMemo(() => {
    const arr = Array.isArray(profile?.gameLogs) ? profile.gameLogs : [];
    return [...arr].reverse();
  }, [profile?.gameLogs]);

  const logCols = useMemo(
    () => getGameLogColumns(resolvedSport, bio.unit, bio.position, bio.isGoalkeeper),
    [resolvedSport, bio.unit, bio.position, bio.isGoalkeeper]
  );

  const evaluation = profile?.evaluation || profile?.player?.evaluation || null;
  const pillars = useMemo(
    () => (Array.isArray(evaluation?.pillars) ? evaluation.pillars : []),
    [evaluation]
  );

  const radarConfig = useMemo(() => {
    if (pillars.length < 3) return null;
    const axes = pillars.map((p) => ({
      key: p.key || p.label,
      label: p.label || p.key,
      min: 0,
      max: 100,
      format: (v) => `${Math.round(v)}/100`,
    }));

    const playerVals = {};
    const avgVals = {};
    pillars.forEach((p) => {
      const k = p.key || p.label;
      playerVals[k] = Number.isFinite(Number(p.score)) ? Number(p.score) : 0;
      avgVals[k] = Number.isFinite(Number(p.teamAvg)) ? Number(p.teamAvg) : 50;
    });

    return {
      axes,
      series: [
        {
          label: bio.name ? bio.name.split(' ').slice(-1)[0] : 'Player',
          color: CHART_BRAND,
          dashed: false,
          fillOpacity: 0.17,
          values: playerVals,
        },
        {
          label: 'USD Team Avg',
          color: CHART_NEUTRAL,
          dashed: true,
          fillOpacity: 0.05,
          values: avgVals,
        },
      ],
    };
  }, [pillars, bio.name]);

  if (!profile || profile.found === false) return null;

  const jerseyClean =
    bio.jersey !== null && bio.jersey !== undefined && String(bio.jersey).trim() !== ''
      ? `#${String(bio.jersey).replace(/^#/, '')}`
      : null;

  const weightFormatted = bio.weight
    ? `${String(bio.weight).replace(/\s*lbs\.?$/i, '').trim()} lbs`
    : null;

  const bioParts = [
    bio.position,
    bio.year,
    bio.height && weightFormatted
      ? `${bio.height} · ${weightFormatted}`
      : bio.height || weightFormatted || null,
    bio.gp ? `${bio.gp} GP${bio.gs ? ` (${bio.gs} GS)` : ''}` : null,
  ].filter(Boolean);

  const headlineMetrics = Array.isArray(profile.headlineMetrics) ? profile.headlineMetrics : [];
  const splits = profile.splits || {};
  const impactSeries = Array.isArray(profile.impactSeries) ? profile.impactSeries : [];
  const notes = Array.isArray(profile.scoutingNotes) ? profile.scoutingNotes : [];
  const bestGame = profile.bestGame || null;

  const canJumpToGame = typeof onSelectGame === 'function';

  const handleBackAction = () => {
    if (onBack) onBack();
    else if (onClose) onClose();
  };

  return (
    <div
      className="overlay-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Player profile: ${bio.name || 'Player'}`}
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <aside className="ppd-drawer">
        {/* Obsidian Bio Hero Header */}
        <header className="ppd-header">
          {/* Persistent Back Bar & Breadcrumb Trail */}
          <div className="drawer-nav" role="navigation" aria-label="Drilldown navigation">
            <div className="drawer-nav__left">
              <button
                type="button"
                id="drawer-back-btn"
                className="drawer-nav__back"
                onClick={handleBackAction}
              >
                <ArrowLeft size={13} aria-hidden="true" />
                <span>Back to {backLabel || 'View'}</span>
              </button>

              {breadcrumbs.length > 0 && (
                <div className="drawer-nav__crumbs" aria-label="Breadcrumb trail">
                  {breadcrumbs.map((crumb, idx) => {
                    const isLast = idx === breadcrumbs.length - 1;
                    return (
                      <React.Fragment key={`${crumb.label}-${idx}`}>
                        {idx > 0 && (
                          <span className="drawer-nav__sep" aria-hidden="true">
                            /
                          </span>
                        )}
                        {isLast ? (
                          <span className="drawer-nav__crumb-current" title={crumb.label}>
                            {crumb.label}
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="drawer-nav__crumb-btn"
                            title={`Jump back to ${crumb.label}`}
                            onClick={() =>
                              onJumpToBreadcrumb
                                ? onJumpToBreadcrumb(crumb.index)
                                : handleBackAction()
                            }
                          >
                            {crumb.label}
                          </button>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              id="drawer-close-btn"
              className="btn btn--inverse btn--sm"
              onClick={onClose}
              aria-label="Close player profile drawer"
              title="Close all drawers"
            >
              <X size={15} />
            </button>
          </div>

          <div className="ppd-header__top">
            <div className="ppd-hero">
              <PlayerAvatar
                src={bio.headshot}
                name={bio.name}
                jersey={bio.jersey}
                size={72}
                team="usd"
              />
              <div className="ppd-hero__info">
                <div className="ppd-hero__tags">
                  {bio.archetype && (
                    <span className="ppd-pill ppd-pill--archetype">{bio.archetype}</span>
                  )}
                  {evaluation?.roleGroup && (
                    <span className="ppd-pill">{evaluation.roleGroup}</span>
                  )}
                  <FormPill trend={profile.formTrend} label={profile.formLabel} />
                </div>

                <div className="ppd-hero__name-row">
                  {jerseyClean && <span className="ppd-hero__jersey">{jerseyClean}</span>}
                  <h2 className="ppd-hero__name">{bio.name || 'Coyotes Athlete'}</h2>
                </div>

                {bioParts.length > 0 && (
                  <div className="ppd-hero__bio-line">
                    {bioParts.map((part, i) => (
                      <React.Fragment key={i}>
                        {i > 0 && <span className="ppd-hero__sep">·</span>}
                        <span>{part}</span>
                      </React.Fragment>
                    ))}
                  </div>
                )}

                {bio.hometown && (
                  <div className="ppd-hero__bio-line" style={{ opacity: 0.85 }}>
                    <MapPin size={11} />
                    <span>
                      {bio.hometown}
                      {bio.previousSchool ? ` · Prev: ${bio.previousSchool}` : ''}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Scrollable Profile Body */}
        <div className="ppd-body">
          {/* Headline Season Metrics Strip */}
          {headlineMetrics.length > 0 && (
            <section aria-label="Headline season metrics">
              <div className="ppd-metrics-grid">
                {headlineMetrics.slice(0, 6).map((m, idx) => (
                  <div
                    key={m.id || m.label || idx}
                    className={`ppd-metric-tile ${
                      m.highlight || idx === 0 ? 'ppd-metric-tile--primary' : ''
                    }`}
                  >
                    <span className="ppd-metric-tile__label">
                      <StatTerm term={m.id || m.label} sport={resolvedSport}>
                        {m.label}
                      </StatTerm>
                    </span>
                    <span className="ppd-metric-tile__val">{m.formatted ?? m.value ?? '—'}</span>
                    {m.sublabel && <span className="ppd-metric-tile__sub">{m.sublabel}</span>}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Season Performance Profile */}
          {evaluation && pillars.length > 0 && (
            <section
              className="ppd-card"
              id="player-footprint-section"
              aria-label="Season performance profile"
            >
              <div className="ppd-card__head">
                <div>
                  <span className="ppd-card__title">Season Performance Profile</span>
                  <div className="gdd-box-hint" style={{ marginTop: '2px' }}>
                    {evaluation.roleGroup
                      ? `${evaluation.roleGroup} breakdown — scores compare this player to the USD team average (0–100).`
                      : 'Scores compare this player to the USD team average across key categories (0–100).'}
                  </div>
                </div>

                <div className="ppd-composite-badge">
                  {evaluation.overallIndex != null && (
                    <span
                      className="ppd-composite-score"
                      title="Role Impact Index (0–100)"
                    >
                      <strong>{Math.round(Number(evaluation.overallIndex))}</strong>
                      <span>/100</span>
                    </span>
                  )}
                  {evaluation.tier && (
                    <span className={`ppd-tier-badge ${tierBadgeClass(evaluation.tier)}`}>
                      {evaluation.tier}
                    </span>
                  )}
                </div>
              </div>

              <div className="ppd-footprint-grid">
                {/* Left: USD-Branded Multi-Pillar RadarChart */}
                {radarConfig && (
                  <div className="ppd-footprint-radar">
                    <RadarChart
                      axes={radarConfig.axes}
                      series={radarConfig.series}
                      size={215}
                      levels={4}
                    />
                  </div>
                )}

                {/* Right: Per-Pillar Percentile Bars + Raw Stat Display */}
                <div className="ppd-footprint-bars">
                  {pillars.map((pil) => {
                    const score = Math.max(0, Math.min(100, Number(pil.score) || 0));
                    const avg = Math.max(0, Math.min(100, Number(pil.teamAvg ?? 50)));
                    const isStrong = score >= avg + 6 || score >= 68;
                    return (
                      <div key={pil.key || pil.label} className="ppd-pillar-row" title={pil.detail || ''}>
                        <div className="ppd-pillar-row__top">
                          <span className="ppd-pillar-row__label">
                            <StatTerm term={pil.key || pil.label} sport={resolvedSport}>
                              {pil.label}
                            </StatTerm>
                          </span>
                          <span
                            className={`ppd-pillar-row__score ${
                              isStrong ? 'ppd-pillar-row__score--strong' : ''
                            }`}
                          >
                            {Math.round(score)}
                            <span style={{ color: 'var(--ink-faint)', fontWeight: 500 }}>/100</span>
                          </span>
                        </div>
                        <div className="ppd-pillar-row__track">
                          <div
                            className={`ppd-pillar-row__fill ${
                              isStrong ? 'ppd-pillar-row__fill--strong' : ''
                            }`}
                            style={{ width: `${score}%` }}
                          />
                          <div
                            className="ppd-pillar-row__bench"
                            style={{ left: `${avg}%` }}
                            title={`USD Team Avg: ${Math.round(avg)}`}
                          />
                        </div>
                        {pil.rawDisplay && (
                          <span className="ppd-pillar-row__raw">{pil.rawDisplay}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Strengths / Other Contributions / Areas to Watch */}
              {(evaluation.strengths?.length > 0 ||
                evaluation.secondaryImpacts?.length > 0 ||
                evaluation.growthAreas?.length > 0) && (
                <div className="ppd-eval-facets">
                  <div className="ppd-facet-col">
                    <span className="ppd-facet-col__title ppd-facet-col__title--strength">
                      <Sparkles size={11} aria-hidden="true" />
                      Strengths
                    </span>
                    {renderFacetItems(evaluation.strengths, 'Balanced across categories')}
                  </div>

                  <div className="ppd-facet-col">
                    <span className="ppd-facet-col__title ppd-facet-col__title--secondary">
                      <Layers size={11} aria-hidden="true" />
                      Other Contributions
                    </span>
                    {renderFacetItems(evaluation.secondaryImpacts, 'Primary role specialist')}
                  </div>

                  <div className="ppd-facet-col">
                    <span className="ppd-facet-col__title">
                      <AlertTriangle size={11} aria-hidden="true" />
                      Areas to Watch
                    </span>
                    {renderFacetItems(evaluation.growthAreas, 'No major weaknesses flagged')}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Situational Splits, Trend Sparkline & Best Game */}
          <section className="ppd-card" aria-label="Situational splits and form trend">
            <div className="ppd-card__head">
              <div>
                <span className="ppd-card__title">Splits &amp; Recent Form</span>
                <div className="gdd-box-hint" style={{ marginTop: '2px' }}>
                  Performance compared across home/away games, wins/losses, and the last three
                  appearances.
                </div>
              </div>
              {splits.last3?.deltaFormatted && splits.last3.deltaFormatted !== '—' && (
                <span className="tag tag--brand">Last 3: {splits.last3.deltaFormatted}</span>
              )}
            </div>

            <div className="ppd-splits-row">
              <div className="ppd-split-box">
                <span className="ppd-split-box__kicker">Home vs. Away</span>
                <div className="ppd-split-box__line">
                  <span className="text-muted">Home ({splits.home?.games ?? 0})</span>
                  <span className="ppd-split-box__val ppd-split-box__val--accent">
                    {splits.home?.primaryValue != null
                      ? `${splits.home.primaryValue} ${splits.home.primaryLabel || ''}`
                      : '—'}
                  </span>
                </div>
                <div className="ppd-split-box__line">
                  <span className="text-muted">Away ({splits.away?.games ?? 0})</span>
                  <span className="ppd-split-box__val">
                    {splits.away?.primaryValue != null
                      ? `${splits.away.primaryValue} ${splits.away.primaryLabel || ''}`
                      : '—'}
                  </span>
                </div>
              </div>

              <div className="ppd-split-box">
                <span className="ppd-split-box__kicker">
                  {splits.draws ? 'Wins / Draws / Losses' : 'Wins vs. Losses'}
                </span>
                <div className="ppd-split-box__line">
                  <span className="text-muted">Wins ({splits.wins?.games ?? 0})</span>
                  <span className="ppd-split-box__val ppd-split-box__val--accent">
                    {splits.wins?.primaryValue != null
                      ? `${splits.wins.primaryValue} ${splits.wins.primaryLabel || ''}`
                      : '—'}
                  </span>
                </div>
                {splits.draws && (
                  <div className="ppd-split-box__line">
                    <span className="text-muted">Draws ({splits.draws.games ?? 0})</span>
                    <span className="ppd-split-box__val">
                      {splits.draws.primaryValue != null
                        ? `${splits.draws.primaryValue} ${splits.draws.primaryLabel || ''}`
                        : '—'}
                    </span>
                  </div>
                )}
                <div className="ppd-split-box__line">
                  <span className="text-muted">Losses ({splits.losses?.games ?? 0})</span>
                  <span className="ppd-split-box__val">
                    {splits.losses?.primaryValue != null
                      ? `${splits.losses.primaryValue} ${splits.losses.primaryLabel || ''}`
                      : '—'}
                  </span>
                </div>
              </div>

              <div className="ppd-split-box">
                <span className="ppd-split-box__kicker">Last 3 vs. Season</span>
                <div className="ppd-split-box__line">
                  <span className="text-muted">Last 3</span>
                  <span className="ppd-split-box__val ppd-split-box__val--accent">
                    {splits.last3?.primaryValue != null
                      ? `${splits.last3.primaryValue} ${splits.last3.primaryLabel || ''}`
                      : '—'}
                  </span>
                </div>
                <div className="ppd-split-box__line">
                  <span className="text-muted">Season</span>
                  <span className="ppd-split-box__val">
                    {splits.season?.primaryValue != null
                      ? `${splits.season.primaryValue} ${splits.season.primaryLabel || ''}`
                      : '—'}
                  </span>
                </div>
              </div>
            </div>

            {impactSeries.length >= 2 && (
              <div className="ppd-trend-bar">
                <div>
                  <div className="kicker">Game-by-Game Trend</div>
                  <div className="text-muted" style={{ fontSize: '0.74rem', marginTop: '2px' }}>
                    {profile.gameLogs?.[0]?.impactLabel || 'Game output'} across{' '}
                    {impactSeries.length} appearances vs. season average
                  </div>
                </div>
                <Sparkline
                  data={impactSeries}
                  width={180}
                  height={34}
                  color={CHART_BRAND}
                  referenceValue={splits.season?.avgImpact}
                />
              </div>
            )}

            {bestGame && (
              <div className="ppd-best-game">
                {canJumpToGame && bestGame.gameId ? (
                  <button
                    type="button"
                    className="ppd-best-game__btn"
                    onClick={() => onSelectGame(bestGame.gameId)}
                  >
                    <div>
                      <div
                        className="kicker kicker--accent"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                      >
                        <Award size={12} /> Best Game · {fmtDateShort(bestGame.dateDisplay, bestGame.date)}
                      </div>
                      <div className="ppd-best-game__title">
                        vs. {bestGame.opponent}{' '}
                        {bestGame.scoreDisplay ? `(${bestGame.scoreDisplay})` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span className="ppd-best-game__line">{bestGame.statLine}</span>
                      <ChevronRight size={14} color="var(--coyote-red)" />
                    </div>
                  </button>
                ) : (
                  <>
                    <div>
                      <div
                        className="kicker kicker--accent"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                      >
                        <Award size={12} /> Best Game
                      </div>
                      <div className="ppd-best-game__title">{bestGame.headline}</div>
                    </div>
                  </>
                )}
              </div>
            )}
          </section>

          {/* Season Notes */}
          {notes.length > 0 && (
            <section className="ppd-card" aria-label="Season notes">
              <div className="ppd-card__head">
                <span className="ppd-card__title">Season Notes</span>
                <span className="kicker">Key Takeaways</span>
              </div>
              <ul className="ppd-notes">
                {notes.map((note, idx) => {
                  const isObj = note && typeof note === 'object';
                  return (
                    <li key={isObj ? note.id || note.title || idx : idx} className="ppd-note">
                      <span className="ppd-note__dot" aria-hidden="true" />
                      {isObj ? (
                        <div className="ppd-note__content">
                          <div className="ppd-note__head">
                            <div style={{ minWidth: 0 }}>
                              {note.category && (
                                <span className="ppd-note__cat">{note.category}</span>
                              )}
                              {note.title && <div className="ppd-note__title">{note.title}</div>}
                            </div>
                            {note.metric != null && (
                              <div className="ppd-note__metric-wrap">
                                <span className="ppd-note__metric">{note.metric}</span>
                                {note.metricLabel && (
                                  <span className="ppd-note__metric-label">{note.metricLabel}</span>
                                )}
                              </div>
                            )}
                          </div>
                          {(note.summary || note.body) && (
                            <p className="ppd-note__summary">{note.summary || note.body}</p>
                          )}
                        </div>
                      ) : (
                        <span>{String(note)}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Granular Game-by-Game Log Table */}
          <section className="ppd-card" aria-label="Game by game log">
            <div className="ppd-card__head">
              <div>
                <span className="ppd-card__title">Game-by-Game Log</span>
                {canJumpToGame && logs.length > 0 && (
                  <div className="gdd-box-hint" style={{ marginTop: '2px' }}>
                    Click any row to open the full game box score
                  </div>
                )}
              </div>
              <span className="kicker">
                {logs.length} {resolvedSport === 'wsoc' || resolvedSport === 'wvb' ? 'Matches' : 'Games'}
              </span>
            </div>

            {logs.length === 0 ? (
              <div className="gdd-empty">
                No individual game-by-game appearances recorded for this season selection.
              </div>
            ) : (
              <div className="ppd-log-scroll">
                <table className="ppd-log-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Opponent</th>
                      <th>Res</th>
                      {logCols.map((c) => (
                        <th key={c.key} className="is-num">
                          <StatTerm term={c.label} sport={resolvedSport}>
                            {c.label}
                          </StatTerm>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((g, idx) => {
                      const clickable = canJumpToGame && Boolean(g.gameId);
                      return (
                        <tr
                          key={`${g.gameId || g.date || idx}-${idx}`}
                          className={clickable ? 'is-clickable' : undefined}
                          onClick={clickable ? () => onSelectGame(g.gameId) : undefined}
                        >
                          <td className="font-mono" style={{ color: 'var(--ink-muted)' }}>
                            {fmtDateShort(g.dateDisplay, g.date)}
                          </td>
                          <td>
                            <span className="ppd-log-opp">
                              <span>
                                {g.location === 'away' ? '@ ' : 'vs '}
                                {g.opponentAbbr || g.opponent || 'OPP'}
                              </span>
                              {clickable && (
                                <ChevronRight size={12} color="var(--ink-faint)" aria-hidden="true" />
                              )}
                            </span>
                          </td>
                          <td>
                            {g.result ? (
                              <span className={`result-badge result-badge--${g.result}`}>
                                {g.result}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          {logCols.map((c) => (
                            <td
                              key={c.key}
                              className={`is-num ${c.accent ? 'gdd-cell-edge' : ''}`}
                            >
                              {c.render(g.stats || {})}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
