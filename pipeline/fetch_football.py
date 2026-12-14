"""USD Coyotes Men's Football (MVFC / NCAA Division I FCS) data fetcher.

Combines:
1. ESPN Public API (schedule, 4-quarter linescores, game summaries, per-game player box scores, roster).
2. GoYotes.com Sidearm Sports cumulative stats (per-game Red Zone stats, defensive havoc TFL/Sacks/FF/PBU/QBH,
   first-down splits, rushing/passing TDs, punting, return yards, attendance, and historical rosters).
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import re
from typing import Any

from pipeline.common import (
    ESPN_TEAM_ID,
    PUBLIC_DATA_DIR,
    USD_LOGO,
    clean_sidearm_player_name,
    compute_record,
    ct_calendar_date,
    date_diff_days,
    fetch_espn_team_schedule,
    fetch_json,
    fetch_text,
    format_mmss,
    is_conference_opponent,
    lookup_roster_bio,
    norm_key,
    parse_float,
    parse_goyotes_roster_rich,
    parse_int,
    parse_mdy_to_iso_date,
    parse_mmss,
    parse_pair,
    parse_sidearm_tables,
    safe_div,
    upgrade_headshot_url,
    utc_now_iso,
    write_json_atomic,
)

SPORT_KEY = "football"
ESPN_PATH = "football/college-football"
DEFAULT_SEASONS = ["2026", "2025"]


def _split_slash(cell: str) -> tuple[str, str]:
    if "/" not in (cell or ""):
        return (cell.strip() if cell else "", "")
    a, b = cell.split("/", 1)
    return (a.strip(), b.strip())


def _parse_goyotes_football_stats(season: str, use_cache: bool = False) -> dict[str, Any]:
    """Fetch and parse GoYotes football cumulative & game-by-game tables for a season."""
    url = f"https://goyotes.com/sports/football/stats/{season}"
    result: dict[str, Any] = {
        "url": url,
        "games_by_date": {},
        "games_list": [],
        "ok": False,
        "warning": None,
    }
    try:
        html = fetch_text(url, use_cache=use_cache, timeout=25)
    except Exception as e:
        result["warning"] = f"GoYotes football {season} stats unavailable: {e}"
        return result

    tables = parse_sidearm_tables(html)
    by_cap: dict[str, list[dict[str, Any]]] = {}
    for t in tables:
        cap = (t.get("caption") or "").strip().lower()
        by_cap.setdefault(cap, []).append(t)

    games: list[dict[str, Any]] = []

    # 1. Results table (Date, Opponent, Result, Score, Record, Duration, Attendance)
    res_tables = by_cap.get("game by game results", [])
    if res_tables:
        for row in res_tables[0]["rows"][1:]:
            if len(row) < 4:
                continue
            iso = parse_mdy_to_iso_date(row[0])
            if not iso:
                continue
            games.append(
                {
                    "date": iso,
                    "opponent": row[1],
                    "opp_key": norm_key(row[1]),
                    "attendance": parse_int(row[6]) if len(row) > 6 else None,
                    "usd": {},
                    "opp": {},
                }
            )

    def _find_game(date_raw: str | None, opp_raw: str, idx: int) -> dict[str, Any] | None:
        if date_raw:
            iso = parse_mdy_to_iso_date(date_raw)
            if iso:
                for g in games:
                    if g["date"] == iso:
                        return g
        ok = norm_key(opp_raw)
        if 0 <= idx < len(games) and (ok in games[idx]["opp_key"] or games[idx]["opp_key"] in ok):
            return games[idx]
        for g in games:
            if ok and (ok in g["opp_key"] or g["opp_key"] in ok):
                return g
        return None

    # 2. Team & Opponent Offensive Statistics (rushing/passing TDs, return yards)
    for cap_name, side in [
        ("game by game - team offensive statistics", "usd"),
        ("game by game - opponent offensive statistics", "opp"),
    ]:
        tlist = by_cap.get(cap_name, [])
        if not tlist:
            continue
        data_rows = [r for r in tlist[0]["rows"] if len(r) >= 13 and parse_mdy_to_iso_date(r[0])]
        for i, r in enumerate(data_rows):
            g = _find_game(r[0], r[1], i)
            if not g:
                continue
            kr_yds = parse_int(r[14], 0) if len(r) > 14 else 0
            pr_yds = parse_int(r[18], 0) if len(r) > 18 else 0
            g[side].update(
                {
                    "rushAtt": parse_int(r[2]),
                    "rushYards": parse_int(r[3]),
                    "rushTD": parse_int(r[4], 0),
                    "passYards": parse_int(r[10]),
                    "passTD": parse_int(r[11], 0),
                    "returnYards": (kr_yds or 0) + (pr_yds or 0),
                }
            )

    # 3. Team & Opponent Defensive Statistics (TFL, Sacks, FF, FR, INT, QBH, PBU)
    for cap_name, side in [
        ("game by game - team defensive statistics", "usd"),
        ("game by game - opponent defensive statistics", "opp"),
    ]:
        tlist = by_cap.get(cap_name, [])
        if not tlist:
            continue
        data_rows = [r for r in tlist[0]["rows"] if len(r) >= 16 and parse_mdy_to_iso_date(r[0])]
        for i, r in enumerate(data_rows):
            g = _find_game(r[0], r[1], i)
            if not g:
                continue
            g[side].update(
                {
                    "tfl": parse_float(r[5], 0.0),
                    "tflYards": parse_int(r[6], 0),
                    "sacks": parse_float(r[7], 0.0),
                    "sackYards": parse_int(r[8], 0),
                    "forcedFumbles": parse_int(r[9], 0),
                    "fumblesRecovered": parse_int(r[10], 0),
                    "defInt": parse_int(r[12], 0),
                    "qbHurries": parse_int(r[14], 0),
                    "passesDefended": parse_int(r[15], 0),
                }
            )

    # 4. Team Statistics Comparisons (2 tables sharing same caption)
    comp_tables = by_cap.get("game by game - team statistics comparisons", [])
    if len(comp_tables) >= 1:
        rows1 = [r for r in comp_tables[0]["rows"] if len(r) >= 12 and "/" in r[2] and r[0].lower() != "totals"]
        for i, r in enumerate(rows1):
            g = _find_game(None, r[0], i)
            if not g:
                continue
            fd_u, fd_o = parse_pair(r[2], "/")
            fdr_u, fdr_o = parse_pair(r[3], "/")
            fdp_u, fdp_o = parse_pair(r[4], "/")
            fdpen_u, fdpen_o = parse_pair(r[5], "/")
            ret_u, ret_o = parse_pair(r[10], "/")
            g["usd"].update(
                {
                    "firstDowns": fd_u,
                    "firstDownsRush": fdr_u,
                    "firstDownsPass": fdp_u,
                    "firstDownsPenalty": fdpen_u,
                    "returnYards": ret_u if ret_u is not None else g["usd"].get("returnYards"),
                }
            )
            g["opp"].update(
                {
                    "firstDowns": fd_o,
                    "firstDownsRush": fdr_o,
                    "firstDownsPass": fdp_o,
                    "firstDownsPenalty": fdpen_o,
                    "returnYards": ret_o if ret_o is not None else g["opp"].get("returnYards"),
                }
            )

    if len(comp_tables) >= 2:
        rows2 = [r for r in comp_tables[1]["rows"] if len(r) >= 10 and "/" in r[1] and r[0].lower() != "totals"]
        for i, r in enumerate(rows2):
            g = _find_game(None, r[0], i)
            if not g:
                continue
            pu_s, po_s = _split_slash(r[8])
            pu_n, pu_avg = parse_pair(pu_s, "-")
            po_n, po_avg = parse_pair(po_s, "-")
            # punt average can be float, parse carefully
            def _parse_punt(s: str) -> tuple[int | None, int | None]:
                if "-" not in s:
                    return (None, None)
                a, b = s.split("-", 1)
                cnt = parse_int(a)
                avg = parse_float(b)
                yds = int(round(cnt * avg)) if (cnt is not None and avg is not None) else None
                return (cnt, yds)

            u_p, u_py = _parse_punt(pu_s)
            o_p, o_py = _parse_punt(po_s)
            g["usd"].update({"punts": u_p, "puntYards": u_py})
            g["opp"].update({"punts": o_p, "puntYards": o_py})

    # 5. Red-Zone tables (Inside Opponent Red-Zone = USD offense; Opponents Inside Our Red-Zone = Opp offense)
    for cap_name, side in [
        ("inside opponent red-zone statistics", "usd"),
        ("opponents inside our red-zone statistics", "opp"),
    ]:
        tlist = by_cap.get(cap_name, [])
        if not tlist:
            continue
        data_rows = [r for r in tlist[0]["rows"] if len(r) >= 11 and parse_mdy_to_iso_date(r[0])]
        for i, r in enumerate(data_rows):
            g = _find_game(r[0], r[1], i)
            if not g:
                continue
            g[side].update(
                {
                    "redZoneAtt": parse_int(r[4], 0),
                    "redZoneScores": parse_int(r[5], 0),
                    "redZoneTDs": parse_int(r[7], 0),
                    "redZoneFGs": parse_int(r[10], 0),
                }
            )

    # 6. Individual Defensive, Passing, and Punting season stats (enriches FF, FR, QBH, blocked kicks, passing long, 50+ punts)
    ind_stats: dict[str, dict[str, Any]] = {}
    def_t = (by_cap.get("individual defensive statistics") or [None])[0]
    if def_t:
        for r in def_t["rows"][1:]:
            if len(r) < 15:
                continue
            pname = clean_sidearm_player_name(r[1])
            if not pname or pname.lower() in ("total", "totals", "opponents", "team"):
                continue
            nk = norm_key(pname)
            ind_stats.setdefault(nk, {})["defense"] = {
                "pbu": parse_int(r[9], 0) or 0,
                "qbh": parse_int(r[10], 0) or 0,
                "fr": parse_int(r[11], 0) or 0,
                "ff": parse_int(r[12], 0) or 0,
                "blockedKicks": parse_int(r[13], 0) or 0,
            }

    pass_t = (by_cap.get("individual passing statistics") or [None])[0]
    if pass_t:
        for r in pass_t["rows"][1:]:
            if len(r) < 11:
                continue
            pname = clean_sidearm_player_name(r[1])
            if not pname or pname.lower() in ("total", "totals", "opponents", "team"):
                continue
            nk = norm_key(pname)
            ind_stats.setdefault(nk, {})["passingLong"] = parse_int(r[10], 0) or 0

    punt_t = (by_cap.get("individual punting statistics") or [None])[0]
    if punt_t:
        for r in punt_t["rows"][1:]:
            if len(r) < 10:
                continue
            pname = clean_sidearm_player_name(r[1])
            if not pname or pname.lower() in ("total", "totals", "opponents", "team"):
                continue
            nk = norm_key(pname)
            ind_stats.setdefault(nk, {})["puntingExtra"] = {
                "fc": parse_int(r[7], 0) or 0,
                "plus50": parse_int(r[9], 0) or 0,
            }

    result["individual"] = ind_stats
    result["games_list"] = games
    result["games_by_date"] = {g["date"]: g for g in games}
    result["ok"] = True
    return result


def _parse_goyotes_roster(season: str, use_cache: bool = False) -> dict[str, dict[str, Any]]:
    """Fetch GoYotes football roster for headshots and full bio enrichment."""
    url = f"https://goyotes.com/sports/football/roster/{season}"
    try:
        html = fetch_text(url, use_cache=use_cache, timeout=20)
        return parse_goyotes_roster_rich(html, base_url="https://goyotes.com")
    except Exception:
        return {}


def _fetch_espn_roster(use_cache: bool = False) -> dict[str, dict[str, Any]]:
    """Fetch current ESPN football roster indexed by athlete ID with headshot URLs."""
    url = f"https://site.api.espn.com/apis/site/v2/sports/{ESPN_PATH}/teams/{ESPN_TEAM_ID}/roster"
    by_id: dict[str, dict[str, Any]] = {}
    try:
        data = fetch_json(url, use_cache=use_cache)
        for grp in data.get("athletes", []):
            grp_pos = grp.get("position", "")
            side = "OFF" if "off" in grp_pos.lower() else ("DEF" if "def" in grp_pos.lower() else "ST")
            for a in grp.get("items", []):
                aid = str(a.get("id", ""))
                pos = (a.get("position") or {}).get("abbreviation") or ""
                exp = (a.get("experience") or {}).get("abbreviation") or (a.get("experience") or {}).get("displayValue") or ""
                bp = a.get("birthPlace") or {}
                hometown = ", ".join(x for x in (bp.get("city"), bp.get("state")) if x)
                by_id[aid] = {
                    "id": aid,
                    "name": a.get("fullName") or a.get("displayName") or "",
                    "jersey": str(a.get("jersey") or ""),
                    "position": pos,
                    "side": side,
                    "year": exp,
                    "height": a.get("displayHeight") or "",
                    "weight": a.get("displayWeight") or "",
                    "hometown": hometown,
                    "headshot": upgrade_headshot_url((a.get("headshot") or {}).get("href")),
                }
    except Exception:
        pass
    return by_id


def _infer_side(pos: str) -> str:
    p = (pos or "").upper()
    if p in ("QB", "RB", "FB", "WR", "TE", "OL", "OT", "OG", "C", "G", "T"):
        return "OFF"
    if p in ("K", "PK", "P", "LS", "KR", "PR"):
        return "ST"
    if p in ("DL", "DE", "DT", "NT", "LB", "ILB", "OLB", "MLB", "DB", "CB", "S", "FS", "SS", "SAF"):
        return "DEF"
    return "OFF"


def _extract_espn_team_stats(stats_list: list[dict[str, Any]], points: int | None) -> dict[str, Any]:
    smap = {s.get("name"): s.get("displayValue") for s in stats_list}
    c_att = parse_pair(smap.get("completionAttempts"), "/-")
    t3 = parse_pair(smap.get("thirdDownEff"), "-/")
    t4 = parse_pair(smap.get("fourthDownEff"), "-/")
    pen = parse_pair(smap.get("totalPenaltiesYards"), "-/")
    rush_att = parse_int(smap.get("rushingAttempts"), 0) or 0
    pass_att = c_att[1] or 0
    pos_sec = parse_mmss(smap.get("possessionTime"))

    return {
        "points": points,
        "firstDowns": parse_int(smap.get("firstDowns")),
        "firstDownsRush": None,
        "firstDownsPass": None,
        "firstDownsPenalty": None,
        "plays": pass_att + rush_att,
        "totalYards": parse_int(smap.get("totalYards")),
        "passYards": parse_int(smap.get("netPassingYards")),
        "passComp": c_att[0],
        "passAtt": c_att[1],
        "passTD": 0,
        "interceptionsThrown": parse_int(smap.get("interceptions"), 0),
        "rushYards": parse_int(smap.get("rushingYards")),
        "rushAtt": parse_int(smap.get("rushingAttempts")),
        "rushTD": 0,
        "thirdDownConv": t3[0],
        "thirdDownAtt": t3[1],
        "fourthDownConv": t4[0],
        "fourthDownAtt": t4[1],
        "redZoneScores": None,
        "redZoneAtt": None,
        "redZoneTDs": None,
        "redZoneFGs": None,
        "turnovers": parse_int(smap.get("turnovers"), 0),
        "fumblesLost": parse_int(smap.get("fumblesLost"), 0),
        "sacks": 0.0,
        "sackYards": None,
        "tfl": 0.0,
        "tflYards": None,
        "defInt": 0,
        "forcedFumbles": 0,
        "fumblesRecovered": 0,
        "passesDefended": 0,
        "qbHurries": 0,
        "penalties": pen[0],
        "penaltyYards": pen[1],
        "possessionSeconds": pos_sec,
        "possessionDisplay": smap.get("possessionTime") or format_mmss(pos_sec),
        "punts": None,
        "puntYards": None,
        "returnYards": None,
    }


def _empty_player(aid: str, name: str, bio: dict[str, Any] | None = None) -> dict[str, Any]:
    b = bio or {}
    pos = b.get("position") or ""
    return {
        "id": aid,
        "name": name or b.get("name") or "",
        "jersey": b.get("jersey") or "",
        "position": pos,
        "side": b.get("side") or _infer_side(pos),
        "year": b.get("year") or "",
        "height": b.get("height") or "",
        "weight": b.get("weight") or "",
        "hometown": b.get("hometown") or "",
        "highSchool": b.get("highSchool") or "",
        "previousSchool": b.get("previousSchool") or b.get("highSchool") or "",
        "headshot": b.get("headshot"),
        "gp": 0,
        "passing": {"comp": 0, "att": 0, "yards": 0, "td": 0, "int": 0, "long": 0},
        "rushing": {"att": 0, "yards": 0, "td": 0, "long": 0},
        "receiving": {"rec": 0, "yards": 0, "td": 0, "long": 0},
        "defense": {
            "tackles": 0.0,
            "solo": 0,
            "ast": 0,
            "tfl": 0.0,
            "sacks": 0.0,
            "int": 0,
            "pbu": 0,
            "ff": 0,
            "fr": 0,
            "qbh": 0,
            "td": 0,
        },
        "kicking": {"fgm": 0, "fga": 0, "fgLong": 0, "xpm": 0, "xpa": 0, "pts": 0},
        "punting": {"punts": 0, "yards": 0, "avg": 0.0, "in20": 0, "tb": 0, "long": 0},
        "returns": {"kr": 0, "krYards": 0, "krTd": 0, "pr": 0, "prYards": 0, "prTd": 0},
        "gameLogs": [],
    }


def _extract_scoring_plays(summ: dict[str, Any], usd_is_home: bool) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for sp in summ.get("scoringPlays", []) or []:
        t = sp.get("team") or {}
        tid = str(t.get("id") or "")
        is_usd = tid == ESPN_TEAM_ID
        text = (sp.get("text") or "").strip()
        yards = parse_int(sp.get("statYardage"))
        if yards is None and text:
            m_yd = re.search(r"\b(\d+)\s*(?:yd|yard)", text, re.I)
            if m_yd:
                yards = int(m_yd.group(1))
        home_sc = parse_int(sp.get("homeScore"), 0) or 0
        away_sc = parse_int(sp.get("awayScore"), 0) or 0
        usd_sc = home_sc if usd_is_home else away_sc
        opp_sc = away_sc if usd_is_home else home_sc
        out.append(
            {
                "period": parse_int((sp.get("period") or {}).get("number"), 1) or 1,
                "clock": (sp.get("clock") or {}).get("displayValue") or "",
                "team": "usd" if is_usd else "opp",
                "teamAbbr": t.get("abbreviation") or ("SDAK" if is_usd else "OPP"),
                "type": (sp.get("type") or {}).get("text") or (sp.get("scoringType") or {}).get("displayName") or "",
                "text": text,
                "usdScore": usd_sc,
                "oppScore": opp_sc,
                "yards": yards,
            }
        )
    return out


def _extract_drives_summary(summ: dict[str, Any]) -> dict[str, Any] | None:
    dr_obj = summ.get("drives") or {}
    prev = dr_obj.get("previous") if isinstance(dr_obj, dict) else None
    if not prev:
        return None
    usd_drives = 0
    opp_drives = 0
    scoring_usd = 0
    scoring_opp = 0
    usd_yds: list[int] = []
    opp_yds: list[int] = []
    compact: list[dict[str, Any]] = []
    for d in prev:
        t = d.get("team") or {}
        tname = (t.get("displayName") or "").lower()
        tabbr = (t.get("abbreviation") or "").upper()
        # ESPN drives sometimes omit team.id; match by abbreviation or displayName
        is_usd = (
            str(t.get("id") or "") == ESPN_TEAM_ID
            or tabbr in ("SDAK", "USD", "SD")
            or ("south dakota" in tname and "state" not in tname)
        )
        yds = parse_int(d.get("yards"), 0) or 0
        is_score = bool(d.get("isScore"))
        plays = parse_int(d.get("offensivePlays"), 0) or 0
        elapsed = (d.get("timeElapsed") or {}).get("displayValue") or ""
        res_txt = d.get("shortDisplayResult") or d.get("result") or d.get("displayResult") or ""
        if is_usd:
            usd_drives += 1
            usd_yds.append(yds)
            if is_score:
                scoring_usd += 1
        else:
            opp_drives += 1
            opp_yds.append(yds)
            if is_score:
                scoring_opp += 1
        compact.append(
            {
                "team": "usd" if is_usd else "opp",
                "teamAbbr": tabbr or ("SDAK" if is_usd else "OPP"),
                "plays": plays,
                "yards": yds,
                "timeElapsed": elapsed,
                "result": res_txt,
                "isScore": is_score,
                "description": d.get("description") or f"{plays} plays, {yds} yds",
            }
        )
    all_yds = usd_yds + opp_yds
    return {
        "usdDrives": usd_drives,
        "oppDrives": opp_drives,
        "scoringDrivesUsd": scoring_usd,
        "scoringDrivesOpp": scoring_opp,
        "longestDriveYds": max(all_yds) if all_yds else 0,
        "longestDriveUsdYds": max(usd_yds) if usd_yds else 0,
        "longestDriveOppYds": max(opp_yds) if opp_yds else 0,
        "avgDriveYdsUsd": round(sum(usd_yds) / len(usd_yds), 1) if usd_yds else 0.0,
        "avgDriveYdsOpp": round(sum(opp_yds) / len(opp_yds), 1) if opp_yds else 0.0,
        "drives": compact,
    }


def _build_fb_team_splits(usd_stats: dict[str, Any] | None, opp_stats: dict[str, Any] | None) -> dict[str, Any]:
    def _one(s: dict[str, Any] | None) -> dict[str, Any]:
        if not s:
            return {}
        return {
            "firstDowns": s.get("firstDowns"),
            "firstDownsRush": s.get("firstDownsRush"),
            "firstDownsPass": s.get("firstDownsPass"),
            "firstDownsPenalty": s.get("firstDownsPenalty"),
            "yardsPerPass": safe_div(s.get("passYards"), s.get("passAtt"), 2),
            "yardsPerRush": safe_div(s.get("rushYards"), s.get("rushAtt"), 2),
            "yardsPerPlay": safe_div(s.get("totalYards"), s.get("plays"), 2),
            "thirdDownConv": s.get("thirdDownConv"),
            "thirdDownAtt": s.get("thirdDownAtt"),
            "fourthDownConv": s.get("fourthDownConv"),
            "fourthDownAtt": s.get("fourthDownAtt"),
            "redZoneScores": s.get("redZoneScores"),
            "redZoneAtt": s.get("redZoneAtt"),
            "redZoneTDs": s.get("redZoneTDs"),
            "sacks": s.get("sacks"),
            "tfl": s.get("tfl"),
            "turnovers": s.get("turnovers"),
            "penalties": s.get("penalties"),
            "penaltyYards": s.get("penaltyYards"),
            "possessionDisplay": s.get("possessionDisplay"),
        }

    return {"usd": _one(usd_stats), "opp": _one(opp_stats)}


def _build_fb_game_leaders(
    usd_rows: list[dict[str, Any]],
    opp_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    def _side(rows: list[dict[str, Any]]) -> dict[str, Any]:
        pass_l = max(
            (r for r in rows if r.get("passing") and (r["passing"].get("att", 0) > 0 or r["passing"].get("yards", 0) > 0)),
            key=lambda r: (r["passing"].get("yards", 0), r["passing"].get("td", 0)),
            default=None,
        )
        rush_l = max(
            (r for r in rows if r.get("rushing") and r["rushing"].get("att", 0) > 0),
            key=lambda r: (r["rushing"].get("yards", 0), r["rushing"].get("td", 0)),
            default=None,
        )
        rec_l = max(
            (r for r in rows if r.get("receiving") and r["receiving"].get("rec", 0) > 0),
            key=lambda r: (r["receiving"].get("yards", 0), r["receiving"].get("rec", 0)),
            default=None,
        )
        tkl_l = max(
            (r for r in rows if r.get("defense") and (r["defense"].get("tackles", 0) or 0) > 0),
            key=lambda r: (r["defense"].get("tackles", 0), r["defense"].get("sacks", 0), r["defense"].get("tfl", 0)),
            default=None,
        )

        def _fmt(r: dict[str, Any] | None, val: Any, disp: str) -> dict[str, Any] | None:
            if not r:
                return None
            return {"id": r["id"], "name": r["name"], "headshot": r.get("headshot"), "value": val, "display": disp}

        p_obj = None
        if pass_l:
            ps = pass_l["passing"]
            p_obj = _fmt(pass_l, ps["yards"], f"{ps['comp']}/{ps['att']}, {ps['yards']} YDS, {ps['td']} TD")
        ru_obj = None
        if rush_l:
            rs = rush_l["rushing"]
            ru_obj = _fmt(rush_l, rs["yards"], f"{rs['att']} CAR, {rs['yards']} YDS, {rs['td']} TD")
        rc_obj = None
        if rec_l:
            cs = rec_l["receiving"]
            rc_obj = _fmt(rec_l, cs["yards"], f"{cs['rec']} REC, {cs['yards']} YDS, {cs['td']} TD")
        tk_obj = None
        if tkl_l:
            ds = tkl_l["defense"]
            extra = []
            if ds.get("tfl"):
                extra.append(f"{ds['tfl']} TFL")
            if ds.get("sacks"):
                extra.append(f"{ds['sacks']} SCK")
            if ds.get("int"):
                extra.append(f"{ds['int']} INT")
            disp = f"{ds['tackles']:g} TKL" + (", " + ", ".join(extra) if extra else "")
            tk_obj = _fmt(tkl_l, ds["tackles"], disp)

        return {"passing": p_obj, "rushing": ru_obj, "receiving": rc_obj, "tackles": tk_obj}

    return {"usd": _side(usd_rows), "opp": _side(opp_rows)}



def _aggregate_team_season_stats(games: list[dict[str, Any]]) -> dict[str, Any]:
    def _agg(field: str) -> dict[str, Any]:
        completed = [g[field] for g in games if g.get("completed") and g.get(field)]
        n = len(completed)
        if n == 0:
            return {}
        int_keys = [
            "points",
            "firstDowns",
            "firstDownsRush",
            "firstDownsPass",
            "firstDownsPenalty",
            "plays",
            "totalYards",
            "passYards",
            "passComp",
            "passAtt",
            "passTD",
            "interceptionsThrown",
            "rushYards",
            "rushAtt",
            "rushTD",
            "thirdDownConv",
            "thirdDownAtt",
            "fourthDownConv",
            "fourthDownAtt",
            "redZoneScores",
            "redZoneAtt",
            "redZoneTDs",
            "redZoneFGs",
            "turnovers",
            "fumblesLost",
            "sackYards",
            "tflYards",
            "defInt",
            "forcedFumbles",
            "fumblesRecovered",
            "passesDefended",
            "qbHurries",
            "penalties",
            "penaltyYards",
            "possessionSeconds",
            "punts",
            "puntYards",
            "returnYards",
        ]
        float_keys = ["sacks", "tfl"]
        tot: dict[str, Any] = {"gamesWithStats": n}
        for k in int_keys:
            vals = [x[k] for x in completed if x.get(k) is not None]
            tot[k] = sum(vals) if vals else None
        for k in float_keys:
            vals = [x[k] for x in completed if x.get(k) is not None]
            tot[k] = round(sum(vals), 1) if vals else None
        if tot.get("possessionSeconds") is not None:
            tot["avgPossessionDisplay"] = format_mmss(int(round(tot["possessionSeconds"] / n)))
        tot["yardsPerPlay"] = safe_div(tot.get("totalYards"), tot.get("plays"), 2)
        tot["yardsPerRush"] = safe_div(tot.get("rushYards"), tot.get("rushAtt"), 2)
        tot["yardsPerPass"] = safe_div(tot.get("passYards"), tot.get("passAtt"), 2)
        tot["completionPct"] = safe_div(tot.get("passComp"), tot.get("passAtt"), 4)
        tot["thirdDownPct"] = safe_div(tot.get("thirdDownConv"), tot.get("thirdDownAtt"), 4)
        tot["fourthDownPct"] = safe_div(tot.get("fourthDownConv"), tot.get("fourthDownAtt"), 4)
        tot["redZonePct"] = safe_div(tot.get("redZoneScores"), tot.get("redZoneAtt"), 4)
        tot["redZoneTdPct"] = safe_div(tot.get("redZoneTDs"), tot.get("redZoneAtt"), 4)
        return tot

    return {"usd": _agg("teamStats"), "opp": _agg("oppStats")}


def fetch_season(
    season: str,
    *,
    espn_roster: dict[str, dict[str, Any]],
    use_cache: bool = False,
) -> tuple[dict[str, Any], list[str], list[str]]:
    warnings: list[str] = []
    sources: list[str] = []

    # ESPN's untyped schedule follows the current phase. In the postseason that
    # response is only the next playoff game, which wipes regular-season stats.
    sched, sched_sources = fetch_espn_team_schedule(
        ESPN_PATH,
        ESPN_TEAM_ID,
        season,
        use_cache=use_cache,
    )
    for sched_url in sched_sources:
        if sched_url not in sources:
            sources.append(sched_url)
    events = sched.get("events", [])
    standing = (sched.get("team") or {}).get("standingSummary") if season == DEFAULT_SEASONS[0] else None

    goyotes_stats = _parse_goyotes_football_stats(season, use_cache=use_cache)
    if goyotes_stats["ok"]:
        sources.append(goyotes_stats["url"])
    elif goyotes_stats["warning"]:
        warnings.append(goyotes_stats["warning"])

    goyotes_roster = _parse_goyotes_roster(season, use_cache=use_cache)
    if goyotes_roster:
        sources.append(f"https://goyotes.com/sports/football/roster/{season}")
    # Also load adjacent season GoYotes roster as headshot/bio fallback
    fallback_season = "2025" if season == "2026" else "2026"
    goyotes_roster_fallback = _parse_goyotes_roster(fallback_season, use_cache=use_cache)

    # Fetch ESPN game summaries concurrently for completed events
    completed_ids = [
        str(e["id"])
        for e in events
        if (e.get("competitions") or [{}])[0].get("status", {}).get("type", {}).get("completed")
    ]
    summaries: dict[str, dict[str, Any]] = {}

    def _get_summary(eid: str) -> tuple[str, dict[str, Any] | None]:
        url = f"https://site.api.espn.com/apis/site/v2/sports/{ESPN_PATH}/summary?event={eid}"
        try:
            return (eid, fetch_json(url, use_cache=use_cache))
        except Exception as exc:
            warnings.append(f"ESPN football summary {eid} failed: {exc}")
            return (eid, None)

    with ThreadPoolExecutor(max_workers=6) as pool:
        for eid, sdata in pool.map(_get_summary, completed_ids):
            if sdata:
                summaries[eid] = sdata

    players_map: dict[str, dict[str, Any]] = {}
    player_games_seen: dict[str, set[str]] = {}
    games: list[dict[str, Any]] = []

    for e in events:
        eid = str(e.get("id"))
        comp = (e.get("competitions") or [{}])[0]
        date_iso = e.get("date", "")
        date_display = ct_calendar_date(date_iso)
        completed = bool(comp.get("status", {}).get("type", {}).get("completed"))
        neutral = bool(comp.get("neutralSite"))
        venue = (comp.get("venue") or {}).get("fullName") or ""
        season_type = (e.get("seasonType") or {}).get("type")
        is_postseason = str(season_type) == "3" or bool(e.get("_usdPostseason"))

        usd_comp = None
        opp_comp = None
        for c in comp.get("competitors", []):
            if str((c.get("team") or {}).get("id")) == ESPN_TEAM_ID:
                usd_comp = c
            else:
                opp_comp = c
        if not usd_comp or not opp_comp:
            continue

        opp_team = opp_comp.get("team") or {}
        opp_name = opp_team.get("displayName") or opp_team.get("shortDisplayName") or "Opponent"
        opp_short = opp_team.get("shortDisplayName") or opp_name
        opp_abbr = opp_team.get("abbreviation") or ""
        opp_logo = None
        opp_rank_raw = (opp_comp.get("curatedRank") or {}).get("current")
        opp_rank = opp_rank_raw if isinstance(opp_rank_raw, int) and 1 <= opp_rank_raw <= 25 else None

        usd_is_home = usd_comp.get("homeAway") == "home"
        location = "neutral" if neutral else ("home" if usd_is_home else "away")

        def _score_val(c: dict[str, Any]) -> int | None:
            sc = c.get("score")
            if isinstance(sc, dict):
                return parse_int(sc.get("value") if sc.get("value") is not None else sc.get("displayValue"))
            return parse_int(sc)

        usd_score = _score_val(usd_comp) if completed else None
        opp_score = _score_val(opp_comp) if completed else None

        result = None
        if completed and usd_score is not None and opp_score is not None:
            result = "W" if usd_score > opp_score else ("L" if usd_score < opp_score else "T")

        is_conf = bool(comp.get("conferenceCompetition"))
        if not is_conf and not is_postseason:
            is_conf = is_conference_opponent(opp_name, SPORT_KEY)

        line_scores: dict[str, Any] = {"periods": [], "usd": [], "opp": []}
        usd_stats: dict[str, Any] | None = None
        opp_stats: dict[str, Any] | None = None
        game_player_rows: list[dict[str, Any]] = []
        opp_player_rows: list[dict[str, Any]] = []
        scoring_plays: list[dict[str, Any]] = []
        drives_summary: dict[str, Any] | None = None
        attendance = parse_int(comp.get("attendance"))
        src_tags = ["espn"]

        summ = summaries.get(eid)
        if summ and completed:
            hdr_comp = ((summ.get("header") or {}).get("competitions") or [{}])[0]
            if hdr_comp.get("conferenceCompetition") is not None:
                is_conf = bool(hdr_comp.get("conferenceCompetition"))
            if not attendance:
                attendance = parse_int((summ.get("gameInfo") or {}).get("attendance"))

            # Linescores from header
            for hc in hdr_comp.get("competitors", []):
                ls = [parse_int(x.get("displayValue"), 0) for x in hc.get("linescores", [])]
                if str((hc.get("team") or {}).get("id")) == ESPN_TEAM_ID:
                    line_scores["usd"] = ls
                else:
                    line_scores["opp"] = ls
            n_per = max(len(line_scores["usd"]), len(line_scores["opp"]))
            line_scores["periods"] = [f"Q{i+1}" if i < 4 else f"OT{i-3}" for i in range(n_per)]

            # Scoring plays & drives summary
            scoring_plays = _extract_scoring_plays(summ, usd_is_home=usd_is_home)
            drives_summary = _extract_drives_summary(summ)

            # Team box scores
            box = summ.get("boxscore") or {}
            for tb in box.get("teams", []):
                tid = str((tb.get("team") or {}).get("id"))
                if tid == ESPN_TEAM_ID:
                    usd_stats = _extract_espn_team_stats(tb.get("statistics", []), usd_score)
                else:
                    opp_stats = _extract_espn_team_stats(tb.get("statistics", []), opp_score)

            # Player box scores for BOTH USD and Opponent
            for pb in box.get("players", []):
                tid = str((pb.get("team") or {}).get("id"))
                is_usd_team = tid == ESPN_TEAM_ID
                target_team_stats = usd_stats if is_usd_team else opp_stats
                per_game_team: dict[str, dict[str, Any]] = {}

                for cat in pb.get("statistics", []):
                    cname = cat.get("name", "")
                    keys = cat.get("keys", [])
                    for arow in cat.get("athletes", []):
                        ath = arow.get("athlete") or {}
                        aid = str(ath.get("id") or "")
                        aname = ath.get("displayName") or ath.get("shortName") or ""
                        svals = dict(zip(keys, arow.get("stats", [])))

                        # Aggregate team-level derived stats from player box scores
                        if target_team_stats is not None:
                            if cname == "passing":
                                target_team_stats["passTD"] = (target_team_stats.get("passTD") or 0) + (
                                    parse_int(svals.get("passingTouchdowns"), 0) or 0
                                )
                            elif cname == "rushing":
                                target_team_stats["rushTD"] = (target_team_stats.get("rushTD") or 0) + (
                                    parse_int(svals.get("rushingTouchdowns"), 0) or 0
                                )
                            elif cname == "defensive":
                                target_team_stats["sacks"] = round(
                                    (target_team_stats.get("sacks") or 0.0) + (parse_float(svals.get("sacks"), 0.0) or 0.0), 1
                                )
                                target_team_stats["tfl"] = round(
                                    (target_team_stats.get("tfl") or 0.0)
                                    + (parse_float(svals.get("tacklesForLoss"), 0.0) or 0.0),
                                    1,
                                )
                                target_team_stats["passesDefended"] = (target_team_stats.get("passesDefended") or 0) + (
                                    parse_int(svals.get("passesDefended"), 0) or 0
                                )
                                target_team_stats["qbHurries"] = (target_team_stats.get("qbHurries") or 0) + (
                                    parse_int(svals.get("hurries"), 0) or 0
                                )
                            elif cname == "interceptions":
                                target_team_stats["defInt"] = (target_team_stats.get("defInt") or 0) + (
                                    parse_int(svals.get("interceptions"), 0) or 0
                                )
                            elif cname == "punting":
                                target_team_stats["punts"] = (target_team_stats.get("punts") or 0) + (
                                    parse_int(svals.get("punts"), 0) or 0
                                )
                                target_team_stats["puntYards"] = (target_team_stats.get("puntYards") or 0) + (
                                    parse_int(svals.get("puntYards"), 0) or 0
                                )

                        if not aid or not aname or aname.strip().lower() == "team":
                            continue

                        espn_box_headshot = upgrade_headshot_url((ath.get("headshot") or {}).get("href"))
                        ath_jersey = str(ath.get("jersey") or "")
                        ath_pos = (ath.get("position") or {}).get("abbreviation") or ""

                        if is_usd_team:
                            bio = dict(espn_roster.get(aid, {}))
                            gy_bio = lookup_roster_bio(goyotes_roster, aname, ath_jersey) or lookup_roster_bio(
                                goyotes_roster_fallback, aname, ath_jersey
                            )
                            for bk in ("jersey", "position", "year", "height", "weight", "hometown", "highSchool", "previousSchool"):
                                if gy_bio.get(bk) and not bio.get(bk):
                                    bio[bk] = gy_bio[bk]
                            # Prefer official GoYotes headshot for USD players, fallback to ESPN roster/boxscore
                            bio["headshot"] = gy_bio.get("headshot") or bio.get("headshot") or espn_box_headshot
                            if not bio.get("jersey") and ath_jersey:
                                bio["jersey"] = ath_jersey
                            if not bio.get("position") and ath_pos:
                                bio["position"] = ath_pos

                            if aid not in players_map:
                                players_map[aid] = _empty_player(aid, aname, bio)
                                player_games_seen[aid] = set()
                            p = players_map[aid]
                            if not p.get("headshot") and bio.get("headshot"):
                                p["headshot"] = bio["headshot"]
                            player_games_seen[aid].add(eid)

                            glog = per_game_team.setdefault(
                                aid,
                                {
                                    "id": aid,
                                    "playerId": aid,
                                    "name": p["name"],
                                    "jersey": p["jersey"],
                                    "position": p["position"],
                                    "headshot": p.get("headshot"),
                                    "gameId": eid,
                                    "date": date_display,
                                    "opponent": opp_short,
                                    "opponentAbbr": opp_abbr,
                                    "location": location,
                                    "result": result,
                                    "usdScore": usd_score,
                                    "oppScore": opp_score,
                                },
                            )
                        else:
                            p = None
                            glog = per_game_team.setdefault(
                                aid,
                                {
                                    "id": aid,
                                    "playerId": aid,
                                    "name": aname,
                                    "jersey": ath_jersey,
                                    "position": ath_pos,
                                    "headshot": espn_box_headshot,
                                    "gameId": eid,
                                    "date": date_display,
                                    "opponent": "South Dakota",
                                    "opponentAbbr": "SDAK",
                                    "location": "away" if location == "home" else ("home" if location == "away" else "neutral"),
                                    "result": "L" if result == "W" else ("W" if result == "L" else result),
                                    "usdScore": usd_score,
                                    "oppScore": opp_score,
                                },
                            )

                        if cname == "passing":
                            comp_n, att_n = parse_pair(svals.get("completions/passingAttempts"), "/-")
                            yds = parse_int(svals.get("passingYards"), 0) or 0
                            td = parse_int(svals.get("passingTouchdowns"), 0) or 0
                            itc = parse_int(svals.get("interceptions"), 0) or 0
                            lng = parse_int(svals.get("longPassing"), 0) or 0
                            if p is not None:
                                p["passing"]["comp"] += comp_n or 0
                                p["passing"]["att"] += att_n or 0
                                p["passing"]["yards"] += yds
                                p["passing"]["td"] += td
                                p["passing"]["int"] += itc
                                p["passing"]["long"] = max(p["passing"].get("long", 0), lng)
                                if not p["position"]:
                                    p["position"] = "QB"
                                    p["side"] = "OFF"
                            if not glog["position"]:
                                glog["position"] = "QB"
                            glog["passing"] = {
                                "comp": comp_n or 0,
                                "att": att_n or 0,
                                "yards": yds,
                                "td": td,
                                "int": itc,
                                "long": lng,
                            }

                        elif cname == "rushing":
                            att_n = parse_int(svals.get("rushingAttempts"), 0) or 0
                            yds = parse_int(svals.get("rushingYards"), 0) or 0
                            td = parse_int(svals.get("rushingTouchdowns"), 0) or 0
                            lng = parse_int(svals.get("longRushing"), 0) or 0
                            if p is not None:
                                p["rushing"]["att"] += att_n
                                p["rushing"]["yards"] += yds
                                p["rushing"]["td"] += td
                                p["rushing"]["long"] = max(p["rushing"]["long"], lng)
                            glog["rushing"] = {"att": att_n, "yards": yds, "td": td, "long": lng}

                        elif cname == "receiving":
                            rec_n = parse_int(svals.get("receptions"), 0) or 0
                            yds = parse_int(svals.get("receivingYards"), 0) or 0
                            td = parse_int(svals.get("receivingTouchdowns"), 0) or 0
                            lng = parse_int(svals.get("longReception"), 0) or 0
                            if p is not None:
                                p["receiving"]["rec"] += rec_n
                                p["receiving"]["yards"] += yds
                                p["receiving"]["td"] += td
                                p["receiving"]["long"] = max(p["receiving"]["long"], lng)
                            glog["receiving"] = {"rec": rec_n, "yards": yds, "td": td, "long": lng}

                        elif cname == "defensive":
                            tot = parse_float(svals.get("totalTackles"), 0.0) or 0.0
                            solo = parse_int(svals.get("soloTackles"), 0) or 0
                            ast = max(0, int(round(tot - solo)))
                            sacks = parse_float(svals.get("sacks"), 0.0) or 0.0
                            tfl = parse_float(svals.get("tacklesForLoss"), 0.0) or 0.0
                            pd = parse_int(svals.get("passesDefended"), 0) or 0
                            qbh = parse_int(svals.get("hurries"), 0) or 0
                            dtd = parse_int(svals.get("defensiveTouchdowns"), 0) or 0
                            if p is not None:
                                p["defense"]["tackles"] = round(p["defense"]["tackles"] + tot, 1)
                                p["defense"]["solo"] += solo
                                p["defense"]["ast"] += ast
                                p["defense"]["sacks"] = round(p["defense"]["sacks"] + sacks, 1)
                                p["defense"]["tfl"] = round(p["defense"]["tfl"] + tfl, 1)
                                p["defense"]["pbu"] += pd
                                p["defense"]["qbh"] += qbh
                                p["defense"]["td"] += dtd
                            glog["defense"] = {
                                "tackles": tot,
                                "solo": solo,
                                "ast": ast,
                                "sacks": sacks,
                                "tfl": tfl,
                                "pbu": pd,
                                "qbh": qbh,
                            }

                        elif cname == "interceptions":
                            itc = parse_int(svals.get("interceptions"), 0) or 0
                            itd = parse_int(svals.get("interceptionTouchdowns"), 0) or 0
                            if p is not None:
                                p["defense"]["int"] += itc
                                p["defense"]["td"] += itd
                            glog.setdefault("defense", {})["int"] = itc

                        elif cname == "kicking":
                            fgm, fga = parse_pair(svals.get("fieldGoalsMade/fieldGoalAttempts"), "/-")
                            xpm, xpa = parse_pair(svals.get("extraPointsMade/extraPointAttempts"), "/-")
                            fgl = parse_int(svals.get("longFieldGoalMade"), 0) or 0
                            kpts = parse_int(svals.get("totalKickingPoints"), 0) or 0
                            if p is not None:
                                p["kicking"]["fgm"] += fgm or 0
                                p["kicking"]["fga"] += fga or 0
                                p["kicking"]["fgLong"] = max(p["kicking"]["fgLong"], fgl)
                                p["kicking"]["xpm"] += xpm or 0
                                p["kicking"]["xpa"] += xpa or 0
                                p["kicking"]["pts"] += kpts
                            glog["kicking"] = {"fgm": fgm or 0, "fga": fga or 0, "xpm": xpm or 0, "xpa": xpa or 0, "pts": kpts}

                        elif cname == "punting":
                            pno = parse_int(svals.get("punts"), 0) or 0
                            pyds = parse_int(svals.get("puntYards"), 0) or 0
                            in20 = parse_int(svals.get("puntsInside20"), 0) or 0
                            tb = parse_int(svals.get("touchbacks"), 0) or 0
                            plng = parse_int(svals.get("longPunt"), 0) or 0
                            if p is not None:
                                p["punting"]["punts"] += pno
                                p["punting"]["yards"] += pyds
                                p["punting"]["in20"] += in20
                                p["punting"]["tb"] += tb
                                p["punting"]["long"] = max(p["punting"]["long"], plng)
                            glog["punting"] = {"punts": pno, "yards": pyds, "in20": in20}

                        elif cname == "kickReturns":
                            no = parse_int(svals.get("kickReturns"), 0) or 0
                            yds = parse_int(svals.get("kickReturnYards"), 0) or 0
                            td = parse_int(svals.get("kickReturnTouchdowns"), 0) or 0
                            if p is not None:
                                p["returns"]["kr"] += no
                                p["returns"]["krYards"] += yds
                                p["returns"]["krTd"] += td
                            if no > 0 or yds > 0:
                                ret_obj = glog.setdefault("returns", {"kr": 0, "krYards": 0, "krTd": 0, "pr": 0, "prYards": 0, "prTd": 0})
                                ret_obj["kr"] += no
                                ret_obj["krYards"] += yds
                                ret_obj["krTd"] += td

                        elif cname == "puntReturns":
                            no = parse_int(svals.get("puntReturns"), 0) or 0
                            yds = parse_int(svals.get("puntReturnYards"), 0) or 0
                            td = parse_int(svals.get("puntReturnTouchdowns"), 0) or 0
                            if p is not None:
                                p["returns"]["pr"] += no
                                p["returns"]["prYards"] += yds
                                p["returns"]["prTd"] += td
                            if no > 0 or yds > 0:
                                ret_obj = glog.setdefault("returns", {"kr": 0, "krYards": 0, "krTd": 0, "pr": 0, "prYards": 0, "prTd": 0})
                                ret_obj["pr"] += no
                                ret_obj["prYards"] += yds
                                ret_obj["prTd"] += td

                if is_usd_team:
                    for aid, glog in per_game_team.items():
                        players_map[aid]["gameLogs"].append(glog)
                        game_player_rows.append(glog)
                else:
                    opp_player_rows.extend(per_game_team.values())

        # Merge GoYotes Sidearm game-level enrichments (Red Zone, Havoc TFL/Sacks/FF/FR/PBU/QBH, First Down splits)
        if completed and goyotes_stats["ok"]:
            opp_k = norm_key(opp_name)
            matched_gy = None
            date_candidates = [gg for gg in goyotes_stats["games_list"] if date_diff_days(date_display, gg["date"]) <= 1]
            for gg in date_candidates:
                if gg["opp_key"] in opp_k or opp_k in gg["opp_key"] or any(
                    tok in opp_k for tok in gg["opp_key"].split() if len(tok) >= 4
                ):
                    matched_gy = gg
                    break
            if matched_gy is None and len(date_candidates) == 1:
                matched_gy = date_candidates[0]
            if matched_gy:
                src_tags.append("goyotes")
                if not attendance and matched_gy.get("attendance"):
                    attendance = matched_gy["attendance"]
                for side_stats, gy_side in [(usd_stats, matched_gy["usd"]), (opp_stats, matched_gy["opp"])]:
                    if side_stats is None:
                        continue
                    for k in (
                        "firstDownsRush",
                        "firstDownsPass",
                        "firstDownsPenalty",
                        "redZoneAtt",
                        "redZoneScores",
                        "redZoneTDs",
                        "redZoneFGs",
                        "tfl",
                        "tflYards",
                        "sacks",
                        "sackYards",
                        "forcedFumbles",
                        "fumblesRecovered",
                        "defInt",
                        "qbHurries",
                        "passesDefended",
                        "punts",
                        "puntYards",
                        "returnYards",
                    ):
                        if gy_side.get(k) is not None:
                            side_stats[k] = gy_side[k]
                    # Also ensure rushTD / passTD filled if GoYotes has them
                    for k in ("rushTD", "passTD"):
                        if gy_side.get(k) is not None and (side_stats.get(k) is None or side_stats.get(k) == 0):
                            side_stats[k] = gy_side[k]

        if is_postseason:
            is_conf = False

        game_details: dict[str, Any] | None = None
        if completed:
            game_details = {
                "scoringPlays": scoring_plays,
                "drivesSummary": drives_summary,
                "teamSplits": _build_fb_team_splits(usd_stats, opp_stats),
                "gameLeaders": _build_fb_game_leaders(game_player_rows, opp_player_rows),
            }

        games.append(
            {
                "id": eid,
                "date": date_iso,
                "dateDisplay": date_display,
                "opponent": {
                    "id": str(opp_team.get("id") or ""),
                    "name": opp_name,
                    "shortName": opp_short,
                    "abbreviation": opp_abbr,
                    "logo": opp_logo,
                    "rank": opp_rank,
                },
                "location": location,
                "venue": venue,
                "attendance": attendance,
                "isConference": is_conf,
                "isPostseason": is_postseason,
                "completed": completed,
                "result": result,
                "usdScore": usd_score,
                "oppScore": opp_score,
                "lineScores": line_scores,
                "teamStats": usd_stats,
                "oppStats": opp_stats,
                "playerStats": game_player_rows,
                "oppPlayerStats": opp_player_rows,
                "gameDetails": game_details,
                "source": "+".join(src_tags),
            }
        )

    games.sort(key=lambda g: g["date"])

    # Finalize players (enrich with GoYotes individual FF, FR, QBH, blocked kicks, passing long, 50+ punts)
    gy_ind = goyotes_stats.get("individual") or {}
    players: list[dict[str, Any]] = []
    for aid, p in players_map.items():
        p["gp"] = len(player_games_seen.get(aid, set()))
        if p["punting"]["punts"] > 0:
            p["punting"]["avg"] = round(p["punting"]["yards"] / p["punting"]["punts"], 2)
        ind_m = lookup_roster_bio(gy_ind, p["name"], p.get("jersey", ""))
        if ind_m:
            def_ex = ind_m.get("defense") or {}
            if def_ex:
                p["defense"]["ff"] = max(p["defense"].get("ff", 0), def_ex.get("ff", 0))
                p["defense"]["fr"] = max(p["defense"].get("fr", 0), def_ex.get("fr", 0))
                p["defense"]["qbh"] = max(p["defense"].get("qbh", 0), def_ex.get("qbh", 0))
                p["defense"]["pbu"] = max(p["defense"].get("pbu", 0), def_ex.get("pbu", 0))
                if def_ex.get("blockedKicks"):
                    p["defense"]["blockedKicks"] = def_ex["blockedKicks"]
            if ind_m.get("passingLong"):
                p["passing"]["long"] = max(p["passing"].get("long", 0), ind_m["passingLong"])
            punt_ex = ind_m.get("puntingExtra") or {}
            if punt_ex:
                p["punting"]["fc"] = punt_ex.get("fc", 0)
                p["punting"]["plus50"] = punt_ex.get("plus50", 0)
        p["gameLogs"].sort(key=lambda x: x["date"])
        players.append(p)

    # Sort players by impact (total yards + tackles*10 + kicking pts)
    players.sort(
        key=lambda p: (
            p["passing"]["yards"]
            + p["rushing"]["yards"] * 2
            + p["receiving"]["yards"] * 2
            + p["defense"]["tackles"] * 25
            + p["kicking"]["pts"] * 10
        ),
        reverse=True,
    )

    season_obj = {
        "season": season,
        "label": f"{season} Season",
        "record": compute_record(games, standing=standing),
        "teamStats": _aggregate_team_season_stats(games),
        "games": games,
        "players": players,
    }
    return season_obj, sources, warnings


def _completed_game_count(season_obj: dict[str, Any] | None) -> int:
    if not season_obj:
        return 0
    return sum(1 for game in season_obj.get("games") or [] if game.get("completed"))


def _retain_if_schedule_collapsed(season_key: str, fetched: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    """Keep the on-disk season when a fetch would erase every completed game and player.

    A postseason-only ESPN schedule previously replaced the 2026 season with one
    unplayed game and an empty roster. If that shape comes back, leave the last
    good season in place instead of publishing a blank statistics page.
    """
    path = PUBLIC_DATA_DIR / "football.json"
    if not path.exists():
        return fetched, False
    try:
        previous = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return fetched, False
    old = (previous.get("seasons") or {}).get(season_key)
    if not isinstance(old, dict):
        return fetched, False
    old_players = len(old.get("players") or [])
    new_players = len(fetched.get("players") or [])
    if (
        _completed_game_count(old) > 0
        and old_players > 0
        and _completed_game_count(fetched) == 0
        and new_players == 0
    ):
        return old, True
    return fetched, False


def run(seasons: list[str] | None = None, *, use_cache: bool = False) -> dict[str, Any]:
    target_seasons = seasons or DEFAULT_SEASONS
    espn_roster = _fetch_espn_roster(use_cache=use_cache)
    seasons_data: dict[str, Any] = {}
    all_sources: list[str] = []
    all_warnings: list[str] = []

    for s in target_seasons:
        sobj, srcs, warns = fetch_season(s, espn_roster=espn_roster, use_cache=use_cache)
        sobj, retained = _retain_if_schedule_collapsed(s, sobj)
        if retained:
            warns.append(
                f"Football {s} schedule fetch returned no completed games or players; "
                "kept the previous season file."
            )
        seasons_data[s] = sobj
        for u in srcs:
            if u not in all_sources:
                all_sources.append(u)
        all_warnings.extend(warns)

    payload = {
        "sport": SPORT_KEY,
        "sportName": "Men's Football",
        "team": {
            "id": ESPN_TEAM_ID,
            "name": "South Dakota Coyotes",
            "shortName": "South Dakota",
            "abbreviation": "SDAK",
            "conference": "MVFC",
            "division": "NCAA Division I FCS",
            "color": "#AD0000",
            "alternateColor": "#FFFFFF",
            "logo": USD_LOGO,
        },
        "lastUpdated": utc_now_iso(),
        "sources": all_sources,
        "notes": all_warnings,
        "defaultSeason": target_seasons[0],
        "seasons": seasons_data,
    }

    try:
        from pipeline.fetch_matchups import attach_next_game

        attach_next_game(SPORT_KEY, payload, use_cache=use_cache)
    except Exception as exc:
        payload["notes"].append(f"Next game scouting unavailable: {exc}")

    write_json_atomic(PUBLIC_DATA_DIR / "football.json", payload)
    return payload


if __name__ == "__main__":
    data = run()
    for sk, sv in data["seasons"].items():
        print(
            f"[football {sk}] record={sv['record']['wins']}-{sv['record']['losses']} "
            f"games={len(sv['games'])} players={len(sv['players'])}"
        )
