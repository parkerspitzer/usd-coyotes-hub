# USD Coyotes Data Ingestion & Live Sync Pipeline

Python 3 standard-library pipeline for fetching real University of South Dakota Coyotes NCAA Division I game-by-game, player-level, and next-game scouting statistics across all 5 sports:

1. **Men's Football** (`football.json`) — MVFC / FCS (ESPN API team `233` + GoYotes Sidearm cumulative, Red Zone, individual defensive FF/FR/QBH/PBU/blocked kicks, passing long, and punting stats)
2. **Men's Basketball** (`mbb.json`) — The Summit League (ESPN API team `233` + GoYotes Sidearm rosters)
3. **Women's Basketball** (`wbb.json`) — The Summit League (ESPN API team `233` + GoYotes Sidearm rosters)
4. **Women's Volleyball** (`wvb.json`) — The Summit League (GoYotes Sidearm stats, box scores & rosters + ESPN schedule metadata)
5. **Women's Soccer** (`wsoc.json`) — The Summit League (GoYotes Sidearm stats, period box scores, scoring plays, cautions, individual outfield & goalkeeper stats & rosters + ESPN NCAA Women's Soccer API team `20633`)

## Logo & Mark Policy

- Official USD, Summit League, MVFC, and opponent team logos/marks are **not** fetched, stored, or served.
- Season JSON keeps `logo` fields as `null`; the UI uses neutral text abbreviations instead.

## Headshot Policy (Zero Local Photo Storage)

- Player photos are **never** downloaded or stored locally in the repository or cache (only JSON/HTML text is cached under `data/cache/`).
- All player headshots are resolved as **direct remote HTTPS URLs** prioritizing official school athletics websites first:
  - **USD Coyotes (all 5 sports)**: `goyotes.com` official Sidearm roster image URLs (with ESPN CDN fallback only if a player lacks a GoYotes portrait).
  - **Next-Game Opponents (`fetch_matchups.py`)**: `resolve_school_roster_headshots()` in `pipeline/common.py` resolves direct school-site portraits from both Classic Sidearm and Sidearm NextGen (`__NUXT_DATA__`) athletics domains (e.g., `tarletonsports.com`, `unfospreys.com`, `godrakebulldogs.com`, `gojacks.com`), falling back to ESPN CDN only when a school website is unreachable or lacks a photo.

## Quick Start

Sync all 5 sports (writes `public/data/{football,mbb,wbb,wvb,wsoc}.json` and `public/data/meta.json`):

```bash
python3 pipeline/sync_all.py
```

Sync a single sport or specific season:

```bash
python3 pipeline/sync_all.py --sport wsoc
python3 pipeline/sync_all.py --sport football
python3 pipeline/sync_all.py --sport wvb --season 2026
python3 pipeline/sync_all.py --sport mbb --use-cache
```

## Live Sync & Import API Server

Start the lightweight CORS-enabled HTTP server on port `8787` (proxied at `/api/*` by Vite):

```bash
python3 pipeline/server.py
```

### Endpoints

- `GET /api/status` — Returns `meta.json` plus live sync status (`syncing`, `activeSport`, `lastSyncResult`).
- `POST /api/sync` — Runs live scrape. Optional JSON body: `{"sport": "all"|"football"|"mbb"|"wbb"|"wvb"|"wsoc", "season": "2026"}`.
- `POST /api/import` — Merges uploaded JSON or CSV game rows into `public/data/<sport>.json` and updates `meta.json`. Body: `{"sport": "wsoc", "season": "2026", "format": "csv"|"json", "content": "..."}` or `{"sport": "mbb", "season": "2026-27", "games": [...]}`.
