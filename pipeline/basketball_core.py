"""Shared NCAA Division I Basketball fetcher core for USD Men's & Women's Basketball.

Fetches full schedule, half/quarter linescores, team & opponent box scores,
and per-game + season-aggregated player box scores from ESPN's public API,
with GoYotes Sidearm roster enrichment for player class/year & height across seasons.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from typing import Any

from pipeline.common import (
    ESPN_TEAM_ID,
    PUBLIC_DATA_DIR,
    USD_LOGO,
    compute_record,
    fetch_json,
    fetch_text,
    is_conference_opponent,
    lookup_roster_bio,
    norm_key,
    parse_float,
    parse_goyotes_roster_rich,
    parse_int,
    parse_pair,
    safe_div,
    upgrade_headshot_url,
    utc_now_iso,
    write_json_atomic,
)


def _season_label_to_espn_year(season_label: str) -> int:
    """Convert '2026-27' -> 2027, or '2026' -> 2026."""
    if "-" in season_label:
        parts = season_label.split("-", 1)
        start = int(parts[0])
        return start + 1
    return int(season_label)


def _fetch_espn_roster(espn_path: str, use_cache: bool = False) -> dict[str, dict[str, Any]]:
    url = f"https://site.api.espn.com/apis/site/v2/sports/{espn_path}/teams/{ESPN_TEAM_ID}/roster"
    by_id: dict[str, dict[str, Any]] = {}
    try:
        data = fetch_json(url, use_cache=use_cache)
        for a in data.get("athletes", []):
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
                "year": exp,
                "height": a.get("displayHeight") or "",
                "weight": a.get("displayWeight") or "",
                "hometown": hometown,
                "headshot": upgrade_headshot_url((a.get("headshot") or {}).get("href")),
            }
    except Exception:
        pass
    return by_id


def _fetch_goyotes_roster(goyotes_slug: str, season_label: str, use_cache: bool = False) -> dict[str, dict[str, Any]]:
    url = f"https://goyotes.com/sports/{goyotes_slug}/roster/{season_label}"
    try:
        html = fetch_text(url, use_cache=use_cache, timeout=20)
        return parse_goyotes_roster_rich(html, base_url="https://goyotes.com")
    except Exception:
        return {}


def _extract_team_box(stats_list: list[dict[str, Any]], points: int | None, n_periods: int, reg_periods: int) -> dict[str, Any]:
    smap = {s.get("name"): s.get("displayValue") for s in stats_list}
    fgm, fga = parse_pair(smap.get("fieldGoalsMade-fieldGoalsAttempted"), "-/")
    fg3m, fg3a = parse_pair(smap.get("threePointFieldGoalsMade-threePointFieldGoalsAttempted"), "-/")
    ftm, fta = parse_pair(smap.get("freeThrowsMade-freeThrowsAttempted"), "-/")
    orb = parse_int(smap.get("offensiveRebounds"))
    drb = parse_int(smap.get("defensiveRebounds"))
    reb = parse_int(smap.get("totalRebounds"))
    if reb is None and orb is not None and drb is not None:
        reb = orb + drb
    tov = parse_int(smap.get("totalTurnovers"))
    if tov is None:
        tov = parse_int(smap.get("turnovers"))
    ot_periods = max(0, n_periods - reg_periods)
    team_minutes = 200 + ot_periods * 25

    return {
        "points": points,
        "fgm": fgm,
        "fga": fga,
        "fgPct": safe_div(fgm, fga, 4),
        "fg3m": fg3m,
        "fg3a": fg3a,
        "fg3Pct": safe_div(fg3m, fg3a, 4),
        "ftm": ftm,
        "fta": fta,
        "ftPct": safe_div(ftm, fta, 4),
        "orb": orb,
        "drb": drb,
        "reb": reb,
        "ast": parse_int(smap.get("assists")),
        "tov": tov,
        "stl": parse_int(smap.get("steals")),
        "blk": parse_int(smap.get("blocks")),
        "pf": parse_int(smap.get("fouls")),
        "pointsInPaint": parse_int(smap.get("pointsInPaint")),
        "fastBreakPoints": parse_int(smap.get("fastBreakPoints")),
        "turnoverPoints": parse_int(smap.get("turnoverPoints")),
        "largestLead": parse_int(smap.get("largestLead")),
        "leadChanges": parse_int(smap.get("leadChanges")),
        "minutes": team_minutes,
    }


def _compute_scoring_runs(
    plays: list[dict[str, Any]],
    usd_is_home: bool,
) -> tuple[int, int, list[dict[str, Any]]]:
    """Compute biggest unanswered scoring run for USD & Opp plus notable runs (>= 7 pts) from ESPN play-by-play."""
    if not plays:
        return (0, 0, [])

    prev_u = 0
    prev_o = 0
    cur_team: str | None = None
    cur_pts = 0
    start_clock = ""
    end_clock = ""
    run_period = 1
    run_end_u = 0
    run_end_o = 0

    best_u = 0
    best_o = 0
    runs: list[dict[str, Any]] = []

    def _flush() -> None:
        nonlocal best_u, best_o
        if not cur_team or cur_pts <= 0:
            return
        if cur_team == "usd":
            best_u = max(best_u, cur_pts)
        else:
            best_o = max(best_o, cur_pts)
        if cur_pts >= 7:
            runs.append(
                {
                    "team": cur_team,
                    "points": cur_pts,
                    "oppPoints": 0,
                    "period": run_period,
                    "startClock": start_clock,
                    "endClock": end_clock,
                    "usdScore": run_end_u,
                    "oppScore": run_end_o,
                }
            )

    for pl in plays:
        hs = parse_int(pl.get("homeScore"))
        aws = parse_int(pl.get("awayScore"))
        if hs is None or aws is None:
            continue
        u = hs if usd_is_home else aws
        o = aws if usd_is_home else hs
        du = u - prev_u
        do = o - prev_o
        if du <= 0 and do <= 0:
            continue
        # Guard against out-of-order play glitches
        if du < 0 or do < 0:
            prev_u, prev_o = u, o
            continue
        clk = (pl.get("clock") or {}).get("displayValue") or ""
        per = parse_int((pl.get("period") or {}).get("number"), 1) or 1
        if du > 0 and do == 0:
            if cur_team == "usd":
                cur_pts += du
                end_clock = clk
                run_end_u, run_end_o = u, o
            else:
                _flush()
                cur_team = "usd"
                cur_pts = du
                run_period = per
                start_clock = clk
                end_clock = clk
                run_end_u, run_end_o = u, o
        elif do > 0 and du == 0:
            if cur_team == "opp":
                cur_pts += do
                end_clock = clk
                run_end_u, run_end_o = u, o
            else:
                _flush()
                cur_team = "opp"
                cur_pts = do
                run_period = per
                start_clock = clk
                end_clock = clk
                run_end_u, run_end_o = u, o
        else:
            _flush()
            cur_team = None
            cur_pts = 0
        prev_u, prev_o = u, o

    _flush()
    return (best_u, best_o, runs[:12])


def _build_bb_game_leaders(
    usd_rows: list[dict[str, Any]],
    opp_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    def _side(rows: list[dict[str, Any]]) -> dict[str, Any]:
        if not rows:
            return {"points": None, "rebounds": None, "assists": None}
        pts_l = max(rows, key=lambda r: (r.get("pts", 0), r.get("reb", 0), r.get("ast", 0)))
        reb_l = max(rows, key=lambda r: (r.get("reb", 0), r.get("pts", 0)))
        ast_l = max(rows, key=lambda r: (r.get("ast", 0), r.get("pts", 0)))

        def _fmt(r: dict[str, Any] | None, val: int, disp: str) -> dict[str, Any] | None:
            if not r or val <= 0:
                return None
            return {"id": r["id"], "name": r["name"], "headshot": r.get("headshot"), "value": val, "display": disp}

        return {
            "points": _fmt(pts_l, pts_l["pts"], f"{pts_l['pts']} PTS, {pts_l['reb']} REB, {pts_l['ast']} AST"),
            "rebounds": _fmt(reb_l, reb_l["reb"], f"{reb_l['reb']} REB, {reb_l['pts']} PTS"),
            "assists": _fmt(ast_l, ast_l["ast"], f"{ast_l['ast']} AST, {ast_l['pts']} PTS"),
        }

    return {"usd": _side(usd_rows), "opp": _side(opp_rows)}


def _aggregate_team_season_stats(games: list[dict[str, Any]]) -> dict[str, Any]:
    def _agg(field: str) -> dict[str, Any]:
        completed = [g[field] for g in games if g.get("completed") and g.get(field)]
        n = len(completed)
        if n == 0:
            return {}
        sum_keys = [
            "points",
            "fgm",
            "fga",
            "fg3m",
            "fg3a",
            "ftm",
            "fta",
            "orb",
            "drb",
            "reb",
            "ast",
            "tov",
            "stl",
            "blk",
            "pf",
            "pointsInPaint",
            "fastBreakPoints",
            "turnoverPoints",
            "minutes",
        ]
        tot: dict[str, Any] = {"gamesWithStats": n}
        for k in sum_keys:
            vals = [x[k] for x in completed if x.get(k) is not None]
            tot[k] = sum(vals) if vals else None
        tot["fgPct"] = safe_div(tot.get("fgm"), tot.get("fga"), 4)
        tot["fg3Pct"] = safe_div(tot.get("fg3m"), tot.get("fg3a"), 4)
        tot["ftPct"] = safe_div(tot.get("ftm"), tot.get("fta"), 4)
        tot["ppg"] = safe_div(tot.get("points"), n, 1)
        tot["rpg"] = safe_div(tot.get("reb"), n, 1)
        tot["apg"] = safe_div(tot.get("ast"), n, 1)
        return tot

    return {"usd": _agg("teamStats"), "opp": _agg("oppStats")}


def run_basketball_fetch(
    *,
    sport_key: str,
    sport_name: str,
    espn_path: str,
    goyotes_slug: str,
    reg_periods: int,
    period_prefix: str,
    default_seasons: list[str],
    seasons: list[str] | None = None,
    use_cache: bool = False,
) -> dict[str, Any]:
    target_seasons = seasons or default_seasons
    espn_roster = _fetch_espn_roster(espn_path, use_cache=use_cache)
    seasons_data: dict[str, Any] = {}
    all_sources: list[str] = []
    all_warnings: list[str] = []

    # Pre-fetch GoYotes rosters for all default seasons so cross-season fallback works cleanly
    gy_rosters_by_season: dict[str, dict[str, Any]] = {}
    for s_lbl in set(target_seasons) | set(default_seasons):
        gy_rosters_by_season[s_lbl] = _fetch_goyotes_roster(goyotes_slug, s_lbl, use_cache=use_cache)

    for season_label in target_seasons:
        espn_year = _season_label_to_espn_year(season_label)
        sched_url = (
            f"https://site.api.espn.com/apis/site/v2/sports/{espn_path}/teams/{ESPN_TEAM_ID}/schedule?season={espn_year}"
        )
        if sched_url not in all_sources:
            all_sources.append(sched_url)
        sched = fetch_json(sched_url, use_cache=use_cache)
        events = sched.get("events", [])
        standing = (sched.get("team") or {}).get("standingSummary") if season_label == default_seasons[0] else None

        goyotes_roster = gy_rosters_by_season.get(season_label, {})
        fallback_roster: dict[str, dict[str, Any]] = {}
        for other_s, rmap in gy_rosters_by_season.items():
            if other_s != season_label:
                fallback_roster.update(rmap)
        if goyotes_roster:
            rurl = f"https://goyotes.com/sports/{goyotes_slug}/roster/{season_label}"
            if rurl not in all_sources:
                all_sources.append(rurl)

        completed_ids = [
            str(e["id"])
            for e in events
            if (e.get("competitions") or [{}])[0].get("status", {}).get("type", {}).get("completed")
        ]
        summaries: dict[str, dict[str, Any]] = {}

        def _get_summary(eid: str) -> tuple[str, dict[str, Any] | None]:
            url = f"https://site.api.espn.com/apis/site/v2/sports/{espn_path}/summary?event={eid}"
            try:
                return (eid, fetch_json(url, use_cache=use_cache))
            except Exception as exc:
                all_warnings.append(f"ESPN {sport_key} summary {eid} failed: {exc}")
                return (eid, None)

        with ThreadPoolExecutor(max_workers=8) as pool:
            for eid, sdata in pool.map(_get_summary, completed_ids):
                if sdata:
                    summaries[eid] = sdata

        players_map: dict[str, dict[str, Any]] = {}
        games: list[dict[str, Any]] = []

        for e in events:
            eid = str(e.get("id"))
            comp = (e.get("competitions") or [{}])[0]
            date_iso = e.get("date", "")
            date_display = date_iso[:10]
            completed = bool(comp.get("status", {}).get("type", {}).get("completed"))
            neutral = bool(comp.get("neutralSite"))
            venue = (comp.get("venue") or {}).get("fullName") or ""
            season_type = (e.get("seasonType") or {}).get("type")
            notes_text = " ".join(str(n.get("headline") or "") for n in (comp.get("notes") or [])).lower()
            is_tourney_note = any(
                kw in notes_text
                for kw in ("championship", "tournament", "quarterfinal", "semifinal", "final", "wnit", "wbit", "nit", "ncaa")
            )
            is_postseason = str(season_type) == "3" or is_tourney_note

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
            opp_logos = opp_team.get("logos") or []
            opp_logo = opp_logos[0].get("href") if opp_logos else (
                f"https://a.espncdn.com/i/teamlogos/ncaa/500/{opp_team.get('id')}.png" if opp_team.get("id") else None
            )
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
                is_conf = is_conference_opponent(opp_name, sport_key)

            line_scores: dict[str, Any] = {"periods": [], "usd": [], "opp": []}
            usd_stats: dict[str, Any] | None = None
            opp_stats: dict[str, Any] | None = None
            game_player_rows: list[dict[str, Any]] = []
            opp_player_rows: list[dict[str, Any]] = []
            game_details: dict[str, Any] | None = None
            attendance = parse_int(comp.get("attendance"))

            summ = summaries.get(eid)
            if summ and completed:
                hdr_comp = ((summ.get("header") or {}).get("competitions") or [{}])[0]
                hdr_notes = " ".join(str(n.get("headline") or "") for n in (hdr_comp.get("notes") or [])).lower()
                if any(kw in hdr_notes for kw in ("championship", "tournament", "quarterfinal", "semifinal", "wnit", "wbit", "nit", "ncaa")):
                    is_postseason = True
                if is_postseason:
                    is_conf = False
                elif hdr_comp.get("conferenceCompetition") is not None:
                    is_conf = bool(hdr_comp.get("conferenceCompetition"))
                if not attendance:
                    attendance = parse_int((summ.get("gameInfo") or {}).get("attendance"))

                for hc in hdr_comp.get("competitors", []):
                    ls = [parse_int(x.get("displayValue"), 0) for x in hc.get("linescores", [])]
                    if str((hc.get("team") or {}).get("id")) == ESPN_TEAM_ID:
                        line_scores["usd"] = ls
                    else:
                        line_scores["opp"] = ls
                n_per = max(len(line_scores["usd"]), len(line_scores["opp"]))
                line_scores["periods"] = [
                    f"{period_prefix}{i+1}" if i < reg_periods else f"OT{i - reg_periods + 1}"
                    for i in range(n_per)
                ]

                box = summ.get("boxscore") or {}
                for tb in box.get("teams", []):
                    tid = str((tb.get("team") or {}).get("id"))
                    if tid == ESPN_TEAM_ID:
                        usd_stats = _extract_team_box(tb.get("statistics", []), usd_score, n_per or reg_periods, reg_periods)
                    else:
                        opp_stats = _extract_team_box(tb.get("statistics", []), opp_score, n_per or reg_periods, reg_periods)

                # Player box scores for BOTH USD and Opponent
                for pb in box.get("players", []):
                    tid = str((pb.get("team") or {}).get("id"))
                    is_usd_team = tid == ESPN_TEAM_ID
                    for cat in pb.get("statistics", []):
                        keys = cat.get("keys", [])
                        for arow in cat.get("athletes", []):
                            if arow.get("didNotPlay"):
                                continue
                            ath = arow.get("athlete") or {}
                            aid = str(ath.get("id") or "")
                            aname = ath.get("displayName") or ath.get("shortName") or ""
                            if not aid or not aname:
                                continue
                            raw_stats = arow.get("stats", [])
                            if not raw_stats:
                                continue
                            smap = dict(zip(keys, raw_stats))
                            mins = parse_float(smap.get("minutes"), 0.0) or 0.0
                            pts = parse_int(smap.get("points"), 0) or 0
                            fgm, fga = parse_pair(smap.get("fieldGoalsMade-fieldGoalsAttempted"), "-/")
                            fg3m, fg3a = parse_pair(
                                smap.get("threePointFieldGoalsMade-threePointFieldGoalsAttempted"), "-/"
                            )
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

                            # Skip DNP rows with 0 min and 0 everything
                            if mins == 0 and pts == 0 and (fga or 0) == 0 and reb == 0 and ast == 0 and pf == 0:
                                continue

                            espn_box_headshot = upgrade_headshot_url((ath.get("headshot") or {}).get("href"))
                            ath_jersey = str(ath.get("jersey") or "")
                            ath_pos = (ath.get("position") or {}).get("abbreviation") or ""

                            if is_usd_team:
                                bio = dict(espn_roster.get(aid, {}))
                                gy_bio = lookup_roster_bio(goyotes_roster, aname, ath_jersey) or lookup_roster_bio(
                                    fallback_roster, aname, ath_jersey
                                )
                                for bk in ("jersey", "position", "year", "height", "weight", "hometown", "highSchool", "previousSchool"):
                                    if gy_bio.get(bk) and not bio.get(bk):
                                        bio[bk] = gy_bio[bk]
                                bio["headshot"] = gy_bio.get("headshot") or bio.get("headshot") or espn_box_headshot
                                if not bio.get("jersey") and ath_jersey:
                                    bio["jersey"] = ath_jersey
                                if not bio.get("position") and ath_pos:
                                    bio["position"] = ath_pos

                                if aid not in players_map:
                                    players_map[aid] = {
                                        "id": aid,
                                        "name": aname,
                                        "jersey": bio.get("jersey") or "",
                                        "position": bio.get("position") or "",
                                        "year": bio.get("year") or "",
                                        "height": bio.get("height") or "",
                                        "weight": bio.get("weight") or "",
                                        "hometown": bio.get("hometown") or "",
                                        "highSchool": bio.get("highSchool") or "",
                                        "previousSchool": bio.get("previousSchool") or bio.get("highSchool") or "",
                                        "headshot": bio.get("headshot"),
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
                                        "gameLogs": [],
                                    }

                                p = players_map[aid]
                                if not p.get("headshot") and bio.get("headshot"):
                                    p["headshot"] = bio["headshot"]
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

                                glog = {
                                    "id": aid,
                                    "playerId": aid,
                                    "name": aname,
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
                                    "starter": starter,
                                    "min": mins,
                                    "pts": pts,
                                    "fgm": fgm or 0,
                                    "fga": fga or 0,
                                    "fgPct": safe_div(fgm or 0, fga or 0, 4),
                                    "fg3m": fg3m or 0,
                                    "fg3a": fg3a or 0,
                                    "fg3Pct": safe_div(fg3m or 0, fg3a or 0, 4),
                                    "ftm": ftm or 0,
                                    "fta": fta or 0,
                                    "ftPct": safe_div(ftm or 0, fta or 0, 4),
                                    "orb": orb,
                                    "drb": drb,
                                    "reb": reb,
                                    "ast": ast,
                                    "tov": tov,
                                    "stl": stl,
                                    "blk": blk,
                                    "pf": pf,
                                }
                                p["gameLogs"].append(glog)
                                game_player_rows.append(glog)
                            else:
                                opp_row = {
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
                                    "starter": starter,
                                    "min": mins,
                                    "pts": pts,
                                    "fgm": fgm or 0,
                                    "fga": fga or 0,
                                    "fgPct": safe_div(fgm or 0, fga or 0, 4),
                                    "fg3m": fg3m or 0,
                                    "fg3a": fg3a or 0,
                                    "fg3Pct": safe_div(fg3m or 0, fg3a or 0, 4),
                                    "ftm": ftm or 0,
                                    "fta": fta or 0,
                                    "ftPct": safe_div(ftm or 0, fta or 0, 4),
                                    "orb": orb,
                                    "drb": drb,
                                    "reb": reb,
                                    "ast": ast,
                                    "tov": tov,
                                    "stl": stl,
                                    "blk": blk,
                                    "pf": pf,
                                }
                                opp_player_rows.append(opp_row)

                # Build gameDetails: teamSplits (with computed benchPoints & biggestRun), gameLeaders, scoringRuns
                best_run_u, best_run_o, scoring_runs = _compute_scoring_runs(summ.get("plays") or [], usd_is_home)
                usd_bench = sum(r["pts"] for r in game_player_rows if not r.get("starter"))
                opp_bench = sum(r["pts"] for r in opp_player_rows if not r.get("starter"))
                us = usd_stats or {}
                os_ = opp_stats or {}
                game_details = {
                    "teamSplits": {
                        "usd": {
                            "pointsInPaint": us.get("pointsInPaint"),
                            "fastBreakPoints": us.get("fastBreakPoints"),
                            "turnoverPoints": us.get("turnoverPoints"),
                            "benchPoints": usd_bench,
                            "largestLead": us.get("largestLead"),
                            "leadChanges": us.get("leadChanges"),
                            "biggestRun": best_run_u,
                        },
                        "opp": {
                            "pointsInPaint": os_.get("pointsInPaint"),
                            "fastBreakPoints": os_.get("fastBreakPoints"),
                            "turnoverPoints": os_.get("turnoverPoints"),
                            "benchPoints": opp_bench,
                            "largestLead": os_.get("largestLead"),
                            "leadChanges": os_.get("leadChanges"),
                            "biggestRun": best_run_o,
                        },
                    },
                    "gameLeaders": _build_bb_game_leaders(game_player_rows, opp_player_rows),
                    "scoringRuns": scoring_runs,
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
                    "source": "espn",
                }
            )

        games.sort(key=lambda g: g["date"])
        players = list(players_map.values())
        for p in players:
            p["gameLogs"].sort(key=lambda x: x["date"])
        players.sort(key=lambda p: (p["pts"], p["min"]), reverse=True)

        seasons_data[season_label] = {
            "season": season_label,
            "label": f"{season_label} Season",
            "record": compute_record(games, standing=standing),
            "teamStats": _aggregate_team_season_stats(games),
            "games": games,
            "players": players,
        }

    payload = {
        "sport": sport_key,
        "sportName": sport_name,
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

        attach_next_game(sport_key, payload, use_cache=use_cache)
    except Exception as exc:
        payload["notes"].append(f"Next game scouting unavailable: {exc}")

    write_json_atomic(PUBLIC_DATA_DIR / f"{sport_key}.json", payload)
    return payload

