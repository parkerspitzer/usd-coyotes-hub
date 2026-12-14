import { useMemo, useState } from 'react';
import Sparkline from '../charts/Sparkline.jsx';
import TrendLineChart from '../charts/TrendLineChart.jsx';
import ShareCards from './ShareCards.jsx';
import { buildRisers } from '../../analytics/charlieTrends.js';
import { deriveSeasonDesk, scoringRun } from '../../analytics/charlieBasketball.js';
import { leagueOpenerText } from '../../analytics/contestLabel.js';
import './season.css';

function signed(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  if (n > 0) return `+${n}`;
  return String(n);
}

function ratePair(recent, season, digits = 1) {
  if (recent == null || season == null) return '—';
  return `${Number(recent).toFixed(digits)} vs ${Number(season).toFixed(digits)}`;
}

function Signal({ value }) {
  if (value > 0) return <span className="desk-signal desk-signal--up">Up</span>;
  if (value < 0) return <span className="desk-signal desk-signal--down">Down</span>;
  return <span className="desk-signal">Even</span>;
}

function SplitTile({ label, split }) {
  if (!split) return null;
  return (
    <article className="desk-split">
      <span className="kicker">{label}</span>
      <strong>{split.label}</strong>
      <span>
        {split.ppg} scored · {split.opp} allowed
      </span>
      <span>{signed(split.margin)} per game</span>
    </article>
  );
}

export default function BasketballSeason({
  side = 'men',
  seasonKey,
  activeSeason,
  seasonFile,
  gamelogs,
  cards = [],
  siteGames = [],
}) {
  const [picked, setPicked] = useState(null);
  const desk = useMemo(() => (seasonFile ? deriveSeasonDesk(seasonFile, { side }) : null), [seasonFile, side]);
  const trends = useMemo(() => (gamelogs ? buildRisers(gamelogs) : null), [gamelogs]);
  const run = useMemo(() => (side === 'men' ? scoringRun(gamelogs) : null), [gamelogs, side]);

  if (activeSeason && seasonKey && String(activeSeason) !== String(seasonKey)) {
    return (
      <section className="desk">
        <p className="desk-block__note">
          The season desk is the {seasonKey} goyotes.com file. Switch the season control to {seasonKey} to open it.
        </p>
      </section>
    );
  }

  if (!desk || !trends) {
    return (
      <section className="desk">
        <p className="desk-block__note">Season desk files are not available yet.</p>
      </section>
    );
  }

  const opener = leagueOpenerText(siteGames, seasonFile?.games, 'Summit');
  const labeled = trends.labeled;
  const focus = labeled.find((row) => row.name === picked) || labeled[0] || null;
  const chartRows = desk.games.map((game) => ({
    label: game.short || game.label,
    usd: game.roll3For,
    opp: game.roll3Against,
  }));
  const teamLabel = side === 'women' ? "Women's basketball" : "Men's basketball";
  const sources = desk.sources || {};

  return (
    <div className="desk">
      <header className="desk__intro">
        <span className="kicker">Season desk · {teamLabel}</span>
        <h2 className="desk__title">{desk.record?.overall || '—'} overall</h2>
        <p className="desk__lede">
          {desk.confPlayed > 0
            ? `${desk.record?.conference || desk.confPlayed} Summit.`
            : `${opener || 'Summit play has not started'}.`}{' '}
          Home {desk.record?.home || '—'}, away {desk.record?.away || '—'}, neutral {desk.record?.neutral || '—'}.
          Streak {desk.record?.streak || '—'}.
          {desk.updated ? ` Goyotes file ${desk.updated}.` : ''}
        </p>
      </header>

      <section className="desk-block" aria-labelledby="desk-splits-title">
        <div className="desk-block__head">
          <h3 id="desk-splits-title" className="panel__title">
            Splits
          </h3>
          <p className="desk-block__note">
            Records and scoring from final goyotes.com games
            {desk.margins.rebounding != null ? ` · rebound margin ${signed(desk.margins.rebounding)}` : ''}.
          </p>
        </div>
        {side === 'men' && (
          <p className="desk-callout">
            <strong>
              {desk.boards.won.label} when winning the rebounding battle, {desk.boards.lost.label} when not.
            </strong>{' '}
            {desk.boards.tied ? `Tied on the glass ${desk.boards.tied.label}. ` : ''}
            {desk.boards.decided} games with a rebound line in the box score.
          </p>
        )}
        {side === 'women' && (
          <p className="desk-callout">
            <strong>
              {desk.under60.held.label} when holding opponents under 60, {desk.under60.reached.label} when they reach 60.
            </strong>{' '}
            Counted from final scores on goyotes.com.
          </p>
        )}
        <div className="desk-splits">
          <SplitTile label="Home" split={desk.splits.home} />
          <SplitTile label="Away" split={desk.splits.away} />
          <SplitTile label="Neutral" split={desk.splits.neutral} />
          <SplitTile label="Nonconference" split={desk.splits.nonconference} />
          {desk.splits.summit ? (
            <SplitTile label="Summit" split={desk.splits.summit} />
          ) : (
            <article className="desk-split desk-split--wait">
              <span className="kicker">Summit</span>
              <strong>Not yet</strong>
              <span>{opener || 'League games have not started.'}</span>
              <span>The Summit split switches on after the first league game.</span>
            </article>
          )}
        </div>
      </section>

      <section className="desk-block" aria-labelledby="desk-trend-title">
        <div className="desk-block__head">
          <h3 id="desk-trend-title" className="panel__title">
            Points, rolling 3-game average
          </h3>
        </div>
        <div className="desk-chart-scroll">
          <div className="desk-chart-scroll__inner">
            <TrendLineChart
              data={chartRows}
              xKey="label"
              series={[
                { key: 'usd', label: 'USD', color: 'var(--coyote-red)', area: true },
                { key: 'opp', label: 'Opponents', color: 'var(--pewter-mid, #6e737b)' },
              ]}
              yLabel="Points"
              height={260}
            />
          </div>
        </div>
      </section>

      {(run || desk.stories.length > 0 || desk.notes?.returning) && (
        <section className="desk-block" aria-labelledby="desk-stories-title">
          <div className="desk-block__head">
            <h3 id="desk-stories-title" className="panel__title">
              Storylines
            </h3>
          </div>
          <ul className="desk-stories">
            {run && (
              <li>
                <span className="kicker">{run.name}</span>
                <strong>{run.title}</strong>
                <p>{run.detail} Source: goyotes.com box scores.</p>
              </li>
            )}
            {desk.stories.map((story) => (
              <li key={story.lead}>
                <span className="kicker">{story.lead}</span>
                <strong>{story.title}</strong>
                {story.detail ? <p>{story.detail}</p> : null}
              </li>
            ))}
            {desk.notes?.returning?.scoring_pct != null && (
              <li>
                <span className="kicker">Returning</span>
                <strong>
                  {desk.notes.returning.scoring_pct}% of last season&apos;s scoring and{' '}
                  {desk.notes.returning.rebounding_pct}% of its rebounding returned.
                </strong>
                <p>
                  {desk.notes.returning.leader}.{' '}
                  {desk.notes.returning.source ? (
                    <a href={desk.notes.returning.source}>Source</a>
                  ) : null}
                </p>
              </li>
            )}
            {desk.notes?.preseason?.text && (
              <li>
                <span className="kicker">Preseason</span>
                <strong>{desk.notes.preseason.text}</strong>
                {desk.notes.preseason.source ? (
                  <p>
                    <a href={desk.notes.preseason.source}>Source</a>
                  </p>
                ) : null}
              </li>
            )}
          </ul>
        </section>
      )}

      <section className="desk-block" aria-labelledby="desk-risers-title">
        <div className="desk-block__head">
          <h3 id="desk-risers-title" className="panel__title">
            Risers &amp; Fallers
          </h3>
          <p className="desk-block__note">{trends.sampleCaveat}</p>
        </div>
        <p className="desk-rule">
          Labeled players have at least {trends.rule.minMpg} minutes per game and at least {trends.rule.minGp} games.
          Last {trends.rule.window} appearances versus the season rate. A per-40 signal moves at{' '}
          {Math.round(trends.rule.relMove * 100)}% and at least {trends.rule.absMove.toFixed(1)} per 40. True shooting
          moves at {trends.rule.tsMove} percentage points. Rising or Cooling needs a net of {trends.rule.netFlag}{' '}
          signals. {trends.players.length - labeled.length} other players are logged and not labeled.
          {!trends.checkOk ? ` Game logs and season totals disagree: ${JSON.stringify(trends.check)}.` : ' Game logs match goyotes.com season totals.'}
        </p>
        <div className="desk-risers">
          <div className="desk-risers__head" aria-hidden="true">
            <span>Player</span>
            <span>Last 5</span>
            <span>PTS/40</span>
            <span>REB/40</span>
            <span>AST/40</span>
            <span>TS%</span>
            <span>Rolling 5</span>
          </div>
          {labeled.map((row) => (
            <button
              key={row.name}
              type="button"
              className={`desk-risers__row ${focus?.name === row.name ? 'desk-risers__row--on' : ''}`}
              onClick={() => setPicked(row.name)}
            >
              <span className="desk-risers__who">
                <span className={`desk-status desk-status--${row.status.toLowerCase()}`}>{row.status}</span>
                <strong>
                  {row.name}
                  {row.num ? ` #${row.num}` : ''}
                </strong>
                <span>{row.season.mpg} MPG</span>
              </span>
              <span className="desk-risers__last">{row.lastGames.join(' · ')}</span>
              <span data-label="PTS/40">
                <Signal value={row.signals.pts40} /> {ratePair(row.last5.pts40, row.season.pts40)}
              </span>
              <span data-label="REB/40">
                <Signal value={row.signals.reb40} /> {ratePair(row.last5.reb40, row.season.reb40)}
              </span>
              <span data-label="AST/40">
                <Signal value={row.signals.ast40} /> {ratePair(row.last5.ast40, row.season.ast40)}
              </span>
              <span data-label="TS%">
                <Signal value={row.signals.ts} /> {ratePair(row.last5.ts, row.season.ts)}
              </span>
              <span className="desk-risers__spark">
                <Sparkline data={row.roll.map((point) => point.roll5)} width={96} height={28} />
              </span>
            </button>
          ))}
        </div>
        {focus && (
          <p className="desk-block__note">
            {focus.name}: last {trends.rule.window} games average {focus.last5.ppg} points, season {focus.season.ppg}.
            The sparkline is the rolling {trends.rule.window}-game scoring average.
          </p>
        )}
      </section>

      {desk.standings.length > 0 && (
        <section className="desk-block" aria-labelledby="desk-standings-title">
          <div className="desk-block__head">
            <h3 id="desk-standings-title" className="panel__title">
              Summit League standings
            </h3>
            <p className="desk-block__note">
              {desk.confPlayed === 0
                ? `${opener || 'League play has not started.'} No league games yet, so this is the league's listed order, not a rank.`
                : 'Conference records from thesummitleague.org.'}
            </p>
          </div>
          <div className="desk-table-wrap">
            <table className="desk-table">
              <thead>
                <tr>
                  <th scope="col">School</th>
                  <th scope="col">Summit</th>
                  <th scope="col">Overall</th>
                  <th scope="col">Home</th>
                  <th scope="col">Away</th>
                  <th scope="col">Streak</th>
                </tr>
              </thead>
              <tbody>
                {desk.standings.map((row) => (
                  <tr key={row.team} className={row.team === 'South Dakota' ? 'desk-table__us' : undefined}>
                    <th scope="row">{row.team}</th>
                    <td>{row.conf}</td>
                    <td>{row.overall}</td>
                    <td>{row.home}</td>
                    <td>{row.away}</td>
                    <td>{row.streak}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <ShareCards cards={cards} />

      <p className="desk-sources">
        Numbers in this desk come from the nightly goyotes.com files
        {sources.schedule ? (
          <>
            {' '}
            · <a href={sources.schedule}>schedule</a>
          </>
        ) : null}
        {sources.cumulative_stats ? (
          <>
            {' '}
            · <a href={sources.cumulative_stats}>season stats</a>
          </>
        ) : null}
        {sources.standings ? (
          <>
            {' '}
            · <a href={sources.standings}>standings</a>
          </>
        ) : null}
        . The rest of this sport view still uses the site pipeline.
      </p>
    </div>
  );
}
