#!/usr/bin/env python3
"""Master CLI orchestrator for USD Coyotes sports data ingestion.

Usage:
  python3 pipeline/sync_all.py
  python3 pipeline/sync_all.py --sport football
  python3 pipeline/sync_all.py --sport wvb --season 2026
  python3 pipeline/sync_all.py --use-cache
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path
from typing import Any

# Allow running directly as `python3 pipeline/sync_all.py` from repo root or anywhere
ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from pipeline import fetch_football, fetch_mbb, fetch_wbb, fetch_wsoc, fetch_wvb
from pipeline.common import rebuild_meta_json, utc_now_iso

SPORT_RUNNERS = {
    "football": fetch_football.run,
    "mbb": fetch_mbb.run,
    "wbb": fetch_wbb.run,
    "wvb": fetch_wvb.run,
    "wsoc": fetch_wsoc.run,
}


def sync_sports(
    sport: str = "all",
    seasons: list[str] | None = None,
    *,
    use_cache: bool = False,
) -> dict[str, Any]:
    """Run one or all sport fetchers and rebuild public/data/meta.json."""
    started = time.monotonic()
    targets = list(SPORT_RUNNERS.keys()) if sport == "all" else [sport]
    results: dict[str, Any] = {}
    top_warnings: list[str] = []

    for sp in targets:
        if sp not in SPORT_RUNNERS:
            raise ValueError(f"Unknown sport: {sp!r}. Expected one of: all, {', '.join(SPORT_RUNNERS)}")
        t0 = time.monotonic()
        try:
            payload = SPORT_RUNNERS[sp](seasons=seasons, use_cache=use_cache)
            season_keys = list(payload.get("seasons", {}).keys())
            total_games = sum(len(s.get("games", [])) for s in payload.get("seasons", {}).values())
            completed_games = sum(
                sum(1 for g in s.get("games", []) if g.get("completed"))
                for s in payload.get("seasons", {}).values()
            )
            default_s = payload.get("seasons", {}).get(payload.get("defaultSeason"), {})
            rec = default_s.get("record", {})
            ties = rec.get("ties", 0)
            rec_str = f"{rec.get('wins', 0)}-{rec.get('losses', 0)}" + (f"-{ties}" if ties else "")
            players_list = default_s.get("players", [])
            ng = payload.get("nextGame") or {}
            ng_opp = (ng.get("opponent") or {}).get("shortName") or (ng.get("opponent") or {}).get("name") or "N/A"
            ng_players = len((ng.get("opponent") or {}).get("players") or [])
            results[sp] = {
                "ok": True,
                "seasons": season_keys,
                "defaultSeason": payload.get("defaultSeason"),
                "record": rec_str,
                "games": total_games,
                "completedGames": completed_games,
                "players": len(players_list),
                "playersWithHeadshot": sum(1 for p in players_list if p.get("headshot")),
                "nextGameOpponent": ng_opp,
                "nextGameOppPlayers": ng_players,
                "warnings": payload.get("notes", []),
                "durationSeconds": round(time.monotonic() - t0, 2),
            }
        except Exception as exc:
            err = f"Sync failed for {sp}: {exc}"
            top_warnings.append(err)
            results[sp] = {"ok": False, "error": str(exc), "durationSeconds": round(time.monotonic() - t0, 2)}

    meta = rebuild_meta_json(warnings=top_warnings)
    return {
        "ok": all(r.get("ok") for r in results.values()),
        "sport": sport,
        "syncedAt": utc_now_iso(),
        "durationSeconds": round(time.monotonic() - started, 2),
        "results": results,
        "meta": meta,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Sync USD Coyotes stats across 5 NCAA D-I sports.")
    parser.add_argument(
        "--sport",
        choices=["all", "football", "mbb", "wbb", "wvb", "wsoc"],
        default="all",
        help="Sport to sync (default: all)",
    )
    parser.add_argument(
        "--season",
        action="append",
        help="Specific season key to fetch (repeatable, e.g. --season 2026 or --season 2026-27)",
    )
    parser.add_argument(
        "--use-cache",
        action="store_true",
        help="Reuse cached raw HTTP responses in data/cache when present",
    )
    args = parser.parse_args(argv)

    summary = sync_sports(sport=args.sport, seasons=args.season, use_cache=args.use_cache)
    print(f"\nUSD Coyotes Data Sync Complete ({summary['durationSeconds']}s) — ok={summary['ok']}")
    for sp, info in summary["results"].items():
        if info.get("ok"):
            print(
                f"  - {sp:8s}: {info['record']:7s} ({info['defaultSeason']}) | "
                f"games={info['games']} ({info['completedGames']} final) | "
                f"players={info['players']} ({info['playersWithHeadshot']} headshots) | "
                f"next={info['nextGameOpponent']} ({info['nextGameOppPlayers']} opp players) | "
                f"{info['durationSeconds']}s"
            )
            for w in info.get("warnings", []):
                print(f"      [warn] {w}")
        else:
            print(f"  - {sp:8s}: FAILED — {info.get('error')}")
    return 0 if summary["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
