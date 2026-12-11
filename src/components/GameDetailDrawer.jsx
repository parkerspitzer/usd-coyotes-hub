import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Calendar,
  ChevronRight,
  MapPin,
  Users,
  X,
} from 'lucide-react';
import BrandMark from './BrandMark.jsx';
import PlayerAvatar from './PlayerAvatar.jsx';
import StatTerm from './StatTerm.jsx';
import './GameDetailDrawer.css';

function toFiniteNumber(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function fmtPct(v) {
  const n = toFiniteNumber(v);
  if (n === null) return '—';
  return n <= 1.001 && n >= -1.001 ? `${(n * 100).toFixed(1)}%` : `${n.toFixed(1)}%`;
}

function fmtHit(v) {
  const n = toFiniteNumber(v);
  if (n === null) return '—';
  if (n >= 0 && n < 1) return `.${String(Math.round(n * 1000)).padStart(3, '0')}`;
  return n.toFixed(3);
}

function fmtInt(v) {
  const n = toFiniteNumber(v);
  if (n === null) return '—';
  return Math.round(n).toLocaleString();
}

function fmtDec(v, d = 1) {
  const n = toFiniteNumber(v);
  if (n === null) return '—';
  return n.toFixed(d);
}

function fmtRate(conv, att) {
  const c = toFiniteNumber(conv);
  const a = toFiniteNumber(att);
  if (c === null || a === null) return '—';
  return `${c}/${a}`;
}

function OpponentLogo({ src, abbr, name }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);

  const fallbackText = (abbr || name || 'OPP').slice(0, 4).toUpperCase();

  return (
    <div className="gdd-team__logo-wrap" aria-hidden="true">
      {src && !failed ? (
        <img
          src={src}
          alt=""
          className="gdd-team__logo-img"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          onLoad={(e) => {
            if (!e.currentTarget.naturalWidth) setFailed(true);
          }}
        />
      ) : (
        <span className="gdd-team__logo-fallback">{fallbackText}</span>
      )}
    </div>
  );
}

function buildComparisonRows(sport, usd, opp) {
  if (!usd && !opp) return [];
  const u = usd || {};
  const o = opp || {};

  if (sport === 'football') {
    return [
      { label: 'Total Yards', uVal: u.totalYards, oVal: o.totalYards, fmt: fmtInt },
      { label: 'Pass Yards', uVal: u.passYards, oVal: o.passYards, fmt: fmtInt },
      { label: 'Rush Yards', uVal: u.rushYards, oVal: o.rushYards, fmt: fmtInt },
      { label: 'First Downs', uVal: u.firstDowns, oVal: o.firstDowns, fmt: fmtInt },
      {
        label: '3rd Down',
        uVal: u.thirdDownAtt ? u.thirdDownConv / u.thirdDownAtt : null,
        oVal: o.thirdDownAtt ? o.thirdDownConv / o.thirdDownAtt : null,
        uText: fmtRate(u.thirdDownConv, u.thirdDownAtt),
        oText: fmtRate(o.thirdDownConv, o.thirdDownAtt),
      },
      {
        label: 'Red Zone',
        uVal: u.redZoneAtt ? u.redZoneScores / u.redZoneAtt : null,
        oVal: o.redZoneAtt ? o.redZoneScores / o.redZoneAtt : null,
        uText: fmtRate(u.redZoneScores, u.redZoneAtt),
        oText: fmtRate(o.redZoneScores, o.redZoneAtt),
      },
      { label: 'Turnovers', uVal: u.turnovers, oVal: o.turnovers, fmt: fmtInt, lowerBetter: true },
      { label: 'Sacks', uVal: u.sacks, oVal: o.sacks, fmt: fmtInt },
      { label: 'Penalty Yards', uVal: u.penaltyYards, oVal: o.penaltyYards, fmt: fmtInt, lowerBetter: true },
      {
        label: 'Possession',
        uVal: u.possessionSeconds,
        oVal: o.possessionSeconds,
        uText: u.possessionDisplay || '—',
        oText: o.possessionDisplay || '—',
      },
    ].filter((r) => r.uVal != null || r.oVal != null);
  }

  if (sport === 'mbb' || sport === 'wbb') {
    return [
      {
        label: 'Field Goals',
        uVal: u.fgPct ?? (u.fga ? u.fgm / u.fga : null),
        oVal: o.fgPct ?? (o.fga ? o.fgm / o.fga : null),
        uText: u.fga ? `${u.fgm}-${u.fga} (${fmtPct(u.fgm / u.fga)})` : fmtPct(u.fgPct),
        oText: o.fga ? `${o.fgm}-${o.fga} (${fmtPct(o.fgm / o.fga)})` : fmtPct(o.fgPct),
      },
      {
        label: '3-Pointers',
        uVal: u.fg3Pct ?? (u.fg3a ? u.fg3m / u.fg3a : null),
        oVal: o.fg3Pct ?? (o.fg3a ? o.fg3m / o.fg3a : null),
        uText: u.fg3a ? `${u.fg3m}-${u.fg3a} (${fmtPct(u.fg3m / u.fg3a)})` : fmtPct(u.fg3Pct),
        oText: o.fg3a ? `${o.fg3m}-${o.fg3a} (${fmtPct(o.fg3m / o.fg3a)})` : fmtPct(o.fg3Pct),
      },
      {
        label: 'Free Throws',
        uVal: u.ftPct ?? (u.fta ? u.ftm / u.fta : null),
        oVal: o.ftPct ?? (o.fta ? o.ftm / o.fta : null),
        uText: u.fta ? `${u.ftm}-${u.fta}` : fmtPct(u.ftPct),
        oText: o.fta ? `${o.ftm}-${o.fta}` : fmtPct(o.ftPct),
      },
      { label: 'Rebounds', uVal: u.reb, oVal: o.reb, fmt: fmtInt },
      { label: 'Off. Reb', uVal: u.orb, oVal: o.orb, fmt: fmtInt },
      { label: 'Assists', uVal: u.ast, oVal: o.ast, fmt: fmtInt },
      { label: 'Turnovers', uVal: u.tov, oVal: o.tov, fmt: fmtInt, lowerBetter: true },
      { label: 'Steals', uVal: u.stl, oVal: o.stl, fmt: fmtInt },
      { label: 'Blocks', uVal: u.blk, oVal: o.blk, fmt: fmtInt },
      { label: 'Paint Pts', uVal: u.pointsInPaint, oVal: o.pointsInPaint, fmt: fmtInt },
    ].filter((r) => r.uVal != null || r.oVal != null);
  }

  if (sport === 'wvb') {
    return [
      { label: 'Kills', uVal: u.kills, oVal: o.kills, fmt: fmtInt },
      { label: 'Attack Errors', uVal: u.errors, oVal: o.errors, fmt: fmtInt, lowerBetter: true },
      { label: 'Total Attempts', uVal: u.ta, oVal: o.ta, fmt: fmtInt },
      { label: 'Hitting %', uVal: u.hitPct, oVal: o.hitPct, fmt: fmtHit },
      { label: 'Assists', uVal: u.assists, oVal: o.assists, fmt: fmtInt },
      { label: 'Service Aces', uVal: u.aces, oVal: o.aces, fmt: fmtInt },
      { label: 'Service Errors', uVal: u.se, oVal: o.se, fmt: fmtInt, lowerBetter: true },
      { label: 'Digs', uVal: u.digs, oVal: o.digs, fmt: fmtInt },
      {
        label: 'Total Blocks',
        uVal: u.totalBlocks,
        oVal: o.totalBlocks,
        fmt: (v) => fmtDec(v, 1),
      },
    ].filter((r) => r.uVal != null || r.oVal != null);
  }

  if (sport === 'wsoc') {
    const uSog = u.sog ?? u.shotsOnGoal;
    const oSog = o.sog ?? o.shotsOnGoal;
    const uSogPct = u.sogPct ?? (u.shots ? (uSog ?? 0) / u.shots : null);
    const oSogPct = o.sogPct ?? (o.shots ? (oSog ?? 0) / o.shots : null);
    return [
      { label: 'Goals', uVal: u.goals, oVal: o.goals, fmt: fmtInt },
      { label: 'Shots', uVal: u.shots, oVal: o.shots, fmt: fmtInt },
      { label: 'Shots on Goal', uVal: uSog, oVal: oSog, fmt: fmtInt },
      { label: 'Shot Accuracy', uVal: uSogPct, oVal: oSogPct, fmt: fmtPct },
      { label: 'Corner Kicks', uVal: u.corners ?? u.cornerKicks, oVal: o.corners ?? o.cornerKicks, fmt: fmtInt },
      { label: 'Saves', uVal: u.saves, oVal: o.saves, fmt: fmtInt },
      { label: 'Fouls', uVal: u.fouls, oVal: o.fouls, fmt: fmtInt, lowerBetter: true },
      {
        label: 'Yellow Cards',
        uVal: u.yellowCards ?? u.yc,
        oVal: o.yellowCards ?? o.yc,
        fmt: fmtInt,
        lowerBetter: true,
      },
      { label: 'Offsides', uVal: u.offsides, oVal: o.offsides, fmt: fmtInt, lowerBetter: true },
    ].filter((r) => r.uVal != null || r.oVal != null);
  }

  return [];
}

function formatPeriodLabel(p) {
  const n = Number(p);
  if (n === 1) return '1st Quarter';
  if (n === 2) return '2nd Quarter';
  if (n === 3) return '3rd Quarter';
  if (n === 4) return '4th Quarter';
  if (n > 4) return `OT ${n - 4}`;
  return String(p || 'Scoring');
}

function SortIcon({ active, dir }) {
  if (!active) return null;
  return dir === 'asc' ? (
    <ArrowUp size={11} style={{ marginLeft: '3px', verticalAlign: '-1px' }} />
  ) : (
    <ArrowDown size={11} style={{ marginLeft: '3px', verticalAlign: '-1px' }} />
  );
}

/**
 * Reusable sortable granular player box table for Basketball & Volleyball
 * and individual Football unit sub-tables.
 */
function SortableBoxTable({
  rows,
  columns,
  defaultSortKey,
  team,
  sport,
  onSelectPlayer,
  emptyLabel,
}) {
  const [sortKey, setSortKey] = useState(defaultSortKey);
  const [sortDir, setSortDir] = useState('desc');

  useEffect(() => {
    setSortKey(defaultSortKey);
    setSortDir('desc');
  }, [defaultSortKey]);

  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sortKey);
    return [...(rows || [])].sort((a, b) => {
      if (col && typeof col.sortValue === 'function') {
        const av = col.sortValue(a);
        const bv = col.sortValue(b);
        const aNum = toFiniteNumber(av);
        const bNum = toFiniteNumber(bv);
        if (aNum !== null || bNum !== null) {
          const diff = (aNum ?? -Infinity) - (bNum ?? -Infinity);
          return sortDir === 'asc' ? diff : -diff;
        }
        return sortDir === 'asc'
          ? String(av || '').localeCompare(String(bv || ''))
          : String(bv || '').localeCompare(String(av || ''));
      }
      return 0;
    });
  }, [rows, columns, sortKey, sortDir]);

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  if (!sorted.length) {
    return <div className="gdd-empty">{emptyLabel || 'No individual player box lines recorded.'}</div>;
  }

  const clickable = team === 'usd' && typeof onSelectPlayer === 'function';

  return (
    <div className="gdd-table-scroll">
      <table className="gdd-box-table">
        <thead>
          <tr>
            <th>Player</th>
            {columns.map((c) => (
              <th
                key={c.key}
                className={`is-num ${c.sortable !== false ? 'is-sortable' : ''} ${
                  sortKey === c.key ? 'is-sorted' : ''
                }`}
                onClick={c.sortable !== false ? () => handleSort(c.key) : undefined}
              >
                <StatTerm term={c.label} sport={sport} openOnClick={false}>
                  {c.label}
                </StatTerm>
                {c.sortable !== false && <SortIcon active={sortKey === c.key} dir={sortDir} />}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((p, idx) => {
            const name = p.name || p.displayName || 'Player';
            const jersey = p.jersey;
            const pos = p.position;
            const isStarter = Boolean(p.starter);

            return (
              <tr
                key={`${p.id || p.playerId || name}-${idx}`}
                className={clickable ? 'is-clickable' : undefined}
                onClick={clickable ? () => onSelectPlayer(p) : undefined}
              >
                <td>
                  <div className="gdd-player-cell">
                    <PlayerAvatar
                      src={p.headshot}
                      name={name}
                      jersey={jersey}
                      size={28}
                      team={team}
                    />
                    <div className="gdd-player-cell__info">
                      <span className="gdd-player-cell__name-row">
                        <span className="gdd-player-cell__name">{name}</span>
                        {isStarter && (
                          <span
                            className={`gdd-starter-dot ${
                              team === 'opp' ? 'gdd-starter-dot--opp' : ''
                            }`}
                            title="Starter"
                          />
                        )}
                        {clickable && (
                          <ChevronRight size={12} color="var(--ink-faint)" aria-hidden="true" />
                        )}
                      </span>
                      <span className="gdd-player-cell__sub">
                        {jersey ? `#${String(jersey).replace(/^#/, '')}` : ''}
                        {jersey && pos ? ' · ' : ''}
                        {pos || (isStarter ? 'Starter' : '')}
                      </span>
                    </div>
                  </div>
                </td>
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={`is-num ${c.highlight ? 'gdd-cell-hi' : ''} ${
                      c.accent ? 'gdd-cell-edge' : ''
                    }`}
                  >
                    {c.render(p)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FootballUnitBoxes({ players, team, onSelectPlayer, teamLabel }) {
  const [unit, setUnit] = useState('all');

  const { passing, rushing, receiving, defense } = useMemo(() => {
    const list = Array.isArray(players) ? players : [];
    const pass = list.filter((p) => p.passing && ((p.passing.att ?? 0) > 0 || (p.passing.yards ?? 0) !== 0));
    const rush = list.filter((p) => p.rushing && ((p.rushing.att ?? 0) > 0 || (p.rushing.yards ?? 0) !== 0));
    const rec = list.filter((p) => p.receiving && ((p.receiving.rec ?? 0) > 0 || (p.receiving.yards ?? 0) !== 0));
    const def = list.filter(
      (p) =>
        p.defense &&
        ((p.defense.tackles ?? 0) > 0 ||
          (p.defense.solo ?? 0) > 0 ||
          (p.defense.sacks ?? 0) > 0 ||
          (p.defense.tfl ?? 0) > 0 ||
          (p.defense.pbu ?? p.defense.pd ?? 0) > 0 ||
          (p.defense.int ?? p.defense.ints ?? 0) > 0)
    );
    return { passing: pass, rushing: rush, receiving: rec, defense: def };
  }, [players]);

  const passingCols = useMemo(
    () => [
      {
        key: 'compAtt',
        label: 'C/ATT',
        sortValue: (p) => p.passing?.comp ?? 0,
        render: (p) => `${p.passing?.comp ?? 0}/${p.passing?.att ?? 0}`,
      },
      {
        key: 'yards',
        label: 'YDS',
        accent: true,
        sortValue: (p) => p.passing?.yards ?? 0,
        render: (p) => fmtInt(p.passing?.yards),
      },
      {
        key: 'ypa',
        label: 'YPA',
        sortValue: (p) => (p.passing?.att ? p.passing.yards / p.passing.att : 0),
        render: (p) => (p.passing?.att ? fmtDec(p.passing.yards / p.passing.att, 1) : '—'),
      },
      {
        key: 'td',
        label: 'TD',
        highlight: true,
        sortValue: (p) => p.passing?.td ?? 0,
        render: (p) => fmtInt(p.passing?.td ?? 0),
      },
      {
        key: 'int',
        label: 'INT',
        sortValue: (p) => p.passing?.int ?? 0,
        render: (p) => fmtInt(p.passing?.int ?? 0),
      },
    ],
    []
  );

  const rushingCols = useMemo(
    () => [
      {
        key: 'att',
        label: 'CAR',
        sortValue: (p) => p.rushing?.att ?? 0,
        render: (p) => fmtInt(p.rushing?.att ?? 0),
      },
      {
        key: 'yards',
        label: 'YDS',
        accent: true,
        sortValue: (p) => p.rushing?.yards ?? 0,
        render: (p) => fmtInt(p.rushing?.yards),
      },
      {
        key: 'avg',
        label: 'AVG',
        sortValue: (p) => (p.rushing?.att ? p.rushing.yards / p.rushing.att : 0),
        render: (p) => (p.rushing?.att ? fmtDec(p.rushing.yards / p.rushing.att, 1) : '—'),
      },
      {
        key: 'td',
        label: 'TD',
        highlight: true,
        sortValue: (p) => p.rushing?.td ?? 0,
        render: (p) => fmtInt(p.rushing?.td ?? 0),
      },
      {
        key: 'long',
        label: 'LNG',
        sortValue: (p) => p.rushing?.long ?? 0,
        render: (p) => fmtInt(p.rushing?.long),
      },
    ],
    []
  );

  const receivingCols = useMemo(
    () => [
      {
        key: 'rec',
        label: 'REC',
        sortValue: (p) => p.receiving?.rec ?? 0,
        render: (p) => fmtInt(p.receiving?.rec ?? 0),
      },
      {
        key: 'yards',
        label: 'YDS',
        accent: true,
        sortValue: (p) => p.receiving?.yards ?? 0,
        render: (p) => fmtInt(p.receiving?.yards),
      },
      {
        key: 'avg',
        label: 'AVG',
        sortValue: (p) => (p.receiving?.rec ? p.receiving.yards / p.receiving.rec : 0),
        render: (p) => (p.receiving?.rec ? fmtDec(p.receiving.yards / p.receiving.rec, 1) : '—'),
      },
      {
        key: 'td',
        label: 'TD',
        highlight: true,
        sortValue: (p) => p.receiving?.td ?? 0,
        render: (p) => fmtInt(p.receiving?.td ?? 0),
      },
      {
        key: 'long',
        label: 'LNG',
        sortValue: (p) => p.receiving?.long ?? 0,
        render: (p) => fmtInt(p.receiving?.long),
      },
    ],
    []
  );

  const defenseCols = useMemo(
    () => [
      {
        key: 'tackles',
        label: 'TOT',
        accent: true,
        sortValue: (p) => p.defense?.tackles ?? 0,
        render: (p) => fmtDec(p.defense?.tackles, Number.isInteger(p.defense?.tackles) ? 0 : 1),
      },
      {
        key: 'solo',
        label: 'SOLO',
        sortValue: (p) => p.defense?.solo ?? 0,
        render: (p) => fmtInt(p.defense?.solo ?? 0),
      },
      {
        key: 'tfl',
        label: 'TFL',
        highlight: true,
        sortValue: (p) => p.defense?.tfl ?? 0,
        render: (p) => fmtDec(p.defense?.tfl ?? 0, 1),
      },
      {
        key: 'sacks',
        label: 'SACK',
        highlight: true,
        sortValue: (p) => p.defense?.sacks ?? 0,
        render: (p) => fmtDec(p.defense?.sacks ?? 0, 1),
      },
      {
        key: 'int',
        label: 'INT',
        sortValue: (p) => p.defense?.int ?? p.defense?.ints ?? 0,
        render: (p) => fmtInt(p.defense?.int ?? p.defense?.ints ?? 0),
      },
      {
        key: 'pd',
        label: 'PD',
        sortValue: (p) => p.defense?.pbu ?? p.defense?.pd ?? 0,
        render: (p) => fmtInt(p.defense?.pbu ?? p.defense?.pd ?? 0),
      },
    ],
    []
  );

  const sections = [
    { key: 'passing', title: 'Passing', rows: passing, cols: passingCols, sort: 'yards' },
    { key: 'rushing', title: 'Rushing', rows: rushing, cols: rushingCols, sort: 'yards' },
    { key: 'receiving', title: 'Receiving', rows: receiving, cols: receivingCols, sort: 'yards' },
    { key: 'defense', title: 'Defense', rows: defense, cols: defenseCols, sort: 'tackles' },
  ].filter((s) => s.rows.length > 0);

  if (!sections.length) {
    return (
      <div className="gdd-section">
        <div className="gdd-empty">
          No individual football unit box stats recorded for {teamLabel} in this matchup.
        </div>
      </div>
    );
  }

  const visibleSections = unit === 'all' ? sections : sections.filter((s) => s.key === unit);

  return (
    <div className="stack-md">
      <div className="gdd-box-toolbar">
        <div className="segmented" role="group" aria-label="Filter football box score unit">
          <button
            type="button"
            className={`segmented__btn ${unit === 'all' ? 'segmented__btn--active' : ''}`}
            onClick={() => setUnit('all')}
          >
            All Units
          </button>
          {sections.map((s) => (
            <button
              key={s.key}
              type="button"
              className={`segmented__btn ${unit === s.key ? 'segmented__btn--active' : ''}`}
              onClick={() => setUnit(s.key)}
            >
              {s.title.split(' ')[0]} ({s.rows.length})
            </button>
          ))}
        </div>
        {team === 'usd' && typeof onSelectPlayer === 'function' && (
          <span className="gdd-box-hint">Click any USD player to open their full season profile</span>
        )}
      </div>

      {visibleSections.map((s) => (
        <div key={s.key} className="gdd-section">
          <div className="gdd-section__head">
            <span className="gdd-section__title">{s.title}</span>
            <span className="kicker">{s.rows.length} Players</span>
          </div>
          <SortableBoxTable
            rows={s.rows}
            columns={s.cols}
            defaultSortKey={s.sort}
            team={team}
            sport="football"
            onSelectPlayer={onSelectPlayer}
          />
        </div>
      ))}
    </div>
  );
}

function BasketballBox({ players, team, sport = 'mbb', onSelectPlayer, teamLabel }) {
  const cols = useMemo(
    () => [
      { key: 'min', label: 'MIN', sortValue: (p) => p.min ?? 0, render: (p) => fmtInt(p.min) },
      {
        key: 'pts',
        label: 'PTS',
        accent: true,
        sortValue: (p) => p.pts ?? 0,
        render: (p) => fmtInt(p.pts),
      },
      {
        key: 'fg',
        label: 'FG',
        sortValue: (p) => p.fgm ?? 0,
        render: (p) => (p.fga != null ? `${p.fgm ?? 0}-${p.fga}` : '—'),
      },
      {
        key: 'fg3',
        label: '3PT',
        sortValue: (p) => p.fg3m ?? 0,
        render: (p) => (p.fg3a != null ? `${p.fg3m ?? 0}-${p.fg3a}` : '—'),
      },
      {
        key: 'ft',
        label: 'FT',
        sortValue: (p) => p.ftm ?? 0,
        render: (p) => (p.fta != null ? `${p.ftm ?? 0}-${p.fta}` : '—'),
      },
      {
        key: 'reb',
        label: 'REB',
        highlight: true,
        sortValue: (p) => p.reb ?? 0,
        render: (p) => fmtInt(p.reb),
      },
      {
        key: 'ast',
        label: 'AST',
        highlight: true,
        sortValue: (p) => p.ast ?? 0,
        render: (p) => fmtInt(p.ast),
      },
      { key: 'stl', label: 'STL', sortValue: (p) => p.stl ?? 0, render: (p) => fmtInt(p.stl) },
      { key: 'blk', label: 'BLK', sortValue: (p) => p.blk ?? 0, render: (p) => fmtInt(p.blk) },
      { key: 'tov', label: 'TO', sortValue: (p) => p.tov ?? 0, render: (p) => fmtInt(p.tov) },
    ],
    []
  );

  return (
    <div className="gdd-section">
      <div className="gdd-section__head">
        <div>
          <span className="gdd-section__title">{teamLabel} Box Score</span>
          <div className="gdd-box-hint" style={{ marginTop: '2px' }}>
            Dot indicates starter · Click headers to sort
            {team === 'usd' && typeof onSelectPlayer === 'function' ? ' · Click player for profile' : ''}
          </div>
        </div>
        <span className="kicker">{(players || []).length} Players</span>
      </div>
      <SortableBoxTable
        rows={players}
        columns={cols}
        defaultSortKey="pts"
        team={team}
        sport={sport}
        onSelectPlayer={onSelectPlayer}
        emptyLabel={`No individual basketball box score recorded for ${teamLabel}.`}
      />
    </div>
  );
}

function VolleyballBox({ players, team, onSelectPlayer, teamLabel }) {
  const cols = useMemo(
    () => [
      { key: 'sp', label: 'SP', sortValue: (p) => p.sp ?? 0, render: (p) => fmtInt(p.sp) },
      {
        key: 'kills',
        label: 'K',
        accent: true,
        sortValue: (p) => p.kills ?? 0,
        render: (p) => fmtInt(p.kills),
      },
      { key: 'errors', label: 'E', sortValue: (p) => p.errors ?? 0, render: (p) => fmtInt(p.errors) },
      { key: 'ta', label: 'TA', sortValue: (p) => p.ta ?? 0, render: (p) => fmtInt(p.ta) },
      {
        key: 'hitPct',
        label: 'HIT%',
        highlight: true,
        sortValue: (p) => p.hitPct ?? -9,
        render: (p) => fmtHit(p.hitPct),
      },
      {
        key: 'assists',
        label: 'AST',
        sortValue: (p) => p.assists ?? 0,
        render: (p) => fmtInt(p.assists),
      },
      { key: 'aces', label: 'SA', sortValue: (p) => p.aces ?? 0, render: (p) => fmtInt(p.aces) },
      { key: 'digs', label: 'DIG', sortValue: (p) => p.digs ?? 0, render: (p) => fmtInt(p.digs) },
      {
        key: 'blk',
        label: 'BLK',
        sortValue: (p) => p.totalBlocks ?? (p.bs ?? 0) + 0.5 * (p.ba ?? 0),
        render: (p) => fmtDec(p.totalBlocks ?? (p.bs ?? 0) + 0.5 * (p.ba ?? 0), 1),
      },
      {
        key: 'points',
        label: 'PTS',
        highlight: true,
        sortValue: (p) => p.points ?? 0,
        render: (p) => fmtDec(p.points, 1),
      },
    ],
    []
  );

  return (
    <div className="gdd-section">
      <div className="gdd-section__head">
        <div>
          <span className="gdd-section__title">{teamLabel} Match Box Score</span>
          <div className="gdd-box-hint" style={{ marginTop: '2px' }}>
            Click headers to sort
            {team === 'usd' && typeof onSelectPlayer === 'function' ? ' · Click player for profile' : ''}
          </div>
        </div>
        <span className="kicker">{(players || []).length} Players</span>
      </div>
      <SortableBoxTable
        rows={players}
        columns={cols}
        defaultSortKey="points"
        team={team}
        sport="wvb"
        onSelectPlayer={onSelectPlayer}
        emptyLabel={`No individual volleyball box score recorded for ${teamLabel}.`}
      />
    </div>
  );
}

function SoccerBox({ players, team, onSelectPlayer, teamLabel }) {
  const { outfield, goalkeepers, hasShotsFaced } = useMemo(() => {
    const list = Array.isArray(players) ? players : [];
    const gks = [];
    const field = [];
    list.forEach((p) => {
      const pos = String(p.position || '').toUpperCase();
      const isGk =
        p.isGoalkeeper === true ||
        (p.isGoalkeeper !== false &&
          (pos === 'GK' || pos === 'G' || pos.includes('GOALKEEPER') || (toFiniteNumber(p.saves) ?? 0) > 0));
      if (isGk) {
        gks.push(p);
      } else {
        field.push(p);
      }
    });
    const anySf = gks.some((g) => toFiniteNumber(g.shotsFaced ?? g.sf) !== null);
    return { outfield: field, goalkeepers: gks, hasShotsFaced: anySf };
  }, [players]);

  const outfieldCols = useMemo(
    () => [
      {
        key: 'min',
        label: 'MIN',
        sortValue: (p) => p.minutes ?? p.min ?? 0,
        render: (p) => fmtInt(p.minutes ?? p.min),
      },
      {
        key: 'goals',
        label: 'G',
        accent: true,
        sortValue: (p) => p.goals ?? p.g ?? 0,
        render: (p) => fmtInt(p.goals ?? p.g ?? 0),
      },
      {
        key: 'assists',
        label: 'A',
        highlight: true,
        sortValue: (p) => p.assists ?? p.a ?? 0,
        render: (p) => fmtInt(p.assists ?? p.a ?? 0),
      },
      {
        key: 'pts',
        label: 'PTS',
        highlight: true,
        sortValue: (p) => p.points ?? p.pts ?? (p.goals ?? p.g ?? 0) * 2 + (p.assists ?? p.a ?? 0),
        render: (p) => fmtInt(p.points ?? p.pts ?? (p.goals ?? p.g ?? 0) * 2 + (p.assists ?? p.a ?? 0)),
      },
      {
        key: 'shots',
        label: 'SH',
        sortValue: (p) => p.shots ?? p.sh ?? 0,
        render: (p) => fmtInt(p.shots ?? p.sh ?? 0),
      },
      {
        key: 'sog',
        label: 'SOG',
        sortValue: (p) => p.sog ?? p.shotsOnGoal ?? 0,
        render: (p) => fmtInt(p.sog ?? p.shotsOnGoal ?? 0),
      },
      {
        key: 'yc',
        label: 'YC',
        sortValue: (p) => p.yellowCards ?? p.yc ?? 0,
        render: (p) => fmtInt(p.yellowCards ?? p.yc ?? 0),
      },
    ],
    []
  );

  const gkCols = useMemo(() => {
    const base = [
      {
        key: 'min',
        label: 'MIN',
        sortValue: (p) => p.minutes ?? p.min ?? 0,
        render: (p) => fmtInt(p.minutes ?? p.min),
      },
      {
        key: 'saves',
        label: 'SV',
        accent: true,
        sortValue: (p) => p.saves ?? p.sv ?? 0,
        render: (p) => fmtInt(p.saves ?? p.sv ?? 0),
      },
      {
        key: 'ga',
        label: 'GA',
        highlight: true,
        sortValue: (p) => p.goalsAllowed ?? p.ga ?? p.goalsAgainst ?? 0,
        render: (p) => fmtInt(p.goalsAllowed ?? p.ga ?? p.goalsAgainst ?? 0),
      },
      {
        key: 'svPct',
        label: 'SV%',
        highlight: true,
        sortValue: (p) => {
          const sv = toFiniteNumber(p.saves ?? p.sv) ?? 0;
          const ga = toFiniteNumber(p.goalsAllowed ?? p.ga ?? p.goalsAgainst) ?? 0;
          return sv + ga > 0 ? sv / (sv + ga) : 0;
        },
        render: (p) => {
          const sv = toFiniteNumber(p.saves ?? p.sv) ?? 0;
          const ga = toFiniteNumber(p.goalsAllowed ?? p.ga ?? p.goalsAgainst) ?? 0;
          return sv + ga > 0 ? fmtPct(sv / (sv + ga)) : '—';
        },
      },
    ];
    if (hasShotsFaced) {
      base.push({
        key: 'sf',
        label: 'SF',
        sortValue: (p) => p.shotsFaced ?? p.sf ?? 0,
        render: (p) => fmtInt(p.shotsFaced ?? p.sf),
      });
    }
    base.push({
      key: 'sho',
      label: 'SHO',
      sortValue: (p) => (p.shutout || p.shutouts ? 1 : 0),
      render: (p) => {
        if (p.shutout != null || p.shutouts != null) return fmtInt(p.shutouts ?? (p.shutout ? 1 : 0));
        const ga = toFiniteNumber(p.goalsAllowed ?? p.ga ?? p.goalsAgainst);
        const min = toFiniteNumber(p.minutes ?? p.min);
        return ga === 0 && (min === null || min >= 85) ? '1' : '0';
      },
    });
    return base;
  }, [hasShotsFaced]);

  if (!outfield.length && !goalkeepers.length) {
    return (
      <div className="gdd-section">
        <div className="gdd-empty">
          No individual soccer player box lines recorded for {teamLabel}.
        </div>
      </div>
    );
  }

  return (
    <div className="stack-md">
      {goalkeepers.length > 0 && (
        <div className="gdd-section">
          <div className="gdd-section__head">
            <div>
              <span className="gdd-section__title">{teamLabel} Goalkeepers</span>
              <div className="gdd-box-hint" style={{ marginTop: '2px' }}>
                Saves, goals allowed, save percentage &amp; clean sheets
                {team === 'usd' && typeof onSelectPlayer === 'function' ? ' · Click player for profile' : ''}
              </div>
            </div>
            <span className="kicker">{goalkeepers.length} GK</span>
          </div>
          <SortableBoxTable
            rows={goalkeepers}
            columns={gkCols}
            defaultSortKey="min"
            team={team}
            sport="wsoc"
            onSelectPlayer={onSelectPlayer}
          />
        </div>
      )}

      {outfield.length > 0 && (
        <div className="gdd-section">
          <div className="gdd-section__head">
            <div>
              <span className="gdd-section__title">{teamLabel} Outfield Box Score</span>
              <div className="gdd-box-hint" style={{ marginTop: '2px' }}>
                Dot indicates starter · Click headers to sort
                {team === 'usd' && typeof onSelectPlayer === 'function' ? ' · Click player for profile' : ''}
              </div>
            </div>
            <span className="kicker">{outfield.length} Players</span>
          </div>
          <SortableBoxTable
            rows={outfield}
            columns={outfieldCols}
            defaultSortKey="pts"
            team={team}
            sport="wsoc"
            onSelectPlayer={onSelectPlayer}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Render Game Leaders strip from gameDetails.gameLeaders (or fallback computed from playerStats).
 */
function GameLeadersSection({ sport, gameDetails, oppShort, onSelectPlayer }) {
  const leaders = gameDetails?.gameLeaders;
  if (!leaders || (!leaders.usd && !leaders.opp)) return null;

  const categoriesBySport = {
    football: [
      { key: 'passing', label: 'Passing' },
      { key: 'rushing', label: 'Rushing' },
      { key: 'receiving', label: 'Receiving' },
      { key: 'tackles', label: 'Tackles' },
    ],
    mbb: [
      { key: 'points', label: 'Scoring' },
      { key: 'rebounds', label: 'Rebounds' },
      { key: 'assists', label: 'Assists' },
    ],
    wbb: [
      { key: 'points', label: 'Scoring' },
      { key: 'rebounds', label: 'Rebounds' },
      { key: 'assists', label: 'Assists' },
    ],
    wvb: [
      { key: 'kills', label: 'Kills' },
      { key: 'assists', label: 'Assists' },
      { key: 'digs', label: 'Digs' },
      { key: 'blocks', label: 'Blocks' },
    ],
    wsoc: [
      { key: 'goals', label: 'Goals' },
      { key: 'assists', label: 'Assists' },
      { key: 'shots', label: 'Shots' },
      { key: 'saves', label: 'Saves' },
    ],
  };

  const cats = categoriesBySport[sport] || [];
  const cards = [];
  cats.forEach((cat) => {
    const u = leaders.usd?.[cat.key];
    const o = leaders.opp?.[cat.key];
    if (u && u.name) {
      cards.push({ side: 'usd', teamTag: 'USD', catLabel: cat.label, leader: u });
    }
    if (o && o.name) {
      cards.push({ side: 'opp', teamTag: oppShort, catLabel: cat.label, leader: o });
    }
  });

  if (!cards.length) return null;

  return (
    <div className="gdd-section">
      <div className="gdd-section__head">
        <span className="gdd-section__title">Game Leaders</span>
        <span className="kicker">USD vs {oppShort}</span>
      </div>
      <div className="gdd-leaders-grid">
        {cards.map((item, idx) => {
          const isUsd = item.side === 'usd';
          const canClick = isUsd && typeof onSelectPlayer === 'function';
          const content = (
            <>
              <div className="gdd-leader-card__left">
                <PlayerAvatar
                  src={item.leader.headshot}
                  name={item.leader.name}
                  jersey={item.leader.jersey}
                  size={34}
                  team={item.side}
                />
                <div style={{ minWidth: 0 }}>
                  <div className={`gdd-leader-card__cat ${isUsd ? '' : 'gdd-leader-card__cat--opp'}`}>
                    {item.teamTag} · {item.catLabel}
                  </div>
                  <div className="gdd-leader-card__name">{item.leader.name}</div>
                </div>
              </div>
              <div className="gdd-leader-card__stat">
                {item.leader.display ?? item.leader.value ?? '—'}
              </div>
            </>
          );

          if (canClick) {
            return (
              <button
                key={`${item.side}-${item.catLabel}-${idx}`}
                type="button"
                className="gdd-leader-card gdd-leader-card--clickable"
                onClick={() => onSelectPlayer(item.leader)}
              >
                {content}
              </button>
            );
          }

          return (
            <div key={`${item.side}-${item.catLabel}-${idx}`} className="gdd-leader-card">
              {content}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Upgraded Broadcast-Grade Slide-Over Game Detail & Box-Score Inspector for all 5 USD sports.
 * Features full drilldown Back navigation and clickable Breadcrumb trail.
 */
export default function GameDetailDrawer({
  game,
  sport,
  breadcrumbs = [],
  backLabel = '',
  onBack,
  onJumpToBreadcrumb,
  onClose,
  onSelectPlayer,
}) {
  const [activeTab, setActiveTab] = useState('breakdown');

  useEffect(() => {
    setActiveTab('breakdown');
  }, [game?.id]);

  useEffect(() => {
    if (!game) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (onBack) onBack();
        else if (onClose) onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, onBack, onClose]);

  if (!game) return null;

  const oppName = game.opponent?.name || game.opponent?.shortName || game.opponentName || 'Opponent';
  const oppShort = game.opponent?.abbreviation || game.opponent?.shortName || 'OPP';
  const oppLogo = game.opponent?.logo || null;
  const periods = game.lineScores?.periods || [];
  const usdLines = game.lineScores?.usd || [];
  const oppLines = game.lineScores?.opp || [];
  const comparisons = buildComparisonRows(sport, game.teamStats, game.oppStats);

  const usdPlayers = Array.isArray(game.playerStats) ? game.playerStats : [];
  const oppPlayers = Array.isArray(game.oppPlayerStats) ? game.oppPlayerStats : [];
  const details = game.gameDetails || null;

  const locationLabel =
    game.location === 'home' ? 'Home' : game.location === 'away' ? 'Away' : 'Neutral';

  const isDraw = game.result === 'T' || game.result === 'D';

  // Build sport-specific granular split tiles for Tab 1
  const splitTiles = (() => {
    if (sport === 'mbb' || sport === 'wbb') {
      const u = details?.teamSplits?.usd || game.teamStats || {};
      const o = details?.teamSplits?.opp || game.oppStats || {};
      return [
        { label: 'Points in Paint', u: u.pointsInPaint, o: o.pointsInPaint },
        { label: 'Fast Break Pts', u: u.fastBreakPoints, o: o.fastBreakPoints },
        { label: 'Bench Points', u: u.benchPoints, o: o.benchPoints },
        { label: 'Pts Off Turnovers', u: u.turnoverPoints, o: o.turnoverPoints },
        { label: 'Largest Lead', u: u.largestLead, o: o.largestLead },
        { label: 'Biggest Run', u: u.biggestRun, o: o.biggestRun },
      ].filter((t) => toFiniteNumber(t.u) !== null || toFiniteNumber(t.o) !== null);
    }
    if (sport === 'football') {
      const ds = details?.drivesSummary;
      const u = details?.teamSplits?.usd || game.teamStats || {};
      const o = details?.teamSplits?.opp || game.oppStats || {};
      const tiles = [];
      if (ds) {
        if (toFiniteNumber(ds.usdDrives) !== null) {
          tiles.push({ label: 'Total Drives', u: ds.usdDrives, o: ds.oppDrives });
        }
        if (toFiniteNumber(ds.scoringDrivesUsd) !== null) {
          tiles.push({ label: 'Scoring Drives', u: ds.scoringDrivesUsd, o: ds.scoringDrivesOpp });
        }
        if (toFiniteNumber(ds.longestDriveUsdYds) !== null || toFiniteNumber(ds.longestDriveYds) !== null) {
          tiles.push({
            label: 'Longest Drive (Yds)',
            u: ds.longestDriveUsdYds ?? ds.longestDriveYds,
            o: ds.longestDriveOppYds ?? null,
          });
        }
      }
      if (toFiniteNumber(u.yardsPerPlay) !== null || toFiniteNumber(o.yardsPerPlay) !== null) {
        tiles.push({
          label: 'Yards / Play',
          uText: fmtDec(u.yardsPerPlay, 2),
          oText: fmtDec(o.yardsPerPlay, 2),
        });
      }
      if (toFiniteNumber(u.fourthDownAtt) !== null || toFiniteNumber(o.fourthDownAtt) !== null) {
        tiles.push({
          label: '4th Down',
          uText: fmtRate(u.fourthDownConv, u.fourthDownAtt),
          oText: fmtRate(o.fourthDownConv, o.fourthDownAtt),
        });
      }
      if (toFiniteNumber(u.tfl) !== null || toFiniteNumber(o.tfl) !== null) {
        tiles.push({ label: 'Tackles for Loss', u: u.tfl, o: o.tfl });
      }
      return tiles;
    }
    if (sport === 'wsoc') {
      const u = details?.teamSplits?.usd || game.teamStats || {};
      const o = details?.teamSplits?.opp || game.oppStats || {};
      const uSog = u.sog ?? u.shotsOnGoal;
      const oSog = o.sog ?? o.shotsOnGoal;
      return [
        { label: 'Shots', u: u.shots, o: o.shots },
        { label: 'Shots on Goal', u: uSog, o: oSog },
        { label: 'Corner Kicks', u: u.corners ?? u.cornerKicks, o: o.corners ?? o.cornerKicks },
        { label: 'Saves', u: u.saves, o: o.saves },
        { label: 'Fouls', u: u.fouls, o: o.fouls },
        { label: 'Yellow Cards', u: u.yellowCards ?? u.yc, o: o.yellowCards ?? o.yc },
      ].filter((t) => toFiniteNumber(t.u) !== null || toFiniteNumber(t.o) !== null);
    }
    return [];
  })();

  // Group football scoring plays by quarter
  const scoringByQuarter = (() => {
    if (sport !== 'football') return [];
    const plays = Array.isArray(details?.scoringPlays) ? details.scoringPlays : [];
    if (!plays.length) return [];
    const groups = [];
    plays.forEach((play) => {
      const qKey = String(play.period ?? '1');
      let grp = groups.find((g) => g.key === qKey);
      if (!grp) {
        grp = { key: qKey, label: formatPeriodLabel(play.period), plays: [] };
        groups.push(grp);
      }
      grp.plays.push(play);
    });
    return groups;
  })();

  // Soccer scoring timeline events
  const soccerGoals =
    sport === 'wsoc'
      ? Array.isArray(details?.scoringPlays)
        ? details.scoringPlays
        : Array.isArray(game.scoringPlays)
        ? game.scoringPlays
        : []
      : [];

  const setStats = Array.isArray(details?.setStats) ? details.setStats : [];
  const scoringRuns = Array.isArray(details?.scoringRuns) ? details.scoringRuns : [];

  const handleBackAction = () => {
    if (onBack) onBack();
    else if (onClose) onClose();
  };

  return (
    <div
      className="overlay-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Game breakdown vs ${oppName}`}
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <aside className="gdd-drawer">
        {/* Obsidian Broadcast Header */}
        <header className="gdd-header">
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
              aria-label="Close game detail drawer"
              title="Close all drawers"
            >
              <X size={15} />
            </button>
          </div>

          <div className="gdd-header__top">
            <div className="gdd-header__badges">
              <span className="gdd-badge">{locationLabel}</span>
              {game.isConference && <span className="gdd-badge gdd-badge--red">Conference</span>}
              {game.isPostseason && <span className="gdd-badge">Postseason</span>}
              {game.completed && game.result && (
                <span
                  className={`gdd-badge ${
                    game.result === 'W'
                      ? 'gdd-badge--win'
                      : game.result === 'L'
                      ? 'gdd-badge--loss'
                      : isDraw
                      ? 'gdd-badge--draw'
                      : ''
                  }`}
                >
                  {game.result === 'W'
                    ? 'Coyotes Win'
                    : game.result === 'L'
                    ? 'Final · Loss'
                    : isDraw
                    ? 'Final · Draw'
                    : 'Final'}
                </span>
              )}
              {!game.completed && <span className="gdd-badge">Scheduled</span>}
            </div>
          </div>

          <div className="gdd-matchup">
            <div className="gdd-team">
              <div className="gdd-team__logo-wrap" style={{ borderColor: 'rgba(173,0,0,0.6)' }}>
                <BrandMark variant="paw" height={28} decorative />
              </div>
              <div className="gdd-team__meta">
                <div className="gdd-team__kicker gdd-team__kicker--usd">USD Coyotes</div>
                <div className="gdd-team__name">South Dakota</div>
              </div>
            </div>

            <div className="gdd-scorebox">
              <div className="gdd-scorebox__nums">
                <span className="gdd-scorebox__usd">
                  {game.completed && game.usdScore !== null ? game.usdScore : '—'}
                </span>
                <span className="gdd-scorebox__sep">–</span>
                <span className="gdd-scorebox__opp">
                  {game.completed && game.oppScore !== null ? game.oppScore : '—'}
                </span>
              </div>
              <div className="gdd-scorebox__status">
                {sport === 'wvb' && game.completed
                  ? 'Sets Final'
                  : sport === 'wsoc' && game.completed
                  ? isDraw
                    ? 'Full Time · Draw'
                    : 'Full Time'
                  : game.completed
                  ? 'Final'
                  : 'Upcoming'}
              </div>
            </div>

            <div className="gdd-team gdd-team--opp">
              <div className="gdd-team__meta">
                <div className="gdd-team__kicker">
                  {game.location === 'away' ? 'Host' : 'Opponent'}
                </div>
                <div className="gdd-team__name" title={oppName}>
                  {game.opponent?.rank ? `#${game.opponent.rank} ` : ''}
                  {oppName}
                </div>
              </div>
              <OpponentLogo src={oppLogo} abbr={oppShort} name={oppName} />
            </div>
          </div>

          <div className="gdd-meta-strip">
            <span className="gdd-meta-item">
              <Calendar size={12} /> {game.dateDisplay || game.date?.slice(0, 10) || 'TBD'}
            </span>
            {game.venue && (
              <span className="gdd-meta-item">
                <MapPin size={12} /> {game.venue}
              </span>
            )}
            {game.attendance ? (
              <span className="gdd-meta-item">
                <Users size={12} /> {Number(game.attendance).toLocaleString()}
              </span>
            ) : null}
          </div>

          {/* 3 Interactive Broadcast Tabs */}
          <nav className="gdd-tabs" role="tablist" aria-label="Game inspector views">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'breakdown'}
              className={`gdd-tab ${activeTab === 'breakdown' ? 'gdd-tab--active' : ''}`}
              onClick={() => setActiveTab('breakdown')}
            >
              <span>Team Breakdown &amp; Flow</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'usd'}
              className={`gdd-tab ${activeTab === 'usd' ? 'gdd-tab--active' : ''}`}
              onClick={() => setActiveTab('usd')}
            >
              <span>Coyotes Player Box</span>
              {usdPlayers.length > 0 && <span className="gdd-tab__count">{usdPlayers.length}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'opp'}
              className={`gdd-tab ${activeTab === 'opp' ? 'gdd-tab--active' : ''}`}
              onClick={() => setActiveTab('opp')}
            >
              <span>Opponent Player Box</span>
              {oppPlayers.length > 0 && <span className="gdd-tab__count">{oppPlayers.length}</span>}
            </button>
          </nav>
        </header>

        {/* Scrollable Content Body */}
        <div className="gdd-body">
          {activeTab === 'breakdown' && (
            <>
              {/* Line Score Table */}
              {periods.length > 0 && (
                <div className="gdd-section">
                  <div className="gdd-section__head">
                    <span className="gdd-section__title">
                      {sport === 'wvb'
                        ? 'Set-by-Set Score'
                        : sport === 'wsoc'
                        ? 'Half-by-Half Score'
                        : 'Period Line Score'}
                    </span>
                  </div>
                  <div className="gdd-table-scroll">
                    <table className="linescore-table">
                      <thead>
                        <tr>
                          <th>Team</th>
                          {periods.map((p) => (
                            <th key={p}>{p}</th>
                          ))}
                          <th>{sport === 'wvb' ? 'Sets' : sport === 'wsoc' ? 'Goals' : 'Final'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td style={{ color: 'var(--coyote-red)' }}>SDAK</td>
                          {periods.map((p, i) => (
                            <td key={p}>{usdLines[i] ?? '—'}</td>
                          ))}
                          <td>{game.usdScore ?? '—'}</td>
                        </tr>
                        <tr>
                          <td>{oppShort}</td>
                          {periods.map((p, i) => (
                            <td key={p}>{oppLines[i] ?? '—'}</td>
                          ))}
                          <td>{game.oppScore ?? '—'}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Sport-Specific Splits */}
              {splitTiles.length > 0 && (
                <div className="gdd-section">
                  <div className="gdd-section__head">
                    <span className="gdd-section__title">
                      {sport === 'football'
                        ? 'Drives & Efficiency Splits'
                        : sport === 'wsoc'
                        ? 'Shots & Set-Piece Splits'
                        : 'Game Flow Splits'}
                    </span>
                    <span className="kicker">USD (Red) vs {oppShort}</span>
                  </div>
                  <div className="gdd-splits-grid">
                    {splitTiles.map((tile) => (
                      <div key={tile.label} className="gdd-split-tile">
                        <span className="gdd-split-tile__label">
                          <StatTerm term={tile.label} sport={sport}>
                            {tile.label}
                          </StatTerm>
                        </span>
                        <div className="gdd-split-tile__pair">
                          <span className="gdd-split-tile__usd">
                            {tile.uText ?? fmtInt(tile.u)}
                          </span>
                          <span className="gdd-split-tile__opp">
                            {oppShort}: {tile.oText ?? fmtInt(tile.o)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Soccer Scoring Timeline */}
              {sport === 'wsoc' && soccerGoals.length > 0 && (
                <div className="gdd-section">
                  <div className="gdd-section__head">
                    <span className="gdd-section__title">Scoring Timeline</span>
                    <span className="kicker">{soccerGoals.length} Goal{soccerGoals.length === 1 ? '' : 's'}</span>
                  </div>
                  <div className="gdd-timeline">
                    {soccerGoals.map((ev, idx) => {
                      const isUsd =
                        ev.team === 'usd' ||
                        String(ev.team || '').toLowerCase() === 'south dakota' ||
                        String(ev.teamAbbr || '').toUpperCase() === 'USD' ||
                        String(ev.teamAbbr || '').toUpperCase() === 'SDAK';
                      const rawMin = ev.minute ?? ev.clock ?? ev.time;
                      const minLabel =
                        rawMin != null && String(rawMin).trim() !== ''
                          ? String(rawMin).includes("'") || String(rawMin).includes(':')
                            ? String(rawMin)
                            : `${rawMin}'`
                          : '—';
                      const assistText = ev.assist || ev.assists;
                      const desc =
                        ev.scorer
                          ? `${ev.scorer}${assistText ? ` (Assist: ${assistText})` : ''}`
                          : ev.text || ev.description || 'Goal';
                      return (
                        <div
                          key={`${minLabel}-${idx}`}
                          className={`gdd-play ${isUsd ? 'gdd-play--usd' : 'gdd-play--opp'}`}
                        >
                          <span className="gdd-play__clock">{minLabel}</span>
                          <span
                            className={`gdd-play__team ${isUsd ? 'gdd-play__team--usd' : ''}`}
                          >
                            {isUsd ? 'USD' : ev.teamAbbr || oppShort}
                          </span>
                          <div className="gdd-play__text">
                            <span className="gdd-play__type">{ev.type || 'GOAL'}</span>
                            {desc}
                          </div>
                          <span className="gdd-play__score">
                            {ev.usdScore != null && ev.oppScore != null
                              ? `${ev.usdScore}–${ev.oppScore}`
                              : ev.score || '—'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Soccer Discipline & Cautions */}
              {sport === 'wsoc' && Array.isArray(details?.cautions) && details.cautions.length > 0 && (
                <div className="gdd-section">
                  <div className="gdd-section__head">
                    <span className="gdd-section__title">Discipline &amp; Bookings</span>
                    <span className="kicker">{details.cautions.length} Card{details.cautions.length === 1 ? '' : 's'}</span>
                  </div>
                  <div className="gdd-timeline">
                    {details.cautions.map((c, idx) => {
                      const isUsd = c.team === 'usd';
                      const isRed = String(c.type || '').toLowerCase() === 'red';
                      const minLabel = c.minute != null ? `${c.minute}'` : c.clock || '—';
                      return (
                        <div
                          key={`${minLabel}-${c.player || idx}-${idx}`}
                          className={`gdd-play ${isUsd ? 'gdd-play--usd' : 'gdd-play--opp'}`}
                        >
                          <span className="gdd-play__clock">{minLabel}</span>
                          <span className={`gdd-play__team ${isUsd ? 'gdd-play__team--usd' : ''}`}>
                            {isUsd ? 'USD' : c.teamAbbr || oppShort}
                          </span>
                          <div className="gdd-play__text">
                            <span
                              className="gdd-play__type"
                              style={{ color: isRed ? 'var(--coyote-red)' : 'var(--tone-caution)' }}
                            >
                              {isRed ? 'RED CARD' : 'YELLOW CARD'}
                            </span>
                            {c.player || 'Team / Bench'}
                            {c.jersey && String(c.jersey) !== '0' ? ` (#${c.jersey})` : ''}
                          </div>
                          <span className="gdd-play__score">{c.clock || ''}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Volleyball Set-by-Set Hitting Breakdown */}
              {sport === 'wvb' && setStats.length > 0 && (
                <div className="gdd-section">
                  <div className="gdd-section__head">
                    <span className="gdd-section__title">Set-by-Set Hitting Breakdown</span>
                    <span className="kicker">K-E-TA &amp; Attack %</span>
                  </div>
                  <div className="gdd-table-scroll">
                    <table className="gdd-set-matrix">
                      <thead>
                        <tr>
                          <th>Set</th>
                          <th>Score</th>
                          <th>USD K-E-TA</th>
                          <th>
                            <StatTerm term="hitPct" sport="wvb">
                              USD Hit%
                            </StatTerm>
                          </th>
                          <th>{oppShort} K-E-TA</th>
                          <th>
                            <StatTerm term="hitPct" sport="wvb">
                              {oppShort} Hit%
                            </StatTerm>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {setStats.map((s) => {
                          const uEdge =
                            toFiniteNumber(s.usdHitPct) !== null &&
                            toFiniteNumber(s.oppHitPct) !== null &&
                            Number(s.usdHitPct) > Number(s.oppHitPct);
                          return (
                            <tr key={s.set}>
                              <td>Set {s.set}</td>
                              <td>
                                {s.usdPts != null && s.oppPts != null
                                  ? `${s.usdPts}–${s.oppPts}`
                                  : '—'}
                              </td>
                              <td>
                                {s.usdKills ?? 0}-{s.usdErrors ?? 0}-{s.usdTa ?? 0}
                              </td>
                              <td className={uEdge ? 'gdd-cell-edge' : 'gdd-cell-hi'}>
                                {fmtHit(s.usdHitPct)}
                              </td>
                              <td>
                                {s.oppKills ?? 0}-{s.oppErrors ?? 0}-{s.oppTa ?? 0}
                              </td>
                              <td>{fmtHit(s.oppHitPct)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Game Leaders (with PlayerAvatars) */}
              <GameLeadersSection
                sport={sport}
                gameDetails={details}
                oppShort={oppShort}
                onSelectPlayer={onSelectPlayer}
              />

              {/* Team Box-Score Side-by-Side Comparison Bars */}
              {comparisons.length > 0 ? (
                <div className="gdd-section gdd-section--padded">
                  <div className="row-between" style={{ marginBottom: '14px' }}>
                    <span className="kicker kicker--accent">USD Coyotes</span>
                    <span className="kicker">Team Box Comparison</span>
                    <span className="kicker">{oppShort}</span>
                  </div>
                  <div className="stack-sm">
                    {comparisons.map((row) => {
                      const uNum = toFiniteNumber(row.uVal);
                      const oNum = toFiniteNumber(row.oVal);
                      const maxVal = Math.max(
                        uNum !== null ? Math.abs(uNum) : 0,
                        oNum !== null ? Math.abs(oNum) : 0,
                        0.001
                      );
                      const uPct = uNum !== null ? Math.min(100, (Math.abs(uNum) / maxVal) * 100) : 0;
                      const oPct = oNum !== null ? Math.min(100, (Math.abs(oNum) / maxVal) * 100) : 0;
                      const usdEdge =
                        uNum !== null && oNum !== null
                          ? row.lowerBetter
                            ? uNum < oNum
                            : uNum > oNum
                          : false;

                      return (
                        <div className="compare-bar-row" key={row.label}>
                          <div className="compare-bar-row__top">
                            <span
                              style={{
                                fontWeight: usdEdge ? 700 : 500,
                                color: usdEdge ? 'var(--coyote-red)' : 'var(--ink-primary)',
                              }}
                            >
                              {row.uText ?? (row.fmt ? row.fmt(row.uVal) : row.uVal ?? '—')}
                            </span>
                            <span className="compare-bar-row__label">
                              <StatTerm term={row.label} sport={sport}>
                                {row.label}
                              </StatTerm>
                            </span>
                            <span style={{ textAlign: 'right', color: 'var(--ink-secondary)' }}>
                              {row.oText ?? (row.fmt ? row.fmt(row.oVal) : row.oVal ?? '—')}
                            </span>
                          </div>
                          <div className="compare-bar-row__track">
                            <div className="compare-bar-row__left">
                              <div
                                style={{
                                  width: `${uPct}%`,
                                  background: 'var(--coyote-red)',
                                }}
                              />
                            </div>
                            <div className="compare-bar-row__right">
                              <div
                                style={{
                                  width: `${oPct}%`,
                                  background: 'var(--pewter-mid)',
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="gdd-section">
                  <div className="gdd-empty">
                    {game.completed
                      ? 'Detailed team box-score splits were not published by the source feed for this matchup.'
                      : 'This game is upcoming. Open the Next Game tab for the matchup preview or run Live Sync after the final whistle.'}
                  </div>
                </div>
              )}

              {/* Football Scoring Plays Timeline */}
              {sport === 'football' && scoringByQuarter.length > 0 && (
                <div className="gdd-section">
                  <div className="gdd-section__head">
                    <span className="gdd-section__title">Scoring Plays Timeline</span>
                    <span className="kicker">
                      {details.scoringPlays.length} Scoring Drives/Plays
                    </span>
                  </div>
                  <div className="gdd-timeline">
                    {scoringByQuarter.map((group) => (
                      <React.Fragment key={group.key}>
                        <div className="gdd-timeline__qtr">{group.label}</div>
                        {group.plays.map((play, idx) => {
                          const isUsd = play.team === 'usd';
                          return (
                            <div
                              key={`${group.key}-${idx}`}
                              className={`gdd-play ${isUsd ? 'gdd-play--usd' : 'gdd-play--opp'}`}
                            >
                              <span className="gdd-play__clock">{play.clock || '—'}</span>
                              <span
                                className={`gdd-play__team ${
                                  isUsd ? 'gdd-play__team--usd' : ''
                                }`}
                              >
                                {isUsd ? 'USD' : play.teamAbbr || oppShort}
                              </span>
                              <div className="gdd-play__text">
                                {play.type && <span className="gdd-play__type">{play.type}</span>}
                                {play.text}
                              </div>
                              <span className="gdd-play__score">
                                {play.usdScore ?? '—'}–{play.oppScore ?? '—'}
                              </span>
                            </div>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              )}

              {/* Basketball Notable Scoring Runs */}
              {(sport === 'mbb' || sport === 'wbb') && scoringRuns.length > 0 && (
                <div className="gdd-section">
                  <div className="gdd-section__head">
                    <span className="gdd-section__title">Key Scoring Runs</span>
                    <span className="kicker">Largest Runs</span>
                  </div>
                  <div className="gdd-timeline">
                    {scoringRuns.slice(0, 6).map((run, idx) => {
                      const isUsd = run.team === 'usd';
                      return (
                        <div
                          key={idx}
                          className={`gdd-play ${isUsd ? 'gdd-play--usd' : 'gdd-play--opp'}`}
                        >
                          <span className="gdd-play__clock">
                            {sport === 'wbb' ? `Q${run.period}` : `H${run.period}`}
                          </span>
                          <span
                            className={`gdd-play__team ${isUsd ? 'gdd-play__team--usd' : ''}`}
                          >
                            {isUsd ? 'USD' : oppShort}
                          </span>
                          <div className="gdd-play__text">
                            <span className="gdd-play__type">
                              {run.points}–{run.oppPoints ?? 0} RUN
                            </span>
                            {run.startClock && run.endClock
                              ? `${run.startClock} to ${run.endClock}`
                              : 'Scoring run'}
                          </div>
                          <span className="gdd-play__score">
                            {run.usdScore ?? '—'}–{run.oppScore ?? '—'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

          {/* TAB 2: COYOTES PLAYER BOX */}
          {activeTab === 'usd' && (
            <>
              {sport === 'football' && (
                <FootballUnitBoxes
                  players={usdPlayers}
                  team="usd"
                  teamLabel="South Dakota"
                  onSelectPlayer={onSelectPlayer}
                />
              )}
              {(sport === 'mbb' || sport === 'wbb') && (
                <BasketballBox
                  players={usdPlayers}
                  team="usd"
                  sport={sport}
                  teamLabel="South Dakota Coyotes"
                  onSelectPlayer={onSelectPlayer}
                />
              )}
              {sport === 'wvb' && (
                <VolleyballBox
                  players={usdPlayers}
                  team="usd"
                  teamLabel="South Dakota Coyotes"
                  onSelectPlayer={onSelectPlayer}
                />
              )}
              {sport === 'wsoc' && (
                <SoccerBox
                  players={usdPlayers}
                  team="usd"
                  teamLabel="South Dakota Coyotes"
                  onSelectPlayer={onSelectPlayer}
                />
              )}
            </>
          )}

          {/* TAB 3: OPPONENT PLAYER BOX */}
          {activeTab === 'opp' && (
            <>
              {sport === 'football' && (
                <FootballUnitBoxes players={oppPlayers} team="opp" teamLabel={oppName} />
              )}
              {(sport === 'mbb' || sport === 'wbb') && (
                <BasketballBox players={oppPlayers} team="opp" sport={sport} teamLabel={oppName} />
              )}
              {sport === 'wvb' && (
                <VolleyballBox players={oppPlayers} team="opp" teamLabel={oppName} />
              )}
              {sport === 'wsoc' && (
                <SoccerBox players={oppPlayers} team="opp" teamLabel={oppName} />
              )}
            </>
          )}

          {game.source && (
            <div className="kicker" style={{ fontSize: '0.65rem' }}>
              Verified Feed: {game.source}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
