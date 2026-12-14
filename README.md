# USD Coyotes Hub

Fan-made Division I athletics stats hub and analytics platform covering South Dakota Coyotes sports.

**Disclaimer:** This site is made by fans and has no affiliation with the University of South Dakota as an institution. It does not use official USD, Summit League, or MVFC logos or marks.

A Vite + React front end reads season JSON under `public/data/` and runs a pure JavaScript analytics engine in the browser. A Python 3 standard-library pipeline scrapes ESPN and GoYotes (Sidearm) feeds, writes those JSON files, and optionally exposes a local sync/import API. Production data is refreshed by a scheduled GitHub Action that commits updated `public/data/*.json`.

**Covered sports**

| Key | Sport | Conference |
| --- | --- | --- |
| `football` | Men's Football | MVFC (FCS) |
| `mbb` | Men's Basketball | Summit League |
| `wbb` | Women's Basketball | Summit League |
| `wvb` | Women's Volleyball | Summit League |
| `wsoc` | Women's Soccer | Summit League |

---

## Features

- **Hub overview** — Cross-program records, signature metrics, recent results, and upcoming games across all five sports
- **Per-sport workspaces** — Overview, Next Game scout, Players, and Games & Trends (hash routes like `#football/next-game`)
- **Sport-native analytics** — Yards per play / havoc (football), Four Factors & ratings (basketball), hitting & sideout (volleyball), xG & goalkeeping (soccer)
- **Next-game matchup scout** — Tale of the tape, win probability / projected score, opponent players to watch, and tactical insight cards
- **Player profiles & game detail** — Stacked drawers for roster leaders, box scores, and role-aware evaluations
- **Stats glossary** — Plain-English dictionary for cross-sport and sport-specific metrics
- **Live sync & import (local)** — Optional Python API on port `8787` for scrape sync and CSV/JSON game import (proxied at `/api/*` in Vite)
- **Scheduled data refresh** — Daily GitHub Action syncs stats and pushes `public/data/` changes

Headshots are never stored in the repo. The pipeline resolves remote HTTPS URLs from school athletics sites first, with ESPN CDN only as fallback. See [`pipeline/README.md`](pipeline/README.md).

---

## Project structure

```
usd-coyotes-hub/
├── index.html                 # App shell + brand fonts
├── package.json               # Node scripts & frontend deps
├── vite.config.js             # Dev/preview server + /api → :8787 proxy
├── vercel.json                # Vercel build + /data/* cache headers
├── .github/workflows/
│   └── sync-data.yml          # Daily (and manual) Python stats sync
├── public/
│   ├── favicon.svg            # Neutral text favicon (no official marks)
│   └── data/                  # Canonical season JSON (served statically)
│       ├── meta.json          # Hub index: records, seasons, next games
│       ├── football.json
│       ├── mbb.json
│       ├── wbb.json
│       ├── wvb.json
│       └── wsoc.json
├── pipeline/                  # Python 3.12+ stdlib ingestion & API
│   ├── sync_all.py            # CLI orchestrator for all sports
│   ├── server.py              # Local sync/import HTTP API (:8787)
│   ├── common.py              # Shared fetch/parse/meta helpers
│   ├── basketball_core.py     # Shared MBB/WBB scraping logic
│   ├── fetch_*.py             # Per-sport fetchers (+ fetch_matchups.py)
│   └── README.md              # Pipeline-specific docs
├── src/
│   ├── main.jsx / App.jsx     # Bootstrap, routing, drawers, sync UI
│   ├── config.js              # SYNC_ENABLED feature flag
│   ├── hooks/useSportsData.js # Load JSON, seasons, sync/import
│   ├── analytics/             # Pure JS analytics engines
│   ├── views/                 # Hub + five sport views
│   ├── components/            # Nav, tables, charts, drawers, scout
│   ├── data/statDictionary.js # Glossary content
│   └── styles/                # Design tokens & layout CSS
└── tests/analytics/           # Node built-in test runner suites
```

**Runtime split**

1. **Static data** — `public/data/*.json` is the source of truth for the UI and for analytics tests.
2. **Browser analytics** — `src/analytics/` transforms raw season data into summaries, insights, matchups, and player profiles (no server required).
3. **Ingestion** — `pipeline/` rebuilds the JSON from live sources; GitHub Actions does this in production; `server.py` does it on demand locally.

---

## Requirements

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | 18+ (tested on 22) | Frontend build and `npm test:analytics` |
| npm | 9+ | Ships with Node |
| Python | 3.12+ | Pipeline only; **stdlib only** (no pip packages) |

Frontend dependencies: `react`, `react-dom`, `lucide-react`, plus Vite and `@vitejs/plugin-react` as devDependencies.

---

## Setup

```bash
git clone <repo-url> usd-coyotes-hub
cd usd-coyotes-hub
npm install
```

Committed `public/data/*.json` is enough to run the UI. To refresh from live feeds:

```bash
python3 pipeline/sync_all.py
```

Optional local scrape cache lives under `data/cache/` (gitignored). Pass `--use-cache` to reuse cached HTTP responses during development.

---

## Usage

### Frontend (dev)

```bash
npm run dev
```

Opens Vite at [http://localhost:5173](http://localhost:5173) (`0.0.0.0:5173`). Hash routes:

- `#` or empty — Hub overview  
- `#football`, `#mbb`, `#wbb`, `#wvb`, `#wsoc` — Sport home  
- `#football/next-game`, `#mbb/players`, … — Sport sub-tabs (`overview` | `next-game` | `players` | `games-trends`)

### Production build

```bash
npm run build
npm run preview   # serves dist/ on :4173 with the same /api proxy
```

Deploy target is a static Vite app (configured for Vercel via `vercel.json`). `/data/*` responses use short browser cache and longer CDN cache with stale-while-revalidate.

### Data pipeline

```bash
# All five sports → public/data/{sport}.json + meta.json
python3 pipeline/sync_all.py

# One sport / season
python3 pipeline/sync_all.py --sport wsoc
python3 pipeline/sync_all.py --sport football --season 2026
python3 pipeline/sync_all.py --sport mbb --use-cache
```

### Local sync & import API

In a second terminal:

```bash
python3 pipeline/server.py
```

Vite proxies `/api` to `http://127.0.0.1:8787`. Endpoints:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/status` | `meta.json` + live sync state |
| `POST` | `/api/sync` | Body: `{"sport":"all"\|"football"\|…, "season":"2026"}` |
| `POST` | `/api/import` | Merge CSV/JSON game rows into `public/data/<sport>.json` |

The Sync UI in the app is enabled in local `npm run dev`. Production builds leave it off unless you set `VITE_ENABLE_SYNC=true` at build time (for a private host that also runs `server.py`).

---

## Configuration

| Variable / flag | Where | Effect |
| --- | --- | --- |
| `VITE_ENABLE_SYNC` | Build-time env | Set to `true` to show Sync/Import UI outside Vite DEV |
| `SYNC_ENABLED` | `src/config.js` | `import.meta.env.DEV \|\| VITE_ENABLE_SYNC === 'true'` |
| Vite `/api` proxy | `vite.config.js` | Forwards to local pipeline server on port `8787` |
| Cache-Control for `/data/*` | `vercel.json` | CDN/browser caching for static season JSON |
| Workflow `sport` input | `.github/workflows/sync-data.yml` | Manual dispatch: `all` or a single sport key |

No other runtime env files are required for a normal local or Vercel deploy.

---

## Testing

Analytics engines are tested with Node’s built-in test runner against fixtures and live `public/data/*.json`:

```bash
npm run test:analytics
# equivalent: node --test tests/analytics/*.test.js
```

Coverage includes shared math helpers, each sport analyzer, matchup scout, player profiles, the stats dictionary, and a full five-sport hub summary. All suites should pass with the committed datasets.

There is no separate frontend component test suite or Python unit suite in-repo today; validate the UI with `npm run dev` and the pipeline with a targeted `python3 pipeline/sync_all.py --sport <key>`.

---

## How the code works

```text
┌─────────────────────┐     writes      ┌──────────────────────┐
│  pipeline/ (Python) │ ──────────────► │  public/data/*.json  │
│  sync_all / fetch_* │                 │  + meta.json         │
└──────────┬──────────┘                 └──────────┬───────────┘
           │ optional API (:8787)                  │ fetch
           ▼                                       ▼
┌─────────────────────┐                 ┌──────────────────────┐
│  SyncModal / import │ ◄── /api/* ──── │  useSportsData hook  │
└─────────────────────┘                 └──────────┬───────────┘
                                                   │ datasets
                                                   ▼
                                        ┌──────────────────────┐
                                        │  src/analytics/*     │
                                        │  analyzeSport /      │
                                        │  matchup / profiles  │
                                        └──────────┬───────────┘
                                                   │ props
                                                   ▼
                                        ┌──────────────────────┐
                                        │  App → Hub + Views   │
                                        │  drawers, glossary   │
                                        └──────────────────────┘
```

1. **`useSportsData`** loads `meta.json` and each sport file, tracks selected seasons / hub “current vs prior” cycle, and (when enabled) talks to `/api/status`, `/api/sync`, and `/api/import`. Browser-side CSV/JSON import still works offline by merging into React state.
2. **`App.jsx`** owns hash routing, theme classes per sport, drawer stack (game ↔ player), glossary context, and calls `analyzeSport` / `analyzeNextGameMatchup` / `analyzePlayerProfile` whenever datasets or seasons change.
3. **`src/analytics/`** is framework-free ES modules. `common.js` holds safe numeric helpers and season/game utilities; sport modules emit summaries, game logs, insights, and leaderboards; `matchup.js` and `playerProfile.js` layer competitive and individual views on top.
4. **Views & components** render those analytics objects: shared charts (`Sparkline`, `TrendLineChart`, `RadarChart`, …), `NextGameScout`, `StatTable`, `InsightCard`, and sport-specific layouts under `src/views/`.
5. **Pipeline** fetchers normalize ESPN schedules/box data and GoYotes Sidearm roster/stats pages into a common JSON shape (`sport`, `team`, `seasons[season].{games, players, record, …}`, `nextGame`). `rebuild_meta_json` rolls that into the hub index. Matchup enrichment (opponent rosters/headshots) lives in `fetch_matchups.py` / `common.resolve_school_roster_headshots`.

---

## Scripts reference

| Command | Description |
| --- | --- |
| `npm run dev` | Vite dev server on `0.0.0.0:5173` |
| `npm run build` | Production build → `dist/` |
| `npm run preview` | Preview `dist/` on `0.0.0.0:4173` |
| `npm run test:analytics` | Run analytics unit tests |
| `python3 pipeline/sync_all.py` | Refresh sport JSON (+ meta) |
| `python3 pipeline/server.py` | Local sync/import API on `:8787` |

---

## Related docs

- [`pipeline/README.md`](pipeline/README.md) — Ingestion sources, headshot policy, sync CLI, and API details
- [`docs/charlie-data.md`](docs/charlie-data.md) — Nightly season-desk files (`public/data/charlie/`, `public/cards/`) and `npm run validate:charlie`
