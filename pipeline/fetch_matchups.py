"""Next-game competitive intelligence & opponent scouting pipeline for USD Coyotes Hub.

Detects the next upcoming uncompleted game for each sport (or automatically falls back
to a Summit League rival benchmark when a sport's season is complete, e.g. WVB offseason)
and fetches 100% real opponent team stats, opponent-allowed stats, recent form,
individual player season stats, headshots, odds/predictor, and head-to-head history.
"""

from __future__ import annotations

import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Any

from pipeline.basketball_core import _extract_team_box as _bb_extract_team_box
from pipeline.basketball_core import _season_label_to_espn_year
from pipeline.common import (
    ESPN_TEAM_ID,
    clean_sidearm_player_name,
    decode_nuxt_value,
    fetch_espn_team_schedule,
    fetch_json,
    fetch_text,
    format_ct_time,
    format_mmss,
    lookup_roster_bio,
    norm_key,
    parse_float,
    parse_int,
    parse_mdy_to_iso_date,
    parse_mmss,
    parse_pair,
    parse_sidearm_tables,
    resolve_school_roster_headshots,
    safe_div,
    upgrade_headshot_url,
)
from pipeline.fetch_football import _extract_espn_team_stats as _fb_extract_team_stats
from pipeline.fetch_football import _infer_side

ESPN_PATHS = {
    "football": "football/college-football",
    "mbb": "basketball/mens-college-basketball",
    "wbb": "basketball/womens-college-basketball",
    "wvb": "volleyball/womens-college-volleyball",
    "wsoc": "soccer/usa.ncaa.w.1",
}

SIDEARM_SPORT_SLUGS = {
    "football": "football",
    "mbb": "mens-basketball",
    "wbb": "womens-basketball",
    "wvb": "womens-volleyball",
    "wsoc": "womens-soccer",
}

# Known official school athletics websites (Sidearm Classic & NextGen) for school-website-first headshots & stats
SCHOOL_ATHLETICS_DOMAINS: dict[str, tuple[str, str, str]] = {
    # Summit League (standard NCAA IDs + ESPN soccer IDs)
    "2571": ("https://gojacks.com", "#0033A0", "The Summit League"),
    "20634": ("https://gojacks.com", "#0033A0", "The Summit League"),
    "2449": ("https://gobison.com", "#0A5640", "The Summit League"),
    "20621": ("https://gobison.com", "#0A5640", "The Summit League"),
    "155": ("https://fightinghawks.com", "#009A44", "The Summit League"),
    "20620": ("https://fightinghawks.com", "#009A44", "The Summit League"),
    "2437": ("https://omavs.com", "#D71920", "The Summit League"),
    "20624": ("https://omavs.com", "#D71920", "The Summit League"),
    "2172": ("https://denverpioneers.com", "#8B2332", "The Summit League"),
    "20456": ("https://denverpioneers.com", "#8B2332", "The Summit League"),
    "2900": ("https://tommiesports.com", "#510C76", "The Summit League"),
    "124510": ("https://tommiesports.com", "#510C76", "The Summit League"),
    "198": ("https://oruathletics.com", "#002F6C", "The Summit League"),
    "20320": ("https://oruathletics.com", "#002F6C", "The Summit League"),
    "140": ("https://kcroos.com", "#004B87", "The Summit League"),
    "20350": ("https://kcroos.com", "#004B87", "The Summit League"),
    # Key Non-Conference & FCS Playoff Opponents
    "2627": ("https://tarletonsports.com", "#4F2D7F", "United Athletic Conference"),
    "2454": ("https://unfospreys.com", "#0A2240", "ASUN Conference"),
    "2181": ("https://godrakebulldogs.com", "#004477", "Missouri Valley Conference"),
    "2460": ("https://unipanthers.com", "#4B116F", "Missouri Valley Conference"),
    "158": ("https://huskers.com", "#E41C38", "Big Ten Conference"),
    "2306": ("https://kstatesports.com", "#512888", "Big 12 Conference"),
    "2751": ("https://gowyo.com", "#492F24", "Mountain West Conference"),
    "156": ("https://gocreighton.com", "#005CA9", "Big East Conference"),
    "2287": ("https://goredbirds.com", "#CE1126", "MVFC"),
    "2754": ("https://ysusports.com", "#C8102E", "MVFC"),
    "79": ("https://siusalukis.com", "#660000", "MVFC"),
    "282": ("https://gosycamores.com", "#0142BC", "MVFC"),
    "93": ("https://goracers.com", "#002144", "MVFC"),
}

SCHOOL_DOMAIN_BY_NAME: dict[str, tuple[str, str, str]] = {
    "south dakota state": ("https://gojacks.com", "#0033A0", "The Summit League"),
    "north dakota state": ("https://gobison.com", "#0A5640", "The Summit League"),
    "north dakota": ("https://fightinghawks.com", "#009A44", "The Summit League"),
    "omaha": ("https://omavs.com", "#D71920", "The Summit League"),
    "denver": ("https://denverpioneers.com", "#8B2332", "The Summit League"),
    "st thomas": ("https://tommiesports.com", "#510C76", "The Summit League"),
    "oral roberts": ("https://oruathletics.com", "#002F6C", "The Summit League"),
    "kansas city": ("https://kcroos.com", "#004B87", "The Summit League"),
    "tarleton state": ("https://tarletonsports.com", "#4F2D7F", "United Athletic Conference"),
    "north florida": ("https://unfospreys.com", "#0A2240", "ASUN Conference"),
    "drake": ("https://godrakebulldogs.com", "#004477", "Missouri Valley Conference"),
}

WVB_SIDEARM_DOMAINS = SCHOOL_ATHLETICS_DOMAINS

CONFERENCE_BY_GROUP_ID = {
    "81": "United Athletic Conference",
    "21": "Missouri Valley Football Conference",
    "77": "Summit League",
    "49": "Summit League",
    "46": "ASUN Conference",
    "18": "Missouri Valley Conference",
    "16": "Big Sky Conference",
    "24": "Big Ten Conference",
}


def _lookup_school_domain(opp_id: str, opp_name: str = "") -> tuple[str, str, str] | None:
    if opp_id and str(opp_id) in SCHOOL_ATHLETICS_DOMAINS:
        return SCHOOL_ATHLETICS_DOMAINS[str(opp_id)]
    nk = norm_key(opp_name)
    if nk:
        for key, info in SCHOOL_DOMAIN_BY_NAME.items():
            if key == nk or key in nk:
                if key == "north dakota" and "north dakota state" in nk:
                    continue
                return info
    return None


def _compute_streak(results: list[str]) -> str:
    """Compute streak string like 'W13', 'L2', or 'T1' from chronological ['W', 'L', 'T', ...] results."""
    valid = [r for r in results if r in ("W", "L", "T")]
    if not valid:
        return "—"
    last = valid[-1]
    cnt = 0
    for r in reversed(valid):
        if r == last:
            cnt += 1
        else:
            break
    return f"{last}{cnt}"


def _extract_head_to_head(dataset: dict[str, Any], opp_id: str, opp_name: str) -> list[dict[str, Any]]:
    """Scan all seasons in USD's dataset for completed head-to-head games against this opponent."""
    meetings: list[dict[str, Any]] = []
    opp_k = norm_key(opp_name)
    for season_key, sobj in (dataset.get("seasons") or {}).items():
        for g in sobj.get("games", []):
            if not g.get("completed"):
                continue
            gopp = g.get("opponent") or {}
            gid_match = bool(opp_id and str(gopp.get("id") or "") == str(opp_id))
            gk = norm_key(gopp.get("name") or "")
            name_match = bool(
                opp_k
                and gk
                and (
                    opp_k == gk
                    or (opp_k in gk and not ("south dakota" == opp_k and "state" in gk))
                    or (gk in opp_k and not ("south dakota" == gk and "state" in opp_k))
                )
            )
            if gid_match or name_match:
                meetings.append(
                    {
                        "gameId": str(g.get("id") or ""),
                        "season": season_key,
                        "date": g.get("dateDisplay") or (g.get("date") or "")[:10],
                        "location": g.get("location") or "neutral",
                        "result": g.get("result"),
                        "usdScore": g.get("usdScore"),
                        "oppScore": g.get("oppScore"),
                        "venue": g.get("venue") or "",
                        "isConference": bool(g.get("isConference")),
                        "isPostseason": bool(g.get("isPostseason")),
                    }
                )
    meetings.sort(key=lambda m: m["date"], reverse=True)
    return meetings


def _select_target_game(sport_key: str, dataset: dict[str, Any]) -> tuple[dict[str, Any] | None, str, str]:
    """Return (game_dict, mode, mode_label) for the next upcoming game or rival_benchmark fallback."""
    default_season = dataset.get("defaultSeason")
    cur_season = (dataset.get("seasons") or {}).get(default_season) or {}
    games = cur_season.get("games") or []

    now_utc = datetime.now(timezone.utc) - timedelta(hours=12)
    upcoming = [g for g in games if not g.get("completed")]
    if upcoming:
        # Prefer earliest uncompleted game on or after now-12h; fallback to earliest uncompleted
        future = []
        for g in upcoming:
            raw_d = g.get("date") or ""
            try:
                ds = raw_d[:-1] + "+00:00" if raw_d.endswith("Z") else raw_d
                dt = datetime.fromisoformat(ds)
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                if dt >= now_utc:
                    future.append(g)
            except Exception:
                future.append(g)
        target = sorted(future or upcoming, key=lambda x: x.get("date", ""))[0]
        if target.get("isPostseason"):
            label = "Upcoming FCS Playoff Matchup" if sport_key == "football" else "Upcoming Postseason Matchup"
        elif target.get("isConference"):
            conf = "MVFC" if sport_key == "football" else "Summit League"
            label = f"Upcoming {conf} Matchup"
        else:
            label = "Upcoming Non-Conference Matchup"
        return target, "upcoming", label

    # Fallback: all games completed (e.g. WVB / WSOC postseason/offseason) -> Rival Benchmark!
    completed = [g for g in games if g.get("completed")]
    if not completed:
        return None, "rival_benchmark", "Rival Rematch Benchmark"

    # Prefer South Dakota State (top Summit League rival) from the latest meeting
    sdsu = [
        g
        for g in completed
        if str((g.get("opponent") or {}).get("id") or "") in ("2571", "20634")
        or "south dakota state" in norm_key((g.get("opponent") or {}).get("name") or "")
    ]
    if sdsu:
        target = sdsu[-1]
        return target, "rival_benchmark", "Summit League Rival Rematch Benchmark"

    conf_or_post = [g for g in completed if g.get("isPostseason") or g.get("isConference")]
    target = (conf_or_post or completed)[-1]
    return target, "rival_benchmark", "Summit League Rival Rematch Benchmark"


def _fetch_upcoming_event_meta(
    espn_path: str,
    event_id: str,
    use_cache: bool = False,
) -> dict[str, Any]:
    """Fetch broadcast, venue, odds, and ESPN Matchup Predictor for an upcoming game."""
    out: dict[str, Any] = {
        "broadcast": "",
        "venue": "",
        "odds": None,
        "espnPredictor": None,
        "notes": [],
    }
    if not event_id or not event_id.isdigit():
        return out
    try:
        summ = fetch_json(
            f"https://site.api.espn.com/apis/site/v2/sports/{espn_path}/summary?event={event_id}",
            use_cache=use_cache,
            timeout=15,
        )
        hdr_comp = ((summ.get("header") or {}).get("competitions") or [{}])[0]
        bcasts = []
        for b in hdr_comp.get("broadcasts", []) or []:
            media = b.get("media") or {}
            sn = media.get("shortName")
            if sn and sn not in bcasts:
                bcasts.append(sn)
        if not bcasts:
            for b in summ.get("broadcasts", []) or []:
                for nm in b.get("names", []) or []:
                    if nm and nm not in bcasts:
                        bcasts.append(nm)
        out["broadcast"] = " / ".join(bcasts[:2])
        out["venue"] = ((summ.get("gameInfo") or {}).get("venue") or {}).get("fullName") or ""
        out["notes"] = [str(n.get("headline") or "") for n in (hdr_comp.get("notes") or []) if n.get("headline")]
        out["oppConfRecord"] = None
        for hc in hdr_comp.get("competitors", []) or []:
            if str((hc.get("team") or {}).get("id") or "") != ESPN_TEAM_ID:
                for rec_item in hc.get("record", []) or []:
                    rtype = (rec_item.get("type") or "").lower()
                    if rtype in ("vsconf", "conference"):
                        cw, cl = parse_pair(rec_item.get("summary") or rec_item.get("displayValue"), "-")
                        if cw is not None and cl is not None:
                            out["oppConfRecord"] = (cw, cl)
                            break

        pick = summ.get("pickcenter") or []
        if pick and isinstance(pick, list):
            p0 = pick[0]
            if p0.get("details") or p0.get("overUnder") is not None:
                out["odds"] = {
                    "details": p0.get("details") or "",
                    "spread": parse_float(p0.get("spread")),
                    "overUnder": parse_float(p0.get("overUnder")),
                }

        pred = summ.get("predictor") or {}
        if isinstance(pred, dict) and (pred.get("homeTeam") or pred.get("awayTeam")):
            ht = pred.get("homeTeam") or {}
            at = pred.get("awayTeam") or {}
            if str(ht.get("id") or "") == ESPN_TEAM_ID:
                u_pct = parse_float(ht.get("gameProjection"))
                o_pct = parse_float(at.get("gameProjection"))
            elif str(at.get("id") or "") == ESPN_TEAM_ID:
                u_pct = parse_float(at.get("gameProjection"))
                o_pct = parse_float(ht.get("gameProjection"))
            else:
                u_pct = o_pct = None
            if u_pct is not None and o_pct is not None:
                out["espnPredictor"] = {
                    "usdWinPct": round(u_pct, 1),
                    "oppWinPct": round(o_pct, 1),
                }
    except Exception:
        pass
    return out


def _fetch_espn_opponent_base(
    espn_path: str,
    opp_id: str,
    espn_season: int | str,
    use_cache: bool = False,
) -> tuple[dict[str, Any], list[dict[str, Any]], list[str]]:
    """Fetch ESPN team metadata, schedule-derived record/recentForm, and completed event IDs."""
    team_info: dict[str, Any] = {
        "id": str(opp_id),
        "name": "",
        "shortName": "",
        "abbreviation": "",
        "logo": None,
        "color": "#334155",
        "rank": None,
        "conference": "",
        "standing": None,
        "record": {
            "wins": 0,
            "losses": 0,
            "conferenceWins": 0,
            "conferenceLosses": 0,
            "homeRecord": "0-0",
            "awayRecord": "0-0",
            "streak": "—",
        },
        "recentForm": [],
    }
    completed_ids: list[str] = []
    sources: list[str] = []

    if not opp_id:
        return team_info, [], sources

    # 1. Team endpoint
    turl = f"https://site.api.espn.com/apis/site/v2/sports/{espn_path}/teams/{opp_id}"
    try:
        tdata = fetch_json(turl, use_cache=use_cache, timeout=15)
        sources.append(turl)
        t = tdata.get("team") or {}
        team_info["name"] = t.get("displayName") or ""
        team_info["shortName"] = t.get("shortDisplayName") or t.get("location") or team_info["name"]
        team_info["abbreviation"] = t.get("abbreviation") or ""
        team_info["logo"] = None
        raw_col = (t.get("color") or "").strip().lstrip("#")
        if raw_col and len(raw_col) == 6 and raw_col.lower() != "000000":
            team_info["color"] = f"#{raw_col}"
        elif (t.get("alternateColor") or "").strip().lstrip("#"):
            alt = t["alternateColor"].strip().lstrip("#")
            if len(alt) == 6 and alt.lower() not in ("ffffff", "000000"):
                team_info["color"] = f"#{alt}"
        team_info["standing"] = t.get("standingSummary")
        rank_v = t.get("rank")
        if isinstance(rank_v, int) and 1 <= rank_v <= 25:
            team_info["rank"] = rank_v

        grp = t.get("groups") or {}
        gid = str(grp.get("id") or "")
        conf_name = CONFERENCE_BY_GROUP_ID.get(gid, "")
        if not conf_name and team_info["standing"] and " in " in team_info["standing"]:
            in_part = team_info["standing"].split(" in ", 1)[1].strip()
            if in_part and in_part.upper() != "FCS":
                conf_name = in_part
        team_info["conference"] = conf_name
    except Exception:
        pass

    # 2. Schedule endpoint for exact W/L, conf W/L, home/away, streak, recentForm, completed IDs.
    # Merge regular season and postseason. The untyped ESPN schedule drops completed
    # games once the current phase is the postseason, which zeroed opponent records.
    recent_all: list[dict[str, Any]] = []
    try:
        sdata, sched_sources = fetch_espn_team_schedule(
            espn_path,
            opp_id,
            espn_season,
            use_cache=use_cache,
            timeout=15,
        )
        for surl in sched_sources:
            if surl not in sources:
                sources.append(surl)
        wins = losses = cw = cl = hw = hl = aw = al = 0
        results_seq: list[str] = []

        for e in sdata.get("events", []):
            comp = (e.get("competitions") or [{}])[0]
            if not comp.get("status", {}).get("type", {}).get("completed"):
                continue
            eid = str(e.get("id") or "")
            if eid:
                completed_ids.append(eid)

            me = None
            foe = None
            for c in comp.get("competitors", []):
                if str((c.get("team") or {}).get("id") or "") == str(opp_id):
                    me = c
                else:
                    foe = c
            if not me or not foe:
                continue

            def _sc(c: dict[str, Any]) -> int | None:
                v = c.get("score")
                if isinstance(v, dict):
                    return parse_int(v.get("value") if v.get("value") is not None else v.get("displayValue"))
                return parse_int(v)

            my_sc = _sc(me)
            foe_sc = _sc(foe)
            if my_sc is None or foe_sc is None:
                continue

            res = "W" if my_sc > foe_sc else ("L" if my_sc < foe_sc else "T")
            results_seq.append(res)
            neutral = bool(comp.get("neutralSite"))
            loc = "neutral" if neutral else ("home" if me.get("homeAway") == "home" else "away")
            is_conf = bool(comp.get("conferenceCompetition"))
            if res == "W":
                wins += 1
                if is_conf:
                    cw += 1
                if loc == "home":
                    hw += 1
                elif loc == "away":
                    aw += 1
            elif res == "L":
                losses += 1
                if is_conf:
                    cl += 1
                if loc == "home":
                    hl += 1
                elif loc == "away":
                    al += 1

            ft = foe.get("team") or {}
            recent_all.append(
                {
                    "date": (e.get("date") or "")[:10],
                    "opponent": ft.get("shortDisplayName") or ft.get("displayName") or "Opponent",
                    "opponentAbbr": ft.get("abbreviation") or "",
                    "result": res,
                    "theirScore": my_sc,
                    "oppScore": foe_sc,
                    "location": loc,
                }
            )

        recent_all.sort(key=lambda x: x["date"])
        team_info["record"] = {
            "wins": wins,
            "losses": losses,
            "conferenceWins": cw,
            "conferenceLosses": cl,
            "homeRecord": f"{hw}-{hl}",
            "awayRecord": f"{aw}-{al}",
            "streak": _compute_streak(results_seq),
        }
        team_info["recentForm"] = recent_all[-5:]
    except Exception:
        pass

    return team_info, completed_ids, sources


def _apply_school_headshots(
    sport_key: str,
    opp_id: str,
    opp_name: str,
    season: str,
    players: list[dict[str, Any]],
    sources: list[str],
    *,
    use_cache: bool = False,
) -> None:
    """Prioritize official school athletics website headshot URLs over ESPN CDN (remote URLs only)."""
    dom_info = _lookup_school_domain(opp_id, opp_name)
    sport_slug = SIDEARM_SPORT_SLUGS.get(sport_key)
    if not dom_info or not sport_slug or not players:
        return
    base_url = dom_info[0]
    school_roster, src_url = resolve_school_roster_headshots(base_url, sport_slug, season, use_cache=use_cache)
    if src_url and src_url not in sources:
        sources.append(src_url)
    if not school_roster:
        return
    for p in players:
        sbio = lookup_roster_bio(school_roster, p.get("name", ""), p.get("jersey", ""))
        if not sbio:
            continue
        if sbio.get("headshot"):
            p["headshot"] = sbio["headshot"]
        for bk in ("year", "height", "weight", "hometown", "highSchool", "previousSchool"):
            if sbio.get(bk) and not p.get(bk):
                p[bk] = sbio[bk]
        if sbio.get("position") and not p.get("position"):
            p["position"] = sbio["position"]


def _scout_football_opponent(
    opp_id: str,
    season: str,
    use_cache: bool = False,
) -> tuple[dict[str, Any], list[str]]:
    """Build complete Tarleton State / FCS opponent football scouting package (school-site headshots first + ESPN stats)."""
    espn_path = ESPN_PATHS["football"]
    team_info, completed_ids, sources = _fetch_espn_opponent_base(espn_path, opp_id, season, use_cache=use_cache)

    # Fetch opponent roster for bio + ESPN fallback headshots
    roster_by_id: dict[str, dict[str, Any]] = {}
    rurl = f"https://site.api.espn.com/apis/site/v2/sports/{espn_path}/teams/{opp_id}/roster"
    try:
        rdata = fetch_json(rurl, use_cache=use_cache, timeout=15)
        sources.append(rurl)
        for grp in rdata.get("athletes", []):
            grp_pos = grp.get("position", "")
            side = "OFF" if "off" in grp_pos.lower() else ("DEF" if "def" in grp_pos.lower() else "ST")
            for a in grp.get("items", []):
                aid = str(a.get("id") or "")
                pos = (a.get("position") or {}).get("abbreviation") or ""
                exp = (a.get("experience") or {}).get("abbreviation") or (a.get("experience") or {}).get("displayValue") or ""
                roster_by_id[aid] = {
                    "id": aid,
                    "name": a.get("fullName") or a.get("displayName") or "",
                    "jersey": str(a.get("jersey") or ""),
                    "position": pos,
                    "side": side,
                    "year": exp,
                    "height": a.get("displayHeight") or "",
                    "weight": a.get("displayWeight") or "",
                    "headshot": upgrade_headshot_url((a.get("headshot") or {}).get("href")),
                }
    except Exception:
        pass

    # Fetch completed game summaries concurrently to build exact teamStats, oppAllowedStats, and players[]
    def _get_summ(eid: str) -> tuple[str, dict[str, Any] | None]:
        try:
            return (
                eid,
                fetch_json(
                    f"https://site.api.espn.com/apis/site/v2/sports/{espn_path}/summary?event={eid}",
                    use_cache=use_cache,
                    timeout=15,
                ),
            )
        except Exception:
            return (eid, None)

    summaries: list[tuple[str, dict[str, Any]]] = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        for eid, sdata in pool.map(_get_summ, completed_ids):
            if sdata:
                summaries.append((eid, sdata))

    team_game_stats: list[dict[str, Any]] = []
    opp_game_stats: list[dict[str, Any]] = []
    players_map: dict[str, dict[str, Any]] = {}
    player_games: dict[str, set[str]] = {}

    for eid, summ in summaries:
        hdr_comp = ((summ.get("header") or {}).get("competitions") or [{}])[0]
        my_pts = foe_pts = None
        for hc in hdr_comp.get("competitors", []):
            sc = parse_int(hc.get("score"))
            if str((hc.get("team") or {}).get("id") or "") == str(opp_id):
                my_pts = sc
            else:
                foe_pts = sc

        box = summ.get("boxscore") or {}
        my_tbox = foe_tbox = None
        for tb in box.get("teams", []):
            tid = str((tb.get("team") or {}).get("id") or "")
            if tid == str(opp_id):
                my_tbox = _fb_extract_team_stats(tb.get("statistics", []), my_pts)
            else:
                foe_tbox = _fb_extract_team_stats(tb.get("statistics", []), foe_pts)

        for pb in box.get("players", []):
            tid = str((pb.get("team") or {}).get("id") or "")
            is_target = tid == str(opp_id)
            target_tbox = my_tbox if is_target else foe_tbox

            for cat in pb.get("statistics", []):
                cname = cat.get("name", "")
                keys = cat.get("keys", [])
                for arow in cat.get("athletes", []):
                    ath = arow.get("athlete") or {}
                    aid = str(ath.get("id") or "")
                    aname = ath.get("displayName") or ath.get("shortName") or ""
                    svals = dict(zip(keys, arow.get("stats", [])))

                    if target_tbox is not None:
                        if cname == "passing":
                            target_tbox["passTD"] = (target_tbox.get("passTD") or 0) + (
                                parse_int(svals.get("passingTouchdowns"), 0) or 0
                            )
                        elif cname == "rushing":
                            target_tbox["rushTD"] = (target_tbox.get("rushTD") or 0) + (
                                parse_int(svals.get("rushingTouchdowns"), 0) or 0
                            )
                        elif cname == "defensive":
                            target_tbox["sacks"] = round(
                                (target_tbox.get("sacks") or 0.0) + (parse_float(svals.get("sacks"), 0.0) or 0.0), 1
                            )
                            target_tbox["tfl"] = round(
                                (target_tbox.get("tfl") or 0.0) + (parse_float(svals.get("tacklesForLoss"), 0.0) or 0.0), 1
                            )
                            target_tbox["passesDefended"] = (target_tbox.get("passesDefended") or 0) + (
                                parse_int(svals.get("passesDefended"), 0) or 0
                            )
                            target_tbox["qbHurries"] = (target_tbox.get("qbHurries") or 0) + (
                                parse_int(svals.get("hurries"), 0) or 0
                            )
                        elif cname == "interceptions":
                            target_tbox["defInt"] = (target_tbox.get("defInt") or 0) + (
                                parse_int(svals.get("interceptions"), 0) or 0
                            )

                    if not is_target or not aid or not aname or aname.strip().lower() == "team":
                        continue

                    bio = roster_by_id.get(aid, {})
                    hs = bio.get("headshot") or upgrade_headshot_url((ath.get("headshot") or {}).get("href"))
                    pos = bio.get("position") or (ath.get("position") or {}).get("abbreviation") or ""
                    if aid not in players_map:
                        players_map[aid] = {
                            "id": aid,
                            "name": bio.get("name") or aname,
                            "jersey": bio.get("jersey") or str(ath.get("jersey") or ""),
                            "position": pos,
                            "side": bio.get("side") or _infer_side(pos),
                            "year": bio.get("year") or "",
                            "height": bio.get("height") or "",
                            "weight": bio.get("weight") or "",
                            "headshot": hs,
                            "gp": 0,
                            "gs": 0,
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
                        }
                        player_games[aid] = set()
                    p = players_map[aid]
                    if not p.get("headshot") and hs:
                        p["headshot"] = hs
                    player_games[aid].add(eid)

                    if cname == "passing":
                        c_n, a_n = parse_pair(svals.get("completions/passingAttempts"), "/-")
                        p["passing"]["comp"] += c_n or 0
                        p["passing"]["att"] += a_n or 0
                        p["passing"]["yards"] += parse_int(svals.get("passingYards"), 0) or 0
                        p["passing"]["td"] += parse_int(svals.get("passingTouchdowns"), 0) or 0
                        p["passing"]["int"] += parse_int(svals.get("interceptions"), 0) or 0
                        # Box-score payloads often omit longPassing; max() keeps season enrichments.
                        p["passing"]["long"] = max(
                            p["passing"].get("long", 0),
                            parse_int(svals.get("longPassing"), 0) or 0,
                        )
                        if not p["position"]:
                            p["position"] = "QB"
                            p["side"] = "OFF"
                    elif cname == "rushing":
                        p["rushing"]["att"] += parse_int(svals.get("rushingAttempts"), 0) or 0
                        p["rushing"]["yards"] += parse_int(svals.get("rushingYards"), 0) or 0
                        p["rushing"]["td"] += parse_int(svals.get("rushingTouchdowns"), 0) or 0
                        p["rushing"]["long"] = max(p["rushing"]["long"], parse_int(svals.get("longRushing"), 0) or 0)
                    elif cname == "receiving":
                        p["receiving"]["rec"] += parse_int(svals.get("receptions"), 0) or 0
                        p["receiving"]["yards"] += parse_int(svals.get("receivingYards"), 0) or 0
                        p["receiving"]["td"] += parse_int(svals.get("receivingTouchdowns"), 0) or 0
                        p["receiving"]["long"] = max(p["receiving"]["long"], parse_int(svals.get("longReception"), 0) or 0)
                    elif cname == "defensive":
                        tot = parse_float(svals.get("totalTackles"), 0.0) or 0.0
                        solo = parse_int(svals.get("soloTackles"), 0) or 0
                        p["defense"]["tackles"] = round(p["defense"]["tackles"] + tot, 1)
                        p["defense"]["solo"] += solo
                        p["defense"]["ast"] += max(0, int(round(tot - solo)))
                        p["defense"]["sacks"] = round(p["defense"]["sacks"] + (parse_float(svals.get("sacks"), 0.0) or 0.0), 1)
                        p["defense"]["tfl"] = round(
                            p["defense"]["tfl"] + (parse_float(svals.get("tacklesForLoss"), 0.0) or 0.0), 1
                        )
                        p["defense"]["pbu"] += parse_int(svals.get("passesDefended"), 0) or 0
                        p["defense"]["qbh"] += parse_int(svals.get("hurries"), 0) or 0
                    elif cname == "interceptions":
                        p["defense"]["int"] += parse_int(svals.get("interceptions"), 0) or 0
                        p["defense"]["td"] += parse_int(svals.get("interceptionTouchdowns"), 0) or 0
                    elif cname == "fumbles":
                        p["defense"]["fr"] += parse_int(svals.get("fumblesRecovered"), 0) or 0
                    elif cname == "kicking":
                        fgm, fga = parse_pair(svals.get("fieldGoalsMade/fieldGoalAttempts"), "/-")
                        xpm, xpa = parse_pair(svals.get("extraPointsMade/extraPointAttempts"), "/-")
                        p["kicking"]["fgm"] += fgm or 0
                        p["kicking"]["fga"] += fga or 0
                        p["kicking"]["fgLong"] = max(p["kicking"]["fgLong"], parse_int(svals.get("longFieldGoalMade"), 0) or 0)
                        p["kicking"]["xpm"] += xpm or 0
                        p["kicking"]["xpa"] += xpa or 0
                        p["kicking"]["pts"] += parse_int(svals.get("totalKickingPoints"), 0) or 0
                    elif cname == "punting":
                        p["punting"]["punts"] += parse_int(svals.get("punts"), 0) or 0
                        p["punting"]["yards"] += parse_int(svals.get("puntYards"), 0) or 0
                        p["punting"]["in20"] += parse_int(svals.get("puntsInside20"), 0) or 0
                        p["punting"]["tb"] += parse_int(svals.get("touchbacks"), 0) or 0
                        p["punting"]["long"] = max(p["punting"]["long"], parse_int(svals.get("longPunt"), 0) or 0)
                    elif cname == "kickReturns":
                        p["returns"]["kr"] += parse_int(svals.get("kickReturns"), 0) or 0
                        p["returns"]["krYards"] += parse_int(svals.get("kickReturnYards"), 0) or 0
                        p["returns"]["krTd"] += parse_int(svals.get("kickReturnTouchdowns"), 0) or 0
                    elif cname == "puntReturns":
                        p["returns"]["pr"] += parse_int(svals.get("puntReturns"), 0) or 0
                        p["returns"]["prYards"] += parse_int(svals.get("puntReturnYards"), 0) or 0
                        p["returns"]["prTd"] += parse_int(svals.get("puntReturnTouchdowns"), 0) or 0

        if my_tbox:
            team_game_stats.append(my_tbox)
        if foe_tbox:
            opp_game_stats.append(foe_tbox)

    def _agg_fb(rows: list[dict[str, Any]]) -> dict[str, Any]:
        n = len(rows)
        if n == 0:
            return {}
        int_keys = [
            "points", "firstDowns", "plays", "totalYards", "passYards", "passComp", "passAtt", "passTD",
            "interceptionsThrown", "rushYards", "rushAtt", "rushTD", "thirdDownConv", "thirdDownAtt",
            "fourthDownConv", "fourthDownAtt", "turnovers", "fumblesLost", "defInt", "passesDefended",
            "qbHurries", "penalties", "penaltyYards", "possessionSeconds",
        ]
        tot: dict[str, Any] = {"gamesWithStats": n}
        for k in int_keys:
            vals = [x[k] for x in rows if x.get(k) is not None]
            tot[k] = sum(vals) if vals else None
        for k in ("sacks", "tfl"):
            vals = [x[k] for x in rows if x.get(k) is not None]
            tot[k] = round(sum(vals), 1) if vals else None
        if tot.get("possessionSeconds") is not None:
            tot["avgPossessionDisplay"] = format_mmss(int(round(tot["possessionSeconds"] / n)))
        tot["ppg"] = safe_div(tot.get("points"), n, 1)
        tot["yardsPerGame"] = safe_div(tot.get("totalYards"), n, 1)
        tot["passYardsPerGame"] = safe_div(tot.get("passYards"), n, 1)
        tot["rushYardsPerGame"] = safe_div(tot.get("rushYards"), n, 1)
        tot["yardsPerPlay"] = safe_div(tot.get("totalYards"), tot.get("plays"), 2)
        tot["yardsPerRush"] = safe_div(tot.get("rushYards"), tot.get("rushAtt"), 2)
        tot["yardsPerPass"] = safe_div(tot.get("passYards"), tot.get("passAtt"), 2)
        tot["completionPct"] = safe_div(tot.get("passComp"), tot.get("passAtt"), 4)
        tot["thirdDownPct"] = safe_div(tot.get("thirdDownConv"), tot.get("thirdDownAtt"), 4)
        tot["fourthDownPct"] = safe_div(tot.get("fourthDownConv"), tot.get("fourthDownAtt"), 4)
        return tot

    team_stats = _agg_fb(team_game_stats)
    opp_allowed = _agg_fb(opp_game_stats)

    # Enrich Red Zone & First Down splits from ESPN teams/{id}/statistics if available
    try:
        st_url = f"https://site.api.espn.com/apis/site/v2/sports/{espn_path}/teams/{opp_id}/statistics?season={season}"
        st_data = fetch_json(st_url, use_cache=use_cache, timeout=15)
        sources.append(st_url)
        res = st_data.get("results") or {}
        for cats, target_dict in [
            ((res.get("stats") or {}).get("categories") or [], team_stats),
            (res.get("opponent") or [], opp_allowed),
        ]:
            smap: dict[str, Any] = {}
            for cat in cats:
                for st in cat.get("stats", []):
                    smap[st.get("name")] = st.get("value")
            if smap.get("redZoneAttempts") is not None:
                target_dict["redZoneAtt"] = parse_int(smap.get("redZoneAttempts"))
                target_dict["redZoneScores"] = parse_int(smap.get("redZoneScores"))
                target_dict["redZoneTDs"] = parse_int(smap.get("redZoneTouchdowns"))
                target_dict["redZonePct"] = safe_div(target_dict.get("redZoneScores"), target_dict.get("redZoneAtt"), 4)
                target_dict["redZoneTdPct"] = safe_div(target_dict.get("redZoneTDs"), target_dict.get("redZoneAtt"), 4)
            if smap.get("firstDownsRushing") is not None:
                target_dict["firstDownsRush"] = parse_int(smap.get("firstDownsRushing"))
                target_dict["firstDownsPass"] = parse_int(smap.get("firstDownsPassing"))
                target_dict["firstDownsPenalty"] = parse_int(smap.get("firstDownsPenalty"))
    except Exception:
        pass

    players = list(players_map.values())
    for p in players:
        p["gp"] = len(player_games.get(p["id"], set()))
        if not p["position"]:
            if p["passing"]["att"] >= 5:
                p["position"], p["side"] = "QB", "OFF"
            elif p["receiving"]["rec"] >= 3 and p["receiving"]["yards"] >= p["rushing"]["yards"]:
                p["position"], p["side"] = "WR", "OFF"
            elif p["rushing"]["att"] >= 5:
                p["position"], p["side"] = "RB", "OFF"
            elif p["defense"]["tackles"] >= 3 or p["defense"]["sacks"] > 0 or p["defense"]["int"] > 0:
                p["position"], p["side"] = "DEF", "DEF"
            elif p["kicking"]["pts"] > 0:
                p["position"], p["side"] = "K", "ST"
            elif p["punting"]["punts"] > 0:
                p["position"], p["side"] = "P", "ST"
        if p["punting"]["punts"] > 0:
            p["punting"]["avg"] = round(p["punting"]["yards"] / p["punting"]["punts"], 1)
    players.sort(
        key=lambda p: (
            p["passing"]["yards"]
            + p["rushing"]["yards"] * 2
            + p["receiving"]["yards"] * 2
            + p["defense"]["tackles"] * 25
            + p["kicking"]["pts"] * 10
            + p["punting"]["yards"] * 0.25
        ),
        reverse=True,
    )
    top_players = players[:35]
    _enrich_football_passing_long(top_players, season, sources, use_cache=use_cache)
    _apply_school_headshots("football", opp_id, team_info.get("name", ""), season, top_players, sources, use_cache=use_cache)

    team_info["teamStats"] = team_stats
    team_info["oppAllowedStats"] = opp_allowed
    team_info["players"] = top_players
    return team_info, sources


def _enrich_football_passing_long(
    players: list[dict[str, Any]],
    season: str | int,
    sources: list[str],
    *,
    use_cache: bool = False,
) -> None:
    """Fill passing.long from ESPN season athlete stats when box scores omit longPassing."""
    candidates = [
        p
        for p in players
        if p.get("id")
        and (p.get("passing") or {}).get("att", 0) >= 5
        and (p.get("passing") or {}).get("long", 0) <= 0
    ][:8]
    if not candidates:
        return

    season_year = str(season).split("-")[0]

    def _fetch_long(player: dict[str, Any]) -> tuple[str, int | None, str | None]:
        pid = str(player["id"])
        url = (
            "https://sports.core.api.espn.com/v2/sports/football/leagues/college-football"
            f"/seasons/{season_year}/types/2/athletes/{pid}/statistics?lang=en&region=us"
        )
        try:
            data = fetch_json(url, use_cache=use_cache, timeout=12)
            if isinstance(data.get("$ref"), str) and "categories" not in (data.get("splits") or {}):
                data = fetch_json(data["$ref"], use_cache=use_cache, timeout=12)
            long_val = None
            for cat in (data.get("splits") or {}).get("categories") or []:
                if cat.get("name") != "passing":
                    continue
                for st in cat.get("stats") or []:
                    if st.get("name") == "longPassing":
                        long_val = parse_int(st.get("value") if st.get("value") is not None else st.get("displayValue"))
                        break
            return pid, long_val, url
        except Exception:
            return pid, None, url

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(_fetch_long, candidates))

    by_id = {str(p["id"]): p for p in players}
    for pid, long_val, url in results:
        if url and url not in sources:
            sources.append(url)
        if long_val and long_val > 0 and pid in by_id:
            by_id[pid]["passing"]["long"] = max(by_id[pid]["passing"].get("long", 0), long_val)


def _scout_basketball_opponent(
    sport_key: str,
    opp_id: str,
    season_label: str,
    use_cache: bool = False,
) -> tuple[dict[str, Any], list[str]]:
    """Build complete MBB/WBB opponent scouting package from live ESPN API."""
    espn_path = ESPN_PATHS[sport_key]
    espn_year = _season_label_to_espn_year(season_label)
    reg_periods = 2 if sport_key == "mbb" else 4
    team_info, completed_ids, sources = _fetch_espn_opponent_base(espn_path, opp_id, espn_year, use_cache=use_cache)

    # Fetch opponent roster for bio + headshots
    roster_by_id: dict[str, dict[str, Any]] = {}
    rurl = f"https://site.api.espn.com/apis/site/v2/sports/{espn_path}/teams/{opp_id}/roster"
    try:
        rdata = fetch_json(rurl, use_cache=use_cache, timeout=15)
        sources.append(rurl)
        for a in rdata.get("athletes", []):
            aid = str(a.get("id") or "")
            pos = (a.get("position") or {}).get("abbreviation") or ""
            exp = (a.get("experience") or {}).get("abbreviation") or (a.get("experience") or {}).get("displayValue") or ""
            roster_by_id[aid] = {
                "id": aid,
                "name": a.get("fullName") or a.get("displayName") or "",
                "jersey": str(a.get("jersey") or ""),
                "position": pos,
                "year": exp,
                "height": a.get("displayHeight") or "",
                "weight": a.get("displayWeight") or "",
                "headshot": upgrade_headshot_url((a.get("headshot") or {}).get("href")),
            }
    except Exception:
        pass

    def _get_summ(eid: str) -> tuple[str, dict[str, Any] | None]:
        try:
            return (
                eid,
                fetch_json(
                    f"https://site.api.espn.com/apis/site/v2/sports/{espn_path}/summary?event={eid}",
                    use_cache=use_cache,
                    timeout=15,
                ),
            )
        except Exception:
            return (eid, None)

    summaries: list[tuple[str, dict[str, Any]]] = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        for eid, sdata in pool.map(_get_summ, completed_ids):
            if sdata:
                summaries.append((eid, sdata))

    team_game_stats: list[dict[str, Any]] = []
    opp_game_stats: list[dict[str, Any]] = []
    players_map: dict[str, dict[str, Any]] = {}

    for _eid, summ in summaries:
        hdr_comp = ((summ.get("header") or {}).get("competitions") or [{}])[0]
        my_pts = foe_pts = None
        n_per = reg_periods
        for hc in hdr_comp.get("competitors", []):
            sc = parse_int(hc.get("score"))
            ls = hc.get("linescores") or []
            if ls:
                n_per = max(n_per, len(ls))
            if str((hc.get("team") or {}).get("id") or "") == str(opp_id):
                my_pts = sc
            else:
                foe_pts = sc

        box = summ.get("boxscore") or {}
        for tb in box.get("teams", []):
            tid = str((tb.get("team") or {}).get("id") or "")
            tbox = _bb_extract_team_box(tb.get("statistics", []), my_pts if tid == str(opp_id) else foe_pts, n_per, reg_periods)
            if tid == str(opp_id):
                team_game_stats.append(tbox)
            else:
                opp_game_stats.append(tbox)

        for pb in box.get("players", []):
            tid = str((pb.get("team") or {}).get("id") or "")
            if tid != str(opp_id):
                continue
            for cat in pb.get("statistics", []):
                keys = cat.get("keys", [])
                for arow in cat.get("athletes", []):
                    if arow.get("didNotPlay"):
                        continue
                    ath = arow.get("athlete") or {}
                    aid = str(ath.get("id") or "")
                    aname = ath.get("displayName") or ath.get("shortName") or ""
                    raw_stats = arow.get("stats", [])
                    if not aid or not aname or not raw_stats:
                        continue
                    smap = dict(zip(keys, raw_stats))
                    mins = parse_float(smap.get("minutes"), 0.0) or 0.0
                    pts = parse_int(smap.get("points"), 0) or 0
                    fgm, fga = parse_pair(smap.get("fieldGoalsMade-fieldGoalsAttempted"), "-/")
                    fg3m, fg3a = parse_pair(smap.get("threePointFieldGoalsMade-threePointFieldGoalsAttempted"), "-/")
                    ftm, fta = parse_pair(smap.get("freeThrowsMade-freeThrowsAttempted"), "-/")
                    orb = parse_int(smap.get("offensiveRebounds"), 0) or 0
                    drb = parse_int(smap.get("defensiveRebounds"), 0) or 0
                    reb = parse_int(smap.get("rebounds"), orb + drb) or 0
                    ast = parse_int(smap.get("assists"), 0) or 0
                    tov = parse_int(smap.get("turnovers"), 0) or 0
                    stl = parse_int(smap.get("steals"), 0) or 0
                    blk = parse_int(smap.get("blocks"), 0) or 0
                    pf = parse_int(smap.get("fouls"), 0) or 0
                    starter = bool(arow.get("starter"))
                    if mins == 0 and pts == 0 and (fga or 0) == 0 and reb == 0 and ast == 0 and pf == 0:
                        continue

                    bio = roster_by_id.get(aid, {})
                    hs = bio.get("headshot") or upgrade_headshot_url((ath.get("headshot") or {}).get("href"))
                    if aid not in players_map:
                        players_map[aid] = {
                            "id": aid,
                            "name": bio.get("name") or aname,
                            "jersey": bio.get("jersey") or str(ath.get("jersey") or ""),
                            "position": bio.get("position") or (ath.get("position") or {}).get("abbreviation") or "",
                            "year": bio.get("year") or "",
                            "height": bio.get("height") or "",
                            "weight": bio.get("weight") or "",
                            "headshot": hs,
                            "gp": 0,
                            "gs": 0,
                            "min": 0.0,
                            "pts": 0,
                            "fgm": 0,
                            "fga": 0,
                            "fg3m": 0,
                            "fg3a": 0,
                            "ftm": 0,
                            "fta": 0,
                            "orb": 0,
                            "drb": 0,
                            "reb": 0,
                            "ast": 0,
                            "tov": 0,
                            "stl": 0,
                            "blk": 0,
                            "pf": 0,
                        }
                    p = players_map[aid]
                    if not p.get("headshot") and hs:
                        p["headshot"] = hs
                    p["gp"] += 1
                    p["gs"] += 1 if starter else 0
                    p["min"] = round(p["min"] + mins, 1)
                    p["pts"] += pts
                    p["fgm"] += fgm or 0
                    p["fga"] += fga or 0
                    p["fg3m"] += fg3m or 0
                    p["fg3a"] += fg3a or 0
                    p["ftm"] += ftm or 0
                    p["fta"] += fta or 0
                    p["orb"] += orb
                    p["drb"] += drb
                    p["reb"] += reb
                    p["ast"] += ast
                    p["tov"] += tov
                    p["stl"] += stl
                    p["blk"] += blk
                    p["pf"] += pf

    def _agg_bb(rows: list[dict[str, Any]]) -> dict[str, Any]:
        n = len(rows)
        if n == 0:
            return {}
        sum_keys = [
            "points", "fgm", "fga", "fg3m", "fg3a", "ftm", "fta", "orb", "drb", "reb",
            "ast", "tov", "stl", "blk", "pf", "pointsInPaint", "fastBreakPoints", "turnoverPoints", "minutes",
        ]
        tot: dict[str, Any] = {"gamesWithStats": n}
        for k in sum_keys:
            vals = [x[k] for x in rows if x.get(k) is not None]
            tot[k] = sum(vals) if vals else None
        tot["fgPct"] = safe_div(tot.get("fgm"), tot.get("fga"), 4)
        tot["fg3Pct"] = safe_div(tot.get("fg3m"), tot.get("fg3a"), 4)
        tot["ftPct"] = safe_div(tot.get("ftm"), tot.get("fta"), 4)
        tot["ppg"] = safe_div(tot.get("points"), n, 1)
        tot["rpg"] = safe_div(tot.get("reb"), n, 1)
        tot["apg"] = safe_div(tot.get("ast"), n, 1)
        return tot

    players = list(players_map.values())
    for p in players:
        gp = max(1, p["gp"])
        p["ppg"] = round(p["pts"] / gp, 1)
        p["rpg"] = round(p["reb"] / gp, 1)
        p["apg"] = round(p["ast"] / gp, 1)
        p["fgPct"] = safe_div(p["fgm"], p["fga"], 4)
        p["fg3Pct"] = safe_div(p["fg3m"], p["fg3a"], 4)
        p["ftPct"] = safe_div(p["ftm"], p["fta"], 4)
    players.sort(key=lambda p: (p["pts"], p["min"]), reverse=True)
    _apply_school_headshots(sport_key, opp_id, team_info.get("name", ""), season_label, players, sources, use_cache=use_cache)

    team_info["teamStats"] = _agg_bb(team_game_stats)
    team_info["oppAllowedStats"] = _agg_bb(opp_game_stats)
    team_info["players"] = players
    return team_info, sources


def _decode_nuxt_array(raw: list[Any], idx: int, depth: int = 0) -> Any:
    if depth > 6:
        return None
    v = raw[idx] if isinstance(idx, int) and 0 <= idx < len(raw) else idx
    if isinstance(v, list):
        if len(v) == 2 and v[0] in ("Reactive", "ShallowReactive", "Ref") and isinstance(v[1], int):
            return _decode_nuxt_array(raw, v[1], depth + 1)
        return [_decode_nuxt_array(raw, x, depth + 1) if isinstance(x, int) else x for x in v]
    if isinstance(v, dict):
        return {k: (_decode_nuxt_array(raw, val, depth + 1) if isinstance(val, int) else val) for k, val in v.items()}
    return v


def _scout_wvb_opponent(
    opp_id: str,
    season: str,
    use_cache: bool = False,
) -> tuple[dict[str, Any], list[str]]:
    """Build complete WVB opponent scouting package combining ESPN schedule + Sidearm NextGen stats/roster (e.g. GoJacks)."""
    espn_path = ESPN_PATHS["wvb"]
    team_info, _completed_ids, sources = _fetch_espn_opponent_base(espn_path, opp_id, season, use_cache=use_cache)

    domain_info = WVB_SIDEARM_DOMAINS.get(str(opp_id))
    if not domain_info:
        team_info["teamStats"] = {}
        team_info["oppAllowedStats"] = {}
        team_info["players"] = []
        return team_info, sources

    base_url, brand_color, conf_name = domain_info
    if team_info["color"] == "#334155":
        team_info["color"] = brand_color
    if not team_info["conference"]:
        team_info["conference"] = conf_name

    # 1. Fetch Sidearm roster for bio (position, year, height, hometown)
    roster_map: dict[str, dict[str, Any]] = {}
    rurl = f"{base_url}/sports/womens-volleyball/roster/{season}"
    try:
        r_html = fetch_text(rurl, use_cache=use_cache, timeout=20)
        sources.append(rurl)
        rtables = parse_sidearm_tables(r_html)
        for t in rtables:
            if not t["rows"]:
                continue
            hdr = [c.lower() for c in t["rows"][0]]
            if "name" in hdr and any(h.startswith("pos") for h in hdr):
                idx_num = next((i for i, h in enumerate(hdr) if h in ("#", "no.", "no")), -1)
                idx_name = hdr.index("name")
                idx_pos = next((i for i, h in enumerate(hdr) if h.startswith("pos")), -1)
                idx_ht = next((i for i, h in enumerate(hdr) if h.startswith("ht")), -1)
                idx_yr = next((i for i, h in enumerate(hdr) if h.startswith("yr") or "year" in h or "class" in h), -1)
                idx_home = next((i for i, h in enumerate(hdr) if "hometown" in h), -1)
                for row in t["rows"][1:]:
                    if len(row) <= idx_name:
                        continue
                    nm = row[idx_name].strip()
                    if not nm:
                        continue
                    roster_map[norm_key(nm)] = {
                        "name": nm,
                        "jersey": row[idx_num].strip() if 0 <= idx_num < len(row) else "",
                        "position": row[idx_pos].strip() if 0 <= idx_pos < len(row) else "",
                        "height": row[idx_ht].strip() if 0 <= idx_ht < len(row) else "",
                        "year": row[idx_yr].strip() if 0 <= idx_yr < len(row) else "",
                        "hometown": row[idx_home].strip() if 0 <= idx_home < len(row) else "",
                    }
                break
    except Exception:
        pass

    # 2. Fetch Sidearm cumulative stats (NUXT JSON + HTML tables)
    surl = f"{base_url}/sports/womens-volleyball/stats/{season}"
    team_stats: dict[str, Any] = {}
    opp_allowed: dict[str, Any] = {}
    players: list[dict[str, Any]] = []

    try:
        s_html = fetch_text(surl, use_cache=use_cache, timeout=20)
        sources.append(surl)
        tables = parse_sidearm_tables(s_html)

        # Parse Match-by-Match table (T2 on Sidearm NextGen) for team & opponent totals + exact sets/matches
        for t in tables:
            rows = t.get("rows", [])
            if len(rows) < 5:
                continue
            hdr = [c.lower() for c in rows[0]]
            if hdr[:4] == ["date", "opponent", "w/l", "sp"]:
                match_rows = [r for r in rows[1:] if len(r) >= 19 and parse_mdy_to_iso_date(r[0])]
                footer_rows = [r for r in rows[1:] if len(r) >= 19 and not parse_mdy_to_iso_date(r[0])]
                opp_row = next((r for r in footer_rows if r and r[0].lower().startswith("opponent")), None)
                tot_row = next(
                    (
                        r
                        for r in footer_rows
                        if r and not r[0].lower().startswith("opponent") and r[0].strip() != ""
                    ),
                    None,
                )

                sets_won = 0
                sets_lost = 0
                conf_w = 0
                conf_l = 0
                for mr in match_rows:
                    wl = mr[2].strip().upper()
                    sp_m = parse_int(mr[3], 3) or 3
                    if wl == "W":
                        sets_won += 3
                        sets_lost += max(0, sp_m - 3)
                    elif wl == "L":
                        sets_lost += 3
                        sets_won += max(0, sp_m - 3)
                    iso_d = parse_mdy_to_iso_date(mr[0]) or ""
                    opp_lbl = norm_key(mr[1])
                    is_summit = any(
                        tok in opp_lbl
                        for tok in (
                            "south dakota",
                            "north dakota",
                            "omaha",
                            "denver",
                            "oral roberts",
                            "kansas city",
                            "umkc",
                            "st thomas",
                            "thomas",
                        )
                    )
                    if is_summit and iso_d < f"{season}-11-20":
                        if wl == "W":
                            conf_w += 1
                        elif wl == "L":
                            conf_l += 1

                def _from_mbm_summary(
                    row: list[str] | None, n_matches: int, sw: int | None, sl: int | None
                ) -> dict[str, Any]:
                    if not row or len(row) < 19:
                        return {}
                    sp = parse_int(row[3], 0) or 0
                    k = parse_int(row[4], 0) or 0
                    e = parse_int(row[5], 0) or 0
                    ta = parse_int(row[6], 0) or 0
                    pct = parse_float(row[7], safe_div(k - e, ta, 3) or 0.0) or 0.0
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
                    sp_d = sp or 1
                    return {
                        "matchesWithStats": n_matches,
                        "setsWon": sw,
                        "setsLost": sl,
                        "setsPlayed": sp,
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
                        "killsPerSet": round(k / sp_d, 2),
                        "assistsPerSet": round(ast / sp_d, 2),
                        "acesPerSet": round(sa / sp_d, 2),
                        "digsPerSet": round(digs / sp_d, 2),
                        "blocksPerSet": round(tb / sp_d, 2),
                    }

                n_m = len(match_rows)
                if tot_row:
                    team_stats = _from_mbm_summary(tot_row, n_m, sets_won, sets_lost)
                if opp_row:
                    opp_allowed = _from_mbm_summary(opp_row, n_m, sets_lost, sets_won)
                if conf_w + conf_l > 0 and team_info["record"]["conferenceWins"] == 0 and team_info["record"]["conferenceLosses"] == 0:
                    team_info["record"]["conferenceWins"] = conf_w
                    team_info["record"]["conferenceLosses"] = conf_l
                break

        # Parse full individual player offensive + defensive stats + headshots from __NUXT_DATA__
        m_nuxt = re.search(r'<script[^>]*id="__NUXT_DATA__"[^>]*>(.*?)</script>', s_html, re.S)
        if m_nuxt:
            raw = json.loads(m_nuxt.group(1))
            seen_names: set[str] = set()
            for i, v in enumerate(raw):
                if isinstance(v, dict) and "playerName" in v and "attackStats" in v and "defenseStats" in v:
                    obj = _decode_nuxt_array(raw, i)
                    if not isinstance(obj, dict) or obj.get("isAFooterStat"):
                        continue
                    raw_nm = str(obj.get("playerName") or "").strip()
                    if not raw_nm or raw_nm.lower() in ("team", "totals", "total", "opponents"):
                        continue
                    clean_nm = clean_sidearm_player_name(raw_nm)
                    nk = norm_key(clean_nm)
                    if not nk or nk in seen_names:
                        continue
                    seen_names.add(nk)

                    jersey = str(obj.get("playerUniform") or "").strip()
                    bio = lookup_roster_bio(roster_map, clean_nm, jersey)
                    att = obj.get("attackStats") or {}
                    st_ = obj.get("setStats") or {}
                    srv = obj.get("serveStats") or {}
                    dfn = obj.get("defenseStats") or {}
                    blk = obj.get("blockStats") or {}
                    misc = obj.get("miscStats") or {}

                    sp = parse_int(obj.get("setsPlayed"), 0) or 0
                    mp = parse_int(obj.get("gamesPlayed"), 0) or 0
                    ms = parse_int(obj.get("gamesStarted"), 0) or 0
                    kills = parse_int(att.get("kills"), 0) or 0
                    errors = parse_int(att.get("errors"), 0) or 0
                    ta = parse_int(att.get("totalAttempts"), 0) or 0
                    hit_pct = round(parse_float(att.get("hittingPercentage"), safe_div(kills - errors, ta, 3) or 0.0) or 0.0, 3)
                    assists = parse_int(st_.get("assists"), 0) or 0
                    aces = parse_int(srv.get("serviceAces"), 0) or 0
                    se = parse_int(srv.get("serviceErrors"), 0) or 0
                    digs = parse_int(dfn.get("digs"), 0) or 0
                    re_e = parse_int(dfn.get("receptionErrors"), 0) or 0
                    bs = parse_int(blk.get("solos"), 0) or 0
                    ba = parse_int(blk.get("assists"), 0) or 0
                    be = parse_int(blk.get("errors"), 0) or 0
                    tb = round(parse_float(blk.get("totalBlocks"), bs + 0.5 * ba) or 0.0, 1)
                    bhe = parse_int(misc.get("ballHandlingErrors"), 0) or 0
                    pts = round(parse_float(misc.get("points"), kills + aces + tb) or (kills + aces + tb), 1)
                    img_url = upgrade_headshot_url(obj.get("playerImageUrl"), base_url=base_url, width=300)

                    players.append(
                        {
                            "id": f"wvb-opp-{opp_id}-{jersey or 'x'}-{nk.replace(' ', '-')}",
                            "name": bio.get("name") or clean_nm,
                            "jersey": jersey or bio.get("jersey") or "",
                            "position": bio.get("position") or "",
                            "year": bio.get("year") or "",
                            "height": bio.get("height") or "",
                            "hometown": bio.get("hometown") or "",
                            "headshot": img_url,
                            "gp": mp,
                            "gs": ms,
                            "mp": mp,
                            "ms": ms,
                            "sp": sp,
                            "kills": kills,
                            "errors": errors,
                            "ta": ta,
                            "hitPct": hit_pct,
                            "assists": assists,
                            "aces": aces,
                            "se": se,
                            "re": re_e,
                            "digs": digs,
                            "bs": bs,
                            "ba": ba,
                            "be": be,
                            "totalBlocks": tb,
                            "bhe": bhe,
                            "points": pts,
                        }
                    )
    except Exception:
        pass

    players.sort(key=lambda p: (p["points"], p["kills"], p["digs"], p["assists"]), reverse=True)
    _apply_school_headshots("wvb", opp_id, team_info.get("name", ""), season, players, sources, use_cache=use_cache)
    team_info["teamStats"] = team_stats
    team_info["oppAllowedStats"] = opp_allowed
    team_info["players"] = players
    return team_info, sources


def _scout_wsoc_opponent(
    opp_id: str,
    opp_name: str,
    season: str,
    use_cache: bool = False,
) -> tuple[dict[str, Any], list[str]]:
    """Build complete Women's Soccer opponent scouting package (school-site stats & headshots + ESPN metadata)."""
    espn_path = ESPN_PATHS["wsoc"]
    team_info, _completed_ids, sources = _fetch_espn_opponent_base(espn_path, opp_id, season, use_cache=use_cache)

    dom_info = _lookup_school_domain(opp_id, opp_name or team_info.get("name", ""))
    if not dom_info:
        team_info["teamStats"] = {}
        team_info["oppAllowedStats"] = {}
        team_info["players"] = []
        return team_info, sources

    base_url, brand_color, conf_name = dom_info
    if team_info["color"] in ("#334155", "#FFD100", "#ffd100", "#FFFFFF", "#ffffff"):
        team_info["color"] = brand_color
    if not team_info["conference"]:
        team_info["conference"] = conf_name

    # 1. Official school athletics roster (direct remote headshots + bios)
    roster_map, r_src = resolve_school_roster_headshots(base_url, "womens-soccer", season, use_cache=use_cache)
    if r_src and r_src not in sources:
        sources.append(r_src)

    # 2. Official school athletics cumulative stats (Overall Team Stats, Game-by-Game Results, Nuxt + HTML Player/GK Stats)
    surl = f"{base_url}/sports/womens-soccer/stats/{season}"
    team_stats: dict[str, Any] = {}
    opp_allowed: dict[str, Any] = {}
    players_by_key: dict[str, dict[str, Any]] = {}

    def _wsoc_opp_abbr(name_raw: str) -> str:
        nk = norm_key(name_raw)
        known = {
            "south dakota state": "SDST",
            "south dakota": "SDAK",
            "north dakota state": "NDSU",
            "north dakota": "UND",
            "omaha": "OMA",
            "thomas": "STMN",
            "denver": "DEN",
            "oral roberts": "ORU",
            "kansas city": "KC",
            "drake": "DRKE",
            "creighton": "CREI",
            "nebraska": "NEB",
            "northern iowa": "UNI",
        }
        for k, abbr in known.items():
            if k in nk:
                if k == "south dakota" and "state" in nk:
                    continue
                if k == "north dakota" and "state" in nk:
                    continue
                return abbr
        return re.sub(r"[^A-Z]", "", name_raw.upper())[:4]

    try:
        s_html = fetch_text(surl, use_cache=use_cache, timeout=20)
        sources.append(surl)
        tables = parse_sidearm_tables(s_html)

        # 2a. Parse Game-by-Game Results table for W-L-T, Conf W-L-T, Home/Away W-L-T, Streak, Recent 5 Form, Shutouts
        wins = losses = ties = 0
        cw = cl = ct = 0
        hw = hl = ht = 0
        aw = al = at = 0
        shutouts_for = 0
        shutouts_against = 0
        results_seq: list[str] = []
        recent_all: list[dict[str, Any]] = []
        matches_count = 0

        for t in tables:
            rows = t.get("rows", [])
            if len(rows) < 3:
                continue
            hdr = [c.strip().lower() for c in rows[0]]
            if hdr[:4] == ["date", "opponent", "w/l", "score"]:
                prev_conf = (0, 0, 0)
                for r in rows[1:]:
                    if len(r) < 6 or not parse_mdy_to_iso_date(r[0]):
                        continue
                    iso_d = parse_mdy_to_iso_date(r[0]) or ""
                    raw_opp = r[1].strip()
                    if raw_opp.lower().startswith("at "):
                        loc = "away"
                        opp_lbl = raw_opp[3:].strip()
                    elif raw_opp.lower().startswith("vs "):
                        loc = "home"
                        opp_lbl = raw_opp[3:].strip()
                    else:
                        loc = "home"
                        opp_lbl = raw_opp
                    wl = r[2].strip().upper()
                    if wl == "D":
                        wl = "T"
                    my_sc, foe_sc = parse_pair(r[3], "-")
                    if my_sc is None or foe_sc is None:
                        continue
                    matches_count += 1
                    results_seq.append(wl)
                    if foe_sc == 0:
                        shutouts_for += 1
                    if my_sc == 0:
                        shutouts_against += 1

                    # Track conference W-L-T from Conference column
                    m_c = re.search(r"(\d+)-(\d+)-(\d+)", r[5] if len(r) > 5 else "")
                    is_conf_m = False
                    if m_c:
                        cur_c = (int(m_c.group(1)), int(m_c.group(2)), int(m_c.group(3)))
                        if cur_c != prev_conf:
                            is_conf_m = True
                            prev_conf = cur_c

                    if wl == "W":
                        wins += 1
                        if is_conf_m:
                            cw += 1
                        if loc == "home":
                            hw += 1
                        elif loc == "away":
                            aw += 1
                    elif wl == "L":
                        losses += 1
                        if is_conf_m:
                            cl += 1
                        if loc == "home":
                            hl += 1
                        elif loc == "away":
                            al += 1
                    elif wl == "T":
                        ties += 1
                        if is_conf_m:
                            ct += 1
                        if loc == "home":
                            ht += 1
                        elif loc == "away":
                            at += 1

                    recent_all.append(
                        {
                            "date": iso_d,
                            "opponent": opp_lbl,
                            "opponentAbbr": _wsoc_opp_abbr(opp_lbl),
                            "result": wl,
                            "theirScore": my_sc,
                            "oppScore": foe_sc,
                            "location": loc,
                        }
                    )

                if matches_count > 0:
                    recent_all.sort(key=lambda x: x["date"])
                    team_info["record"] = {
                        "wins": wins,
                        "losses": losses,
                        "ties": ties,
                        "conferenceWins": cw,
                        "conferenceLosses": cl,
                        "conferenceTies": ct,
                        "conferencePoints": 3 * cw + ct,
                        "homeRecord": f"{hw}-{hl}" + (f"-{ht}" if ht else ""),
                        "awayRecord": f"{aw}-{al}" + (f"-{at}" if at else ""),
                        "streak": _compute_streak(results_seq),
                    }
                    team_info["recentForm"] = recent_all[-5:]
                break

        # 2b. Parse Overall Team Statistics table (Goals, Shots, SOG, Assists, Saves, Fouls, Corners, Cards, PK)
        for t in tables:
            rows = t.get("rows", [])
            if len(rows) < 10:
                continue
            hdr = [c.strip().lower() for c in rows[0]]
            if len(hdr) >= 3 and "opponents" in hdr[2]:
                stat_rows: dict[str, tuple[str, str]] = {}
                for r in rows[1:]:
                    if len(r) >= 3:
                        stat_rows[r[0].strip().lower()] = (r[1].strip(), r[2].strip())

                def _get_stat_pair(prefix: str) -> tuple[str, str]:
                    for k, v in stat_rows.items():
                        if k == prefix or k.startswith(prefix + " "):
                            return v
                    return ("", "")

                n_m = matches_count or max(1, wins + losses + ties)
                g_u, g_o = _get_stat_pair("goals")
                sh_u, sh_o = _get_stat_pair("shots")
                sog_u, sog_o = _get_stat_pair("shots on goal")
                yc_u, yc_o = _get_stat_pair("yellow cards")
                rc_u, rc_o = _get_stat_pair("red cards")
                a_u, a_o = _get_stat_pair("assists")
                sv_u, sv_o = _get_stat_pair("saves")
                f_u, f_o = _get_stat_pair("fouls")
                ck_u, ck_o = _get_stat_pair("corner kicks")
                pk_u, pk_o = _get_stat_pair("penalty kicks:")

                def _build_opp_soccer_totals(
                    g_s: str,
                    ga_s: str,
                    sh_s: str,
                    sog_s: str,
                    yc_s: str,
                    rc_s: str,
                    a_s: str,
                    sv_s: str,
                    f_s: str,
                    ck_s: str,
                    pk_s: str,
                    sho_n: int,
                ) -> dict[str, Any]:
                    goals_v = parse_int(g_s, 0) or 0
                    ga_v = parse_int(ga_s, 0) or 0
                    shots_v = parse_int(sh_s, 0) or 0
                    sog_v = parse_pair(sog_s, "-")[0] if "-" in sog_s else (parse_int(sog_s, 0) or 0)
                    assists_v = parse_int(a_s, 0) or 0
                    saves_v = parse_int(sv_s, 0) or 0
                    fouls_v = parse_int(f_s, 0) or 0
                    corners_v = parse_int(ck_s, 0) or 0
                    yc_v = parse_int(yc_s, 0) or 0
                    rc_v = parse_int(rc_s, 0) or 0
                    pkg_v, pka_v = parse_pair(pk_s, "-")
                    return {
                        "matchesWithStats": n_m,
                        "goals": goals_v,
                        "goalsAllowed": ga_v,
                        "assists": assists_v,
                        "points": 2 * goals_v + assists_v,
                        "shots": shots_v,
                        "shotsOnGoal": sog_v or 0,
                        "shotPct": safe_div(goals_v, shots_v, 3),
                        "sogPct": safe_div(sog_v, shots_v, 3),
                        "saves": saves_v,
                        "savePct": safe_div(saves_v, saves_v + ga_v, 3),
                        "corners": corners_v,
                        "fouls": fouls_v,
                        "yellowCards": yc_v,
                        "redCards": rc_v,
                        "penaltyGoals": pkg_v or 0,
                        "penaltyAtt": pka_v or 0,
                        "shutouts": sho_n,
                        "goalsPerMatch": round(goals_v / n_m, 2),
                        "gaa": round(ga_v / n_m, 2),
                        "shotsPerMatch": round(shots_v / n_m, 1),
                        "sogPerMatch": round((sog_v or 0) / n_m, 1),
                        "cornersPerMatch": round(corners_v / n_m, 1),
                        "savesPerMatch": round(saves_v / n_m, 1),
                        "foulsPerMatch": round(fouls_v / n_m, 1),
                        "cleanSheetPct": round(sho_n / n_m, 3),
                    }

                team_stats = _build_opp_soccer_totals(
                    g_u, g_o, sh_u, sog_u, yc_u, rc_u, a_u, sv_u, f_u, ck_u, pk_u, shutouts_for
                )
                opp_allowed = _build_opp_soccer_totals(
                    g_o, g_u, sh_o, sog_o, yc_o, rc_o, a_o, sv_o, f_o, ck_o, pk_o, shutouts_against
                )
                break

        # 2c. Parse individual outfield + goalkeeper stats from __NUXT_DATA__ (Sidearm NextGen)
        m_nuxt = re.search(r'<script[^>]*id="__NUXT_DATA__"[^>]*>(.*?)</script>', s_html, re.S)
        if m_nuxt:
            raw = json.loads(m_nuxt.group(1))
            for i, v in enumerate(raw):
                if not isinstance(v, dict) or "playerName" not in v:
                    continue
                # Individual Outfield object
                if "shotsOnGoal" in v and "goals" in v and "minutesPlayed" in v:
                    obj = decode_nuxt_value(raw, i)
                    if not isinstance(obj, dict) or obj.get("isAFooterStat"):
                        continue
                    raw_nm = str(obj.get("playerName") or "").strip()
                    if not raw_nm or raw_nm.lower() in ("team", "totals", "total", "opponents"):
                        continue
                    clean_nm = clean_sidearm_player_name(raw_nm)
                    nk = norm_key(clean_nm)
                    if not nk:
                        continue
                    gp = parse_int(obj.get("gamesPlayed"), 0) or 0
                    # Keep overall stats (highest GP) rather than conference-only duplicate
                    if nk in players_by_key and gp <= players_by_key[nk]["gp"]:
                        continue
                    jersey = str(obj.get("playerUniform") or "").strip()
                    bio = lookup_roster_bio(roster_map, clean_nm, jersey)
                    gs = parse_int(obj.get("gamesStarted"), 0) or 0
                    mins = parse_int(obj.get("minutesPlayed"), 0) or 0
                    goals = parse_int(obj.get("goals"), 0) or 0
                    assists = parse_int(obj.get("assists"), 0) or 0
                    pts = parse_int(obj.get("points"), 2 * goals + assists) or 0
                    shots = parse_int(obj.get("shots"), 0) or 0
                    sog = parse_int(obj.get("shotsOnGoal"), 0) or 0
                    gwg = parse_int(obj.get("gameWinners"), 0) or 0
                    yc, rc = parse_pair(obj.get("yellowCardsRedCards"), "-")
                    pkg, pka = parse_pair(obj.get("penaltyKicksAndAttempts"), "-")
                    img_url = bio.get("headshot") or upgrade_headshot_url(obj.get("playerImageUrl"), base_url=base_url)
                    pos = (bio.get("position") or "").upper()
                    existing_gk = players_by_key[nk].get("gk") if nk in players_by_key else None
                    players_by_key[nk] = {
                        "id": f"wsoc-opp-{opp_id}-{jersey or 'x'}-{nk.replace(' ', '-')}",
                        "name": bio.get("name") or clean_nm,
                        "jersey": jersey or bio.get("jersey") or "",
                        "position": pos,
                        "year": bio.get("year") or "",
                        "height": bio.get("height") or "",
                        "hometown": bio.get("hometown") or "",
                        "headshot": img_url,
                        "isGoalkeeper": pos == "GK" or existing_gk is not None,
                        "gp": gp,
                        "gs": gs,
                        "minutes": mins,
                        "goals": goals,
                        "assists": assists,
                        "points": pts,
                        "shots": shots,
                        "shotsOnGoal": sog,
                        "shotPct": round(parse_float(obj.get("shotPercentage"), safe_div(goals, shots, 3) or 0.0) or 0.0, 3),
                        "sogPct": round(parse_float(obj.get("shotsOnGoalPercentage"), safe_div(sog, shots, 3) or 0.0) or 0.0, 3),
                        "gwg": gwg,
                        "yellowCards": yc or 0,
                        "redCards": rc or 0,
                        "pkGoals": pkg or 0,
                        "pkAtt": pka or 0,
                        "gk": existing_gk,
                    }
                # Individual Goalkeeper object
                elif "goalsAllowed" in v and "saves" in v and "shotsFaced" in v:
                    obj = decode_nuxt_value(raw, i)
                    if not isinstance(obj, dict) or obj.get("isAFooterStat"):
                        continue
                    raw_nm = str(obj.get("playerName") or "").strip()
                    if not raw_nm or raw_nm.lower() in ("team", "totals", "total", "opponents"):
                        continue
                    clean_nm = clean_sidearm_player_name(raw_nm)
                    nk = norm_key(clean_nm)
                    if not nk:
                        continue
                    gk_gp = parse_int(obj.get("gamesPlayed"), 0) or 0
                    existing = players_by_key.get(nk)
                    if existing and existing.get("gk") and gk_gp <= existing["gk"]["gp"]:
                        continue
                    jersey = str(obj.get("playerUniform") or "").strip()
                    bio = lookup_roster_bio(roster_map, clean_nm, jersey)
                    min_disp = str(obj.get("minutesPlayed") or "").strip()
                    secs = parse_mmss(min_disp)
                    gk_min = int(round(secs / 60.0)) if secs is not None else (parse_int(min_disp, 0) or 0)
                    ga = parse_int(obj.get("goalsAllowed"), 0) or 0
                    sv = parse_int(obj.get("saves"), 0) or 0
                    img_url = bio.get("headshot") or upgrade_headshot_url(obj.get("playerImageUrl"), base_url=base_url)
                    gk_obj = {
                        "gp": gk_gp,
                        "gs": parse_int(obj.get("gamesStarted"), 0) or 0,
                        "minutes": gk_min,
                        "minutesDisplay": min_disp,
                        "goalsAllowed": ga,
                        "gaa": round(parse_float(obj.get("goalsAgainstAverage"), 0.0) or 0.0, 2),
                        "saves": sv,
                        "savePct": round(parse_float(obj.get("savesPercentage"), safe_div(sv, sv + ga, 3) or 0.0) or 0.0, 3),
                        "wins": parse_int(obj.get("wins"), 0) or 0,
                        "losses": parse_int(obj.get("losses"), 0) or 0,
                        "ties": parse_int(obj.get("ties"), 0) or 0,
                        "shutouts": parse_int(obj.get("shutouts"), 0) or 0,
                        "combinedShutouts": parse_int(obj.get("combinedShutouts"), 0) or 0,
                        "shotsFaced": parse_int(obj.get("shotsFaced"), 0) or 0,
                    }
                    if existing is None:
                        players_by_key[nk] = {
                            "id": f"wsoc-opp-{opp_id}-{jersey or 'x'}-{nk.replace(' ', '-')}",
                            "name": bio.get("name") or clean_nm,
                            "jersey": jersey or bio.get("jersey") or "",
                            "position": "GK",
                            "year": bio.get("year") or "",
                            "height": bio.get("height") or "",
                            "hometown": bio.get("hometown") or "",
                            "headshot": img_url,
                            "isGoalkeeper": True,
                            "gp": gk_gp,
                            "gs": gk_obj["gs"],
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
                            "gk": gk_obj,
                        }
                    else:
                        existing["isGoalkeeper"] = True
                        if not existing.get("position"):
                            existing["position"] = "GK"
                        if not existing.get("headshot") and img_url:
                            existing["headshot"] = img_url
                        existing["gk"] = gk_obj
                        if gk_gp > existing["gp"]:
                            existing["gp"] = gk_gp
                        if gk_min > existing["minutes"]:
                            existing["minutes"] = gk_min
    except Exception:
        pass

    players = list(players_by_key.values())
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
    team_info["teamStats"] = team_stats
    team_info["oppAllowedStats"] = opp_allowed
    team_info["players"] = players
    return team_info, sources


def build_next_game_scouting(
    sport_key: str,
    dataset: dict[str, Any],
    *,
    use_cache: bool = False,
) -> tuple[dict[str, Any] | None, list[str]]:
    """Build the full `nextGame` competitive intelligence object for a sport dataset."""
    target_game, mode, mode_label = _select_target_game(sport_key, dataset)
    if not target_game:
        return None, []

    default_season = dataset.get("defaultSeason") or ""
    opp = target_game.get("opponent") or {}
    opp_id = str(opp.get("id") or "")
    opp_name = opp.get("name") or "Opponent"

    espn_path = ESPN_PATHS[sport_key]
    event_meta = (
        _fetch_upcoming_event_meta(espn_path, str(target_game.get("id") or ""), use_cache=use_cache)
        if mode == "upcoming"
        else {"broadcast": "", "venue": target_game.get("venue") or "", "odds": None, "espnPredictor": None, "notes": []}
    )

    if sport_key == "football":
        opponent_obj, sources = _scout_football_opponent(opp_id, default_season, use_cache=use_cache)
    elif sport_key in ("mbb", "wbb"):
        opponent_obj, sources = _scout_basketball_opponent(sport_key, opp_id, default_season, use_cache=use_cache)
    elif sport_key == "wvb":
        opponent_obj, sources = _scout_wvb_opponent(opp_id, default_season, use_cache=use_cache)
    elif sport_key == "wsoc":
        opponent_obj, sources = _scout_wsoc_opponent(opp_id, opp_name, default_season, use_cache=use_cache)
    else:
        return None, []

    # Preserve fallback opponent identifiers if ESPN team endpoint omitted any
    if not opponent_obj.get("name"):
        opponent_obj["name"] = opp_name
    if not opponent_obj.get("shortName"):
        opponent_obj["shortName"] = opp.get("shortName") or opp_name
    if not opponent_obj.get("abbreviation"):
        opponent_obj["abbreviation"] = opp.get("abbreviation") or ""
    if not opponent_obj.get("logo") and opp.get("logo"):
        opponent_obj["logo"] = opp["logo"]
    if opponent_obj.get("rank") is None and opp.get("rank") is not None:
        opponent_obj["rank"] = opp["rank"]
    opp_rec = opponent_obj.get("record") or {}
    if (
        event_meta.get("oppConfRecord")
        and opp_rec.get("conferenceWins", 0) == 0
        and opp_rec.get("conferenceLosses", 0) == 0
    ):
        opp_rec["conferenceWins"], opp_rec["conferenceLosses"] = event_meta["oppConfRecord"]

    game_obj = {
        "id": str(target_game.get("id") or ""),
        "date": target_game.get("date") or "",
        "dateDisplay": target_game.get("dateDisplay") or (target_game.get("date") or "")[:10],
        "timeDisplay": format_ct_time(target_game.get("date") or "") if mode == "upcoming" else "Season Complete",
        "location": target_game.get("location") or "neutral",
        "venue": event_meta.get("venue") or target_game.get("venue") or "",
        "broadcast": event_meta.get("broadcast") or "",
        "isConference": bool(target_game.get("isConference")),
        "isPostseason": bool(target_game.get("isPostseason")),
        "mode": mode,
        "modeLabel": mode_label,
        "odds": event_meta.get("odds"),
        "espnPredictor": event_meta.get("espnPredictor"),
    }

    h2h = _extract_head_to_head(dataset, opp_id, opponent_obj["name"])

    return (
        {
            "game": game_obj,
            "opponent": opponent_obj,
            "headToHead": h2h,
        },
        sources,
    )


def attach_next_game(
    sport_key: str,
    payload: dict[str, Any],
    *,
    use_cache: bool = False,
) -> dict[str, Any] | None:
    """Build and attach `nextGame` to both top-level `payload` and `payload['seasons'][defaultSeason]`."""
    next_game, sources = build_next_game_scouting(sport_key, payload, use_cache=use_cache)
    payload["nextGame"] = next_game
    default_season = payload.get("defaultSeason")
    if default_season and default_season in (payload.get("seasons") or {}):
        payload["seasons"][default_season]["nextGame"] = next_game
    if sources:
        existing_sources = payload.setdefault("sources", [])
        for u in sources:
            if u not in existing_sources:
                existing_sources.append(u)
    return next_game
