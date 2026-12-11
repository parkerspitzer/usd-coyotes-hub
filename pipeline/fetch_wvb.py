"""USD Coyotes Women's Volleyball (Summit League / NCAA Division I) data fetcher.

Combines:
1. GoYotes.com Sidearm Sports cumulative stats (Match-by-Match Team & Opponent stats,
   Individual Overall Offensive & Defensive stats) and Roster (position, class/year, height, hometown).
2. GoYotes.com Box Score pages (exact set-by-set line scores S1..S5 + per-match player stats).
3. ESPN Public API (opponent IDs, logos, venues, exact home/away/neutral flags, standings).
"""

from __future__ import annotations

import re
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from pipeline.common import (
    ESPN_TEAM_ID,
    PUBLIC_DATA_DIR,
    USD_LOGO,
    clean_sidearm_player_name,
    compute_record,
    date_diff_days,
    fetch_json,
    fetch_text,
    is_conference_opponent,
    lookup_roster_bio,
    norm_key,
    parse_float,
    parse_goyotes_roster_rich,
    parse_int,
    parse_mdy_to_iso_date,
    parse_sidearm_tables,
    safe_div,
    utc_now_iso,
    write_json_atomic,
)

SPORT_KEY = "wvb"
ESPN_PATH = "volleyball/womens-college-volleyball"
DEFAULT_SEASONS = ["2026", "2025"]


def _parse_wvb_roster(season: str, use_cache: bool = False) -> dict[str, dict[str, Any]]:
    url = f"https://goyotes.com/sports/womens-volleyball/roster/{season}"
    try:
        html = fetch_text(url, use_cache=use_cache, timeout=20)
        return parse_goyotes_roster_rich(html, base_url="https://goyotes.com")
    except Exception:
        return {}


def _parse_wvb_individual_tables(
    tables: list[dict[str, Any]],
    *,
    is_usd_fn: Any,
    want_usd: bool,
) -> list[dict[str, Any]]:
    """Parse Sidearm WVB '- Individual' boxscore tables for either USD or the opponent."""
    players_map: dict[str, dict[str, Any]] = {}
    for t in tables:
        cap = (t.get("caption") or "").strip().lower()
        rows = t.get("rows", [])
        if len(rows) < 3 or "individual" not in cap:
            continue
        is_usd_cap = is_usd_fn(cap)
        if want_usd != is_usd_cap:
            continue
        h0 = " ".join(rows[0]).lower()
        if "attack" in h0:
            for r in rows[2:]:
                if len(r) < 10:
                    continue
                if "total" in r[0].lower() or "total" in r[1].lower() or r[1].lower() == "team":
                    continue
                pname = clean_sidearm_player_name(r[1])
                if not pname or pname.lower() in ("totals", "total", "team"):
                    continue
                pk = norm_key(pname)
                jersey_raw = r[0].strip() if re.match(r"^\d+$", r[0].strip()) else ""
                players_map[pk] = {
                    "name": pname,
                    "jersey": jersey_raw,
                    "sp": parse_int(r[2], 0) or 0,
                    "kills": parse_int(r[3], 0) or 0,
                    "errors": parse_int(r[4], 0) or 0,
                    "ta": parse_int(r[5], 0) or 0,
                    "hitPct": round(parse_float(r[6], 0.0) or 0.0, 3),
                    "assists": parse_int(r[7], 0) or 0,
                    "aces": parse_int(r[9], 0) or 0 if len(r) > 9 else 0,
                    "se": parse_int(r[10], 0) or 0 if len(r) > 10 else 0,
                    "bs": parse_int(r[12], 0) or 0 if len(r) > 18 else 0,
                    "ba": parse_int(r[13], 0) or 0 if len(r) > 18 else 0,
                    "be": parse_int(r[14], 0) or 0 if len(r) > 18 else 0,
                    "digs": parse_int(r[15], 0) or 0 if len(r) > 18 else 0,
                    "bhe": parse_int(r[16], 0) or 0 if len(r) > 18 else 0,
                    "re": parse_int(r[17], 0) or 0 if len(r) > 18 else 0,
                    "points": round(parse_float(r[18], 0.0) or 0.0, 1) if len(r) > 18 else 0.0,
                }
                bs = players_map[pk]["bs"]
                ba = players_map[pk]["ba"]
                players_map[pk]["totalBlocks"] = round(bs + 0.5 * ba, 1)
        elif "block" in h0 and "def" in h0:
            for r in rows[2:]:
                if len(r) < 9:
                    continue
                if "total" in r[0].lower() or "total" in r[1].lower() or r[1].lower() == "team":
                    continue
                pname = clean_sidearm_player_name(r[1])
                pk = norm_key(pname)
                if pk not in players_map:
                    continue
                bs = parse_int(r[3], 0) or 0
                ba = parse_int(r[4], 0) or 0
                be = parse_int(r[5], 0) or 0
                digs = parse_int(r[6], 0) or 0
                bhe = parse_int(r[7], 0) or 0
                re_err = parse_int(r[8], 0) or 0
                pts = parse_float(r[9], 0.0) or 0.0 if len(r) > 9 else 0.0
                players_map[pk].update(
                    {
                        "bs": bs,
                        "ba": ba,
                        "be": be,
                        "totalBlocks": round(bs + 0.5 * ba, 1),
                        "digs": digs,
                        "bhe": bhe,
                        "re": re_err,
                        "points": round(pts, 1),
                    }
                )
    return list(players_map.values())


def _build_wvb_game_leaders(
    usd_rows: list[dict[str, Any]],
    opp_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    def _side(rows: list[dict[str, Any]]) -> dict[str, Any]:
        if not rows:
            return {"kills": None, "assists": None, "digs": None, "blocks": None, "aces": None}

        def _fmt(r: dict[str, Any] | None, val: Any, disp: str) -> dict[str, Any] | None:
            if not r or not val or val <= 0:
                return None
            return {"id": r["id"], "name": r["name"], "headshot": r.get("headshot"), "value": val, "display": disp}

        k_l = max(rows, key=lambda r: (r.get("kills", 0), r.get("hitPct", 0.0)))
        a_l = max(rows, key=lambda r: (r.get("assists", 0), r.get("digs", 0)))
        d_l = max(rows, key=lambda r: (r.get("digs", 0), r.get("kills", 0)))
        b_l = max(rows, key=lambda r: (r.get("totalBlocks", 0.0), r.get("bs", 0)))
        sa_l = max(rows, key=lambda r: (r.get("aces", 0), r.get("kills", 0)))

        return {
            "kills": _fmt(k_l, k_l["kills"], f"{k_l['kills']} K ({k_l['hitPct']:.3f})"),
            "assists": _fmt(a_l, a_l["assists"], f"{a_l['assists']} A"),
            "digs": _fmt(d_l, d_l["digs"], f"{d_l['digs']} DIG"),
            "blocks": _fmt(b_l, b_l["totalBlocks"], f"{b_l['totalBlocks']:.1f} BLK"),
            "aces": _fmt(sa_l, sa_l["aces"], f"{sa_l['aces']} SA"),
        }

    return {"usd": _side(usd_rows), "opp": _side(opp_rows)}


def _parse_wvb_boxscore(url: str, use_cache: bool = False) -> dict[str, Any] | None:
    """Parse a GoYotes WVB boxscore page for line scores, set-by-set attack stats, and USD + opponent player match stats."""
    try:
        html = fetch_text(url, use_cache=use_cache, timeout=20)
    except Exception:
        return None

    title_m = re.search(r"<title>(.*?)</title>", html, re.S | re.I)
    title = title_m.group(1).strip() if title_m else ""
    date_m = re.search(r"on\s+(\d{1,2}/\d{1,2}/\d{4})", title)
    iso_date = parse_mdy_to_iso_date(date_m.group(1)) if date_m else None

    tables = parse_sidearm_tables(html)
    if not tables:
        return None

    # T0: Set-by-set line score table: H=['Team', '1', '2', '3', ...]
    line_scores: dict[str, Any] = {"periods": [], "usd": [], "opp": []}
    usd_sets = None
    opp_sets = None

    def _is_usd_label(raw: str) -> bool:
        nk = norm_key(raw)
        if not nk:
            return False
        if "south dakota state" in nk or "sdsu" in nk or "sdst" in nk:
            return False
        return "south dakota" in nk

    t0 = tables[0]["rows"]
    if len(t0) >= 3 and len(t0[0]) >= 4:
        hdr = t0[0]
        set_cols = [i for i, h in enumerate(hdr) if h.isdigit()]
        if set_cols:
            row_a, row_b = t0[1], t0[2]
            a_is_usd = _is_usd_label(row_a[0])
            b_is_usd = _is_usd_label(row_b[0])
            if a_is_usd != b_is_usd:
                usd_row = row_a if a_is_usd else row_b
                opp_row = row_b if a_is_usd else row_a
                u_pts = [parse_int(usd_row[i], 0) or 0 for i in set_cols if i < len(usd_row)]
                o_pts = [parse_int(opp_row[i], 0) or 0 for i in set_cols if i < len(opp_row)]
                n = min(len(u_pts), len(o_pts))
                line_scores = {
                    "periods": [f"S{i+1}" for i in range(n)],
                    "usd": u_pts[:n],
                    "opp": o_pts[:n],
                }
                usd_sets = sum(1 for i in range(n) if u_pts[i] > o_pts[i])
                opp_sets = sum(1 for i in range(n) if o_pts[i] > u_pts[i])

    # T1: Game Statistics By Set (Team Attack By Set)
    set_stats: list[dict[str, Any]] = []
    for t in tables:
        cap = (t.get("caption") or "").strip().lower()
        rows = t.get("rows", [])
        if "statistics by set" not in cap and "attack by set" not in cap:
            continue
        if len(rows) < 3 or len(rows[0]) < 3:
            continue
        # Determine whether USD is the first team block (cols 1..4) or second team block (cols 5..8)
        first_is_usd = _is_usd_label(rows[0][1])
        second_is_usd = _is_usd_label(rows[0][2]) if len(rows[0]) > 2 else False
        usd_first = first_is_usd or not second_is_usd
        for r in rows[2:]:
            if len(r) < 9:
                continue
            m_set = re.search(r"(\d+)", r[0])
            if not m_set:
                continue
            s_num = int(m_set.group(1))
            u_off = 1 if usd_first else 5
            o_off = 5 if usd_first else 1
            u_k = parse_int(r[u_off], 0) or 0
            u_e = parse_int(r[u_off + 1], 0) or 0
            u_ta = parse_int(r[u_off + 2], 0) or 0
            u_pct = round(parse_float(r[u_off + 3], safe_div(u_k - u_e, u_ta, 3) or 0.0) or 0.0, 3)
            o_k = parse_int(r[o_off], 0) or 0
            o_e = parse_int(r[o_off + 1], 0) or 0
            o_ta = parse_int(r[o_off + 2], 0) or 0
            o_pct = round(parse_float(r[o_off + 3], safe_div(o_k - o_e, o_ta, 3) or 0.0) or 0.0, 3)
            idx0 = s_num - 1
            u_pts_s = line_scores["usd"][idx0] if 0 <= idx0 < len(line_scores["usd"]) else None
            o_pts_s = line_scores["opp"][idx0] if 0 <= idx0 < len(line_scores["opp"]) else None
            set_stats.append(
                {
                    "set": s_num,
                    "usdPts": u_pts_s,
                    "oppPts": o_pts_s,
                    "usdKills": u_k,
                    "usdErrors": u_e,
                    "usdTa": u_ta,
                    "usdHitPct": u_pct,
                    "oppKills": o_k,
                    "oppErrors": o_e,
                    "oppTa": o_ta,
                    "oppHitPct": o_pct,
                }
            )
        if set_stats:
            break

    def _is_usd_ind_table(cap_low: str) -> bool:
        nk = norm_key(cap_low)
        if "state" in nk or "sdsu" in nk or "sdst" in nk:
            return False
        return (
            cap_low.startswith("sd ")
            or cap_low.startswith("sd-")
            or cap_low.startswith("usd ")
            or "south dakota" in nk
        )

    usd_players = _parse_wvb_individual_tables(tables, is_usd_fn=_is_usd_ind_table, want_usd=True)
    opp_players = _parse_wvb_individual_tables(tables, is_usd_fn=_is_usd_ind_table, want_usd=False)

    # Extract opponent slug from URL for matching fallback
    slug_m = re.search(r"/stats/\d+/([^/]+)/boxscore/(\d+)", url)
    opp_slug = slug_m.group(1).replace("-", " ") if slug_m else ""
    box_id = slug_m.group(2) if slug_m else ""

    return {
        "boxId": box_id,
        "url": url,
        "date": iso_date,
        "oppSlug": norm_key(opp_slug),
        "title": title,
        "lineScores": line_scores,
        "usdSets": usd_sets,
        "oppSets": opp_sets,
        "setStats": set_stats,
        "usdPlayers": usd_players,
        "oppPlayers": opp_players,
    }


def _fetch_espn_wvb_schedule(season: str, use_cache: bool = False) -> tuple[list[dict[str, Any]], str | None, str]:
    url = f"https://site.api.espn.com/apis/site/v2/sports/{ESPN_PATH}/teams/{ESPN_TEAM_ID}/schedule?season={season}"
    out: list[dict[str, Any]] = []
    # Note: ESPN WVB standingSummary sorts alphabetically when ESPN lacks WVB conference standings; omit it.
    standing = None
    try:
        data = fetch_json(url, use_cache=use_cache)
        for e in data.get("events", []):
            comp = (e.get("competitions") or [{}])[0]
            usd_c = None
            opp_c = None
            for c in comp.get("competitors", []):
                if str((c.get("team") or {}).get("id")) == ESPN_TEAM_ID:
                    usd_c = c
                else:
                    opp_c = c
            if not usd_c or not opp_c:
                continue
            ot = opp_c.get("team") or {}
            logos = ot.get("logos") or []
            logo = logos[0].get("href") if logos else (
                f"https://a.espncdn.com/i/teamlogos/ncaa/500/{ot.get('id')}.png" if ot.get("id") else None
            )
            neutral = bool(comp.get("neutralSite"))
            loc = "neutral" if neutral else ("home" if usd_c.get("homeAway") == "home" else "away")

            def _sc(c: dict[str, Any]) -> int | None:
                v = c.get("score")
                if isinstance(v, dict):
                    return parse_int(v.get("value") if v.get("value") is not None else v.get("displayValue"))
                return parse_int(v)

            out.append(
                {
                    "id": str(e.get("id")),
                    "date": e.get("date", ""),
                    "dateDisplay": (e.get("date", ""))[:10],
                    "oppId": str(ot.get("id") or ""),
                    "oppName": ot.get("displayName") or ot.get("shortDisplayName") or "",
                    "oppShort": ot.get("shortDisplayName") or ot.get("displayName") or "",
                    "oppAbbr": ot.get("abbreviation") or "",
                    "oppLogo": logo,
                    "oppKey": norm_key(ot.get("displayName") or ""),
                    "location": loc,
                    "venue": (comp.get("venue") or {}).get("fullName") or "",
                    "isConference": comp.get("conferenceCompetition"),
                    "isPostseason": str((e.get("seasonType") or {}).get("type")) == "3",
                    "usdScore": _sc(usd_c),
                    "oppScore": _sc(opp_c),
                }
            )
    except Exception:
        pass
    return out, standing, url


def _aggregate_wvb_team_stats(games: list[dict[str, Any]]) -> dict[str, Any]:
    def _agg(field: str) -> dict[str, Any]:
        items = [g[field] for g in games if g.get("completed") and g.get(field)]
        if not items:
            return {}
        int_keys = [
            "setsWon",
            "setsLost",
            "setsPlayed",
            "totalPointsScored",
            "totalPointsAllowed",
            "kills",
            "errors",
            "ta",
            "assists",
            "aces",
            "se",
            "re",
            "digs",
            "bs",
            "ba",
            "be",
            "bhe",
        ]
        tot: dict[str, Any] = {"matchesWithStats": len(items)}
        for k in int_keys:
            vals = [x[k] for x in items if x.get(k) is not None]
            tot[k] = sum(vals) if vals else 0
        tot["totalBlocks"] = round(tot["bs"] + 0.5 * tot["ba"], 1)
        tot["points"] = round(tot["kills"] + tot["aces"] + tot["totalBlocks"], 1)
        tot["hitPct"] = safe_div(tot["kills"] - tot["errors"], tot["ta"], 3)
        sp = tot["setsPlayed"] or 1
        tot["killsPerSet"] = round(tot["kills"] / sp, 2)
        tot["assistsPerSet"] = round(tot["assists"] / sp, 2)
        tot["acesPerSet"] = round(tot["aces"] / sp, 2)
        tot["digsPerSet"] = round(tot["digs"] / sp, 2)
        tot["blocksPerSet"] = round(tot["totalBlocks"] / sp, 2)
        return tot

    return {"usd": _agg("teamStats"), "opp": _agg("oppStats")}


def _parse_location_and_opp(raw_opp: str) -> tuple[str, str]:
    s = raw_opp.strip()
    if s.lower().startswith("at "):
        return ("away", s[3:].strip())
    if s.lower().startswith("vs "):
        return ("neutral", s[3:].strip())
    return ("home", s)


def fetch_season(season: str, *, use_cache: bool = False) -> tuple[dict[str, Any], list[str], list[str]]:
    warnings: list[str] = []
    sources: list[str] = []

    stats_url = f"https://goyotes.com/sports/womens-volleyball/stats/{season}"
    sched_url = f"https://goyotes.com/sports/womens-volleyball/schedule/{season}"
    roster_url = f"https://goyotes.com/sports/womens-volleyball/roster/{season}"
    sources.extend([stats_url, roster_url])

    stats_html = fetch_text(stats_url, use_cache=use_cache, timeout=25)
    tables = parse_sidearm_tables(stats_html)
    by_cap: dict[str, dict[str, Any]] = {}
    for t in tables:
        cap = (t.get("caption") or "").strip().lower()
        if cap and cap not in by_cap:
            by_cap[cap] = t

    roster_map = _parse_wvb_roster(season, use_cache=use_cache)
    espn_events, standing, espn_url = _fetch_espn_wvb_schedule(season, use_cache=use_cache)
    if espn_events:
        sources.append(espn_url)

    # Fetch boxscore links from GoYotes schedule for exact set-by-set scores & per-match player stats
    boxscores: list[dict[str, Any]] = []
    try:
        sched_html = fetch_text(sched_url, use_cache=use_cache, timeout=25)
        sources.append(sched_url)
        links = sorted(set(re.findall(rf"/sports/womens-volleyball/stats/{season}/[^\"'\s]+/boxscore/\d+", sched_html)))
        full_urls = ["https://goyotes.com" + lk for lk in links]

        def _fetch_box(u: str) -> dict[str, Any] | None:
            if not use_cache:
                time.sleep(0.08)
            return _parse_wvb_boxscore(u, use_cache=use_cache)

        with ThreadPoolExecutor(max_workers=3) as pool:
            for b in pool.map(_fetch_box, full_urls):
                if b:
                    boxscores.append(b)
    except Exception as e:
        warnings.append(f"GoYotes WVB {season} schedule/boxscores partial: {e}")

    # 1. Parse Individual Overall Offensive & Defensive Stats
    off_table = by_cap.get("individual overall offensive statistics")
    def_table = by_cap.get("individual overall defensive statistics")

    players_by_key: dict[str, dict[str, Any]] = {}
    if off_table:
        for r in off_table["rows"]:
            if len(r) < 17:
                continue
            jersey_raw = r[0].strip()
            if not jersey_raw or jersey_raw.lower() in ("#", "player", "totals", "opponents"):
                continue
            if not re.match(r"^\d+$", jersey_raw):
                continue
            name = clean_sidearm_player_name(r[1])
            if not name or name.lower() in ("total", "totals", "opponents", "team"):
                continue
            pk = norm_key(name)
            bio = lookup_roster_bio(roster_map, name, jersey_raw)
            sp = parse_int(r[2], 0) or 0
            mp = parse_int(r[3], 0) or 0
            ms = parse_int(r[4], 0) or 0
            pts = parse_float(r[5], 0.0) or 0.0
            kills = parse_int(r[7], 0) or 0
            errors = parse_int(r[9], 0) or 0
            ta = parse_int(r[10], 0) or 0
            hit_pct = parse_float(r[11], 0.0) or 0.0
            assists = parse_int(r[12], 0) or 0
            aces = parse_int(r[14], 0) or 0
            se = parse_int(r[16], 0) or 0

            players_by_key[pk] = {
                "id": f"wvb-{season}-{jersey_raw}-{pk.replace(' ', '-')}",
                "name": bio.get("name") or name,
                "jersey": jersey_raw,
                "position": bio.get("position") or "",
                "year": bio.get("year") or "",
                "height": bio.get("height") or "",
                "hometown": bio.get("hometown") or "",
                "highSchool": bio.get("highSchool") or "",
                "previousSchool": bio.get("previousSchool") or bio.get("highSchool") or "",
                "headshot": bio.get("headshot"),
                "mp": mp,
                "ms": ms,
                "sp": sp,
                "kills": kills,
                "errors": errors,
                "ta": ta,
                "hitPct": round(hit_pct, 3),
                "assists": assists,
                "aces": aces,
                "se": se,
                "re": 0,
                "recAtt": 0,
                "recPct": None,
                "digs": 0,
                "bs": 0,
                "ba": 0,
                "be": 0,
                "totalBlocks": 0.0,
                "bhe": 0,
                "points": round(pts, 1),
                "gameLogs": [],
            }

    if def_table:
        for r in def_table["rows"]:
            if len(r) < 15:
                continue
            jersey_raw = r[0].strip()
            if not re.match(r"^\d+$", jersey_raw):
                continue
            name = clean_sidearm_player_name(r[1])
            pk = norm_key(name)
            p = players_by_key.get(pk)
            if not p:
                continue
            digs = parse_int(r[3], 0) or 0
            re_err = parse_int(r[5], 0) or 0
            rec_att = parse_int(r[6], 0) or 0
            rec_pct = parse_float(r[7]) if rec_att > 0 else None
            bs = parse_int(r[9], 0) or 0
            ba = parse_int(r[10], 0) or 0
            blk = parse_float(r[11], bs + 0.5 * ba) or 0.0
            be = parse_int(r[13], 0) or 0
            bhe = parse_int(r[14], 0) or 0
            p.update(
                {
                    "digs": digs,
                    "re": re_err,
                    "recAtt": rec_att,
                    "recPct": round(rec_pct, 3) if rec_pct is not None else None,
                    "bs": bs,
                    "ba": ba,
                    "totalBlocks": round(blk, 1),
                    "be": be,
                    "bhe": bhe,
                }
            )

    # 2. Parse Match-by-Match Team & Opponent Stats
    team_mbm = by_cap.get("match-by-match team statistics")
    opp_mbm = by_cap.get("match-by-match opponent statistics")

    team_rows = [r for r in (team_mbm["rows"][1:] if team_mbm else []) if len(r) >= 19 and parse_mdy_to_iso_date(r[0])]
    opp_rows = [r for r in (opp_mbm["rows"][1:] if opp_mbm else []) if len(r) >= 19 and parse_mdy_to_iso_date(r[0])]

    GENERIC_TOKENS = {
        "state",
        "north",
        "south",
        "east",
        "west",
        "northern",
        "southern",
        "eastern",
        "western",
        "central",
        "dakota",
        "university",
        "college",
        "saint",
        "tech",
        "city",
        "valley",
        "mountain",
        "minnesota",
        "texas",
        "california",
        "carolina",
        "virginia",
        "mich",
        "michigan",
    }

    def _opp_matches(a_key: str, b_key: str) -> bool:
        if not a_key or not b_key:
            return False
        # Never confuse North Dakota <-> North Dakota State or South Dakota <-> South Dakota State
        if "dakota" in a_key and "dakota" in b_key:
            if ("north" in a_key) != ("north" in b_key):
                return False
            if ("south" in a_key) != ("south" in b_key):
                return False
            if ("state" in a_key) != ("state" in b_key):
                return False
            return True
        if a_key == b_key:
            return True
        # Whole-phrase containment (avoid 'north dakota' in 'north dakota state', already handled above)
        if re.search(rf"(?:^|\s){re.escape(a_key)}(?:\s|$)", b_key) or re.search(
            rf"(?:^|\s){re.escape(b_key)}(?:\s|$)", a_key
        ):
            return True
        # Alias handling for St. Thomas (MN) vs St. Thomas-Minnesota, Kansas City vs UMKC, Omaha vs Nebraska Omaha
        if "thomas" in a_key and "thomas" in b_key:
            return True
        if "omaha" in a_key and "omaha" in b_key:
            return True
        if ("kansas city" in a_key or "umkc" in a_key) and ("kansas city" in b_key or "umkc" in b_key):
            return True
        # Distinctive whole-word token match (excluding generic geo/school words)
        a_toks = {t for t in a_key.split() if len(t) >= 4 and t not in GENERIC_TOKENS}
        b_toks = {t for t in b_key.split() if len(t) >= 4 and t not in GENERIC_TOKENS}
        return bool(a_toks & b_toks)

    used_boxes: set[str] = set()
    used_espn_ids: set[str] = set()
    games: list[dict[str, Any]] = []

    for idx, tr in enumerate(team_rows):
        iso_date = parse_mdy_to_iso_date(tr[0]) or ""
        loc_guess, opp_clean = _parse_location_and_opp(tr[1])
        opp_k = norm_key(opp_clean)
        wl = tr[2].strip().upper()
        sp = parse_int(tr[3], 3) or 3

        # Match opponent row (same index or date)
        opr = opp_rows[idx] if idx < len(opp_rows) and parse_mdy_to_iso_date(opp_rows[idx][0]) == iso_date else None
        if opr is None:
            for cand in opp_rows:
                if parse_mdy_to_iso_date(cand[0]) == iso_date and norm_key(cand[1]) in (opp_k, norm_key(tr[1])):
                    opr = cand
                    break

        # Match ESPN event for logos, venue, exact location, postseason flag (unique 1-to-1, prefer exact date)
        espn_m = None
        for max_diff in (0, 1):
            for ev in espn_events:
                if ev["id"] in used_espn_ids:
                    continue
                if date_diff_days(iso_date, ev["dateDisplay"]) == max_diff and _opp_matches(opp_k, ev["oppKey"]):
                    espn_m = ev
                    break
            if espn_m is not None:
                break
        if espn_m is not None:
            used_espn_ids.add(espn_m["id"])

        # Match GoYotes boxscore for exact set-by-set scores & per-match player stats
        box_m = None
        for b in boxscores:
            if b["boxId"] in used_boxes:
                continue
            if b["date"] and date_diff_days(iso_date, b["date"]) == 0 and _opp_matches(opp_k, b["oppSlug"]):
                box_m = b
                break
        if box_m is None:
            for b in boxscores:
                if b["boxId"] in used_boxes:
                    continue
                if b["date"] and date_diff_days(iso_date, b["date"]) == 0:
                    box_m = b
                    break
        if box_m:
            used_boxes.add(box_m["boxId"])

        line_scores = (
            {
                "periods": list(box_m["lineScores"]["periods"]),
                "usd": list(box_m["lineScores"]["usd"]),
                "opp": list(box_m["lineScores"]["opp"]),
            }
            if (box_m and box_m["lineScores"]["periods"])
            else {"periods": [], "usd": [], "opp": []}
        )

        # Determine sets won / lost
        usd_sets = box_m["usdSets"] if (box_m and box_m["usdSets"] is not None) else None
        opp_sets = box_m["oppSets"] if (box_m and box_m["oppSets"] is not None) else None
        if usd_sets is None and espn_m and espn_m["usdScore"] is not None:
            usd_sets = espn_m["usdScore"]
            opp_sets = espn_m["oppScore"]
        if usd_sets is None:
            # Standard best-of-5 volleyball match derivation from W/L and SP (3->3-0, 4->3-1, 5->3-2)
            if wl == "W":
                usd_sets = 3
                opp_sets = max(0, sp - 3)
            elif wl == "L":
                opp_sets = 3
                usd_sets = max(0, sp - 3)

        # Orientation safeguard: ensure set counts & lineScores match authoritative W/L from GoYotes table
        if usd_sets is not None and opp_sets is not None and wl in ("W", "L"):
            if (wl == "W" and usd_sets < opp_sets) or (wl == "L" and usd_sets > opp_sets):
                usd_sets, opp_sets = opp_sets, usd_sets
                if line_scores["usd"] and line_scores["opp"]:
                    line_scores["usd"], line_scores["opp"] = line_scores["opp"], line_scores["usd"]

        usd_pts_scored = sum(line_scores["usd"]) if line_scores["usd"] else None
        opp_pts_scored = sum(line_scores["opp"]) if line_scores["opp"] else None

        def _build_side(row: list[str] | None, sw: int | None, sl: int | None, p_for: int | None, p_ag: int | None) -> dict[str, Any] | None:
            if not row:
                return None
            k = parse_int(row[4], 0) or 0
            e = parse_int(row[5], 0) or 0
            ta = parse_int(row[6], 0) or 0
            pct = parse_float(row[7])
            if pct is None:
                pct = safe_div(k - e, ta, 3) or 0.0
            ast = parse_int(row[8], 0) or 0
            sa = parse_int(row[9], 0) or 0
            se = parse_int(row[10], 0) or 0
            re_e = parse_int(row[11], 0) or 0
            digs = parse_int(row[12], 0) or 0
            bs = parse_int(row[13], 0) or 0
            ba = parse_int(row[14], 0) or 0
            be = parse_int(row[15], 0) or 0
            tb = parse_float(row[16], bs + 0.5 * ba) or 0.0
            bhe = parse_int(row[17], 0) or 0
            pts = parse_float(row[18], k + sa + tb) or 0.0
            return {
                "setsWon": sw,
                "setsLost": sl,
                "setsPlayed": parse_int(row[3], sp) or sp,
                "totalPointsScored": p_for,
                "totalPointsAllowed": p_ag,
                "kills": k,
                "errors": e,
                "ta": ta,
                "hitPct": round(pct, 3),
                "assists": ast,
                "aces": sa,
                "se": se,
                "re": re_e,
                "digs": digs,
                "bs": bs,
                "ba": ba,
                "be": be,
                "totalBlocks": round(tb, 1),
                "bhe": bhe,
                "points": round(pts, 1),
            }

        usd_stats = _build_side(tr, usd_sets, opp_sets, usd_pts_scored, opp_pts_scored)
        opp_stats = _build_side(opr, opp_sets, usd_sets, opp_pts_scored, usd_pts_scored)

        is_postseason = bool(espn_m["isPostseason"]) if espn_m else (iso_date >= f"{season}-11-20")
        is_conf = False
        if not is_postseason:
            if espn_m and espn_m.get("isConference") is not None:
                is_conf = bool(espn_m["isConference"])
            else:
                is_conf = is_conference_opponent(opp_clean, SPORT_KEY)

        gid = espn_m["id"] if espn_m else (f"goyotes-wvb-{box_m['boxId']}" if box_m else f"wvb-{season}-{idx+1:02d}")
        location = espn_m["location"] if espn_m else loc_guess
        opp_full_name = espn_m["oppName"] if espn_m else opp_clean
        opp_short_name = espn_m["oppShort"] if espn_m else opp_clean
        opp_abbr = espn_m["oppAbbr"] if espn_m else ""
        res_wl = wl if wl in ("W", "L") else None

        # Attach per-match USD player logs from boxscore if parsed
        game_player_rows: list[dict[str, Any]] = []
        if box_m and box_m.get("usdPlayers"):
            for bp in box_m["usdPlayers"]:
                pk = norm_key(bp["name"])
                p_ref = players_by_key.get(pk)
                if not p_ref:
                    # Fallback match by jersey
                    bj = (bp.get("jersey") or "").strip()
                    if bj:
                        p_ref = next((pv for pv in players_by_key.values() if pv.get("jersey") == bj), None)
                pid = p_ref["id"] if p_ref else f"wvb-{season}-{pk.replace(' ', '-')}"
                glog = {
                    "id": pid,
                    "playerId": pid,
                    "name": p_ref["name"] if p_ref else bp["name"],
                    "jersey": p_ref["jersey"] if p_ref else (bp.get("jersey") or ""),
                    "position": p_ref["position"] if p_ref else "",
                    "headshot": p_ref.get("headshot") if p_ref else None,
                    "gameId": gid,
                    "date": iso_date,
                    "opponent": opp_short_name,
                    "opponentAbbr": opp_abbr,
                    "location": location,
                    "result": res_wl,
                    "usdScore": usd_sets,
                    "oppScore": opp_sets,
                    "sp": bp["sp"],
                    "kills": bp["kills"],
                    "errors": bp["errors"],
                    "ta": bp["ta"],
                    "hitPct": bp["hitPct"],
                    "assists": bp["assists"],
                    "aces": bp["aces"],
                    "se": bp["se"],
                    "digs": bp.get("digs", 0),
                    "bs": bp.get("bs", 0),
                    "ba": bp.get("ba", 0),
                    "be": bp.get("be", 0),
                    "totalBlocks": bp.get("totalBlocks", round(bp.get("bs", 0) + 0.5 * bp.get("ba", 0), 1)),
                    "re": bp.get("re", 0),
                    "bhe": bp.get("bhe", 0),
                    "points": bp.get("points", 0.0),
                }
                game_player_rows.append(glog)
                if p_ref:
                    p_ref["gameLogs"].append(glog)

        # Attach per-match Opponent player stats from boxscore if parsed
        opp_player_rows: list[dict[str, Any]] = []
        if box_m and box_m.get("oppPlayers"):
            opp_slug_id = norm_key(opp_short_name).replace(" ", "-")
            for bp in box_m["oppPlayers"]:
                pk = norm_key(bp["name"])
                opid = f"wvb-opp-{opp_slug_id}-{bp.get('jersey') or ''}-{pk.replace(' ', '-')}"
                opp_player_rows.append(
                    {
                        "id": opid,
                        "playerId": opid,
                        "name": bp["name"],
                        "jersey": bp.get("jersey") or "",
                        "position": "",
                        "headshot": None,
                        "gameId": gid,
                        "date": iso_date,
                        "opponent": "South Dakota",
                        "opponentAbbr": "SDAK",
                        "location": "away" if location == "home" else ("home" if location == "away" else "neutral"),
                        "result": "L" if res_wl == "W" else ("W" if res_wl == "L" else None),
                        "usdScore": usd_sets,
                        "oppScore": opp_sets,
                        "sp": bp["sp"],
                        "kills": bp["kills"],
                        "errors": bp["errors"],
                        "ta": bp["ta"],
                        "hitPct": bp["hitPct"],
                        "assists": bp["assists"],
                        "aces": bp["aces"],
                        "se": bp["se"],
                        "digs": bp.get("digs", 0),
                        "bs": bp.get("bs", 0),
                        "ba": bp.get("ba", 0),
                        "be": bp.get("be", 0),
                        "totalBlocks": bp.get("totalBlocks", round(bp.get("bs", 0) + 0.5 * bp.get("ba", 0), 1)),
                        "re": bp.get("re", 0),
                        "bhe": bp.get("bhe", 0),
                        "points": bp.get("points", 0.0),
                    }
                )

        # Align setStats points with authoritative line_scores
        set_stats_clean: list[dict[str, Any]] = []
        if box_m and box_m.get("setStats"):
            for ss in box_m["setStats"]:
                row_copy = dict(ss)
                s_idx = int(row_copy["set"]) - 1
                if 0 <= s_idx < len(line_scores["usd"]):
                    row_copy["usdPts"] = line_scores["usd"][s_idx]
                if 0 <= s_idx < len(line_scores["opp"]):
                    row_copy["oppPts"] = line_scores["opp"][s_idx]
                set_stats_clean.append(row_copy)

        game_details = {
            "setStats": set_stats_clean,
            "gameLeaders": _build_wvb_game_leaders(game_player_rows, opp_player_rows),
        }

        src_list = ["goyotes"]
        if espn_m:
            src_list.append("espn")

        games.append(
            {
                "id": gid,
                "date": espn_m["date"] if espn_m else f"{iso_date}T00:00:00Z",
                "dateDisplay": iso_date,
                "opponent": {
                    "id": espn_m["oppId"] if espn_m else "",
                    "name": opp_full_name,
                    "shortName": opp_short_name,
                    "abbreviation": opp_abbr,
                    "logo": espn_m["oppLogo"] if espn_m else None,
                    "rank": None,
                },
                "location": location,
                "venue": espn_m["venue"] if espn_m else "",
                "attendance": None,
                "isConference": is_conf,
                "isPostseason": is_postseason,
                "completed": True,
                "result": res_wl,
                "usdScore": usd_sets,
                "oppScore": opp_sets,
                "lineScores": line_scores,
                "teamStats": usd_stats,
                "oppStats": opp_stats,
                "playerStats": game_player_rows,
                "oppPlayerStats": opp_player_rows,
                "gameDetails": game_details,
                "source": "+".join(src_list),
            }
        )

    games.sort(key=lambda g: g["dateDisplay"])
    players = list(players_by_key.values())
    for p in players:
        p["gameLogs"].sort(key=lambda x: x["date"])
    players.sort(key=lambda p: (p["points"], p["kills"], p["digs"], p["assists"]), reverse=True)

    missing_ls = sum(1 for g in games if not g["lineScores"]["periods"])
    if missing_ls:
        warnings.append(f"WVB {season}: {missing_ls} matches missing set-by-set line scores.")

    season_obj = {
        "season": season,
        "label": f"{season} Season",
        "record": compute_record(games, standing=standing),
        "teamStats": _aggregate_wvb_team_stats(games),
        "games": games,
        "players": players,
    }
    return season_obj, sources, warnings


def run(seasons: list[str] | None = None, *, use_cache: bool = False) -> dict[str, Any]:
    target_seasons = seasons or DEFAULT_SEASONS
    seasons_data: dict[str, Any] = {}
    all_sources: list[str] = []
    all_warnings: list[str] = []

    for s in target_seasons:
        sobj, srcs, warns = fetch_season(s, use_cache=use_cache)
        seasons_data[s] = sobj
        for u in srcs:
            if u not in all_sources:
                all_sources.append(u)
        all_warnings.extend(warns)

    payload = {
        "sport": SPORT_KEY,
        "sportName": "Women's Volleyball",
        "team": {
            "id": ESPN_TEAM_ID,
            "name": "South Dakota Coyotes",
            "shortName": "South Dakota",
            "abbreviation": "SDAK",
            "conference": "Summit League",
            "division": "NCAA Division I",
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

    write_json_atomic(PUBLIC_DATA_DIR / "wvb.json", payload)
    return payload


if __name__ == "__main__":
    data = run()
    for sk, sv in data["seasons"].items():
        print(
            f"[wvb {sk}] record={sv['record']['wins']}-{sv['record']['losses']} "
            f"games={len(sv['games'])} players={len(sv['players'])}"
        )
