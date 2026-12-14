"""ESPN schedule merging.

Once a team reaches the postseason, the untyped schedule endpoint returns only
the next playoff game. Football statistics disappeared because that response
replaced the regular-season schedule. These tests lock the merge that puts
completed games back.
"""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from pipeline.common import fetch_espn_team_schedule, merge_espn_schedule_payloads
from pipeline.fetch_football import _retain_if_schedule_collapsed


def _event(eid: str, date: str, *, completed: bool) -> dict:
    return {
        "id": eid,
        "date": date,
        "competitions": [{"status": {"type": {"completed": completed}}, "competitors": []}],
    }


class MergeEspnScheduleTests(unittest.TestCase):
    def test_postseason_default_keeps_regular_season_games(self) -> None:
        regular = {
            "team": {"standingSummary": "2nd in MVFC"},
            "events": [
                _event("401867883", "2026-09-06T20:00Z", completed=True),
                _event("401934113", "2026-12-13T20:00Z", completed=True),
            ],
        }
        postseason = {
            "season": {"type": 3, "name": "Postseason"},
            "events": [_event("401935634", "2026-12-19T21:00Z", completed=False)],
        }
        # Untyped endpoint during the playoffs: the response that blanked the page.
        default = {
            "season": {"type": 3, "name": "Postseason"},
            "team": {"standingSummary": "2nd in MVFC"},
            "events": [_event("401935634", "2026-12-19T21:00Z", completed=False)],
        }

        merged = merge_espn_schedule_payloads([regular, postseason, default])
        ids = [event["id"] for event in merged["events"]]

        self.assertEqual(ids, ["401867883", "401934113", "401935634"])
        self.assertEqual(merged["team"]["standingSummary"], "2nd in MVFC")

    def test_completed_copy_replaces_in_progress_duplicate(self) -> None:
        pending = _event("401833987", "2025-12-13T20:30Z", completed=False)
        final = _event("401833987", "2025-12-13T20:30Z", completed=True)
        final["competitions"][0]["competitors"] = [{"score": {"value": 22.0}}]

        merged = merge_espn_schedule_payloads([{"events": [pending]}, {"events": [final]}])

        self.assertEqual(len(merged["events"]), 1)
        self.assertTrue(merged["events"][0]["competitions"][0]["status"]["type"]["completed"])
        self.assertEqual(merged["events"][0]["competitions"][0]["competitors"][0]["score"]["value"], 22.0)

    def test_fetch_requests_regular_postseason_and_default(self) -> None:
        seen: list[str] = []

        def fake_fetch(url: str, **_kwargs: object) -> dict:
            seen.append(url)
            if "seasontype=2" in url:
                return {
                    "team": {"id": "233", "standingSummary": "2nd in MVFC"},
                    "events": [_event("reg", "2026-11-21T20:00Z", completed=True)],
                }
            if "seasontype=3" in url:
                return {"events": [_event("playoff", "2026-12-19T21:00Z", completed=False)]}
            return {"events": [_event("playoff", "2026-12-19T21:00Z", completed=False)]}

        with patch("pipeline.common.fetch_json", side_effect=fake_fetch):
            payload, sources = fetch_espn_team_schedule(
                "football/college-football",
                "233",
                "2026",
            )

        self.assertEqual([event["id"] for event in payload["events"]], ["reg", "playoff"])
        self.assertEqual(len(sources), 3)
        self.assertTrue(any("seasontype=2" in url for url in seen))
        self.assertTrue(any("seasontype=3" in url for url in seen))
        self.assertTrue(any("season=2026" in url and "seasontype" not in url for url in seen))

    def test_fetch_keeps_default_schedule_when_season_types_fail(self) -> None:
        def fake_fetch(url: str, **_kwargs: object) -> dict:
            if "seasontype=" in url:
                raise RuntimeError("season type unavailable")
            return {
                "team": {"standingSummary": "1st in Summit"},
                "events": [_event("only", "2026-12-01T00:00Z", completed=True)],
            }

        with patch("pipeline.common.fetch_json", side_effect=fake_fetch):
            payload, sources = fetch_espn_team_schedule(
                "basketball/mens-college-basketball",
                "233",
                2027,
            )

        self.assertEqual([event["id"] for event in payload["events"]], ["only"])
        self.assertEqual(len(sources), 1)
        self.assertNotIn("seasontype", sources[0])

    def test_fetch_raises_when_every_schedule_request_fails(self) -> None:
        with patch("pipeline.common.fetch_json", side_effect=RuntimeError("down")):
            with self.assertRaises(RuntimeError):
                fetch_espn_team_schedule("football/college-football", "233", "2026")


class RetainCollapsedSeasonTests(unittest.TestCase):
    def test_blank_fetch_keeps_previous_players_and_results(self) -> None:
        previous = {
            "seasons": {
                "2026": {
                    "season": "2026",
                    "games": [{"id": "1", "completed": True, "result": "W"}],
                    "players": [{"id": "qb", "name": "Starter"}],
                }
            }
        }
        fetched = {"season": "2026", "games": [{"id": "playoff", "completed": False}], "players": []}

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "football.json").write_text(json.dumps(previous), encoding="utf-8")
            with patch("pipeline.fetch_football.PUBLIC_DATA_DIR", root):
                kept, retained = _retain_if_schedule_collapsed("2026", fetched)

        self.assertTrue(retained)
        self.assertEqual(kept["players"][0]["name"], "Starter")
        self.assertTrue(kept["games"][0]["completed"])

    def test_fresh_results_replace_previous_season(self) -> None:
        previous = {
            "seasons": {
                "2026": {
                    "games": [{"id": "1", "completed": True}],
                    "players": [{"id": "qb"}],
                }
            }
        }
        fetched = {
            "season": "2026",
            "games": [{"id": "1", "completed": True}, {"id": "2", "completed": True}],
            "players": [{"id": "qb"}, {"id": "rb"}],
        }

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "football.json").write_text(json.dumps(previous), encoding="utf-8")
            with patch("pipeline.fetch_football.PUBLIC_DATA_DIR", root):
                kept, retained = _retain_if_schedule_collapsed("2026", fetched)

        self.assertFalse(retained)
        self.assertEqual(len(kept["games"]), 2)
        self.assertEqual(len(kept["players"]), 2)


if __name__ == "__main__":
    unittest.main()
