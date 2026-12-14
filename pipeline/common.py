"""Shared utilities for USD Coyotes data ingestion pipeline.

Provides polite HTTP fetching with retry/backoff and raw disk caching,
Sidearm Sports HTML table parsing, numeric/name normalization helpers,
and atomic JSON writers + meta.json builder.
"""

from __future__ import annotations

import hashlib
import html as html_lib
import json
import os
import re
import time
import unicodedata
import urllib.error
import urllib.request
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

PIPELINE_DIR = Path(__file__).resolve().parent
ROOT_DIR = PIPELINE_DIR.parent
DATA_DIR = ROOT_DIR / "data"
CACHE_DIR = DATA_DIR / "cache"
PUBLIC_DATA_DIR = ROOT_DIR / "public" / "data"

ESPN_TEAM_ID = "233"
# Official school / league marks are not stored or served by this fan project.
USD_LOGO = None

USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

SUMMIT_LEAGUE_OPPONENTS = {
    "denver",
    "kansas city",
    "umkc",
    "north dakota",
    "north dakota state",
    "north dakota st",
    "ndsu",
    "omaha",
    "nebraska omaha",
    "oral roberts",
    "south dakota state",
    "south dakota st",
    "sdsu",
    "st thomas",
    "st thomas minnesota",
    "st thomas mn",
    "western illinois",
}

MVFC_OPPONENTS = {
    "illinois state",
    "illinois st",
    "indiana state",
    "indiana st",
    "missouri state",
    "missouri st",
    "murray state",
    "murray st",
    "north dakota",
    "north dakota state",
    "north dakota st",
    "northern iowa",
    "south dakota state",
    "south dakota st",
    "southern illinois",
    "youngstown state",
    "youngstown st",
}


def ensure_dirs() -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    PUBLIC_DATA_DIR.mkdir(parents=True, exist_ok=True)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def ct_calendar_date(iso_value: str) -> str:
    """Calendar date in America/Chicago.

    Date-only strings are returned unchanged. An instant such as
    ``2026-12-13T00:45Z`` is the evening of Dec 12 in Vermillion, not Dec 13.
    """
    s = (iso_value or "").strip()
    if not s:
        return ""
    if "T" not in s and len(s) >= 10 and s[4] == "-" and s[7] == "-":
        return s[:10]
    try:
        raw = s[:-1] + "+00:00" if s.endswith("Z") else s
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(ZoneInfo("America/Chicago")).date().isoformat()
    except Exception:
        return s[:10]


def format_ct_time(iso_utc: str) -> str:
    """Format an ISO UTC timestamp (e.g. '2026-12-13T00:45Z') into Central Time ('6:45 PM CT')."""
    if not iso_utc:
        return "TBD"
    try:
        s = iso_utc.strip()
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        ct = dt.astimezone(ZoneInfo("America/Chicago"))
        if ct.hour == 0 and ct.minute == 0 and iso_utc.endswith("T00:00:00Z"):
            return "TBD"
        tz_abbr = ct.tzname() or "CT"
        hour12 = ct.hour % 12 or 12
        ampm = "AM" if ct.hour < 12 else "PM"
        return f"{hour12}:{ct.minute:02d} {ampm} {tz_abbr}"
    except Exception:
        return "TBD"


def _cache_path(url: str, ext: str = "txt") -> Path:
    digest = hashlib.sha256(url.encode("utf-8")).hexdigest()[:24]
    return CACHE_DIR / f"{digest}.{ext}"


def fetch_text(
    url: str,
    *,
    use_cache: bool = False,
    timeout: int = 20,
    retries: int = 3,
    backoff: float = 1.2,
) -> str:
    """Fetch a URL as UTF-8 text with retries, backoff, and disk cache fallback."""
    ensure_dirs()
    cpath = _cache_path(url, "txt")
    if use_cache and cpath.exists():
        return cpath.read_text(encoding="utf-8", errors="ignore")

    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(
                url,
                headers={
                    "User-Agent": USER_AGENT,
                    "Accept": "application/json, text/html, */*;q=0.8",
                    "Accept-Language": "en-US,en;q=0.9",
                },
            )
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8", errors="ignore")
            try:
                cpath.write_text(raw, encoding="utf-8")
            except OSError:
                pass
            return raw
        except urllib.error.HTTPError as e:
            last_err = e
            if e.code in (400, 404, 410):
                break
        except Exception as e:
            last_err = e
        if attempt < retries - 1:
            time.sleep(backoff * (2**attempt))

    if cpath.exists():
        return cpath.read_text(encoding="utf-8", errors="ignore")
    raise RuntimeError(f"Failed to fetch {url}: {last_err}")


def fetch_json(
    url: str,
    *,
    use_cache: bool = False,
    timeout: int = 20,
    retries: int = 3,
) -> dict[str, Any]:
    """Fetch a JSON endpoint with retries and disk cache."""
    text = fetch_text(url, use_cache=use_cache, timeout=timeout, retries=retries)
    return json.loads(text)


def _espn_event_completed(event: dict[str, Any]) -> bool:
    comp = (event.get("competitions") or [{}])[0]
    status = (comp.get("status") or {}).get("type") or {}
    return bool(status.get("completed"))


def merge_espn_schedule_payloads(payloads: list[dict[str, Any]]) -> dict[str, Any]:
    """Combine ESPN team-schedule responses into one payload.

    The untyped schedule endpoint follows the current season phase. Once a team
    reaches the postseason, that call returns only postseason events and drops
    the regular-season games. Callers pass the regular-season response, the
    postseason response, and the untyped response. Events are deduped by id,
    and a completed copy replaces an in-progress copy of the same event.
    """
    base: dict[str, Any] | None = None
    for payload in payloads:
        if not isinstance(payload, dict):
            continue
        team = payload.get("team") or {}
        if base is None:
            base = payload
            continue
        base_team = base.get("team") or {}
        if team.get("standingSummary") and not base_team.get("standingSummary"):
            base = payload
        elif team and not base_team:
            base = payload
    if base is None:
        return {"events": []}

    order: list[str] = []
    by_id: dict[str, dict[str, Any]] = {}
    for payload in payloads:
        if not isinstance(payload, dict):
            continue
        for event in payload.get("events") or []:
            if not isinstance(event, dict):
                continue
            eid = str(event.get("id") or "")
            if not eid:
                continue
            current = by_id.get(eid)
            if current is None:
                order.append(eid)
                by_id[eid] = event
            elif _espn_event_completed(event) and not _espn_event_completed(current):
                by_id[eid] = event
            post = bool((by_id[eid] or {}).get("_usdPostseason") or event.get("_usdPostseason") or (current or {}).get("_usdPostseason"))
            if post and not by_id[eid].get("_usdPostseason"):
                kept = dict(by_id[eid])
                kept["_usdPostseason"] = True
                by_id[eid] = kept

    merged = dict(base)
    events = [by_id[eid] for eid in order]
    events.sort(key=lambda event: str(event.get("date") or ""))
    merged["events"] = events
    return merged


def fetch_espn_team_schedule(
    espn_path: str,
    team_id: str,
    season: int | str,
    *,
    use_cache: bool = False,
    timeout: int = 20,
) -> tuple[dict[str, Any], list[str]]:
    """Fetch an ESPN team schedule covering regular season and postseason.

    Returns ``(payload, source_urls)``. Raises if every request fails.
    A single season-type failure is ignored when another request succeeds,
    so a postseason-only default response cannot erase completed games.
    """
    base = (
        f"https://site.api.espn.com/apis/site/v2/sports/{espn_path}/teams/{team_id}/schedule"
        f"?season={season}"
    )
    urls = [f"{base}&seasontype=2", f"{base}&seasontype=3", base]
    payloads: list[dict[str, Any]] = []
    sources: list[str] = []
    errors: list[str] = []
    for url in urls:
        try:
            payload = fetch_json(url, use_cache=use_cache, timeout=timeout, retries=2)
            if "seasontype=3" in url and isinstance(payload, dict):
                stamped = dict(payload)
                events = []
                for event in payload.get("events") or []:
                    if isinstance(event, dict):
                        row = dict(event)
                        row["_usdPostseason"] = True
                        events.append(row)
                    else:
                        events.append(event)
                stamped["events"] = events
                payload = stamped
            payloads.append(payload)
            sources.append(url)
        except Exception as exc:
            errors.append(f"{url}: {exc}")
    if not payloads:
        detail = "; ".join(errors) or "no response"
        raise RuntimeError(
            f"Failed to fetch ESPN schedule for team {team_id} season {season}: {detail}"
        )
    return merge_espn_schedule_payloads(payloads), sources


class SidearmTableParser(HTMLParser):
    """Parses HTML <table> elements from Sidearm Sports pages, stripping duplicate responsive labels."""

    SKIP_CLASSES = {
        "hide-on-large",
        "show-on-small",
        "show-on-medium-down",
        "hide-on-medium-up",
        "sr-only",
        "visually-hidden",
        "sidearm-table-player-jersey",
    }

    def __init__(self) -> None:
        super().__init__()
        self.tables: list[dict[str, Any]] = []
        self._table_depth = 0
        self._cur_table: dict[str, Any] | None = None
        self._in_row = False
        self._cur_row: list[str] | None = None
        self._in_cell = False
        self._cur_cell: list[str] = []
        self._in_caption = False
        self._caption: list[str] = []
        self._skip_depth = 0
        self._skip_stack: list[bool] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = dict(attrs)
        cls_tokens = set((attr_map.get("class") or "").split())

        if tag == "table":
            self._table_depth += 1
            if self._table_depth == 1:
                self._cur_table = {
                    "id": attr_map.get("id") or "",
                    "class": attr_map.get("class") or "",
                    "caption": "",
                    "rows": [],
                }
            return

        if self._table_depth != 1 or self._cur_table is None:
            return

        if tag == "caption":
            self._in_caption = True
            self._caption = []
        elif tag == "tr":
            self._in_row = True
            self._cur_row = []
        elif tag in ("td", "th") and self._in_row:
            self._in_cell = True
            self._cur_cell = []
            self._skip_depth = 0
            self._skip_stack = []
        elif self._in_cell:
            should_skip = bool(cls_tokens & self.SKIP_CLASSES)
            self._skip_stack.append(should_skip)
            if should_skip:
                self._skip_depth += 1

    def handle_endtag(self, tag: str) -> None:
        if tag == "table" and self._table_depth > 0:
            if self._table_depth == 1 and self._cur_table is not None:
                self.tables.append(self._cur_table)
                self._cur_table = None
            self._table_depth -= 1
            return

        if self._table_depth != 1 or self._cur_table is None:
            return

        if tag == "caption" and self._in_caption:
            self._in_caption = False
            self._cur_table["caption"] = " ".join("".join(self._caption).split())
        elif tag in ("td", "th") and self._in_cell:
            self._in_cell = False
            self._skip_depth = 0
            self._skip_stack = []
            text = " ".join("".join(self._cur_cell).split())
            if self._cur_row is not None:
                self._cur_row.append(text)
        elif tag == "tr" and self._in_row:
            self._in_row = False
            if self._cur_row:
                self._cur_table["rows"].append(self._cur_row)
            self._cur_row = None
        elif self._in_cell and self._skip_stack:
            was_skip = self._skip_stack.pop()
            if was_skip and self._skip_depth > 0:
                self._skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._in_caption:
            self._caption.append(data)
        elif self._in_cell and self._skip_depth == 0:
            self._cur_cell.append(data)


def parse_sidearm_tables(html: str) -> list[dict[str, Any]]:
    parser = SidearmTableParser()
    parser.feed(html)
    return parser.tables


def clean_sidearm_player_name(raw: str) -> str:
    """Clean Sidearm table player cell like 'Medeck, Lauren 12Medeck, Lauren' -> 'Lauren Medeck'."""
    s = " ".join(raw.split()).strip()
    if not s:
        return ""
    # Remove trailing duplicate after jersey number if present
    # e.g., "Holthaus, Kate 1Holthaus, Kate" or "Honoré Jr., Brook 16 Honoré Jr., Brook"
    m = re.match(r"^(.+?)\s+\d+\s*\1$", s)
    if m:
        s = m.group(1).strip()
    else:
        # Also handle leading jersey like "14 Ramos, Annamaria"
        s = re.sub(r"^\d+\s+", "", s).strip()
        # Handle "Last, First <num><Last, First>" with slight whitespace variation
        half = re.split(r"\s+\d+\s*", s, maxsplit=1)
        if len(half) == 2 and half[0].strip() and half[1].strip().lower().startswith(half[0].strip()[:6].lower()):
            s = half[0].strip()
    if "," in s:
        parts = [p.strip() for p in s.split(",", 1)]
        if len(parts) == 2 and parts[1]:
            return f"{parts[1]} {parts[0]}".strip()
    return s


def norm_key(text: str) -> str:
    """Normalize a name or team string for fuzzy cross-source matching (accent-insensitive)."""
    s = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode("ascii").lower()
    s = re.sub(r"\b(vs\.?|at|@)\b", " ", s)
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    s = re.sub(r"\bst\b", "state", s)
    s = re.sub(r"\buniv(ersity)?\b", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def upgrade_headshot_url(
    raw_url: str | None,
    *,
    base_url: str = "https://goyotes.com",
    width: int = 300,
) -> str | None:
    """Normalize and upgrade a Sidearm/school-site/ESPN player headshot URL; return None for placeholders."""
    if not raw_url:
        return None
    u = html_lib.unescape(raw_url).strip()
    if not u:
        return None
    low = u.lower()
    if any(
        bad in low
        for bad in (
            "person-default",
            "placeholder",
            "silhouette",
            "no_image",
            "no-image",
            "default_headshot",
            "logo-shield-default",
            "dummy-data",
            "generic_headshot",
            "blank-profile",
        )
    ):
        return None
    if u.startswith("//"):
        u = "https:" + u
    elif u.startswith("/"):
        u = base_url.rstrip("/") + u
    # Clean accidental double slashes in path (e.g. https://gojacks.com//images/...)
    u = re.sub(r"(?<!:)/{2,}", "/", u)
    # Upgrade Sidearm ?width=80 thumbnails to crisp width=300 across ANY school athletics domain
    is_sidearm_img = ("/images/" in u and "espncdn.com" not in u) or ("sidearmdev.com" in u)
    if is_sidearm_img:
        if "width=" in u:
            u = re.sub(r"([?&])width=\d+", rf"\1width={width}", u)
            if "sidearmdev.com" in u and "height=" in u:
                u = re.sub(r"([?&])height=\d+", rf"\1height={width}", u)
        elif "?" not in u:
            u = f"{u}?width={width}&quality=90"
    return u


def _strip_tags(raw: str) -> str:
    return " ".join(html_lib.unescape(re.sub(r"<[^>]+>", " ", raw or "")).split()).strip()


def parse_goyotes_roster_rich(html: str, base_url: str = "https://goyotes.com") -> dict[str, dict[str, Any]]:
    """Parse Sidearm roster cards AND tables for official headshots and full bio metadata."""
    out: dict[str, dict[str, Any]] = {}

    # 1. Parse responsive Sidearm roster cards (<li class="sidearm-roster-player ...">)
    cards = re.findall(r'<li class="sidearm-roster-player\b.*?</li>', html, re.S)
    for card in cards:
        m_name = re.search(
            r'sidearm-roster-player-name[^>]*>.*?<h3[^>]*>.*?<a[^>]*>(.*?)</a>',
            card,
            re.S,
        )
        if not m_name:
            m_name = re.search(r'sidearm-roster-player-name[^>]*>.*?<a[^>]*>(.*?)</a>', card, re.S)
        name = _strip_tags(m_name.group(1)) if m_name else ""
        if not name:
            continue

        m_img = re.search(r'sidearm-roster-player-image[^>]*>.*?<img[^>]*?(?:data-src|src)=["\']([^"\']+)["\']', card, re.S)
        if not m_img:
            m_img = re.search(r'<img[^>]*?(?:data-src|src)=["\']([^"\']+/images/[^"\']+)["\']', card, re.S)
        headshot = upgrade_headshot_url(m_img.group(1), base_url=base_url) if m_img else None

        m_jers = re.search(r'sidearm-roster-player-jersey-number[^>]*>(.*?)</span>', card, re.S)
        jersey = _strip_tags(m_jers.group(1)) if m_jers else ""

        # Prefer short position abbreviation (hide-on-medium) if present, else text-bold in position div
        pos = ""
        m_pos_short = re.search(
            r'sidearm-roster-player-position-long-short\s+hide-on-medium[^>]*>(.*?)</span>',
            card,
            re.S,
        )
        if m_pos_short:
            pos = _strip_tags(m_pos_short.group(1))
        if not pos:
            m_pos_div = re.search(r'sidearm-roster-player-position[^>]*>.*?<span class="text-bold"[^>]*>(.*?)</span>', card, re.S)
            if m_pos_div:
                pos = _strip_tags(m_pos_div.group(1))
        # Clean overly long position text if multiple spans were concatenated
        if len(pos) > 16 and " " in pos:
            pos = pos.split()[-1]

        m_ht = re.search(r'sidearm-roster-player-height[^>]*>(.*?)</span>', card, re.S)
        height = _strip_tags(m_ht.group(1)) if m_ht else ""

        m_wt = re.search(r'sidearm-roster-player-weight[^>]*>(.*?)</span>', card, re.S)
        weight = _strip_tags(m_wt.group(1)) if m_wt else ""

        m_yr = re.search(r'sidearm-roster-player-academic-year[^>]*>(.*?)</span>', card, re.S)
        year = _strip_tags(m_yr.group(1)) if m_yr else ""

        m_home = re.search(r'sidearm-roster-player-hometown[^>]*>(.*?)</span>', card, re.S)
        hometown = _strip_tags(m_home.group(1)) if m_home else ""

        m_hs = re.search(r'sidearm-roster-player-highschool[^>]*>(.*?)</span>', card, re.S)
        high_school = _strip_tags(m_hs.group(1)) if m_hs else ""

        m_prev = re.search(r'sidearm-roster-player-previous-school[^>]*>(.*?)</span>', card, re.S)
        prev_school = _strip_tags(m_prev.group(1)) if m_prev else ""

        out[norm_key(name)] = {
            "name": name,
            "jersey": jersey,
            "position": pos,
            "year": year,
            "height": height,
            "weight": weight,
            "hometown": hometown,
            "highSchool": high_school,
            "previousSchool": prev_school or high_school,
            "headshot": headshot,
        }

    # 2. Merge any table rows (WVB & fallback) for missing fields like Previous School / High School
    tables = parse_sidearm_tables(html)
    for t in tables:
        if not t["rows"]:
            continue
        hdr = [c.lower() for c in t["rows"][0]]
        if "full name" in hdr or ("name" in hdr and any(h.startswith("pos") for h in hdr)):
            idx_num = hdr.index("#") if "#" in hdr else -1
            idx_name = hdr.index("full name") if "full name" in hdr else hdr.index("name")
            idx_pos = next((i for i, h in enumerate(hdr) if h.startswith("pos")), -1)
            idx_yr = next((i for i, h in enumerate(hdr) if "year" in h or "class" in h or h == "yr."), -1)
            idx_ht = next((i for i, h in enumerate(hdr) if h.startswith("ht")), -1)
            idx_wt = next((i for i, h in enumerate(hdr) if h.startswith("wt")), -1)
            idx_home = next((i for i, h in enumerate(hdr) if "hometown" in h), -1)
            idx_hs = next((i for i, h in enumerate(hdr) if "high school" in h), -1)
            idx_prev = next((i for i, h in enumerate(hdr) if "previous" in h), -1)
            for row in t["rows"][1:]:
                if len(row) <= idx_name:
                    continue
                name = row[idx_name].strip()
                if not name:
                    continue
                nk = norm_key(name)
                cur = out.setdefault(
                    nk,
                    {
                        "name": name,
                        "jersey": "",
                        "position": "",
                        "year": "",
                        "height": "",
                        "weight": "",
                        "hometown": "",
                        "highSchool": "",
                        "previousSchool": "",
                        "headshot": None,
                    },
                )
                vals = {
                    "jersey": row[idx_num].strip() if 0 <= idx_num < len(row) else "",
                    "position": row[idx_pos].strip() if 0 <= idx_pos < len(row) else "",
                    "year": row[idx_yr].strip() if 0 <= idx_yr < len(row) else "",
                    "height": row[idx_ht].strip() if 0 <= idx_ht < len(row) else "",
                    "weight": row[idx_wt].strip() if 0 <= idx_wt < len(row) else "",
                    "hometown": row[idx_home].strip() if 0 <= idx_home < len(row) else "",
                    "highSchool": row[idx_hs].strip() if 0 <= idx_hs < len(row) else "",
                    "previousSchool": row[idx_prev].strip() if 0 <= idx_prev < len(row) else "",
                }
                for k, v in vals.items():
                    if v and not cur.get(k):
                        cur[k] = v
                if cur.get("highSchool") and not cur.get("previousSchool"):
                    cur["previousSchool"] = cur["highSchool"]
            break

    return out


def _strip_name_suffix(nk: str) -> str:
    return re.sub(r"\b(jr|sr|ii|iii|iv|v)\b", "", nk).strip()


def lookup_roster_bio(
    roster_map: dict[str, dict[str, Any]],
    name: str,
    jersey: str = "",
) -> dict[str, Any]:
    """Match a player against a parsed roster dict by normalized name, suffix-stripped name, or last name + jersey."""
    if not roster_map or not name:
        return {}
    nk = norm_key(name)
    if nk in roster_map:
        return roster_map[nk]

    stripped = re.sub(r"\s+", " ", _strip_name_suffix(nk))
    if stripped in roster_map:
        return roster_map[stripped]
    for rk, rv in roster_map.items():
        if re.sub(r"\s+", " ", _strip_name_suffix(rk)) == stripped:
            return rv

    # Match by last name + jersey number (handles nicknames like 'Mike' vs 'Michael' or 'L.J.' vs 'LJ')
    toks = stripped.split()
    j_clean = (jersey or "").strip().lstrip("0") or (jersey or "").strip()
    if toks and j_clean:
        last = toks[-1]
        for rk, rv in roster_map.items():
            rj = (rv.get("jersey") or "").strip().lstrip("0") or (rv.get("jersey") or "").strip()
            rtoks = re.sub(r"\s+", " ", _strip_name_suffix(rk)).split()
            if rj == j_clean and rtoks and rtoks[-1] == last:
                return rv

    # Match by last name + first initial if unique in roster
    if len(toks) >= 2:
        first_init = toks[0][0]
        last = toks[-1]
        cands = []
        for rk, rv in roster_map.items():
            rtoks = re.sub(r"\s+", " ", _strip_name_suffix(rk)).split()
            if len(rtoks) >= 2 and rtoks[-1] == last and rtoks[0].startswith(first_init):
                cands.append(rv)
        if len(cands) == 1:
            return cands[0]

    return {}


def decode_nuxt_value(raw: list[Any], idx: Any, depth: int = 0) -> Any:
    """Recursively dereference a Sidearm NextGen __NUXT_DATA__ serialized array entry."""
    if depth > 6:
        return None
    v = raw[idx] if isinstance(idx, int) and 0 <= idx < len(raw) else idx
    if isinstance(v, list):
        if len(v) == 2 and v[0] in ("Reactive", "ShallowReactive", "Ref") and isinstance(v[1], int):
            return decode_nuxt_value(raw, v[1], depth + 1)
        return [decode_nuxt_value(raw, x, depth + 1) if isinstance(x, int) else x for x in v]
    if isinstance(v, dict):
        return {k: (decode_nuxt_value(raw, val, depth + 1) if isinstance(val, int) else val) for k, val in v.items()}
    return v


def _parse_sidearm_nuxt_roster(html: str, base_url: str) -> dict[str, dict[str, Any]]:
    """Extract official school-site headshots and bios from Sidearm NextGen (__NUXT_DATA__) roster pages."""
    m = re.search(r'<script[^>]*id="__NUXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    if not m:
        return {}
    try:
        raw = json.loads(m.group(1))
    except Exception:
        return {}
    if not isinstance(raw, list):
        return {}

    out: dict[str, dict[str, Any]] = {}
    for i, v in enumerate(raw):
        if not isinstance(v, dict):
            continue
        if "firstName" not in v or "lastName" not in v:
            continue
        if "jerseyNumber" not in v and "image" not in v and "hometown" not in v:
            continue
        obj = decode_nuxt_value(raw, i)
        if not isinstance(obj, dict):
            continue
        first = str(obj.get("firstName") or "").strip()
        last = str(obj.get("lastName") or "").strip()
        name = f"{first} {last}".strip()
        if not name:
            continue

        img_raw = None
        img_obj = obj.get("image")
        if isinstance(img_obj, dict):
            img_raw = img_obj.get("absoluteUrl") or img_obj.get("url")
        elif isinstance(img_obj, str):
            img_raw = img_obj
        if not img_raw:
            img_raw = obj.get("playerImageUrl")
        headshot = upgrade_headshot_url(img_raw, base_url=base_url)

        pos = ""
        for pk in ("positionShort", "positionAbbreviation", "positionLong", "position"):
            pv = obj.get(pk)
            if isinstance(pv, str) and pv.strip():
                pos = pv.strip()
                break
        yr = ""
        for yk in ("academicYearShort", "academicYearLong", "academicYear"):
            yv = obj.get(yk)
            if isinstance(yv, str) and yv.strip():
                yr = yv.strip()
                break

        ht_ft = obj.get("heightFeet")
        ht_in = obj.get("heightInches")
        height = ""
        if isinstance(ht_ft, (int, str)) and str(ht_ft).isdigit() and int(ht_ft) > 0:
            height = f"{int(ht_ft)}'{int(ht_in) if isinstance(ht_in, (int, str)) and str(ht_in).isdigit() else 0}\""
        elif isinstance(obj.get("height"), str):
            height = obj["height"].strip()

        wt = obj.get("weight")
        weight = f"{wt} lbs" if isinstance(wt, (int, float)) and wt > 0 else (str(wt).strip() if isinstance(wt, str) else "")

        nk = norm_key(name)
        existing = out.get(nk)
        if existing and existing.get("headshot") and not headshot:
            continue
        out[nk] = {
            "name": name,
            "jersey": str(obj.get("jerseyNumber") or "").strip(),
            "position": pos,
            "year": yr,
            "height": height,
            "weight": weight,
            "hometown": str(obj.get("hometown") or "").strip(),
            "highSchool": str(obj.get("highSchool") or "").strip(),
            "previousSchool": str(obj.get("previousSchool") or obj.get("highSchool") or "").strip(),
            "headshot": headshot,
        }
    return out


def resolve_school_roster_headshots(
    school_domain: str,
    sport_slug: str,
    season: str | None = None,
    *,
    use_cache: bool = False,
) -> tuple[dict[str, dict[str, Any]], str | None]:
    """Fetch official school athletics website roster headshots (remote URLs only; zero local storage).

    Supports both Classic Sidearm (`<li class="sidearm-roster-player">`) and Sidearm NextGen (`__NUXT_DATA__`).
    Returns (roster_map_by_norm_name, source_url_or_None).
    """
    if not school_domain or not sport_slug:
        return {}, None
    base_url = school_domain.rstrip("/")
    if not base_url.startswith("http"):
        base_url = "https://" + base_url

    candidates = []
    if season:
        candidates.append(f"{base_url}/sports/{sport_slug}/roster/{season}")
    candidates.append(f"{base_url}/sports/{sport_slug}/roster")

    for url in candidates:
        try:
            html = fetch_text(url, use_cache=use_cache, timeout=18, retries=2)
        except Exception:
            continue
        if not html or len(html) < 500:
            continue

        # Parse Classic Sidearm cards + tables
        rich = parse_goyotes_roster_rich(html, base_url=base_url)
        # Merge Sidearm NextGen (__NUXT_DATA__) roster objects (takes priority for headshots when Classic cards absent)
        nuxt = _parse_sidearm_nuxt_roster(html, base_url=base_url)
        merged: dict[str, dict[str, Any]] = dict(rich)
        for nk, nv in nuxt.items():
            if nk not in merged:
                merged[nk] = nv
            else:
                cur = merged[nk]
                if nv.get("headshot") and not cur.get("headshot"):
                    cur["headshot"] = nv["headshot"]
                for fld in ("jersey", "position", "year", "height", "weight", "hometown", "highSchool", "previousSchool"):
                    if nv.get(fld) and not cur.get(fld):
                        cur[fld] = nv[fld]

        if any(v.get("headshot") for v in merged.values()) or merged:
            return merged, url

    return {}, None


def is_conference_opponent(opponent_name: str, sport: str) -> bool:
    k = norm_key(opponent_name)
    targets = MVFC_OPPONENTS if sport == "football" else SUMMIT_LEAGUE_OPPONENTS
    for t in targets:
        tk = norm_key(t)
        if k == tk or k.startswith(tk + " ") or tk in k:
            # Guard against "South Dakota" matching itself or "North Dakota" vs "North Dakota State"
            if tk == "north dakota" and "north dakota state" in k:
                continue
            return True
    return False


def parse_int(val: Any, default: int | None = None) -> int | None:
    if val is None:
        return default
    if isinstance(val, bool):
        return default
    if isinstance(val, int):
        return val
    if isinstance(val, float):
        return int(round(val))
    s = str(val).strip().replace(",", "")
    if not s or s in ("--", "-", "N/A", "null", "None"):
        return default
    m = re.match(r"^-?\d+", s)
    return int(m.group(0)) if m else default


def parse_float(val: Any, default: float | None = None) -> float | None:
    if val is None:
        return default
    if isinstance(val, bool):
        return default
    if isinstance(val, (int, float)):
        return float(val)
    s = str(val).strip().replace(",", "").replace("%", "")
    if not s or s in ("--", "-", "N/A", "null", "None"):
        return default
    try:
        return float(s)
    except ValueError:
        m = re.search(r"-?\d*\.?\d+", s)
        return float(m.group(0)) if m else default


def parse_pair(val: Any, sep_chars: str = "/-") -> tuple[int | None, int | None]:
    """Parse '17/30' or '3-10' into (17, 30)."""
    if val is None:
        return (None, None)
    s = str(val).strip()
    if not s or s in ("--", "-"):
        return (None, None)
    m = re.match(r"^(-?\d+)\s*[" + re.escape(sep_chars) + r"]\s*(-?\d+)", s)
    if m:
        return (int(m.group(1)), int(m.group(2)))
    return (None, None)


def parse_mmss(val: Any) -> int | None:
    """Parse '29:01' into total seconds (1741)."""
    if val is None:
        return None
    s = str(val).strip()
    m = re.match(r"^(\d+):(\d{2})$", s)
    if not m:
        return None
    return int(m.group(1)) * 60 + int(m.group(2))


def format_mmss(seconds: int | None) -> str | None:
    if seconds is None:
        return None
    m, s = divmod(max(0, int(seconds)), 60)
    return f"{m}:{s:02d}"


def safe_div(num: float | None, den: float | None, ndigits: int = 4) -> float | None:
    if num is None or den is None or den == 0:
        return None
    return round(num / den, ndigits)


def compute_record(games: list[dict[str, Any]], standing: str | None = None) -> dict[str, Any]:
    rec = {
        "wins": 0,
        "losses": 0,
        "ties": 0,
        "conferenceWins": 0,
        "conferenceLosses": 0,
        "conferenceTies": 0,
        "conferencePoints": 0,
        "homeWins": 0,
        "homeLosses": 0,
        "homeTies": 0,
        "awayWins": 0,
        "awayLosses": 0,
        "awayTies": 0,
        "neutralWins": 0,
        "neutralLosses": 0,
        "neutralTies": 0,
        "standing": standing,
    }
    for g in games:
        if not g.get("completed"):
            continue
        res = g.get("result")
        loc = g.get("location", "home")
        is_conf = bool(g.get("isConference"))
        if res == "W":
            rec["wins"] += 1
            if is_conf:
                rec["conferenceWins"] += 1
            if loc == "home":
                rec["homeWins"] += 1
            elif loc == "away":
                rec["awayWins"] += 1
            else:
                rec["neutralWins"] += 1
        elif res == "L":
            rec["losses"] += 1
            if is_conf:
                rec["conferenceLosses"] += 1
            if loc == "home":
                rec["homeLosses"] += 1
            elif loc == "away":
                rec["awayLosses"] += 1
            else:
                rec["neutralLosses"] += 1
        elif res in ("T", "D"):
            rec["ties"] += 1
            if is_conf:
                rec["conferenceTies"] += 1
            if loc == "home":
                rec["homeTies"] += 1
            elif loc == "away":
                rec["awayTies"] += 1
            else:
                rec["neutralTies"] += 1
    rec["conferencePoints"] = 3 * rec["conferenceWins"] + rec["conferenceTies"]
    # ESPN publishes "1st in Summit" before any league game. That is not a rank.
    conf_played = rec["conferenceWins"] + rec["conferenceLosses"] + rec["conferenceTies"]
    if conf_played == 0:
        rec["standing"] = None
    return rec


def parse_mdy_to_iso_date(raw: str) -> str | None:
    """Convert '08/29/2026' or '8/28/2026' -> '2026-08-29'."""
    s = (raw or "").strip()
    m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})$", s)
    if not m:
        return None
    return f"{int(m.group(3)):04d}-{int(m.group(1)):02d}-{int(m.group(2)):02d}"


def date_diff_days(d1: str, d2: str) -> int:
    try:
        dt1 = datetime.strptime(d1[:10], "%Y-%m-%d")
        dt2 = datetime.strptime(d2[:10], "%Y-%m-%d")
        return abs((dt1 - dt2).days)
    except Exception:
        return 999


def write_json_atomic(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def _summarize_headshot_hosts(players: list[dict[str, Any]]) -> dict[str, int]:
    counts = {"schoolSite": 0, "espnFallback": 0, "missing": 0}
    for p in players:
        hs = (p.get("headshot") or "").strip()
        if not hs:
            counts["missing"] += 1
        elif "espncdn.com" in hs:
            counts["espnFallback"] += 1
        else:
            counts["schoolSite"] += 1
    return counts


def rebuild_meta_json(warnings: list[str] | None = None) -> dict[str, Any]:
    """Read existing public/data/{football,mbb,wbb,wvb,wsoc}.json and generate public/data/meta.json."""
    ensure_dirs()
    sports_meta: dict[str, Any] = {}
    all_warnings = list(warnings or [])

    for key in ("football", "mbb", "wbb", "wvb", "wsoc"):
        fp = PUBLIC_DATA_DIR / f"{key}.json"
        if not fp.exists():
            all_warnings.append(f"Missing dataset file: {fp.name}")
            continue
        data = json.loads(fp.read_text(encoding="utf-8"))
        default_season = data.get("defaultSeason")
        seasons_map = data.get("seasons", {})
        season_keys = list(seasons_map.keys())
        cur = seasons_map.get(default_season) or (seasons_map[season_keys[0]] if season_keys else {})
        rec = cur.get("record", {})
        games = cur.get("games", [])
        players = cur.get("players", [])
        ties = rec.get("ties", 0)
        rec_str = f"{rec.get('wins', 0)}-{rec.get('losses', 0)}" + (f"-{ties}" if ties else "")
        conf_ties = rec.get("conferenceTies", 0)
        conf_str = f"{rec.get('conferenceWins', 0)}-{rec.get('conferenceLosses', 0)}" + (
            f"-{conf_ties}" if conf_ties else ""
        )

        ng = data.get("nextGame") or cur.get("nextGame")
        ng_summary = None
        if isinstance(ng, dict) and ng.get("game") and ng.get("opponent"):
            opp_players = ng["opponent"].get("players", [])
            ng_summary = {
                "mode": ng["game"].get("mode"),
                "modeLabel": ng["game"].get("modeLabel"),
                "dateDisplay": ng["game"].get("dateDisplay"),
                "opponent": ng["opponent"].get("name"),
                "opponentPlayersCount": len(opp_players),
                "opponentHeadshotSources": _summarize_headshot_hosts(opp_players),
            }

        sports_meta[key] = {
            "name": data.get("sportName", key),
            "conference": data.get("team", {}).get("conference", ""),
            "file": f"/data/{key}.json",
            "defaultSeason": default_season,
            "seasons": season_keys,
            "record": rec_str,
            "conferenceRecord": conf_str,
            "standing": rec.get("standing"),
            "gamesCount": len(games),
            "completedGamesCount": sum(1 for g in games if g.get("completed")),
            "playersCount": len(players),
            "playersWithHeadshot": sum(1 for p in players if p.get("headshot")),
            "headshotSources": _summarize_headshot_hosts(players),
            "nextGame": ng_summary,
            "lastUpdated": data.get("lastUpdated"),
            "sources": data.get("sources", []),
            "notes": data.get("notes", []),
        }

    meta = {
        "generatedAt": utc_now_iso(),
        "school": "University of South Dakota",
        "mascot": "Coyotes",
        "sports": sports_meta,
        "warnings": all_warnings,
    }
    write_json_atomic(PUBLIC_DATA_DIR / "meta.json", meta)
    return meta
