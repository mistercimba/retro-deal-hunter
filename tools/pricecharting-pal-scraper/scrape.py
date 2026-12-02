#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import re
import time
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse

BASE_URL = "https://www.pricecharting.com"
SCRAPER_VERSION = 1

# Keep this aligned with scripts/pricecharting.mjs. PSP is intentionally excluded.
PLATFORMS = {
    "PS1": "pal-playstation",
    "PS2": "pal-playstation-2",
    "NES": "pal-nes",
    "SNES": "pal-super-nintendo",
    "N64": "pal-nintendo-64",
    "GameCube": "pal-gamecube",
    "Wii": "pal-wii",
    "Wii U": "pal-wii-u",
    "Switch": "pal-nintendo-switch",
    "Game Boy": "pal-gameboy",
    "GBC": "pal-gameboy-color",
    "GBA": "pal-gameboy-advance",
    "DS": "pal-nintendo-ds",
    "3DS": "pal-nintendo-3ds",
}

PRICE_FIELDS = {
    "used_price": "looseUsd",
    "cib_price": "cibUsd",
    "new_price": "newUsd",
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def parse_price(value: str | None) -> float | None:
    if not value:
        return None
    match = re.search(r"(?:US)?\$\s*([0-9][0-9,]*(?:\.\d{1,2})?)", value, re.I)
    if not match:
        return None
    return float(match.group(1).replace(",", ""))


def expected_total_from_text(value: str | None) -> int | None:
    if not value:
        return None
    patterns = (
        r"Prices\s+for\s+all\s+([0-9][0-9,.\s]*)",
        r"Preços\s+de\s+todos\s+([0-9][0-9,.\s]*)",
    )
    for pattern in patterns:
        match = re.search(pattern, value, re.I)
        if not match:
            continue
        digits = re.sub(r"\D", "", match.group(1))
        if digits:
            return int(digits)
    return None


def product_slug_from_url(url: str | None) -> str | None:
    if not url:
        return None
    path = urlparse(url).path.rstrip("/")
    if "/game/" not in path:
        return None
    return path.rsplit("/", 1)[-1] or None


class CatalogTableParser(HTMLParser):
    """Parse the fully-loaded PriceCharting games table without extra dependencies."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.rows: list[dict] = []
        self._row: dict | None = None
        self._cell_field: str | None = None
        self._cell_text: list[str] = []
        self._title_href: str | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attrs_dict = dict(attrs)
        classes = set((attrs_dict.get("class") or "").split())

        if tag == "tr":
            self._row = {}
            self._cell_field = None
            self._cell_text = []
            self._title_href = None
            return

        if self._row is None:
            return

        if tag == "td":
            if "title" in classes:
                self._cell_field = "title"
            else:
                self._cell_field = next(
                    (field for css_class, field in PRICE_FIELDS.items() if css_class in classes),
                    None,
                )
            self._cell_text = []
            return

        if tag == "a" and self._cell_field == "title" and self._title_href is None:
            self._title_href = attrs_dict.get("href")

    def handle_data(self, data: str) -> None:
        if self._row is not None and self._cell_field:
            self._cell_text.append(data)

    def handle_endtag(self, tag: str) -> None:
        if self._row is None:
            return

        if tag == "td" and self._cell_field:
            value = " ".join(part.strip() for part in self._cell_text if part.strip()).strip()
            if self._cell_field == "title":
                self._row["title"] = value
                self._row["href"] = self._title_href
            else:
                self._row[self._cell_field] = parse_price(value)
            self._cell_field = None
            self._cell_text = []
            return

        if tag == "tr":
            if self._row.get("title") and self._row.get("href"):
                self.rows.append(self._row)
            self._row = None
            self._cell_field = None
            self._cell_text = []
            self._title_href = None


def parse_catalog_html(html: str, platform: str, scraped_at: str | None = None) -> list[dict]:
    if platform not in PLATFORMS:
        raise ValueError(f"Unsupported PAL platform: {platform}")

    parser = CatalogTableParser()
    parser.feed(html)
    scraped_at = scraped_at or utc_now_iso()
    expected_console_slug = PLATFORMS[platform]
    seen_urls: set[str] = set()
    games: list[dict] = []

    for row in parser.rows:
        url = urljoin(BASE_URL, row["href"])
        parts = [part for part in urlparse(url).path.split("/") if part]
        if len(parts) < 3 or parts[0] != "game" or parts[1] != expected_console_slug:
            continue
        if url in seen_urls:
            continue
        seen_urls.add(url)
        games.append({
            "platform": platform,
            "region": "PAL",
            "title": row["title"],
            "pricechartingUrl": url,
            "pricechartingId": None,
            "pricechartingSlug": product_slug_from_url(url),
            "looseUsd": row.get("looseUsd"),
            "cibUsd": row.get("cibUsd"),
            "newUsd": row.get("newUsd"),
            "scrapedAt": scraped_at,
        })
    return games


def make_browser(headed: bool = False):
    # Selenium is intentionally a lazy import so parser tests need no Python packages.
    try:
        from selenium import webdriver
        from selenium.webdriver.chrome.options import Options
    except ImportError as exc:
        raise RuntimeError(
            "Selenium is required for live scraping. Install "
            "tools/pricecharting-pal-scraper/requirements.txt first."
        ) from exc

    options = Options()
    if not headed:
        options.add_argument("--headless=new")
    options.add_argument("--no-sandbox")
    options.add_argument("--disable-dev-shm-usage")
    options.add_argument("--disable-gpu")
    options.add_argument("--window-size=1920,1080")
    options.add_argument("--lang=en-US")
    # Selenium Manager resolves the ChromeDriver; webdriver-manager is unnecessary.
    return webdriver.Chrome(options=options)


def wait_for_catalog_table(driver, timeout_seconds: int = 60) -> None:
    from selenium.webdriver.common.by import By
    from selenium.webdriver.support import expected_conditions as EC
    from selenium.webdriver.support.ui import WebDriverWait

    WebDriverWait(driver, timeout_seconds).until(
        EC.presence_of_element_located((By.ID, "games_table"))
    )


def load_complete_catalog(
    driver,
    *,
    pause_seconds: float,
    stable_checks: int,
    max_scrolls: int,
) -> tuple[int | None, int]:
    body_text = driver.execute_script("return document.body.innerText || ''")
    expected_total = expected_total_from_text(body_text)
    stable = 0
    previous_count = -1

    for _ in range(max_scrolls):
        row_count = int(driver.execute_script(
            "return document.querySelectorAll('#games_table tbody tr').length"
        ) or 0)

        if expected_total is not None and row_count >= expected_total:
            break

        stable = stable + 1 if row_count == previous_count else 0
        previous_count = row_count
        if stable >= stable_checks:
            break

        driver.execute_script("window.scrollTo(0, document.body.scrollHeight)")
        time.sleep(pause_seconds)

    final_count = int(driver.execute_script(
        "return document.querySelectorAll('#games_table tbody tr').length"
    ) or 0)
    return expected_total, final_count


def scrape_platform(
    driver,
    platform: str,
    *,
    pause_seconds: float,
    stable_checks: int,
    max_scrolls: int,
) -> tuple[list[dict], dict]:
    console_slug = PLATFORMS[platform]
    url = f"{BASE_URL}/console/{console_slug}?view=table"
    driver.get(url)
    wait_for_catalog_table(driver)

    expected_total, loaded_rows = load_complete_catalog(
        driver,
        pause_seconds=pause_seconds,
        stable_checks=stable_checks,
        max_scrolls=max_scrolls,
    )
    scraped_at = utc_now_iso()
    games = parse_catalog_html(driver.page_source, platform, scraped_at)
    meta = {
        "platform": platform,
        "consoleSlug": console_slug,
        "url": url,
        "expectedTotal": expected_total,
        "loadedRows": loaded_rows,
        "parsedGames": len(games),
        "complete": expected_total is None or loaded_rows >= expected_total,
        "scrapedAt": scraped_at,
    }
    return games, meta


class IncompleteCatalogError(Exception):
    pass


PLATFORM_ATTEMPTS = 3
RETRY_WAIT_SECONDS = (15, 45)


def scrape_platform_with_retries(
    driver,
    platform: str,
    *,
    attempts: int = PLATFORM_ATTEMPTS,
    scrape=None,
    sleep=time.sleep,
    log=print,
    **kwargs,
) -> tuple[list[dict], dict]:
    """One slow page load (e.g. Wii U timing out once) must not discard the whole run."""
    scrape = scrape or scrape_platform
    for attempt in range(1, attempts + 1):
        try:
            games, meta = scrape(driver, platform, **kwargs)
            if not meta.get("complete", True) and attempt < attempts:
                # Lazy-load stalled (e.g. Wii 1050/1480): the build step would reject it anyway.
                raise IncompleteCatalogError(f"loaded {meta.get('loadedRows')} of {meta.get('expectedTotal')}")
            return games, meta
        except Exception as error:  # Selenium timeouts, page-load errors, stalled lazy-load
            if attempt == attempts:
                raise
            wait = RETRY_WAIT_SECONDS[min(attempt - 1, len(RETRY_WAIT_SECONDS) - 1)]
            log(f"[{platform}] attempt {attempt}/{attempts} failed ({type(error).__name__}); retrying in {wait}s", flush=True)
            sleep(wait)
    raise RuntimeError("unreachable")


def build_payload(platforms: list[str], games: list[dict], platform_meta: list[dict]) -> dict:
    return {
        "version": 1,
        "scraperVersion": SCRAPER_VERSION,
        "generatedAt": utc_now_iso(),
        "source": "pricecharting-pal-public-catalog",
        "region": "PAL",
        "platformsRequested": platforms,
        "platforms": platform_meta,
        "games": games,
    }


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Scrape PAL PriceCharting console catalogs into raw JSON."
    )
    parser.add_argument(
        "--platform",
        action="append",
        choices=list(PLATFORMS),
        help="Platform to scrape. Repeat for multiple; defaults to all supported PAL platforms.",
    )
    parser.add_argument(
        "--output",
        default="data/reference/pricecharting-pal-raw.json",
        help="Raw JSON output path.",
    )
    parser.add_argument("--pause", type=float, default=1.0, help="Seconds between lazy-load scrolls.")
    parser.add_argument(
        "--stable-checks",
        type=int,
        default=10,
        help="Stop after this many scroll checks with no new rows.",
    )
    parser.add_argument("--max-scrolls", type=int, default=500, help="Safety cap per platform.")
    parser.add_argument("--headed", action="store_true", help="Run Chrome with a visible window.")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    platforms = args.platform or list(PLATFORMS)
    browser = make_browser(args.headed)
    all_games: list[dict] = []
    platform_meta: list[dict] = []

    try:
        for platform in platforms:
            print(f"[{platform}] scraping {PLATFORMS[platform]} ...", flush=True)
            games, meta = scrape_platform_with_retries(
                browser,
                platform,
                pause_seconds=max(args.pause, 0.1),
                stable_checks=max(args.stable_checks, 1),
                max_scrolls=max(args.max_scrolls, 1),
            )
            all_games.extend(games)
            platform_meta.append(meta)
            status = "complete" if meta["complete"] else "PARTIAL"
            print(
                f"[{platform}] {len(games)} parsed / {meta['loadedRows']} rows "
                f"(expected={meta['expectedTotal']}, {status})",
                flush=True,
            )
    finally:
        browser.quit()

    payload = build_payload(platforms, all_games, platform_meta)
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {len(all_games)} records to {output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
