"""USD Coyotes Women's Soccer (The Summit League / NCAA Division I) data fetcher.

Combines:
1. GoYotes.com Sidearm Sports cumulative stats (Individual Overall Offensive & Goalkeeping stats,
   Game-by-Game Results, Team & Opponent Offensive/Goalie/Comparison tables) and Roster
   (official direct remote GoYotes headshot URLs + full bio metadata — zero local image storage).
2. GoYotes.com Box Score pages (period-by-period line scores 1H/2H/OT1/OT2, scoring plays timeline,
   cautions/ejections yellow & red cards, period-split team stats, and per-match USD + Opponent
   outfield & goalkeeper player box scores).
3. ESPN NCAA Women's Soccer Public API (exact kickoff timestamps, event IDs, opponent IDs/logos/abbrs,
   venues, and home/away/neutral site flags).
"""

from __future__ import annotations

import html as html_lib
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
    parse_mmss,
    parse_pair,
    parse_sidearm_tables,
    safe_div,
    utc_now_iso,
    write_json_atomic,
)

SPORT_KEY = "wsoc"
ESPN_PATH = "soccer/usa.ncaa.w.1"
ESPN_WSOC_TEAM_ID = "20633"
DEFAULT_SEASONS = ["2026", "2025"]

GENERIC_OPP_TOKENS = {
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


def _is_usd_label(raw: str, extra_abbr: str = "") -> bool:
    """Return True if a team label/abbr/caption refers to South Dakota (and NOT South Dakota State)."""
    s = (raw or "").strip()
    if not s:
        return False
    low = s.lower()
    nk = norm_key(s)
    if "south dakota state" in nk or "sdsu" in nk or "sdst" in nk or "jackrabbit" in nk:
        return False
    if extra_abbr and low == extra_abbr.strip().lower():
        return True
    if low in ("usd", "sd", "sdak", "sdu", "sda", "yotes", "coyotes", "s. dakota", "south dakota"):
        return True
    if re.match(r"^(usd|sdak|sdu|sd)\b", low) and not low.startswith("sdst") and not low.startswith("sdsu"):
        return True
    if "south dakota" in nk:
        return True
    return False


def _opp_matches(a_key: str, b_key: str) -> bool:
    if not a_key or not b_key:
        return False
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
    # Common abbreviations (UNI -> Northern Iowa, UMKC -> Kansas City)
    if (a_key == "uni" and "northern iowa" in b_key) or (b_key == "uni" and "northern iowa" in a_key):
        return True
    if ("kansas city" in a_key or "umkc" in a_key) and ("kansas city" in b_key or "umkc" in b_key):
        return True
    if "thomas" in a_key and "thomas" in b_key:
        return True
    if "omaha" in a_key and "omaha" in b_key:
        return True
    if ("northern colo" in a_key and "northern colorado" in b_key) or (
        "northern colo" in b_key and "northern colorado" in a_key
    ):
        return True
    if ("eastern wash" in a_key and "eastern washington" in b_key) or (
        "eastern wash" in b_key and "eastern washington" in a_key
    ):
        return True
    if ("central mich" in a_key and "central michigan" in b_key) or (
        "central mich" in b_key and "central michigan" in a_key
    ):
        return True
    if re.search(rf"(?:^|\s){re.escape(a_key)}(?:\s|$)", b_key) or re.search(
        rf"(?:^|\s){re.escape(b_key)}(?:\s|$)", a_key
    ):
        return True
    a_toks = {t for t in a_key.split() if len(t) >= 4 and t not in GENERIC_OPP_TOKENS}
    b_toks = {t for t in b_key.split() if len(t) >= 4 and t not in GENERIC_OPP_TOKENS}
    return bool(a_toks & b_toks)


def _parse_wsoc_roster(season: str, use_cache: bool = False) -> dict[str, dict[str, Any]]:
    url = f"https://goyotes.com/sports/womens-soccer/roster/{season}"
    try:
        html = fetch_text(url, use_cache=use_cache, timeout=20)
        return parse_goyotes_roster_rich(html, base_url="https://goyotes.com")
    except Exception:
        return {}


def _fetch_espn_wsoc_schedule(season: str, use_cache: bool = False) -> tuple[list[dict[str, Any]], str | None, str]:
    url = f"https://site.api.espn.com/apis/site/v2/sports/{ESPN_PATH}/teams/{ESPN_WSOC_TEAM_ID}/schedule?season={season}"
    out: list[dict[str, Any]] = []
    standing = None
    try:
        data = fetch_json(url, use_cache=use_cache, timeout=20)
        standing = (data.get("team") or {}).get("standingSummary")
        for e in data.get("events", []):
            comp = (e.get("competitions") or [{}])[0]
            usd_c = None
            opp_c = None
            for c in comp.get("competitors", []):
                if str((c.get("team") or {}).get("id")) == ESPN_WSOC_TEAM_ID:
                    usd_c = c
                else:
                    opp_c = c
            if not usd_c or not opp_c:
                continue
            ot = opp_c.get("team") or {}
            logos = ot.get("logos") or []
            logo = logos[0].get("href") if logos else None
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
                    "completed": bool((comp.get("status") or {}).get("type", {}).get("completed")),
                    "usdScore": _sc(usd_c),
                    "oppScore": _sc(opp_c),
                }
            )
    except Exception:
        pass
    return out, standing, url


def _normalize_period_label(raw: str) -> str | None:
    s = (raw or "").strip().upper()
    if s == "1":
        return "1H"
    if s == "2":
        return "2H"
    if s in ("OT1", "OT", "3"):
        return "OT1"
    if s in ("OT2", "4"):
        return "OT2"
    return None


def _parse_clock_minute(clock_str: str) -> int:
    """Convert '22:22' -> 23 (soccer match minute, 1-indexed) or '00:45' -> 1."""
    s = (clock_str or "").strip()
    m = re.match(r"^(\d+):(\d{2})$", s)
    if not m:
        v = parse_int(s, 0) or 0
        return v
    mins = int(m.group(1))
    secs = int(m.group(2))
    return mins + (1 if secs > 0 and mins < 110 else 0)


def _minute_to_period(minute: int) -> str:
    if minute <= 45:
        return "1H"
    if minute <= 90:
        return "2H"
    if minute <= 100:
        return "OT1"
    return "OT2"


def _parse_cautions_html(html: str, extra_abbr: str = "") -> list[dict[str, Any]]:
    """Directly parse Sidearm Cautions and Ejections table HTML to preserve yellow/red card classes."""
    cautions: list[dict[str, Any]] = []
    m = re.search(r"<caption[^>]*>Cautions and Ejections</caption>.*?<tbody>(.*?)</tbody>", html, re.S | re.I)
    if not m:
        return cautions
    tbody = m.group(1)
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", tbody, re.S | re.I):
        tds = re.findall(r"<td([^>]*)>(.*?)</td>", tr, re.S | re.I)
        if len(tds) < 4:
            continue
        cls_attr = tds[0][0].lower()
        card_type = "red" if "red" in cls_attr else "yellow"
        clock = " ".join(html_lib.unescape(re.sub(r"<[^>]+>", " ", tds[1][1])).split()).strip()
        team_raw = " ".join(html_lib.unescape(re.sub(r"<[^>]+>", " ", tds[2][1])).split()).strip()
        player_raw = " ".join(html_lib.unescape(re.sub(r"<[^>]+>", " ", tds[3][1])).split()).strip()
        jersey = ""
        pname = player_raw
        mp = re.match(r"^#?(\d+)\s+(.+)$", player_raw)
        if mp:
            jersey = mp.group(1).strip()
            pname = mp.group(2).strip()
            if pname.isdigit():
                # Sidearm sometimes prints '#0 0' for bench/team cautions
                pname = "Team / Bench"
        is_usd = _is_usd_label(team_raw, extra_abbr=extra_abbr)
        cautions.append(
            {
                "minute": _parse_clock_minute(clock),
                "clock": clock,
                "team": "usd" if is_usd else "opp",
                "teamAbbr": "SDAK" if is_usd else team_raw,
                "type": card_type,
                "player": pname,
                "jersey": jersey,
            }
        )
    return cautions


def _parse_scoring_play_desc(desc: str) -> tuple[str, str | None]:
    """Extract (scorer, assist_or_None) from Sidearm soccer Scoring Summary description."""
    s = " ".join((desc or "").split()).strip()
    if not s:
        return ("", None)
    # Example: "Klarissa Vega (2) Assisted By: Kinsley Pesicka , Taylor Mulligan GOAL by USD Vega, Klarissa Assist by ..."
    head = re.split(r"\bGOAL by\b", s, maxsplit=1)[0].strip()
    assist: str | None = None
    m_ast = re.search(r"Assisted By:\s*(.+)$", head, re.I)
    if m_ast:
        assist_raw = re.sub(r"\s*,\s*", ", ", m_ast.group(1).strip()).strip(" .,")
        assist = assist_raw or None
        head = head[: m_ast.start()].strip()
    # Strip trailing season goal count like "(2)" or "(1)" or "(PK)"
    scorer = re.sub(r"\s*\(\d+\)\s*$", "", head).strip()
    if not scorer:
        # Fallback to "GOAL by TEAM Last, First"
        mg = re.search(r"GOAL by\s+\S+\s+([^.(]+)", s)
        if mg:
            scorer = clean_sidearm_player_name(mg.group(1).strip())
    return (scorer, assist)


def _parse_wsoc_player_table(rows: list[list[str]]) -> list[dict[str, Any]]:
    """Parse Sidearm soccer 'TEAM - Player Stats' table with Starters / Substitutes sections."""
    out: list[dict[str, Any]] = []
    if len(rows) < 2:
        return out
    hdr = [c.strip().lower() for c in rows[0]]
    idx_pos = hdr.index("pos") if "pos" in hdr else 0
    idx_num = hdr.index("#") if "#" in hdr else 1
    idx_pl = hdr.index("player") if "player" in hdr else 2
    idx_sh = hdr.index("sh") if "sh" in hdr else 3
    idx_sog = hdr.index("sog") if "sog" in hdr else 4
    idx_g = hdr.index("g") if "g" in hdr else 5
    idx_a = hdr.index("a") if "a" in hdr else 6
    idx_min = hdr.index("min") if "min" in hdr else 7

    is_starter = True
    for r in rows[1:]:
        joined = " ".join(r).strip().lower()
        if not joined:
            continue
        if len(r) == 1:
            if "sub" in joined:
                is_starter = False
            elif "starter" in joined:
                is_starter = True
            continue
        if len(r) <= idx_pl:
            continue
        raw_name = r[idx_pl].strip()
        if not raw_name or raw_name.lower() in ("totals", "total", "team", "tm"):
            continue
        pname = clean_sidearm_player_name(raw_name)
        if not pname or pname.lower() in ("totals", "total", "team", "tm"):
            continue
        pos = (r[idx_pos].strip().upper() if 0 <= idx_pos < len(r) else "") or ""
        jersey = r[idx_num].strip() if 0 <= idx_num < len(r) else ""
        if not re.match(r"^\d+$", jersey):
            jersey = ""
        sh = parse_int(r[idx_sh], 0) or 0 if idx_sh < len(r) else 0
        sog = parse_int(r[idx_sog], 0) or 0 if idx_sog < len(r) else 0
        goals = parse_int(r[idx_g], 0) or 0 if idx_g < len(r) else 0
        assists = parse_int(r[idx_a], 0) or 0 if idx_a < len(r) else 0
        mins = parse_int(r[idx_min], 0) or 0 if idx_min < len(r) else 0
        out.append(
            {
                "name": pname,
                "jersey": jersey,
                "position": pos,
                "starter": is_starter,
                "isGoalkeeper": pos == "GK",
                "minutes": mins,
                "goals": goals,
                "assists": assists,
                "points": 2 * goals + assists,
                "shots": sh,
                "shotsOnGoal": sog,
                "yellowCards": 0,
                "redCards": 0,
                "gwg": 0,
                "saves": 0,
                "goalsAllowed": 0,
                "shutout": 0,
            }
        )
    return out


def _parse_wsoc_goalie_table(rows: list[list[str]]) -> list[dict[str, Any]]:
    """Parse Sidearm soccer '<Team> - Goalie Statistics' table."""
    out: list[dict[str, Any]] = []
    if len(rows) < 2:
        return out
    for r in rows[1:]:
        if len(r) < 6:
            continue
        raw_name = r[2].strip()
        if not raw_name or raw_name.lower() in ("totals", "total", "team", "goalkeeping"):
            continue
        pname = clean_sidearm_player_name(raw_name)
        jersey = r[1].strip() if re.match(r"^\d+$", r[1].strip()) else ""
        secs = parse_mmss(r[3])
        mins = int(round(secs / 60.0)) if secs is not None else (parse_int(r[3], 0) or 0)
        ga = parse_int(r[4], 0) or 0
        sv = parse_int(r[5], 0) or 0
        out.append(
            {
                "name": pname,
                "jersey": jersey,
                "minutes": mins,
                "minutesDisplay": r[3].strip(),
                "goalsAllowed": ga,
                "saves": sv,
            }
        )
    return out


def _build_wsoc_game_leaders(
    usd_rows: list[dict[str, Any]],
    opp_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    def _side(rows: list[dict[str, Any]]) -> dict[str, Any]:
        if not rows:
            return {"goals": None, "shots": None, "saves": None}

        def _fmt(r: dict[str, Any] | None, val: Any, disp: str) -> dict[str, Any] | None:
            if not r or not val or val <= 0:
                return None
            return {"id": r["id"], "name": r["name"], "headshot": r.get("headshot"), "value": val, "display": disp}

        g_l = max(rows, key=lambda r: (r.get("goals", 0), r.get("assists", 0), r.get("shots", 0)))
        sh_l = max(rows, key=lambda r: (r.get("shots", 0), r.get("shotsOnGoal", 0), r.get("goals", 0)))
        sv_l = max(rows, key=lambda r: (r.get("saves", 0), 1 if r.get("isGoalkeeper") else 0))

        g_disp = f"{g_l['goals']} G" + (f", {g_l['assists']} A" if g_l.get("assists") else "")
        sh_disp = f"{sh_l['shots']} SH ({sh_l['shotsOnGoal']} SOG)"
        sv_disp = f"{sv_l['saves']} SV ({sv_l['goalsAllowed']} GA)"

        return {
            "goals": _fmt(g_l, g_l.get("goals", 0), g_disp),
            "shots": _fmt(sh_l, sh_l.get("shots", 0), sh_disp),
            "saves": _fmt(sv_l, sv_l.get("saves", 0), sv_disp),
        }

    return {"usd": _side(usd_rows), "opp": _side(opp_rows)}


def _parse_wsoc_boxscore(url: str, use_cache: bool = False) -> dict[str, Any] | None:
    """Parse a GoYotes Women's Soccer boxscore page."""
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

    # 1. Period Line Score (T0: 'Team Score By Period') + learn dynamic boxscore abbreviation for USD
    line_scores: dict[str, Any] = {"periods": [], "usd": [], "opp": []}
    usd_goals: int | None = None
    opp_goals: int | None = None
    usd_box_abbr = ""
    for t in tables:
        cap = (t.get("caption") or "").lower()
        rows = t.get("rows", [])
        if ("score by period" in cap or (rows and rows[0][0].lower() == "team")) and len(rows) >= 3:
            hdr = rows[0]
            per_cols: list[tuple[int, str]] = []
            for idx_c, h in enumerate(hdr[1:], start=1):
                lbl = _normalize_period_label(h)
                if lbl:
                    per_cols.append((idx_c, lbl))
            if per_cols:
                r_a, r_b = rows[1], rows[2]
                a_usd = _is_usd_label(r_a[0])
                b_usd = _is_usd_label(r_b[0])
                if a_usd != b_usd:
                    u_row = r_a if a_usd else r_b
                    o_row = r_b if a_usd else r_a
                    # Extract boxscore abbreviation/suffix like 'South Dakota SDU' -> 'SDU' or 'South Dakota Yotes' -> 'Yotes'
                    u_toks = u_row[0].strip().split()
                    if len(u_toks) >= 2 and 2 <= len(u_toks[-1]) <= 8 and u_toks[-1].lower() not in ("dakota", "state"):
                        usd_box_abbr = u_toks[-1]
                    u_vals = [parse_int(u_row[ci], 0) or 0 for ci, _ in per_cols if ci < len(u_row)]
                    o_vals = [parse_int(o_row[ci], 0) or 0 for ci, _ in per_cols if ci < len(o_row)]
                    n = min(len(u_vals), len(o_vals))
                    line_scores = {
                        "periods": [lbl for _, lbl in per_cols[:n]],
                        "usd": u_vals[:n],
                        "opp": o_vals[:n],
                    }
                    usd_goals = sum(u_vals[:n])
                    opp_goals = sum(o_vals[:n])
            break

    # 2. Scoring Summary
    scoring_plays: list[dict[str, Any]] = []
    for t in tables:
        cap = (t.get("caption") or "").lower()
        rows = t.get("rows", [])
        if "scoring summary" in cap and len(rows) >= 2:
            run_u = 0
            run_o = 0
            for r in rows[1:]:
                if len(r) < 3:
                    continue
                clk = r[0].strip()
                t_raw = r[1].strip()
                desc = r[2].strip()
                if not clk and not desc:
                    continue
                is_usd = _is_usd_label(t_raw, extra_abbr=usd_box_abbr)
                if is_usd:
                    run_u += 1
                else:
                    run_o += 1
                minute = _parse_clock_minute(clk)
                scorer, assist = _parse_scoring_play_desc(desc)
                scoring_plays.append(
                    {
                        "minute": minute,
                        "clock": clk,
                        "period": _minute_to_period(minute),
                        "team": "usd" if is_usd else "opp",
                        "teamAbbr": "SDAK" if is_usd else t_raw,
                        "scorer": scorer,
                        "assist": assist,
                        "text": desc,
                        "usdScore": run_u,
                        "oppScore": run_o,
                    }
                )
            break

    # 3. Cautions & Ejections
    cautions = _parse_cautions_html(html, extra_abbr=usd_box_abbr)

    # 4. Team Statistics (Shots, Saves, Corner Kicks, Fouls, Offsides by Period)
    team_splits: dict[str, dict[str, Any]] = {"usd": {}, "opp": {}}
    for t in tables:
        cap = (t.get("caption") or "").lower()
        rows = t.get("rows", [])
        if cap == "team statistics" and len(rows) >= 4:
            hdr = [c.strip().lower() for c in rows[0]]
            idx_1 = hdr.index("1") if "1" in hdr else 1
            idx_2 = hdr.index("2") if "2" in hdr else 2
            idx_tot = hdr.index("t") if "t" in hdr else len(hdr) - 1
            cur_section = ""
            for r in rows[1:]:
                if len(r) == 1:
                    low = r[0].strip().lower()
                    if "shot" in low and "on goal" not in low:
                        cur_section = "shots"
                    elif "save" in low:
                        cur_section = "saves"
                    elif "corner" in low:
                        cur_section = "corners"
                    elif "foul" in low:
                        cur_section = "fouls"
                    elif "offside" in low:
                        cur_section = "offsides"
                    else:
                        cur_section = ""
                    continue
                if not cur_section or len(r) < 3:
                    continue
                side = "usd" if _is_usd_label(r[0], extra_abbr=usd_box_abbr) else "opp"
                v1 = parse_int(r[idx_1], 0) if idx_1 < len(r) else None
                v2 = parse_int(r[idx_2], 0) if idx_2 < len(r) else None
                tot_raw = r[idx_tot] if idx_tot < len(r) else r[-1]
                tot_val = parse_int(tot_raw, 0)
                if cur_section == "shots":
                    team_splits[side]["shots"] = tot_val
                    team_splits[side]["firstHalfShots"] = v1
                    team_splits[side]["secondHalfShots"] = v2
                    m_sog = re.search(r"\((\d+)\)", tot_raw)
                    if m_sog:
                        team_splits[side]["shotsOnGoal"] = int(m_sog.group(1))
                elif cur_section == "saves":
                    team_splits[side]["saves"] = tot_val
                    team_splits[side]["firstHalfSaves"] = v1
                    team_splits[side]["secondHalfSaves"] = v2
                elif cur_section == "corners":
                    team_splits[side]["corners"] = tot_val
                    team_splits[side]["firstHalfCorners"] = v1
                    team_splits[side]["secondHalfCorners"] = v2
                elif cur_section == "fouls":
                    team_splits[side]["fouls"] = tot_val
                    team_splits[side]["firstHalfFouls"] = v1
                    team_splits[side]["secondHalfFouls"] = v2
                elif cur_section == "offsides":
                    team_splits[side]["offsides"] = tot_val
            break

    # 4b. Count offsides from Period Plays tables when Team Statistics omits them
    if "offsides" not in team_splits["usd"] or "offsides" not in team_splits["opp"]:
        off_u = 0
        off_o = 0
        has_pbp = False
        for t in tables:
            cap = (t.get("caption") or "").lower()
            if "plays" not in cap:
                continue
            has_pbp = True
            for r in t.get("rows", [])[1:]:
                txt = (r[-1] if r else "").strip()
                m_off = re.search(r"offside against\s+([^.]+)", txt, re.I)
                if m_off:
                    if _is_usd_label(m_off.group(1), extra_abbr=usd_box_abbr):
                        off_u += 1
                    else:
                        off_o += 1
        if has_pbp:
            team_splits["usd"].setdefault("offsides", off_u)
            team_splits["opp"].setdefault("offsides", off_o)

    # 5. Player Stats & Goalie Statistics (USD & Opponent)
    usd_players: list[dict[str, Any]] = []
    opp_players: list[dict[str, Any]] = []
    usd_goalies: list[dict[str, Any]] = []
    opp_goalies: list[dict[str, Any]] = []

    for t in tables:
        cap = (t.get("caption") or "").strip()
        cap_low = cap.lower()
        rows = t.get("rows", [])
        if "player stats" in cap_low:
            prefix = cap.split("-")[0].strip()
            parsed = _parse_wsoc_player_table(rows)
            if _is_usd_label(prefix, extra_abbr=usd_box_abbr):
                usd_players = parsed
            else:
                opp_players = parsed
        elif "goalie statistics" in cap_low:
            prefix = cap.split("-")[0].strip()
            parsed_gk = _parse_wsoc_goalie_table(rows)
            if _is_usd_label(prefix, extra_abbr=usd_box_abbr):
                usd_goalies = parsed_gk
            else:
                opp_goalies = parsed_gk

    # Merge Goalie Statistics into Player Stats rows
    def _merge_goalies(p_list: list[dict[str, Any]], gk_list: list[dict[str, Any]], team_allowed: int | None) -> None:
        n_gks = len(gk_list)
        for gk in gk_list:
            gk_k = norm_key(gk["name"])
            target = None
            for p in p_list:
                if norm_key(p["name"]) == gk_k or (gk["jersey"] and p["jersey"] == gk["jersey"] and p["position"] == "GK"):
                    target = p
                    break
            if target is None:
                target = {
                    "name": gk["name"],
                    "jersey": gk["jersey"],
                    "position": "GK",
                    "starter": True,
                    "isGoalkeeper": True,
                    "minutes": gk["minutes"],
                    "goals": 0,
                    "assists": 0,
                    "points": 0,
                    "shots": 0,
                    "shotsOnGoal": 0,
                    "yellowCards": 0,
                    "redCards": 0,
                    "gwg": 0,
                    "saves": 0,
                    "goalsAllowed": 0,
                    "shutout": 0,
                }
                p_list.append(target)
            target["isGoalkeeper"] = True
            if not target["position"]:
                target["position"] = "GK"
            target["saves"] = gk["saves"]
            target["goalsAllowed"] = gk["goalsAllowed"]
            if gk["minutes"] > target["minutes"]:
                target["minutes"] = gk["minutes"]
            # Individual solo shutout when sole GK allowed 0 goals
            target["shutout"] = 1 if (gk["goalsAllowed"] == 0 and (team_allowed == 0) and n_gks == 1) else 0

    _merge_goalies(usd_players, usd_goalies, opp_goals)
    _merge_goalies(opp_players, opp_goalies, usd_goals)

    # Attribute Yellow / Red cards from Cautions table to individual players
    for c in cautions:
        plist = usd_players if c["team"] == "usd" else opp_players
        ck = norm_key(c["player"])
        matched_p = None
        for p in plist:
            if ck and norm_key(p["name"]) == ck:
                matched_p = p
                break
            if c["jersey"] and p["jersey"] == c["jersey"] and c["player"] != "Team / Bench":
                matched_p = p
                break
        if matched_p:
            if c["type"] == "red":
                matched_p["redCards"] += 1
            else:
                matched_p["yellowCards"] += 1

    # Attribute Game-Winning Goal (GWG) from Scoring Summary
    if usd_goals is not None and opp_goals is not None and usd_goals != opp_goals:
        winner = "usd" if usd_goals > opp_goals else "opp"
        loser_score = min(usd_goals, opp_goals)
        target_winning_goal_num = loser_score + 1
        win_plist = usd_players if winner == "usd" else opp_players
        for sp in scoring_plays:
            if sp["team"] == winner:
                w_sc = sp["usdScore"] if winner == "usd" else sp["oppScore"]
                if w_sc == target_winning_goal_num:
                    sk = norm_key(sp["scorer"])
                    for p in win_plist:
                        if norm_key(p["name"]) == sk:
                            p["gwg"] = 1
                            break
                    break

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
        "usdGoals": usd_goals,
        "oppGoals": opp_goals,
        "scoringPlays": scoring_plays,
        "cautions": cautions,
        "teamSplits": team_splits,
        "usdPlayers": usd_players,
        "oppPlayers": opp_players,
    }


def _aggregate_wsoc_team_stats(games: list[dict[str, Any]]) -> dict[str, Any]:
    def _agg(field: str, opp_field: str) -> dict[str, Any]:
        completed_games = [g for g in games if g.get("completed") and g.get(field)]
        items = [g[field] for g in completed_games]
        opp_items = [g.get(opp_field) or {} for g in completed_games]
        n = len(items)
        if n == 0:
            return {}
        int_keys = [
            "goals",
            "assists",
            "points",
            "shots",
            "shotsOnGoal",
            "saves",
            "corners",
            "fouls",
            "offsides",
            "yellowCards",
            "redCards",
            "penaltyGoals",
            "penaltyAtt",
            "shutout",
        ]
        tot: dict[str, Any] = {"matchesWithStats": n}
        for k in int_keys:
            vals = [x[k] for x in items if x.get(k) is not None]
            tot[k] = sum(vals) if vals else 0
        tot["shutouts"] = tot.pop("shutout", 0)
        goals_allowed = sum((x.get("goals") or 0) for x in opp_items)
        tot["goalsAllowed"] = goals_allowed
        tot["shotPct"] = safe_div(tot["goals"], tot["shots"], 3)
        tot["sogPct"] = safe_div(tot["shotsOnGoal"], tot["shots"], 3)
        tot["savePct"] = safe_div(tot["saves"], tot["saves"] + goals_allowed, 3)
        tot["goalsPerMatch"] = round(tot["goals"] / n, 2)
        tot["gaa"] = round(goals_allowed / n, 2)
        tot["shotsPerMatch"] = round(tot["shots"] / n, 1)
        tot["sogPerMatch"] = round(tot["shotsOnGoal"] / n, 1)
        tot["cornersPerMatch"] = round(tot["corners"] / n, 1)
        tot["savesPerMatch"] = round(tot["saves"] / n, 1)
        tot["foulsPerMatch"] = round(tot["fouls"] / n, 1)
        tot["cleanSheetPct"] = round(tot["shutouts"] / n, 3)
        return tot

    return {
        "usd": _agg("teamStats", "oppStats"),
        "opp": _agg("oppStats", "teamStats"),
    }


def _parse_wsoc_location_and_opp(raw_opp: str) -> tuple[str, str]:
    s = (raw_opp or "").strip()
    if s.lower().startswith("at "):
        return ("away", s[3:].strip())
    if s.lower().startswith("vs "):
        # On GoYotes Women's Soccer stats tables, 'vs Opponent' denotes home (or neutral if ESPN flags neutralSite)
        return ("home", s[3:].strip())
    return ("home", s)


def _parse_wlt_tuple(raw: str) -> tuple[int, int, int] | None:
    m = re.search(r"(\d+)-(\d+)-(\d+)", raw or "")
    if not m:
        return None
    return (int(m.group(1)), int(m.group(2)), int(m.group(3)))


def fetch_season(season: str, *, use_cache: bool = False) -> tuple[dict[str, Any], list[str], list[str]]:
    warnings: list[str] = []
    sources: list[str] = []

    stats_url = f"https://goyotes.com/sports/womens-soccer/stats/{season}"
    sched_url = f"https://goyotes.com/sports/womens-soccer/schedule/{season}"
    roster_url = f"https://goyotes.com/sports/womens-soccer/roster/{season}"
    sources.extend([stats_url, roster_url])

    stats_html = fetch_text(stats_url, use_cache=use_cache, timeout=25)
    tables = parse_sidearm_tables(stats_html)
    by_cap_list: dict[str, list[dict[str, Any]]] = {}
    for t in tables:
        cap = (t.get("caption") or "").strip().lower()
        if cap:
            by_cap_list.setdefault(cap, []).append(t)

    roster_map = _parse_wsoc_roster(season, use_cache=use_cache)
    espn_events, standing, espn_url = _fetch_espn_wsoc_schedule(season, use_cache=use_cache)
    if espn_events:
        sources.append(espn_url)

    # Fetch all boxscore pages from GoYotes schedule concurrently
    boxscores: list[dict[str, Any]] = []
    try:
        sched_html = fetch_text(sched_url, use_cache=use_cache, timeout=25)
        sources.append(sched_url)
        links = sorted(set(re.findall(rf'/sports/womens-soccer/stats/{season}/[^"\'\s]+/boxscore/\d+', sched_html)))
        full_urls = ["https://goyotes.com" + lk for lk in links]

        def _fetch_box(u: str) -> dict[str, Any] | None:
            if not use_cache:
                time.sleep(0.06)
            return _parse_wsoc_boxscore(u, use_cache=use_cache)

        with ThreadPoolExecutor(max_workers=4) as pool:
            for b in pool.map(_fetch_box, full_urls):
                if b:
                    boxscores.append(b)
    except Exception as e:
        warnings.append(f"GoYotes WSOC {season} schedule/boxscores partial: {e}")

    # 1. Parse Individual Overall Offensive & Goalkeeping Stats
    off_table = (by_cap_list.get("individual overall offensive statistics") or [None])[0]
    gk_table = (by_cap_list.get("individual overall goalkeeping statistics") or [None])[0]

    players_by_key: dict[str, dict[str, Any]] = {}

    if off_table:
        hdr = [c.strip().lower() for c in off_table["rows"][0]]
        idx_pk = next((i for i, h in enumerate(hdr) if "pg-pa" in h or "pk" in h), -1)
        idx_gw = next((i for i, h in enumerate(hdr) if h == "gw"), 13)
        idx_yc = next((i for i, h in enumerate(hdr) if "yc" in h), 12)
        for r in off_table["rows"][1:]:
            if len(r) < 12:
                continue
            jersey_raw = r[0].strip()
            if not jersey_raw or not re.match(r"^\d+$", jersey_raw):
                continue
            name = clean_sidearm_player_name(r[1])
            if not name or name.lower() in ("total", "totals", "opponents", "team"):
                continue
            pk = norm_key(name)
            bio = lookup_roster_bio(roster_map, name, jersey_raw)
            gp = parse_int(r[2], 0) or 0
            gs = parse_int(r[3], 0) or 0
            minutes = parse_int(r[4], 0) or 0
            goals = parse_int(r[5], 0) or 0
            assists = parse_int(r[6], 0) or 0
            pts = parse_int(r[7], 2 * goals + assists) or 0
            shots = parse_int(r[8], 0) or 0
            shot_pct = parse_float(r[9], safe_div(goals, shots, 3) or 0.0) or 0.0
            sog = parse_int(r[10], 0) or 0
            sog_pct = parse_float(r[11], safe_div(sog, shots, 3) or 0.0) or 0.0
            yc, rc = parse_pair(r[idx_yc] if 0 <= idx_yc < len(r) else "0-0", "-")
            gwg = parse_int(r[idx_gw], 0) or 0 if 0 <= idx_gw < len(r) else 0
            pkg, pka = parse_pair(r[idx_pk] if 0 <= idx_pk < len(r) else "0-0", "-")
            pos = (bio.get("position") or "").upper()
            players_by_key[pk] = {
                "id": f"wsoc-{season}-{jersey_raw}-{pk.replace(' ', '-')}",
                "name": bio.get("name") or name,
                "jersey": jersey_raw,
                "position": pos,
                "year": bio.get("year") or "",
                "height": bio.get("height") or "",
                "hometown": bio.get("hometown") or "",
                "highSchool": bio.get("highSchool") or "",
                "previousSchool": bio.get("previousSchool") or bio.get("highSchool") or "",
                "headshot": bio.get("headshot"),
                "isGoalkeeper": pos == "GK",
                "gp": gp,
                "gs": gs,
                "minutes": minutes,
                "goals": goals,
                "assists": assists,
                "points": pts,
                "shots": shots,
                "shotsOnGoal": sog,
                "shotPct": round(shot_pct, 3),
                "sogPct": round(sog_pct, 3),
                "gwg": gwg,
                "yellowCards": yc or 0,
                "redCards": rc or 0,
                "pkGoals": pkg or 0,
                "pkAtt": pka or 0,
                "gk": None,
                "gameLogs": [],
            }

    if gk_table:
        for r in gk_table["rows"][1:]:
            if len(r) < 14:
                continue
            jersey_raw = r[0].strip()
            if not jersey_raw or not re.match(r"^\d+$", jersey_raw):
                continue
            name = clean_sidearm_player_name(r[1])
            if not name or name.lower() in ("total", "totals", "opponents", "team"):
                continue
            pk = norm_key(name)
            bio = lookup_roster_bio(roster_map, name, jersey_raw)
            gk_gp = parse_int(r[2], 0) or 0
            gk_gs = parse_int(r[3], 0) or 0
            min_disp = r[4].strip()
            secs = parse_mmss(min_disp)
            gk_min = int(round(secs / 60.0)) if secs is not None else (parse_int(min_disp, 0) or 0)
            ga = parse_int(r[5], 0) or 0
            gaa = round(parse_float(r[6], 0.0) or 0.0, 2)
            sv = parse_int(r[7], 0) or 0
            sv_pct = round(parse_float(r[8], safe_div(sv, sv + ga, 3) or 0.0) or 0.0, 3)
            w_n = parse_int(r[9], 0) or 0
            l_n = parse_int(r[10], 0) or 0
            t_n = parse_int(r[11], 0) or 0
            sho_solo, sho_comb = parse_pair(r[12], "/")
            if sho_solo is None:
                sho_solo = parse_int(r[12], 0) or 0
                sho_comb = 0
            sf = parse_int(r[13], 0) or 0

            p = players_by_key.get(pk)
            if p is None:
                p = {
                    "id": f"wsoc-{season}-{jersey_raw}-{pk.replace(' ', '-')}",
                    "name": bio.get("name") or name,
                    "jersey": jersey_raw,
                    "position": "GK",
                    "year": bio.get("year") or "",
                    "height": bio.get("height") or "",
                    "hometown": bio.get("hometown") or "",
                    "highSchool": bio.get("highSchool") or "",
                    "previousSchool": bio.get("previousSchool") or bio.get("highSchool") or "",
                    "headshot": bio.get("headshot"),
                    "isGoalkeeper": True,
                    "gp": gk_gp,
                    "gs": gk_gs,
                    "minutes": gk_min,
                    "goals": 0,
                    "assists": 0,
                    "points": 0,
                    "shots": 0,
                    "shotsOnGoal": 0,
                    "shotPct": 0.0,
                    "sogPct": 0.0,
                    "gwg": 0,
                    "yellowCards": 0,
                    "redCards": 0,
                    "pkGoals": 0,
                    "pkAtt": 0,
                    "gk": None,
                    "gameLogs": [],
                }
                players_by_key[pk] = p

            p["isGoalkeeper"] = True
            if not p["position"]:
                p["position"] = "GK"
            if gk_gp > p["gp"]:
                p["gp"] = gk_gp
            if gk_gs > p["gs"]:
                p["gs"] = gk_gs
            if gk_min > p["minutes"]:
                p["minutes"] = gk_min
            p["gk"] = {
                "gp": gk_gp,
                "gs": gk_gs,
                "minutes": gk_min,
                "minutesDisplay": min_disp,
                "goalsAllowed": ga,
                "gaa": gaa,
                "saves": sv,
                "savePct": sv_pct,
                "wins": w_n,
                "losses": l_n,
                "ties": t_n,
                "shutouts": sho_solo or 0,
                "combinedShutouts": sho_comb or 0,
                "shotsFaced": sf,
            }

    # 2. Parse Game-By-Game Results, Offensive, Goalie, and Comparison Tables
    res_table = (by_cap_list.get("game-by-game game results statistics") or [None])[0]
    off_gbg_tables = by_cap_list.get("game-by-game our offensive stats statistics") or []
    gk_gbg_tables = by_cap_list.get("game-by-game our goalie stats statistics") or []
    comp_table = (by_cap_list.get("game-by-game comparison statistics") or [None])[0]

    res_rows = [r for r in (res_table["rows"][1:] if res_table else []) if len(r) >= 6 and parse_mdy_to_iso_date(r[0])]
    usd_off_rows = [r for r in (off_gbg_tables[0]["rows"][1:] if len(off_gbg_tables) >= 1 else []) if len(r) >= 13 and parse_mdy_to_iso_date(r[0])]
    opp_off_rows = [r for r in (off_gbg_tables[1]["rows"][1:] if len(off_gbg_tables) >= 2 else []) if len(r) >= 13 and parse_mdy_to_iso_date(r[0])]
    usd_gk_rows = [r for r in (gk_gbg_tables[0]["rows"][1:] if len(gk_gbg_tables) >= 1 else []) if len(r) >= 12 and parse_mdy_to_iso_date(r[0])]
    opp_gk_rows = [r for r in (gk_gbg_tables[1]["rows"][1:] if len(gk_gbg_tables) >= 2 else []) if len(r) >= 12 and parse_mdy_to_iso_date(r[0])]
    comp_rows = [r for r in (comp_table["rows"][1:] if comp_table else []) if len(r) >= 10 and parse_mdy_to_iso_date(r[0])]

    used_boxes: set[str] = set()
    used_espn_ids: set[str] = set()
    games: list[dict[str, Any]] = []
    prev_conf_tuple: tuple[int, int, int] = (0, 0, 0)

    def _find_gbg_row(rows_list: list[list[str]], idx_hint: int, iso_d: str) -> list[str] | None:
        if 0 <= idx_hint < len(rows_list) and parse_mdy_to_iso_date(rows_list[idx_hint][0]) == iso_d:
            return rows_list[idx_hint]
        for cand in rows_list:
            if parse_mdy_to_iso_date(cand[0]) == iso_d:
                return cand
        return None

    for idx, rr in enumerate(res_rows):
        iso_date = parse_mdy_to_iso_date(rr[0]) or ""
        loc_guess, opp_clean = _parse_wsoc_location_and_opp(rr[1])
        opp_k = norm_key(opp_clean)
        wl = rr[2].strip().upper()
        if wl not in ("W", "L", "T"):
            wl = "T" if wl == "D" else wl
        score_u, score_o = parse_pair(rr[3], "-")
        conf_tuple = _parse_wlt_tuple(rr[5]) if len(rr) > 5 else None
        attendance = parse_int(rr[6]) if len(rr) > 6 else None

        # Detect exact conference vs postseason status via cumulative conference record transition
        is_conf = False
        is_postseason = False
        if conf_tuple is not None:
            if conf_tuple != prev_conf_tuple:
                is_conf = True
                prev_conf_tuple = conf_tuple
            elif (prev_conf_tuple[0] + prev_conf_tuple[1] + prev_conf_tuple[2]) > 0 and iso_date >= f"{season}-10-30":
                is_postseason = True
        else:
            is_conf = is_conference_opponent(opp_clean, SPORT_KEY) and iso_date < f"{season}-11-01"
            is_postseason = iso_date >= f"{season}-11-01" and is_conference_opponent(opp_clean, SPORT_KEY)

        # Match ESPN event uniquely (exact date first, then +/- 1 day for UTC timezone boundary)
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

        # Match GoYotes boxscore uniquely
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
        if box_m is not None:
            used_boxes.add(box_m["boxId"])

        u_off = _find_gbg_row(usd_off_rows, idx, iso_date)
        o_off = _find_gbg_row(opp_off_rows, idx, iso_date)
        u_gk = _find_gbg_row(usd_gk_rows, idx, iso_date)
        o_gk = _find_gbg_row(opp_gk_rows, idx, iso_date)
        cmp_r = _find_gbg_row(comp_rows, idx, iso_date)

        # Authoritative score & orientation
        usd_score = score_u if score_u is not None else (box_m["usdGoals"] if box_m else None)
        opp_score = score_o if score_o is not None else (box_m["oppGoals"] if box_m else None)

        line_scores = (
            {
                "periods": list(box_m["lineScores"]["periods"]),
                "usd": list(box_m["lineScores"]["usd"]),
                "opp": list(box_m["lineScores"]["opp"]),
            }
            if (box_m and box_m["lineScores"]["periods"])
            else {"periods": [], "usd": [], "opp": []}
        )

        # Corners from Comparison table (col 7: 'u/o') or boxscore teamSplits
        u_corners, o_corners = parse_pair(cmp_r[7], "/") if (cmp_r and len(cmp_r) > 7) else (None, None)
        bs_u = (box_m.get("teamSplits") or {}).get("usd", {}) if box_m else {}
        bs_o = (box_m.get("teamSplits") or {}).get("opp", {}) if box_m else {}
        if u_corners is None:
            u_corners = bs_u.get("corners")
        if o_corners is None:
            o_corners = bs_o.get("corners")

        def _build_team_side(
            off_r: list[str] | None,
            gk_r: list[str] | None,
            bs_split: dict[str, Any],
            goals_val: int | None,
            opp_goals_val: int | None,
            corners_val: int | None,
        ) -> dict[str, Any]:
            goals = parse_int(off_r[3], goals_val) if off_r else goals_val
            assists = parse_int(off_r[4], 0) if off_r else 0
            pts = parse_int(off_r[5], (2 * (goals or 0) + (assists or 0))) if off_r else (2 * (goals or 0) + (assists or 0))
            shots = parse_int(off_r[6]) if off_r else bs_split.get("shots")
            sog = parse_int(off_r[8]) if off_r else bs_split.get("shotsOnGoal")
            sog_pct = parse_float(off_r[9]) if off_r else safe_div(sog, shots, 3)
            yc, rc = parse_pair(off_r[10], "-") if (off_r and len(off_r) > 10) else (None, None)
            pkg, pka = parse_pair(off_r[12], "-") if (off_r and len(off_r) > 12) else (0, 0)
            saves = parse_int(gk_r[6]) if (gk_r and len(gk_r) > 6) else bs_split.get("saves")
            fouls = bs_split.get("fouls")
            offsides = bs_split.get("offsides")
            shutout = 1 if (opp_goals_val == 0) else 0
            return {
                "goals": goals or 0,
                "assists": assists or 0,
                "points": pts or 0,
                "shots": shots,
                "shotsOnGoal": sog,
                "sogPct": round(sog_pct, 3) if sog_pct is not None else safe_div(sog, shots, 3),
                "saves": saves,
                "corners": corners_val,
                "fouls": fouls,
                "offsides": offsides,
                "yellowCards": yc if yc is not None else 0,
                "redCards": rc if rc is not None else 0,
                "penaltyGoals": pkg or 0,
                "penaltyAtt": pka or 0,
                "shutout": shutout,
            }

        usd_stats = _build_team_side(u_off, u_gk, bs_u, usd_score, opp_score, u_corners)
        opp_stats = _build_team_side(o_off, o_gk, bs_o, opp_score, usd_score, o_corners)

        gid = espn_m["id"] if espn_m else (f"goyotes-wsoc-{box_m['boxId']}" if box_m else f"wsoc-{season}-{idx+1:02d}")
        location = espn_m["location"] if espn_m else loc_guess
        opp_full_name = espn_m["oppName"] if espn_m else opp_clean
        opp_short_name = espn_m["oppShort"] if espn_m else opp_clean
        opp_abbr = espn_m["oppAbbr"] if espn_m else re.sub(r"[^A-Z]", "", opp_clean.upper())[:4]
        res_wl = wl if wl in ("W", "L", "T") else None

        # Attach per-match USD player box scores & append to season player gameLogs
        game_player_rows: list[dict[str, Any]] = []
        if box_m and box_m.get("usdPlayers"):
            for bp in box_m["usdPlayers"]:
                pk = norm_key(bp["name"])
                p_ref = players_by_key.get(pk)
                if not p_ref:
                    bj = (bp.get("jersey") or "").strip()
                    if bj:
                        p_ref = next((pv for pv in players_by_key.values() if pv.get("jersey") == bj), None)
                bio_fb = lookup_roster_bio(roster_map, bp["name"], bp.get("jersey") or "")
                pid = p_ref["id"] if p_ref else f"wsoc-{season}-{pk.replace(' ', '-')}"
                pos = (p_ref["position"] if p_ref and p_ref.get("position") else "") or bp.get("position") or (bio_fb.get("position") or "").upper()
                glog = {
                    "id": pid,
                    "playerId": pid,
                    "name": p_ref["name"] if p_ref else bp["name"],
                    "jersey": p_ref["jersey"] if p_ref else (bp.get("jersey") or ""),
                    "position": pos,
                    "headshot": (p_ref.get("headshot") if p_ref else None) or bio_fb.get("headshot"),
                    "gameId": gid,
                    "date": iso_date,
                    "opponent": opp_short_name,
                    "opponentAbbr": opp_abbr,
                    "location": location,
                    "result": res_wl,
                    "usdScore": usd_score,
                    "oppScore": opp_score,
                    "starter": bool(bp.get("starter")),
                    "isGoalkeeper": bool(bp.get("isGoalkeeper") or pos == "GK"),
                    "minutes": bp.get("minutes", 0),
                    "goals": bp.get("goals", 0),
                    "assists": bp.get("assists", 0),
                    "points": bp.get("points", 0),
                    "shots": bp.get("shots", 0),
                    "shotsOnGoal": bp.get("shotsOnGoal", 0),
                    "yellowCards": bp.get("yellowCards", 0),
                    "redCards": bp.get("redCards", 0),
                    "gwg": bp.get("gwg", 0),
                    "saves": bp.get("saves", 0),
                    "goalsAllowed": bp.get("goalsAllowed", 0),
                    "shutout": bp.get("shutout", 0),
                }
                game_player_rows.append(glog)
                if p_ref:
                    p_ref["gameLogs"].append(glog)

        # Attach per-match Opponent player box scores
        opp_player_rows: list[dict[str, Any]] = []
        if box_m and box_m.get("oppPlayers"):
            opp_slug_id = norm_key(opp_short_name).replace(" ", "-")
            for bp in box_m["oppPlayers"]:
                pk = norm_key(bp["name"])
                opid = f"wsoc-opp-{opp_slug_id}-{bp.get('jersey') or 'x'}-{pk.replace(' ', '-')}"
                opp_player_rows.append(
                    {
                        "id": opid,
                        "playerId": opid,
                        "name": bp["name"],
                        "jersey": bp.get("jersey") or "",
                        "position": bp.get("position") or "",
                        "headshot": None,
                        "gameId": gid,
                        "date": iso_date,
                        "opponent": "South Dakota",
                        "opponentAbbr": "SDAK",
                        "location": "away" if location == "home" else ("home" if location == "away" else "neutral"),
                        "result": "L" if res_wl == "W" else ("W" if res_wl == "L" else res_wl),
                        "usdScore": usd_score,
                        "oppScore": opp_score,
                        "starter": bool(bp.get("starter")),
                        "isGoalkeeper": bool(bp.get("isGoalkeeper") or bp.get("position") == "GK"),
                        "minutes": bp.get("minutes", 0),
                        "goals": bp.get("goals", 0),
                        "assists": bp.get("assists", 0),
                        "points": bp.get("points", 0),
                        "shots": bp.get("shots", 0),
                        "shotsOnGoal": bp.get("shotsOnGoal", 0),
                        "yellowCards": bp.get("yellowCards", 0),
                        "redCards": bp.get("redCards", 0),
                        "gwg": bp.get("gwg", 0),
                        "saves": bp.get("saves", 0),
                        "goalsAllowed": bp.get("goalsAllowed", 0),
                        "shutout": bp.get("shutout", 0),
                    }
                )

        # Enrich teamSplits in gameDetails with full team totals + half breakdowns
        detail_splits = {
            "usd": {
                **bs_u,
                "shots": usd_stats["shots"],
                "shotsOnGoal": usd_stats["shotsOnGoal"],
                "corners": usd_stats["corners"],
                "saves": usd_stats["saves"],
                "fouls": usd_stats["fouls"],
                "offsides": usd_stats["offsides"],
                "yellowCards": usd_stats["yellowCards"],
                "redCards": usd_stats["redCards"],
            },
            "opp": {
                **bs_o,
                "shots": opp_stats["shots"],
                "shotsOnGoal": opp_stats["shotsOnGoal"],
                "corners": opp_stats["corners"],
                "saves": opp_stats["saves"],
                "fouls": opp_stats["fouls"],
                "offsides": opp_stats["offsides"],
                "yellowCards": opp_stats["yellowCards"],
                "redCards": opp_stats["redCards"],
            },
        }

        game_details = {
            "scoringPlays": box_m.get("scoringPlays", []) if box_m else [],
            "cautions": box_m.get("cautions", []) if box_m else [],
            "teamSplits": detail_splits,
            "gameLeaders": _build_wsoc_game_leaders(game_player_rows, opp_player_rows),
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
                "venue": (espn_m["venue"] if espn_m else "") or ("First Bank & Trust Soccer Complex" if location == "home" else ""),
                "attendance": attendance,
                "isConference": is_conf,
                "isPostseason": is_postseason,
                "completed": True,
                "result": res_wl,
                "usdScore": usd_score,
                "oppScore": opp_score,
                "lineScores": line_scores,
                "teamStats": usd_stats,
                "oppStats": opp_stats,
                "playerStats": game_player_rows,
                "oppPlayerStats": opp_player_rows,
                "gameDetails": game_details,
                "source": "+".join(src_list),
            }
        )

    # Also include any upcoming uncompleted ESPN events (if season is currently in progress)
    for ev in espn_events:
        if ev["id"] in used_espn_ids or ev.get("completed"):
            continue
        iso_date = ev["dateDisplay"]
        is_conf = is_conference_opponent(ev["oppName"], SPORT_KEY) and iso_date < f"{season}-11-01"
        games.append(
            {
                "id": ev["id"],
                "date": ev["date"],
                "dateDisplay": iso_date,
                "opponent": {
                    "id": ev["oppId"],
                    "name": ev["oppName"],
                    "shortName": ev["oppShort"],
                    "abbreviation": ev["oppAbbr"],
                    "logo": ev["oppLogo"],
                    "rank": None,
                },
                "location": ev["location"],
                "venue": ev["venue"] or ("First Bank & Trust Soccer Complex" if ev["location"] == "home" else ""),
                "attendance": None,
                "isConference": is_conf,
                "isPostseason": False,
                "completed": False,
                "result": None,
                "usdScore": None,
                "oppScore": None,
                "lineScores": {"periods": [], "usd": [], "opp": []},
                "teamStats": None,
                "oppStats": None,
                "playerStats": [],
                "oppPlayerStats": [],
                "gameDetails": None,
                "source": "espn",
            }
        )

    games.sort(key=lambda g: (g["dateDisplay"], g["date"]))
    players = list(players_by_key.values())
    for p in players:
        p["gameLogs"].sort(key=lambda x: x["date"])
    players.sort(
        key=lambda p: (
            p["points"],
            p["goals"],
            p["assists"],
            (p["gk"]["saves"] if p.get("gk") else 0),
            p["minutes"],
        ),
        reverse=True,
    )

    missing_ls = sum(1 for g in games if g.get("completed") and not g["lineScores"]["periods"])
    if missing_ls:
        warnings.append(f"WSOC {season}: {missing_ls} completed matches missing period line scores.")

    season_obj = {
        "season": season,
        "label": f"{season} Season",
        "record": compute_record(games, standing=standing),
        "teamStats": _aggregate_wsoc_team_stats(games),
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
        "sportName": "Women's Soccer",
        "team": {
            "id": ESPN_TEAM_ID,
            "espnSoccerId": ESPN_WSOC_TEAM_ID,
            "name": "South Dakota Coyotes",
            "shortName": "South Dakota",
            "abbreviation": "SDAK",
            "conference": "The Summit League",
            "division": "NCAA Division I",
            "color": "#AD0000",
            "alternateColor": "#0B0B0D",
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

    write_json_atomic(PUBLIC_DATA_DIR / "wsoc.json", payload)
    return payload


if __name__ == "__main__":
    data = run()
    for sk, sv in data["seasons"].items():
        r = sv["record"]
        print(
            f"[wsoc {sk}] record={r['wins']}-{r['losses']}-{r['ties']} "
            f"(conf {r['conferenceWins']}-{r['conferenceLosses']}-{r['conferenceTies']}, {r['conferencePoints']} pts) "
            f"games={len(sv['games'])} players={len(sv['players'])}"
        )
