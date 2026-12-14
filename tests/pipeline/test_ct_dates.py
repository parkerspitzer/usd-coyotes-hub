"""Central Time calendar dates and preseason standing suppression."""

from __future__ import annotations

import unittest

from pipeline.common import compute_record, ct_calendar_date


class CentralTimeTests(unittest.TestCase):
    def test_evening_games_use_the_chicago_calendar_date(self) -> None:
        self.assertEqual(ct_calendar_date("2026-12-13T00:45Z"), "2026-12-12")
        self.assertEqual(ct_calendar_date("2026-12-09T02:00Z"), "2026-12-08")
        self.assertEqual(ct_calendar_date("2026-12-16T01:00Z"), "2026-12-15")
        self.assertEqual(ct_calendar_date("2026-12-19T21:00Z"), "2026-12-19")
        self.assertEqual(ct_calendar_date("2026-12-12"), "2026-12-12")

    def test_no_conference_rank_before_league_games(self) -> None:
        record = compute_record(
            [
                {
                    "completed": True,
                    "result": "W",
                    "location": "home",
                    "isConference": False,
                }
            ],
            standing="1st in Summit",
        )
        self.assertIsNone(record["standing"])
        self.assertEqual(record["wins"], 1)
        self.assertEqual(record["conferenceWins"], 0)

        ranked = compute_record(
            [
                {
                    "completed": True,
                    "result": "W",
                    "location": "home",
                    "isConference": True,
                }
            ],
            standing="1st in Summit",
        )
        self.assertEqual(ranked["standing"], "1st in Summit")


if __name__ == "__main__":
    unittest.main()
