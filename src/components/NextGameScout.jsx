import React, { useEffect, useState } from 'react';
import {
  Calendar,
  ChevronRight,
  Crosshair,
  MapPin,
  Radio,
  ShieldAlert,
  Swords,
  Tv,
} from 'lucide-react';
import BrandMark from './BrandMark.jsx';
import InsightCard from './InsightCard.jsx';
import PlayerAvatar from './PlayerAvatar.jsx';
import StatTerm from './StatTerm.jsx';
import './NextGameScout.css';

function toNum(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function formatRecordObj(rec) {
  if (!rec) return '';
  if (typeof rec === 'string') {
    const trimmed = rec.trim();
    if (!trimmed || trimmed === '—' || trimmed === '-' || trimmed === '--' || trimmed.toUpperCase() === 'N/A') {
      return '';
    }
    return trimmed;
  }
  if (rec.label) return formatRecordObj(rec.label);
  if (rec.wins !== undefined && rec.losses !== undefined) {
    return `${rec.wins}-${rec.losses}${rec.ties ? `-${rec.ties}` : ''}`;
  }
  return '';
}

function flipLeadingSign(str) {
  const s = String(str || '').trim();
  if (s.startsWith('+')) return `-${s.slice(1)}`;
  if (s.startsWith('-')) return `+${s.slice(1)}`;
  return s;
}

function formatTapeEdgeDelta(formattedDiff, isUsdEdge, isOppEdge, oppAbbr) {
  if (!formattedDiff || formattedDiff === '—') return '';
  if (isUsdEdge) return `USD ${formattedDiff}`;
  if (isOppEdge) return `${oppAbbr} ${flipLeadingSign(formattedDiff)}`;
  return formattedDiff;
}

function OpponentCrest({ src, abbr, name }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);

  const fallback = (abbr || name || 'OPP').slice(0, 4).toUpperCase();

  return (
    <div className="ngs-side__logo" aria-hidden="true">
      {src && !failed ? (
        <img
          src={src}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          onLoad={(e) => {
            if (!e.currentTarget.naturalWidth) setFailed(true);
          }}
        />
      ) : (
        <span className="ngs-side__logo-fallback">{fallback}</span>
      )}
    </div>
  );
}

function FormDots({ form }) {
  const items = Array.isArray(form) ? form.slice(-5) : [];
  if (!items.length) return null;

  return (
    <span className="ngs-form-dots" aria-label="Last 5 games form">
      {items.map((item, idx) => {
        const res = typeof item === 'string' ? item : item?.result || '';
        const code = String(res).trim().toUpperCase().slice(0, 1) || '·';
        const tip =
          typeof item === 'object' && item?.opponent
            ? `${code} ${item.location === 'away' ? '@' : 'vs'} ${item.opponentAbbr || item.opponent}`
            : code;
        return (
          <span
            key={idx}
            className={`ngs-form-dot ${
              code === 'W'
                ? 'ngs-form-dot--W'
                : code === 'L'
                ? 'ngs-form-dot--L'
                : code === 'T' || code === 'D'
                ? 'ngs-form-dot--D'
                : ''
            }`}
            title={tip}
          >
            {code}
          </span>
        );
      })}
    </span>
  );
}

function impactBadgeClass(level) {
  const norm = String(level || '').toLowerCase();
  if (norm === 'high' || norm === 'primary') return 'tag--brand';
  if (norm === 'key') return 'tag--obsidian';
  return 'tag--steel';
}

function formatImpactBadgeLabel(level) {
  const norm = String(level || '').trim().toLowerCase();
  if (!norm) return '';
  if (norm === 'high' || norm === 'primary') return 'Primary Watch';
  if (norm === 'key') return 'Key Contributor';
  if (norm === 'watch') return 'Watch List';
  if (norm.includes('watch')) return String(level).trim();
  return `${String(level).trim()} Watch`;
}

/**
 * Sport-Adaptive Next-Game Matchup Preview.
 *
 * Props:
 * - matchup: output of analyzeNextGameMatchup(sport, dataset, analytics)
 * - sport: 'football' | 'mbb' | 'wbb' | 'wvb' | 'wsoc'
 * - onSelectPlayer?: (playerOrId) => void
 * - onOpenGame?: (gameOrId) => void
 */
export default function NextGameScout({ matchup, sport, onSelectPlayer, onOpenGame }) {
  if (!matchup || !matchup.available) return null;

  const isRival = matchup.mode === 'rival_benchmark';
  const modeLabel =
    matchup.modeLabel || (isRival ? 'RIVAL MATCHUP COMPARISON' : 'NEXT GAME PREVIEW');

  const game = matchup.game || {};
  const usd = matchup.usd || {};
  const opp = matchup.opponent || {};
  const proj = matchup.projection || {};

  const threeWay = sport === 'wsoc' && proj.threeWayProbs ? proj.threeWayProbs : null;
  const rawDrawProb = toNum(threeWay?.draw ?? proj.drawProb);
  const hasDrawProb = sport === 'wsoc' && rawDrawProb !== null && rawDrawProb > 0;
  const drawProb = hasDrawProb ? Math.max(5, Math.min(45, Math.round(rawDrawProb))) : 0;
  const usdWinProb = hasDrawProb
    ? Math.max(
        5,
        Math.min(
          90 - drawProb,
          Math.round(toNum(threeWay?.usdWin ?? proj.usdWinProb) ?? 40)
        )
      )
    : Math.max(5, Math.min(95, Math.round(toNum(proj.usdWinProb) ?? 50)));
  const oppWinProb = hasDrawProb
    ? Math.max(5, 100 - usdWinProb - drawProb)
    : Math.max(5, Math.min(95, 100 - usdWinProb));

  const oppAbbr = opp.abbr || opp.abbreviation || opp.shortName || 'OPP';
  const oppName = opp.name || opp.shortName || 'Opponent';

  const usdRecStr = formatRecordObj(usd.record);
  const usdConfStr = formatRecordObj(usd.conferenceRecord);
  const oppRecStr = formatRecordObj(opp.record);
  const oppConfStr = formatRecordObj(opp.conferenceRecord);

  const tape = Array.isArray(matchup.taleOfTheTape) ? matchup.taleOfTheTape : [];
  const oppPlayers = Array.isArray(matchup.opponentPlayersToWatch)
    ? matchup.opponentPlayersToWatch
    : [];
  const battles = Array.isArray(matchup.keyBattles) ? matchup.keyBattles : [];
  const expectCards = Array.isArray(matchup.whatToExpect) ? matchup.whatToExpect : [];
  const drivers = Array.isArray(proj.modelDrivers) ? proj.modelDrivers : [];

  const h2hMeetings = Array.isArray(matchup.headToHead?.meetings)
    ? matchup.headToHead.meetings
    : Array.isArray(matchup.headToHead)
    ? matchup.headToHead
    : [];

  const locationTag =
    game.location === 'away' ? 'Away' : game.location === 'neutral' ? 'Neutral' : 'Home';

  const projectedMarginStr = (() => {
    const m = toNum(proj.projectedMargin);
    if (m === null) return proj.confidence ? `${proj.confidence} Confidence` : null;
    if (sport === 'wvb') {
      return `Projected Sets · ${proj.confidence || 'Model'}`;
    }
    if (sport === 'wsoc') {
      if (Math.abs(m) < 0.25) return `Tight Match / Draw Watch · ${proj.confidence || 'Model'}`;
      return m > 0
        ? `USD +${m.toFixed(1)} Goals · ${proj.confidence || 'Model'}`
        : `${oppAbbr} +${Math.abs(m).toFixed(1)} Goals · ${proj.confidence || 'Model'}`;
    }
    if (Math.abs(m) < 0.4) return `Pick 'Em · ${proj.confidence || 'Toss-Up'}`;
    return m > 0
      ? `USD +${m.toFixed(1)} · ${proj.confidence || 'Model'}`
      : `${oppAbbr} +${Math.abs(m).toFixed(1)} · ${proj.confidence || 'Model'}`;
  })();

  return (
    <section
      id="next-game-scout"
      className="ngs-wrap"
      aria-labelledby="next-game-scout-heading"
    >
      {/* Section Header */}
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div className="section-header__left">
          <span className="kicker kicker--accent">
            {isRival ? 'Rival Benchmark Comparison' : 'Upcoming Matchup Preview'}
          </span>
          <h2 id="next-game-scout-heading" className="section-title">
            {isRival ? `Rival Comparison · ${oppName}` : `Next Game Preview · ${oppName}`}
          </h2>
        </div>
        <span className="section-header__desc">
          Side-by-side season stats, projected win odds, positional player matchups, and pre-game
          keys.
        </span>
      </div>

      {/* 1. Obsidian Broadcast Matchup Header */}
      <div className="ngs-hero">
        <div className="ngs-hero__topbar">
          <div className="ngs-hero__mode-group">
            <span className={`ngs-mode-badge ${isRival ? 'ngs-mode-badge--rival' : ''}`}>
              <Crosshair size={11} aria-hidden="true" />
              {modeLabel}
            </span>
            <span className="ngs-meta-pill">{locationTag}</span>
            {game.isPostseason && <span className="ngs-meta-pill">Postseason</span>}
            {game.isConference && <span className="ngs-meta-pill">Conference</span>}
            {game.odds?.details && <span className="ngs-meta-pill">Line: {game.odds.details}</span>}
          </div>

          <div className="ngs-hero__schedule">
            {(game.dateDisplay || game.date) && (
              <span className="ngs-hero__schedule-item">
                <Calendar size={12} aria-hidden="true" />
                {game.dateDisplay || String(game.date).slice(0, 10)}
                {game.timeDisplay ? ` · ${game.timeDisplay}` : ''}
              </span>
            )}
            {game.venue && (
              <span className="ngs-hero__schedule-item">
                <MapPin size={12} aria-hidden="true" />
                {game.venue}
              </span>
            )}
            {game.broadcast && (
              <span className="ngs-hero__schedule-item">
                <Tv size={12} aria-hidden="true" />
                {game.broadcast}
              </span>
            )}
          </div>
        </div>

        {/* Team vs Team Broadcast Banner */}
        <div className="ngs-versus">
          {/* USD Coyotes Side */}
          <div className="ngs-side">
            <div className="ngs-side__logo ngs-side__logo--usd">
              <BrandMark variant="paw" height={38} decorative />
            </div>
            <div className="ngs-side__info">
              <span className="ngs-side__kicker ngs-side__kicker--usd">
                {usd.keyRatingLabel && usd.keyRatingValue ? (
                  <>
                    USD ·{' '}
                    <StatTerm term={usd.keyRatingLabel} sport={sport}>
                      {usd.keyRatingLabel}
                    </StatTerm>{' '}
                    {usd.keyRatingValue}
                  </>
                ) : (
                  'South Dakota Coyotes'
                )}
              </span>
              <h3 className="ngs-side__name">{usd.name || 'South Dakota Coyotes'}</h3>
              <div className="ngs-side__record-row">
                {usdRecStr && <strong>{usdRecStr}</strong>}
                {usdConfStr && <span>({usdConfStr} Conf)</span>}
                <FormDots form={usd.recentForm} />
              </div>
            </div>
          </div>

          {/* Center Projection Pill */}
          <div className="ngs-center">
            <span className="ngs-center__vs">
              {game.location === 'away' ? 'AT' : 'VS'} · MODEL PROJECTION
            </span>
            {proj.projectedUsdScore != null && proj.projectedOppScore != null ? (
              <div className="ngs-proj-score" aria-label="Projected score">
                <span className="ngs-proj-score__usd">{proj.projectedUsdScore}</span>
                <span className="ngs-proj-score__dash">–</span>
                <span className="ngs-proj-score__opp">{proj.projectedOppScore}</span>
              </div>
            ) : (
              <div className="ngs-proj-score">
                <span className="ngs-proj-score__usd">USD</span>
                <span className="ngs-proj-score__dash">vs</span>
                <span className="ngs-proj-score__opp">{oppAbbr}</span>
              </div>
            )}
            {projectedMarginStr && <span className="ngs-proj-margin">{projectedMarginStr}</span>}
          </div>

          {/* Opponent Side */}
          <div className="ngs-side ngs-side--opp">
            <div className="ngs-side__info">
              <span className="ngs-side__kicker">
                {opp.conference || 'Opponent'}
                {opp.streak ? ` · Streak ${opp.streak}` : ''}
              </span>
              <h3 className="ngs-side__name">
                {opp.rank ? <span className="ngs-side__rank">#{opp.rank}</span> : null}
                {oppName}
              </h3>
              <div className="ngs-side__record-row">
                <FormDots form={opp.recentForm} />
                {oppConfStr && <span>({oppConfStr} Conf)</span>}
                {oppRecStr && <strong>{oppRecStr}</strong>}
              </div>
            </div>
            <OpponentCrest src={opp.logo} abbr={oppAbbr} name={oppName} />
          </div>
        </div>

        {/* Win Probability Split Track */}
        <div className="ngs-prob">
          <div className="ngs-prob__labels">
            <div className="ngs-prob__team">
              <span className="ngs-prob__pct ngs-prob__pct--usd">{usdWinProb}%</span>
              <span className="ngs-prob__caption">
                USD <StatTerm term="winProb" sport={sport}>Win Prob</StatTerm>
              </span>
            </div>
            {hasDrawProb && (
              <div className="ngs-prob__team">
                <span className="ngs-prob__pct ngs-prob__pct--draw">{drawProb}%</span>
                <span className="ngs-prob__caption">Draw</span>
              </div>
            )}
            <div className="ngs-prob__team">
              <span className="ngs-prob__caption">
                {oppAbbr} <StatTerm term="winProb" sport={sport}>Win Prob</StatTerm>
              </span>
              <span className="ngs-prob__pct">{oppWinProb}%</span>
            </div>
          </div>

          <div
            className="ngs-prob__track"
            role="img"
            aria-label={
              hasDrawProb
                ? `Match probability: South Dakota ${usdWinProb} percent, Draw ${drawProb} percent, ${oppName} ${oppWinProb} percent`
                : `Win probability: South Dakota ${usdWinProb} percent, ${oppName} ${oppWinProb} percent`
            }
          >
            <div className="ngs-prob__fill-usd" style={{ width: `${usdWinProb}%` }} />
            {hasDrawProb && (
              <div className="ngs-prob__fill-draw" style={{ width: `${drawProb}%` }} />
            )}
            <div className="ngs-prob__fill-opp" style={{ width: `${oppWinProb}%` }} />
          </div>

          {drivers.length > 0 && (
            <div className="ngs-prob__drivers">
              {drivers.slice(0, 4).map((d, idx) => (
                <span
                  key={idx}
                  className={`ngs-driver-chip ${
                    d.edge === 'usd' ? 'ngs-driver-chip--usd' : ''
                  }`}
                >
                  <Radio size={10} aria-hidden="true" />
                  <span>{d.label}:</span>
                  <strong>{d.impact}</strong>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 2. Tale of the Tape + Key Head-to-Head Matchups */}
      {(tape.length > 0 || battles.length > 0) && (
        <div className="ngs-split-layout">
          {/* Tale of the Tape */}
          {tape.length > 0 && (
            <div className="ngs-panel">
              <div className="ngs-panel__head">
                <div>
                  <span className="kicker kicker--accent">Team Stats Comparison</span>
                  <h3 className="ngs-panel__title">Tale of the Tape</h3>
                  <p className="panel__subtitle">
                    Season averages side by side — highlighted values show the statistical edge.
                  </p>
                </div>
                <span className="tag tag--steel">Season Averages</span>
              </div>

              <div className="ngs-tape-head">
                <span style={{ color: 'var(--coyote-red)' }}>USD</span>
                <span style={{ textAlign: 'center' }}>Metric &amp; Edge</span>
                <span style={{ textAlign: 'right' }}>{oppAbbr}</span>
              </div>

              <div>
                {tape.map((row) => {
                  const uNum = toNum(row.usdValue);
                  const oNum = toNum(row.oppValue);
                  const maxVal = Math.max(
                    uNum !== null ? Math.abs(uNum) : 0,
                    oNum !== null ? Math.abs(oNum) : 0,
                    0.001
                  );
                  const uPct = uNum !== null ? Math.min(100, (Math.abs(uNum) / maxVal) * 100) : 0;
                  const oPct = oNum !== null ? Math.min(100, (Math.abs(oNum) / maxVal) * 100) : 0;
                  const isUsdEdge = row.edge === 'usd';
                  const isOppEdge = row.edge === 'opp';

                  return (
                    <div key={row.id || row.label} className="ngs-tape-row">
                      <div className="ngs-tape-row__top">
                        <span
                          className={`ngs-tape-row__val ${
                            isUsdEdge ? 'ngs-tape-row__val--edge-usd' : ''
                          }`}
                        >
                          {row.usdFormatted ?? '—'}
                        </span>

                        <div className="ngs-tape-row__mid">
                          <span className="ngs-tape-row__label">
                            <StatTerm term={row.id || row.label} sport={sport}>
                              {row.label}
                            </StatTerm>
                          </span>
                          {row.formattedDiff && row.formattedDiff !== '—' && (
                            <span
                              className={`ngs-tape-row__delta ${
                                isUsdEdge ? 'ngs-tape-row__delta--usd' : ''
                              }`}
                            >
                              {formatTapeEdgeDelta(row.formattedDiff, isUsdEdge, isOppEdge, oppAbbr)}
                            </span>
                          )}
                        </div>

                        <span
                          className={`ngs-tape-row__val ngs-tape-row__val--opp ${
                            isOppEdge ? 'ngs-tape-row__val--edge-opp' : ''
                          }`}
                        >
                          {row.oppFormatted ?? '—'}
                        </span>
                      </div>

                      <div className="ngs-tape-row__track">
                        <div className="ngs-tape-row__bar-left">
                          <div
                            style={{
                              width: `${uPct}%`,
                              background: isUsdEdge ? 'var(--coyote-red)' : 'rgba(173,0,0,0.45)',
                            }}
                          />
                        </div>
                        <div className="ngs-tape-row__bar-right">
                          <div
                            style={{
                              width: `${oPct}%`,
                              background: isOppEdge ? 'var(--pewter-dark)' : 'var(--pewter-silver)',
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Key Head-to-Head Player Matchups */}
          {battles.length > 0 && (
            <div className="ngs-panel">
              <div className="ngs-panel__head">
                <div>
                  <span className="kicker">Positional Matchups</span>
                  <h3 className="ngs-panel__title">Key Player Matchups</h3>
                  <p className="panel__subtitle">
                    Head-to-head comparison of leading players at matching positions.
                  </p>
                </div>
                <Swords size={16} color="var(--coyote-red)" aria-hidden="true" />
              </div>

              <div className="ngs-battles-list">
                {battles.map((b, idx) => {
                  const uP = b.usdPlayer || {};
                  const oP = b.oppPlayer || {};
                  const canSelectUsd = typeof onSelectPlayer === 'function' && (uP.id || uP.name);

                  return (
                    <div key={b.title || idx} className="ngs-battle">
                      <div className="ngs-battle__head">
                        <div>
                          <div className="ngs-battle__title">{b.title}</div>
                          {b.subtitle && (
                            <div className="kicker" style={{ fontSize: '0.62rem', marginTop: '2px' }}>
                              {b.subtitle}
                            </div>
                          )}
                        </div>
                        {b.edgeLabel && (
                          <span
                            className={`tag ${
                              String(b.edgeLabel).toUpperCase().includes('USD')
                                ? 'tag--brand'
                                : 'tag--steel'
                            }`}
                          >
                            {b.edgeLabel}
                          </span>
                        )}
                      </div>

                      <div className="ngs-battle__pair">
                        {canSelectUsd ? (
                          <button
                            type="button"
                            className="ngs-battle__player ngs-battle__player--clickable"
                            onClick={() => onSelectPlayer(uP)}
                            title={`Open ${uP.name} player profile`}
                          >
                            <PlayerAvatar
                              src={uP.headshot}
                              name={uP.name}
                              jersey={uP.jersey}
                              size={44}
                              team="usd"
                            />
                            <div className="ngs-battle__player-meta">
                              <div className="ngs-battle__player-name">
                                {uP.name || 'USD Starter'}
                              </div>
                              <div className="ngs-battle__player-pos">
                                USD · {uP.position || 'Starter'}
                                {uP.jersey ? ` #${String(uP.jersey).replace(/^#/, '')}` : ''}
                              </div>
                              {uP.statLine && (
                                <div className="ngs-battle__player-stat">{uP.statLine}</div>
                              )}
                            </div>
                          </button>
                        ) : (
                          <div className="ngs-battle__player">
                            <PlayerAvatar
                              src={uP.headshot}
                              name={uP.name}
                              jersey={uP.jersey}
                              size={44}
                              team="usd"
                            />
                            <div className="ngs-battle__player-meta">
                              <div className="ngs-battle__player-name">
                                {uP.name || 'USD Starter'}
                              </div>
                              <div className="ngs-battle__player-pos">
                                USD · {uP.position || 'Starter'}
                              </div>
                              {uP.statLine && (
                                <div className="ngs-battle__player-stat">{uP.statLine}</div>
                              )}
                            </div>
                          </div>
                        )}

                        <span className="ngs-battle__vs-pill">VS</span>

                        <div className="ngs-battle__player ngs-battle__player--opp">
                          <PlayerAvatar
                            src={oP.headshot}
                            name={oP.name}
                            jersey={oP.jersey}
                            size={44}
                            team="opp"
                          />
                          <div className="ngs-battle__player-meta">
                            <div className="ngs-battle__player-name">{oP.name || 'Opp Starter'}</div>
                            <div className="ngs-battle__player-pos">
                              {oppAbbr} · {oP.position || 'Key Player'}
                              {oP.jersey ? ` #${String(oP.jersey).replace(/^#/, '')}` : ''}
                            </div>
                            {oP.statLine && (
                              <div className="ngs-battle__player-stat">{oP.statLine}</div>
                            )}
                          </div>
                        </div>
                      </div>

                      {b.analysis && <p className="ngs-battle__analysis">{b.analysis}</p>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. Opponent Roster — Players to Watch */}
      {oppPlayers.length > 0 && (
        <div>
          <div className="row-between" style={{ marginBottom: '12px' }}>
            <div>
              <span className="kicker">Opponent Roster</span>
              <h3 className="panel__title" style={{ marginTop: '2px' }}>
                {oppName} — Players to Watch
              </h3>
              <p className="panel__subtitle">
                Leading contributors on the opposing roster based on current season production.
              </p>
            </div>
            <span className="tag tag--steel">
              <ShieldAlert size={11} /> Top {Math.min(oppPlayers.length, 6)} Players
            </span>
          </div>

          <div className="ngs-opp-grid">
            {oppPlayers.slice(0, 6).map((p, idx) => {
              const isHigh = String(p.threatLevel || '').toLowerCase() === 'high';
              const bioBits = [
                p.position,
                p.jersey ? `#${String(p.jersey).replace(/^#/, '')}` : null,
                p.year,
                p.height,
              ].filter(Boolean);

              return (
                <article
                  key={p.id || p.name || idx}
                  className={`ngs-scout-card ${isHigh ? 'ngs-scout-card--high' : ''}`}
                >
                  <div className="ngs-scout-card__top">
                    <PlayerAvatar
                      src={p.headshot}
                      name={p.name}
                      jersey={p.jersey}
                      size={48}
                      team="opp"
                    />
                    <div className="ngs-scout-card__head">
                      <div className="ngs-scout-card__badges">
                        {p.threatLevel && (
                          <span className={`tag ${impactBadgeClass(p.threatLevel)}`}>
                            {formatImpactBadgeLabel(p.threatLevel)}
                          </span>
                        )}
                        {p.roleTag && <span className="tag">{p.roleTag}</span>}
                      </div>
                      <h4 className="ngs-scout-card__name" title={p.name}>
                        {p.name}
                      </h4>
                      {bioBits.length > 0 && (
                        <div className="ngs-scout-card__bio">{bioBits.join(' · ')}</div>
                      )}
                    </div>
                  </div>

                  <div className="ngs-scout-card__headline">
                    <span className="ngs-scout-card__primary-label">
                      <StatTerm term={p.primaryStatLabel || 'Impact'} sport={sport}>
                        {p.primaryStatLabel || 'Impact'}
                      </StatTerm>
                    </span>
                    <span className="ngs-scout-card__primary-val">
                      {p.primaryStatValue ?? '—'}
                    </span>
                  </div>

                  {Array.isArray(p.secondaryStats) && p.secondaryStats.length > 0 && (
                    <div className="ngs-scout-card__stats">
                      {p.secondaryStats.slice(0, 3).map((s, sIdx) => (
                        <div key={s.label || sIdx} className="ngs-scout-stat">
                          <span className="ngs-scout-stat__label">
                            <StatTerm term={s.label} sport={sport}>
                              {s.label}
                            </StatTerm>
                          </span>
                          <span className="ngs-scout-stat__val">{s.value}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {p.scoutingNote && <p className="ngs-scout-card__note">{p.scoutingNote}</p>}
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. Pre-Game Keys — What to Watch */}
      {expectCards.length > 0 && (
        <div>
          <div className="row-between" style={{ marginBottom: '12px' }}>
            <div>
              <span className="kicker kicker--accent">Pre-Game Outlook</span>
              <h3 className="panel__title" style={{ marginTop: '2px' }}>
                What to Watch
              </h3>
              <p className="panel__subtitle">
                Key statistical advantages and risks most likely to decide this matchup.
              </p>
            </div>
            <span className="kicker">{expectCards.length} Key Factors</span>
          </div>

          <div className="ngs-expect-grid">
            {expectCards.slice(0, 6).map((card, idx) => (
              <InsightCard
                key={card.id || card.title || idx}
                sport={sport}
                category={card.category}
                tone={card.tone || 'brand'}
                title={card.title}
                metric={card.metric}
                metricLabel={card.metricLabel}
                summary={card.summary}
                evidence={card.keyStat || card.evidence}
              />
            ))}
          </div>
        </div>
      )}

      {/* 5. Recent Head-to-Head Meetings (when present) */}
      {h2hMeetings.length > 0 && (
        <div className="ngs-h2h-strip">
          <div>
            <span className="kicker">Recent Series History</span>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, marginTop: '2px' }}>
              {matchup.headToHead?.recordLabel
                ? `${matchup.headToHead.recordLabel} vs. ${oppName}`
                : `Recent meetings vs. ${oppName}`}
            </div>
          </div>

          <div className="ngs-h2h-games">
            {h2hMeetings.slice(0, 4).map((m, idx) => {
              const clickable = typeof onOpenGame === 'function' && Boolean(m.gameId || m.id || m.date);
              const inner = (
                <>
                  {m.result && (
                    <span className={`result-badge result-badge--${m.result}`}>{m.result}</span>
                  )}
                  <span>{m.dateDisplay || (m.date ? String(m.date).slice(0, 10) : m.season || 'Prior')}</span>
                  <strong>
                    {m.usdScore ?? '—'}–{m.oppScore ?? '—'}
                  </strong>
                  {clickable && <ChevronRight size={12} color="var(--ink-muted)" />}
                </>
              );

              if (clickable) {
                return (
                  <button
                    key={m.gameId || m.id || m.date || idx}
                    type="button"
                    className="ngs-h2h-chip"
                    onClick={() =>
                      onOpenGame(m.gameId || m.id || { date: m.date, opponent: oppName, season: m.season })
                    }
                  >
                    {inner}
                  </button>
                );
              }
              return (
                <span key={idx} className="ngs-h2h-chip">
                  {inner}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
