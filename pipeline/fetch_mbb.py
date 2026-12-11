"""USD Coyotes Men's Basketball (Summit League / NCAA Division I) data fetcher."""

from __future__ import annotations

from typing import Any

from pipeline.basketball_core import run_basketball_fetch

SPORT_KEY = "mbb"
DEFAULT_SEASONS = ["2026-27", "2025-26"]


def run(seasons: list[str] | None = None, *, use_cache: bool = False) -> dict[str, Any]:
    return run_basketball_fetch(
        sport_key=SPORT_KEY,
        sport_name="Men's Basketball",
        espn_path="basketball/mens-college-basketball",
        goyotes_slug="mens-basketball",
        reg_periods=2,
        period_prefix="H",
        default_seasons=DEFAULT_SEASONS,
        seasons=seasons,
        use_cache=use_cache,
    )


if __name__ == "__main__":
    data = run()
    for sk, sv in data["seasons"].items():
        print(
            f"[mbb {sk}] record={sv['record']['wins']}-{sv['record']['losses']} "
            f"games={len(sv['games'])} players={len(sv['players'])}"
        )
