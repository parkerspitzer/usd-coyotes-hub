#!/usr/bin/env python3
"""Lightweight HTTP Sync & Import API server for USD Coyotes Stats Hub.

Listens on http://127.0.0.1:8787 (with CORS enabled) and exposes:
  - GET  /api/status  -> returns meta.json + live sync job state
  - POST /api/sync    -> runs live scraper for all or one sport
  - POST /api/import  -> merges uploaded JSON/CSV game rows into public/data/<sport>.json
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from pipeline.basketball_core import _aggregate_team_season_stats as agg_bball_stats
from pipeline.common import (
    PUBLIC_DATA_DIR,
    compute_record,
    norm_key,
    parse_float,
    parse_int,
    rebuild_meta_json,
    utc_now_iso,
    write_json_atomic,
)
from pipeline.fetch_football import _aggregate_team_season_stats as agg_fb_stats
from pipeline.fetch_wsoc import _aggregate_wsoc_team_stats as agg_wsoc_stats
from pipeline.fetch_wvb import _aggregate_wvb_team_stats as agg_wvb_stats
from pipeline.sync_all import SPORT_RUNNERS, sync_sports

_STATE_LOCK = threading.Lock()
_SYNC_STATE: dict[str, Any] = {
    "syncing": False,
    "activeSport": None,
    "lastSyncResult": None,
}


def _load_meta() -> dict[str, Any]:
    meta_path = PUBLIC_DATA_DIR / "meta.json"
    if meta_path.exists():
        try:
            return json.loads(meta_path.read_text(encoding="utf-8"))
        except Exception:
            pass
    return rebuild_meta_json()


def _parse_bool(val: Any) -> bool:
    if isinstance(val, bool):
        return val
    return str(val or "").strip().lower() in ("1", "true", "yes", "y", "conf", "conference")


def _csv_row_to_game(row: dict[str, str], sport: str, idx: int) -> dict[str, Any]:
    """Convert a flexible CSV row dict into our canonical game schema."""
    lower = {k.strip().lower(): (v.strip() if v is not None else "") for k, v in row.items() if k}
    date_str = lower.get("datedisplay") or lower.get("date") or utc_now_iso()[:10]
    opp_name = lower.get("opponent") or lower.get("opponent_name") or f"Imported Opponent {idx+1}"
    loc = (lower.get("location") or "home").lower()
    if loc in ("h", "home"):
        loc = "home"
    elif loc in ("a", "away", "road"):
        loc = "away"
    else:
        loc = "neutral"

    usd_score = parse_int(lower.get("usdscore") or lower.get("usd_score") or lower.get("score_for"))
    opp_score = parse_int(lower.get("oppscore") or lower.get("opp_score") or lower.get("score_against"))
    completed = usd_score is not None and opp_score is not None
    res = None
    if completed:
        res = "W" if usd_score > opp_score else ("L" if usd_score < opp_score else "T")

    gid = lower.get("id") or f"import-{sport}-{date_str}-{norm_key(opp_name).replace(' ', '-')}"

    # Extract optional sport-specific numeric stat overrides
    team_stats: dict[str, Any] | None = None
    opp_stats: dict[str, Any] | None = None
    if completed:
        if sport == "football":
            team_stats = {
                "points": usd_score,
                "firstDowns": parse_int(lower.get("firstdowns")),
                "plays": parse_int(lower.get("plays")),
                "totalYards": parse_int(lower.get("totalyards")),
                "passYards": parse_int(lower.get("passyards")),
                "passComp": parse_int(lower.get("passcomp")),
                "passAtt": parse_int(lower.get("passatt")),
                "passTD": parse_int(lower.get("passtd"), 0),
                "interceptionsThrown": parse_int(lower.get("interceptionsthrown"), 0),
                "rushYards": parse_int(lower.get("rushyards")),
                "rushAtt": parse_int(lower.get("rushatt")),
                "rushTD": parse_int(lower.get("rushtd"), 0),
                "thirdDownConv": parse_int(lower.get("thirddownconv")),
                "thirdDownAtt": parse_int(lower.get("thirddownatt")),
                "fourthDownConv": parse_int(lower.get("fourthdownconv")),
                "fourthDownAtt": parse_int(lower.get("fourthdownatt")),
                "redZoneScores": parse_int(lower.get("redzonescores")),
                "redZoneAtt": parse_int(lower.get("redzoneatt")),
                "redZoneTDs": parse_int(lower.get("redzonetds")),
                "redZoneFGs": parse_int(lower.get("redzonefgs")),
                "turnovers": parse_int(lower.get("turnovers"), 0),
                "fumblesLost": parse_int(lower.get("fumbleslost"), 0),
                "sacks": parse_float(lower.get("sacks"), 0.0),
                "tfl": parse_float(lower.get("tfl"), 0.0),
                "defInt": parse_int(lower.get("defint"), 0),
                "forcedFumbles": parse_int(lower.get("forcedfumbles"), 0),
                "fumblesRecovered": parse_int(lower.get("fumblesrecovered"), 0),
                "passesDefended": parse_int(lower.get("passesdefended"), 0),
                "qbHurries": parse_int(lower.get("qbhurries"), 0),
                "penalties": parse_int(lower.get("penalties")),
                "penaltyYards": parse_int(lower.get("penaltyyards")),
                "possessionSeconds": parse_int(lower.get("possessionseconds")),
                "possessionDisplay": lower.get("possessiondisplay") or None,
            }
            opp_stats = {"points": opp_score}
        elif sport in ("mbb", "wbb"):
            team_stats = {
                "points": usd_score,
                "fgm": parse_int(lower.get("fgm")),
                "fga": parse_int(lower.get("fga")),
                "fg3m": parse_int(lower.get("fg3m")),
                "fg3a": parse_int(lower.get("fg3a")),
                "ftm": parse_int(lower.get("ftm")),
                "fta": parse_int(lower.get("fta")),
                "orb": parse_int(lower.get("orb")),
                "drb": parse_int(lower.get("drb")),
                "reb": parse_int(lower.get("reb")),
                "ast": parse_int(lower.get("ast")),
                "tov": parse_int(lower.get("tov")),
                "stl": parse_int(lower.get("stl")),
                "blk": parse_int(lower.get("blk")),
                "pf": parse_int(lower.get("pf")),
                "minutes": parse_int(lower.get("minutes"), 200),
            }
            opp_stats = {"points": opp_score, "minutes": 200}
        elif sport == "wvb":
            sp = (usd_score or 0) + (opp_score or 0)
            k = parse_int(lower.get("kills"), 0) or 0
            e = parse_int(lower.get("errors"), 0) or 0
            ta = parse_int(lower.get("ta"), 0) or 0
            bs = parse_int(lower.get("bs"), 0) or 0
            ba = parse_int(lower.get("ba"), 0) or 0
            aces = parse_int(lower.get("aces"), 0) or 0
            tb = round(bs + 0.5 * ba, 1)
            team_stats = {
                "setsWon": usd_score,
                "setsLost": opp_score,
                "setsPlayed": sp,
                "totalPointsScored": parse_int(lower.get("totalpointsscored")),
                "totalPointsAllowed": parse_int(lower.get("totalpointsallowed")),
                "kills": k,
                "errors": e,
                "ta": ta,
                "hitPct": round((k - e) / ta, 3) if ta > 0 else 0.0,
                "assists": parse_int(lower.get("assists"), 0) or 0,
                "aces": aces,
                "se": parse_int(lower.get("se"), 0) or 0,
                "re": parse_int(lower.get("re"), 0) or 0,
                "digs": parse_int(lower.get("digs"), 0) or 0,
                "bs": bs,
                "ba": ba,
                "be": parse_int(lower.get("be"), 0) or 0,
                "totalBlocks": tb,
                "bhe": parse_int(lower.get("bhe"), 0) or 0,
                "points": round(k + aces + tb, 1),
            }
            opp_stats = {"setsWon": opp_score, "setsLost": usd_score, "setsPlayed": sp}
        elif sport == "wsoc":
            shots = parse_int(lower.get("shots"))
            sog = parse_int(lower.get("shotsongoal") or lower.get("sog"))
            assists = parse_int(lower.get("assists"), 0) or 0
            team_stats = {
                "goals": usd_score or 0,
                "assists": assists,
                "points": 2 * (usd_score or 0) + assists,
                "shots": shots,
                "shotsOnGoal": sog,
                "sogPct": round(sog / shots, 3) if (shots and sog is not None and shots > 0) else None,
                "saves": parse_int(lower.get("saves")),
                "corners": parse_int(lower.get("corners")),
                "fouls": parse_int(lower.get("fouls")),
                "offsides": parse_int(lower.get("offsides")),
                "yellowCards": parse_int(lower.get("yellowcards") or lower.get("yc"), 0) or 0,
                "redCards": parse_int(lower.get("redcards") or lower.get("rc"), 0) or 0,
                "penaltyGoals": parse_int(lower.get("penaltygoals"), 0) or 0,
                "penaltyAtt": parse_int(lower.get("penaltyatt"), 0) or 0,
                "shutout": 1 if opp_score == 0 else 0,
            }
            opp_stats = {
                "goals": opp_score or 0,
                "assists": 0,
                "points": 2 * (opp_score or 0),
                "shots": parse_int(lower.get("oppshots")),
                "shotsOnGoal": parse_int(lower.get("oppsog")),
                "sogPct": None,
                "saves": parse_int(lower.get("oppsaves")),
                "corners": parse_int(lower.get("oppcorners")),
                "fouls": parse_int(lower.get("oppfouls")),
                "offsides": None,
                "yellowCards": 0,
                "redCards": 0,
                "penaltyGoals": 0,
                "penaltyAtt": 0,
                "shutout": 1 if usd_score == 0 else 0,
            }

    return {
        "id": gid,
        "date": f"{date_str}T00:00:00Z" if len(date_str) == 10 else date_str,
        "dateDisplay": date_str[:10],
        "opponent": {
            "id": "",
            "name": opp_name,
            "shortName": opp_name,
            "abbreviation": opp_name[:4].upper(),
            "logo": None,
            "rank": None,
        },
        "location": loc,
        "venue": lower.get("venue") or "",
        "attendance": parse_int(lower.get("attendance")),
        "isConference": _parse_bool(lower.get("isconference") or lower.get("conference")),
        "isPostseason": _parse_bool(lower.get("ispostseason") or lower.get("postseason")),
        "completed": completed,
        "result": res,
        "usdScore": usd_score,
        "oppScore": opp_score,
        "lineScores": {"periods": [], "usd": [], "opp": []},
        "teamStats": team_stats,
        "oppStats": opp_stats,
        "playerStats": [],
        "source": "import-csv",
    }


def _handle_import(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    sport = str(body.get("sport") or "").strip().lower()
    if sport not in SPORT_RUNNERS:
        return 400, {"ok": False, "error": f"Invalid sport {sport!r}. Must be one of: football, mbb, wbb, wvb, wsoc"}

    fp = PUBLIC_DATA_DIR / f"{sport}.json"
    if not fp.exists():
        return 404, {"ok": False, "error": f"Dataset {fp.name} not found. Run sync first."}

    dataset = json.loads(fp.read_text(encoding="utf-8"))
    season = str(body.get("season") or dataset.get("defaultSeason") or "").strip()
    if not season:
        return 400, {"ok": False, "error": "Season is required."}

    fmt = str(body.get("format") or "").strip().lower()
    incoming_games: list[dict[str, Any]] = []

    if isinstance(body.get("games"), list):
        # Also unwrap if a client wrapped a full sport envelope inside games: [envelope]
        if len(body["games"]) == 1 and isinstance(body["games"][0], dict) and isinstance(body["games"][0].get("seasons"), dict):
            env = body["games"][0]
            s_obj = env["seasons"].get(season) or next(iter(env["seasons"].values()), {})
            incoming_games = s_obj.get("games", []) if isinstance(s_obj, dict) else []
        else:
            incoming_games = body["games"]
    elif "content" in body:
        content = body["content"]
        if fmt == "csv" or (isinstance(content, str) and not content.lstrip().startswith(("{", "["))):
            reader = csv.DictReader(io.StringIO(str(content)))
            for i, row in enumerate(reader):
                incoming_games.append(_csv_row_to_game(row, sport, i))
        else:
            parsed = json.loads(content) if isinstance(content, str) else content
            if isinstance(parsed, dict) and isinstance(parsed.get("seasons"), dict):
                s_obj = parsed["seasons"].get(season) or next(iter(parsed["seasons"].values()), {})
                incoming_games = s_obj.get("games", []) if isinstance(s_obj, dict) else []
            elif isinstance(parsed, dict) and isinstance(parsed.get("games"), list):
                incoming_games = parsed["games"]
            elif isinstance(parsed, list):
                incoming_games = parsed
            elif isinstance(parsed, dict):
                incoming_games = [parsed]
    else:
        return 400, {"ok": False, "error": "Provide 'games' array or 'content' (JSON or CSV string)."}

    if not incoming_games:
        return 400, {"ok": False, "error": "No valid games found in import payload."}

    seasons_map = dataset.setdefault("seasons", {})
    season_obj = seasons_map.setdefault(
        season,
        {
            "season": season,
            "label": f"{season} Season",
            "record": compute_record([]),
            "teamStats": {"usd": {}, "opp": {}},
            "games": [],
            "players": [],
        },
    )

    existing_by_id = {str(g.get("id")): g for g in season_obj.get("games", []) if g.get("id")}
    existing_by_key = {
        (g.get("dateDisplay", ""), norm_key((g.get("opponent") or {}).get("name", ""))): str(g.get("id"))
        for g in season_obj.get("games", [])
    }

    imported = 0
    for idx, raw_g in enumerate(incoming_games):
        if not isinstance(raw_g, dict):
            continue
        # Ensure opponent object normalized
        g = dict(raw_g)
        if isinstance(g.get("opponent"), str):
            oname = g["opponent"]
            g["opponent"] = {"id": "", "name": oname, "shortName": oname, "abbreviation": oname[:4].upper(), "logo": None, "rank": None}
        if not g.get("dateDisplay") and g.get("date"):
            g["dateDisplay"] = str(g["date"])[:10]
        if not g.get("date") and g.get("dateDisplay"):
            g["date"] = f"{g['dateDisplay']}T00:00:00Z"
        opp_name = (g.get("opponent") or {}).get("name", "")
        gid = str(g.get("id") or f"import-{sport}-{g.get('dateDisplay','')}-{idx+1}")
        match_k = (g.get("dateDisplay", ""), norm_key(opp_name))
        if gid not in existing_by_id and match_k in existing_by_key:
            gid = existing_by_key[match_k]
        g["id"] = gid
        g.setdefault("lineScores", {"periods": [], "usd": [], "opp": []})
        g.setdefault("playerStats", [])
        g.setdefault("oppPlayerStats", [])
        g.setdefault("gameDetails", None)
        g.setdefault("source", "import")
        existing_by_id[gid] = g
        imported += 1

    merged_games = sorted(existing_by_id.values(), key=lambda x: x.get("date", x.get("dateDisplay", "")))
    season_obj["games"] = merged_games
    season_obj["record"] = compute_record(merged_games, standing=(season_obj.get("record") or {}).get("standing"))

    if sport == "football":
        season_obj["teamStats"] = agg_fb_stats(merged_games)
    elif sport in ("mbb", "wbb"):
        season_obj["teamStats"] = agg_bball_stats(merged_games)
    elif sport == "wvb":
        season_obj["teamStats"] = agg_wvb_stats(merged_games)
    elif sport == "wsoc":
        season_obj["teamStats"] = agg_wsoc_stats(merged_games)

    dataset["lastUpdated"] = utc_now_iso()
    write_json_atomic(fp, dataset)
    meta = rebuild_meta_json()

    return 200, {
        "ok": True,
        "sport": sport,
        "season": season,
        "importedCount": imported,
        "totalGames": len(merged_games),
        "meta": meta,
    }


class SyncAPIHandler(BaseHTTPRequestHandler):
    server_version = "USDCoyotesSyncAPI/1.0"

    def _send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json_body(self) -> dict[str, Any]:
        clen = int(self.headers.get("Content-Length", "0") or "0")
        if clen <= 0:
            return {}
        raw = self.rfile.read(clen).decode("utf-8", errors="ignore").strip()
        if not raw:
            return {}
        return json.loads(raw)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0].rstrip("/")
        if path in ("/api/status", "/api/health", "/health"):
            with _STATE_LOCK:
                state_copy = dict(_SYNC_STATE)
            self._send_json(
                200,
                {
                    "ok": True,
                    "server": "usd-coyotes-sync",
                    "syncing": state_copy["syncing"],
                    "activeSport": state_copy["activeSport"],
                    "lastSyncResult": state_copy["lastSyncResult"],
                    "meta": _load_meta(),
                },
            )
            return
        self._send_json(404, {"ok": False, "error": f"Route not found: {self.path}"})

    def do_POST(self) -> None:
        path = self.path.split("?", 1)[0].rstrip("/")
        try:
            body = self._read_json_body()
        except Exception as exc:
            self._send_json(400, {"ok": False, "error": f"Invalid JSON body: {exc}"})
            return

        if path == "/api/sync":
            sport = str(body.get("sport") or "all").strip().lower()
            if sport != "all" and sport not in SPORT_RUNNERS:
                self._send_json(400, {"ok": False, "error": f"Invalid sport: {sport!r}"})
                return
            season_raw = body.get("season")
            seasons = [str(season_raw)] if season_raw else None
            use_cache = bool(body.get("useCache", False))

            with _STATE_LOCK:
                if _SYNC_STATE["syncing"]:
                    self._send_json(
                        409,
                        {
                            "ok": False,
                            "error": f"Sync already running for {_SYNC_STATE['activeSport']}. Please wait.",
                        },
                    )
                    return
                _SYNC_STATE["syncing"] = True
                _SYNC_STATE["activeSport"] = sport

            try:
                result = sync_sports(sport=sport, seasons=seasons, use_cache=use_cache)
                with _STATE_LOCK:
                    _SYNC_STATE["lastSyncResult"] = {
                        "sport": result["sport"],
                        "ok": result["ok"],
                        "syncedAt": result["syncedAt"],
                        "durationSeconds": result["durationSeconds"],
                        "results": result["results"],
                    }
                self._send_json(200 if result["ok"] else 207, result)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            finally:
                with _STATE_LOCK:
                    _SYNC_STATE["syncing"] = False
                    _SYNC_STATE["activeSport"] = None
            return

        if path == "/api/import":
            try:
                code, resp = _handle_import(body)
                self._send_json(code, resp)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        self._send_json(404, {"ok": False, "error": f"Route not found: {self.path}"})

    def log_message(self, format: str, *args: Any) -> None:
        sys.stderr.write(f"[usd-sync-api] {self.address_string()} - {format % args}\n")


def main() -> int:
    parser = argparse.ArgumentParser(description="USD Coyotes Live Sync & Import API Server")
    parser.add_argument("--host", default=os.environ.get("USD_SYNC_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("USD_SYNC_PORT", "8787")))
    args = parser.parse_args()

    httpd = ThreadingHTTPServer((args.host, args.port), SyncAPIHandler)
    print(f"USD Coyotes Sync API listening on http://{args.host}:{args.port}", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down USD Coyotes Sync API...", flush=True)
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
