# PAL PriceCharting catalog scraper

This tool builds the **raw PAL PriceCharting reference snapshot** used by the local price-catalog roadmap.

It is deliberately **offline / periodic tooling**. It is not imported by OLX, Vinted, Deal Score or marketplace valuation code.

## Why a headless browser

PriceCharting console pages lazy-load additional table rows as the page scrolls. A plain HTTP fetch only returns the initial slice of the catalogue, so the scraper uses Selenium + Chrome to load the full table before parsing it.

The scrolling approach is based on the same current-site behaviour handled by Mark Foster's MIT-licensed `markfoster314/Pricecharting-Scraper`, but this implementation is adapted to this repository's PAL-only JSON schema and uses Selenium Manager instead of `webdriver-manager`.

## Supported platforms

The list is intentionally aligned with `scripts/pricecharting.mjs`:

- PS1
- PS2
- NES
- SNES
- N64
- GameCube
- Wii
- Wii U
- Switch
- Game Boy
- GBC
- GBA
- DS
- 3DS

PSP is intentionally excluded from the deal-hunting scope.

## Setup

Requires Python 3, Google Chrome and the free Selenium package.

```bash
python3 -m venv .venv-pricecharting
source .venv-pricecharting/bin/activate
pip install -r tools/pricecharting-pal-scraper/requirements.txt
```

Modern Selenium resolves the matching ChromeDriver through Selenium Manager, so a separate driver-manager dependency is not required.

## Usage

Scrape every supported PAL platform:

```bash
python3 tools/pricecharting-pal-scraper/scrape.py
```

Scrape only selected platforms:

```bash
python3 tools/pricecharting-pal-scraper/scrape.py \
  --platform PS2 \
  --platform GameCube
```

The default output is:

```text
data/reference/pricecharting-pal-raw.json
```

That raw file is intentionally ignored by Git. `scripts/build-pricecharting-pal-catalog.mjs` validates and normalizes a successful scrape and atomically promotes it into the versioned `data/reference/pricecharting-pal-catalog.json` catalogue. The builder supports both full-catalog promotion and platform-scoped refreshes that preserve the validated data for platforms outside the requested scope.

## Output

Each product contains raw fields such as:

```json
{
  "platform": "PS2",
  "region": "PAL",
  "title": "Suikoden V",
  "pricechartingUrl": "https://www.pricecharting.com/game/pal-playstation-2/suikoden-v",
  "pricechartingId": null,
  "pricechartingSlug": "suikoden-v",
  "looseUsd": 42.0,
  "cibUsd": 78.55,
  "newUsd": 150.0,
  "scrapedAt": "2026-09-04T00:00:00Z"
}
```

The payload also records, per platform:

- PriceCharting's advertised total when detectable
- number of DOM rows loaded
- number of products parsed
- whether the loaded-row count reached the advertised total

The promotion builder enforces those signals as snapshot-validation rules before replacing the local catalogue. Among other checks, it requires the expected PAL platform scope, complete lazy-loading, at least 95% parsed coverage of the advertised total, bounded missing-price ratios, valid PAL product URLs/prices, and protection against catastrophic platform shrink relative to the previous validated catalogue.

## Automated refresh and promotion

`.github/workflows/pricecharting-pal-refresh.yml` is the production refresh path. It runs a full refresh monthly at 04:17 UTC on the first day of the month and also supports manual `ALL` or single-platform refreshes.

A full refresh captures the previous catalogue, scrapes every supported platform, validates and atomically promotes the new snapshot, conservatively reconciles the targeted PAL supplement, rebuilds the searchable PriceCharting index, runs the regression suite, and only then commits the validated outputs through the repository's publish-basis guard.

A platform-scoped manual refresh validates the requested platform and merges it into the existing validated catalogue while preserving all other platforms. Full-catalog supplement reconciliation is deliberately skipped for scoped refreshes so unrelated supplement state is not rewritten.

## Tests

The parser tests do not require Selenium or Chrome:

```bash
python3 tools/pricecharting-pal-scraper/test_scrape.py
```

Live scraping is intentionally not part of normal PR CI because it depends on an external website and would make unrelated CI flaky.

## Notes

This project uses the public PriceCharting catalogue pages for a private reference snapshot. The scraper is not intended to provide or redistribute a PriceCharting data service. Site structure can change, so the last known-good local snapshot must remain usable when a refresh fails.
