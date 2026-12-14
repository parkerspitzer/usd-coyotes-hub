import { useMemo } from 'react';
import TrendLineChart from '../charts/TrendLineChart.jsx';
import ShareCards from './ShareCards.jsx';
import { pythonRound } from '../../analytics/charlieTrends.js';
import { formatCentralDate } from '../../analytics/centralTime.js';
import './season.css';

function block(games) {
  if (!games.length) return null;
  const wins = games.filter((game) => game.result === 'W').length;
  const losses = games.filter((game) => game.result === 'L').length;
  const scored = pythonRound(games.reduce((sum, game) => sum + Number(game.usdScore || 0), 0) / games.length, 1);
  const allowed = pythonRound(games.reduce((sum, game) => sum + Number(game.oppScore || 0), 0) / games.length, 1);
  return { label: `${wins}-${losses}`, games: games.length, scored, allowed };
}

function siteSplits(games) {
  const finals = (games || []).filter(
    (game) => game?.completed && game.usdScore != null && game.oppScore != null
  );
  return {
    home: block(finals.filter((game) => game.location === 'home')),
    away: block(finals.filter((game) => game.location === 'away')),
    games: finals,
  };
}

export default function FootballSeason({ activeSeason, football, cards = [], siteGames = [] }) {
  const splits = useMemo(() => siteSplits(siteGames), [siteGames]);
  const seasonKey = football?.meta?.season || '2026';

  if (activeSeason && String(activeSeason) !== String(seasonKey)) {
    return (
      <section className="desk">
        <p className="desk-block__note">
          The playoff desk covers the {seasonKey} season. Switch the season control to {seasonKey}.
        </p>
      </section>
    );
  }

  if (!football?.playoff) {
    return (
      <section className="desk">
        <p className="desk-block__note">Football playoff file is not available yet.</p>
      </section>
    );
  }

  const { playoff, storylines = [], meta } = football;
  const path = Array.isArray(playoff.path) ? playoff.path : [];
  const next = playoff.next || null;
  const chart = splits.games.map((game) => ({
    label: formatCentralDate(game.date, game.dateDisplay),
    scored: game.usdScore,
    allowed: game.oppScore,
  }));

  return (
    <div className="desk">
      <header className="desk__intro">
        <span className="kicker">FCS playoffs · {meta?.asOf ? `as of ${meta.asOf}` : seasonKey}</span>
        <h2 className="desk__title">{next ? `Next: ${next.round}` : 'Playoff path'}</h2>
        {next && (
          <p className="desk__lede">
            No. {next.usdSeed} South Dakota at No. {next.opponentSeed} {next.opponent},{' '}
            {next.dow ? `${next.dow} ` : ''}
            {next.date ? formatCentralDate(next.date) : ''}
            {next.time_ct ? `, ${next.time_ct}` : ''}
            {next.tv ? ` on ${next.tv}` : ''}. {next.venue ? `${next.venue}.` : ''}
          </p>
        )}
      </header>

      <section className="desk-block" aria-labelledby="desk-path-title">
        <div className="desk-block__head">
          <h3 id="desk-path-title" className="panel__title">
            Playoff path
          </h3>
        </div>
        <ol className="desk-path">
          {path.map((node) => (
            <li key={node.id || node.round} className={`desk-path__node desk-path__node--${node.status || 'pending'}`}>
              <span className="kicker">{node.round}</span>
              <strong>{node.detail}</strong>
              {node.date && node.status !== 'bye' ? (
                <span>
                  {formatCentralDate(node.date)}
                  {node.time_ct ? ` · ${node.time_ct}` : ''}
                  {node.tv ? ` · ${node.tv}` : ''}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
        {Array.isArray(playoff.roundNotes) && playoff.roundNotes.length > 0 && (
          <ul className="desk-stories">
            {playoff.roundNotes.map((note) => (
              <li key={note.title}>
                <span className="kicker">{note.lead}</span>
                <strong>{note.title}</strong>
                {note.detail ? <p>{note.detail}</p> : null}
                {note.source ? (
                  <p>
                    <a href={note.source}>Source</a>
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="desk-block" aria-labelledby="desk-fb-splits-title">
        <div className="desk-block__head">
          <h3 id="desk-fb-splits-title" className="panel__title">
            Dome vs road
          </h3>
          <p className="desk-block__note">
            Computed from final scores in the {seasonKey} season file. Home and away points per game update when that
            file does.
          </p>
        </div>
        <div className="desk-splits">
          {splits.home && (
            <article className="desk-split">
              <span className="kicker">DakotaDome</span>
              <strong>{splits.home.label}</strong>
              <span>{splits.home.scored} scored</span>
              <span>{splits.home.allowed} allowed</span>
            </article>
          )}
          {splits.away && (
            <article className="desk-split">
              <span className="kicker">Away</span>
              <strong>{splits.away.label}</strong>
              <span>{splits.away.scored} scored</span>
              <span>{splits.away.allowed} allowed</span>
            </article>
          )}
        </div>
        {chart.length > 0 && (
          <div className="desk-chart-scroll">
            <div className="desk-chart-scroll__inner">
              <TrendLineChart
                data={chart}
                xKey="label"
                series={[
                  { key: 'scored', label: 'USD points', color: 'var(--coyote-red)', area: true },
                  { key: 'allowed', label: 'Opponent points', color: 'var(--pewter-mid, #6e737b)' },
                ]}
                yLabel="Points"
                height={240}
              />
            </div>
          </div>
        )}
      </section>

      {storylines.length > 0 && (
        <section className="desk-block" aria-labelledby="desk-fb-stories-title">
          <div className="desk-block__head">
            <h3 id="desk-fb-stories-title" className="panel__title">
              Storylines
            </h3>
            <p className="desk-block__note">Dated notes from the season dashboard. Each one keeps its source.</p>
          </div>
          <ul className="desk-stories">
            {storylines.map((story) => (
              <li key={story.title}>
                <span className="kicker">
                  {story.lead}
                  {story.asOf ? ` · ${story.asOf}` : ''}
                </span>
                <strong>{story.title}</strong>
                {story.detail ? <p>{story.detail}</p> : null}
                {story.source ? (
                  <p>
                    <a href={story.source}>Source</a>
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      )}

      <ShareCards cards={cards} title="Football share cards" />

      {Array.isArray(meta?.sources) && meta.sources.length > 0 && (
        <p className="desk-sources">
          {meta.sources.map((url) => {
            let host = url;
            try {
              host = new URL(url).hostname.replace(/^www\./, '');
            } catch {
              host = 'source';
            }
            return (
              <a key={url} href={url} title={url}>
                {host}
              </a>
            );
          })}
        </p>
      )}
    </div>
  );
}
