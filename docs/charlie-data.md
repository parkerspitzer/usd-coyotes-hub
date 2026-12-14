# Charlie season files

The nightly job that used to publish the standalone season dashboards now commits files in this repo. A push to `main` redeploys the Vercel site. Do not write these files through `/api/sync` or `/api/import`. Those endpoints rebuild `public/data/{football,mbb,wbb,wvb,wsoc,meta}.json` from ESPN and goyotes.com and would not touch this set.

Run this before committing:

```bash
npm run validate:charlie
```

## Files the job must write

All paths are from the repo root. Dates in these files are calendar dates (`YYYY-MM-DD`), already in Central Time. Do not write UTC instants.

| Path | What it is |
| --- | --- |
| `public/data/charlie/mbb-2026-27.json` | Men's basketball season: `meta`, `record`, `games` (schedule, scores, box scores), `cumulative`, `standings`, `notes` |
| `public/data/charlie/wbb-2026-27.json` | Same shape for women's basketball |
| `public/data/charlie/mbb-2026-27-gamelogs.json` | One line per player per game. `players` is an object keyed by "First Last" |
| `public/data/charlie/wbb-2026-27-gamelogs.json` | Same shape for women's basketball |
| `public/data/charlie/football-2026.json` | Playoff path, next game, and dated storylines. Each storyline has `asOf`, `title`, and `source` |
| `public/data/charlie/cards.json` | Manifest of share-card PNGs |
| `public/cards/football/*.png` | Football cards listed in the manifest |
| `public/cards/mbb/*.png` | Men's basketball cards |
| `public/cards/wbb/*.png` | Women's basketball cards |

Replace a card by writing the same filename. Add a card by appending an object to `cards.json` (`file`, `title`, `width`, `height`, `alt`) and putting the PNG under `public/cards/<sport>/`.

### Season file

`meta.sources` must include `schedule`. Each game needs `date`, `opponent`, and `status` of `final` or `upcoming`. Finals need numeric `usd` and `opp`. Finals that have a box score put player lines on `box.usd_players` and team rebounds on `box.usd_totals.reb` / `box.opp_totals.reb`. `standings` is an array (empty is allowed). `notes` holds sourced sentences only, each with a URL.

### Game logs

`source` and `crosscheck_vs_cumulative` are required. Set `crosscheck_vs_cumulative` to the string `all players match goyotes season totals on GP and all 16 counting stats` when the sums match, or to an array of `{ player, issue }` when they do not. The site then shows a warning.

Each line needs `date`, `min`, `pts`, `fgm`, `fga`, `ftm`, `fta`, `reb`, and `ast`. The site computes Risers & Fallers from this file:

- At least 10 minutes per game and at least 8 games.
- Last 5 appearances versus the season rate.
- Signals: points, rebounds, and assists per 40, plus true shooting `PTS / (2 × (FGA + 0.44 × FTA))`.
- A per-40 signal counts at 10% and at least 1.0 per 40. True shooting counts at 3 percentage points.
- Rising or Cooling needs a net of 2. Otherwise Steady.

### Football file

`playoff.path` is the bracket in order. A finished node has `status: "final"`, `round`, `date`, `opponent`, `usd`, and `opp`. The next game lives in `playoff.next` with `round`, `date`, `time_ct`, and `opponent`. `storylines[]` each need `asOf`, `title`, and `source`.

## Which numbers come from where

| Shown on the site | Source |
| --- | --- |
| Season desk splits, rebound record, under-60 record, rolling charts, standings table, sourced notes | `public/data/charlie/*-2026-27.json` (goyotes.com box scores, season stats, and the Summit standings page) |
| Risers & Fallers | `public/data/charlie/*-gamelogs.json`, computed in the browser |
| Playoff path, semifinal matchup line, dated football storylines | `public/data/charlie/football-2026.json` |
| Dome vs road points | Final scores in `public/data/football.json` (the site pipeline) |
| Share cards | PNG files listed in `public/data/charlie/cards.json` |
| Every other tab (overview, next game, players, games & trends, volleyball, soccer) | `public/data/{sport}.json` from `pipeline/` (ESPN plus goyotes.com) |

Where a Charlie file and the pipeline file disagree, the season desk shows the Charlie number because those files are the goyotes.com box scores. Dates and tip times everywhere else are the pipeline instant converted to America/Chicago, which matches the goyotes calendar date.

The pipeline does not publish a Summit rank until that season has a conference game. Before then the site says when league play opens, using the first conference date on the goyotes schedule when the Charlie file is present.
