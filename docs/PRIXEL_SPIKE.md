# Prixel European valuation spike

Date: 2026-09-11  
Issue: #223  
Scope: read-only research only; no Prixel production integration in this change.

## Decision

**NO-GO for automated production integration unless Prixel provides an official API/data-access agreement or written permission for the intended automated use.**

Prixel is promising as a European valuation reference: it explicitly aggregates completed sales from European marketplaces, distinguishes EUR/USA/JAP regions, separates Loose/CIB/New (plus box/manual), exposes recent transaction counts and stability/warning signals, and has broad retro-platform coverage. The blocker is access, not signal quality. This spike found no documented public API or supported export intended for automated reuse, while Prixel's legal terms reserve the site's intellectual-property rights and prohibit reproduction/publication/adaptation without prior written authorization.

Until official access exists, Prixel may be used manually as a research cross-check, but the repository must not add a scraper, browser automation, private-endpoint dependency, or cached production feed derived from the public site.

## Official-source findings

### Market inputs and methodology

Prixel's methodology page says its valuation algorithm aggregates completed-sale data from major European online platforms including eBay, LeBonCoin, Vinted, Kleinanzeigen, Wallapop, Gumtree, 2ememain and OLX.

It weights transactions by recency:

- <=12 months: x3;
- 12–24 months: x2;
- 24–36 months: x1;
- >36 months: x0.5.

It separates five condition buckets: game only / Loose, complete / CIB, new / sealed, box only and manual only. Prixel says it classifies title/description text, excludes reproductions/cartmods from its counts, excludes platform/shipping fees from valuations, and can manually correct anomalous history.

Source: https://prixel.fr/methodologie-argus-jeux-video/

### Region, liquidity and confidence-like signals

The public catalogue/search exposes Europe, America and Japan region filters. Individual product pages carry a region label such as `EUR` or `JAP`. This matters because otherwise-identical game names can have different region-specific pages and prices.

Product pages expose useful uncertainty context beyond a single price: a stability score, warnings such as high dispersion/anomalies/limited data/frozen market, and recent transaction counts by condition. These fields are potentially more useful to our conservative policy than blindly treating the displayed price as authoritative.

### Coverage and update cadence

The current homepage says Prixel analyses more than 100k sales per month and updates daily. Its older discovery page says the underlying catalogue contains more than 50,000 games and more than 300,000 aggregated completed sales. The site covers the priority families relevant to this repository, including NES/SNES/N64/GameCube, Game Boy/GBC/GBA, DS/3DS, Wii/Wii U, PlayStation/PS2 and Sega platforms.

Sources:

- https://prixel.fr/
- https://prixel.fr/decouvrir-prixel/

The two public pages currently show different subscription pricing, which is a small sign that ancillary public documentation is not always synchronized. This does not invalidate the valuation data, but it reinforces the need for a supported machine-readable contract before production integration.

### Access and legal constraint

No documented public Prixel API, developer contract or supported bulk export was found during this spike. Prixel's legal page says La Rétrogamerie owns or holds rights to site elements and that reproduction, representation, modification, publication or adaptation is prohibited without prior written authorization.

Source: https://prixel.fr/mentions-legales/

Operational conclusion: do not build around scraping or undocumented/private endpoints. If we want automation, contact `contact@prixel.fr` and ask for explicit API/data-access and caching/reuse terms first.

## Small cross-source sample

PriceCharting values below come from the repository's PAL search snapshots generated 2026-09-04 and are USD. For an apples-to-apples indicative comparison, this spike converted them using **1 USD = 0.86214 EUR** on 2026-09-11. Values are shown as **Loose / CIB / New**. Percentage deltas are `(Prixel / converted PriceCharting - 1)` and are descriptive only; they are not a proposed valuation formula.

| Exact target | PriceCharting PAL converted to EUR | Prixel EUR | Prixel vs PC | Recent/stability context | Current exact CeX context |
|---|---:|---:|---:|---|---:|
| Resident Evil 4 — GameCube EUR | €15.91 / €24.10 / €130.17 | €19 / €28 / €245.50 | +19% / +16% / +89% | Stability 38/100; 5 / 65 / 3 sales in 6m; high-dispersion/anomaly warning | — |
| Zelda: The Minish Cap — GBA EUR | €41.26 / €116.04 / €621.97 | €36 / €129.50 / €577 | -13% / +12% / -7% | Stability 65/100; 42 / 28 / 9 sales in 6m; anomaly warning | — |
| The Fifth Element — PS1 EUR | €12.34 / €13.52 / €17.23 | €9 / €12.50 / €24.50 | -27% / -8% / +42% | Stability 65/100; 2 / 11 / 0 sales in 6m; frozen-market warning | — |
| Zelda: Ocarina of Time 3D — 3DS EUR | €15.91 / €17.71 / €52.08 | €15 / €19.50 / €46 | -6% / +10% / -12% | Stability 76/100; anomaly/frozen-market warnings | €45 sell reference in current CeX report |
| Hasbro Family Game Night 4 — Wii EUR | €7.88 / €8.16 / €16.38 | €7 / €11 / €15 | -11% / +35% / -8% | Stability 68/100; only 2 CIB sales in 6m; limited-data/frozen-market warning | — |

Repository PriceCharting source files:

- `data/reference/pricecharting-pal-search-gamecube-01.txt`
- `data/reference/pricecharting-pal-search-gba-01.txt`
- `data/reference/pricecharting-pal-search-ps1-01.txt`
- `data/reference/pricecharting-pal-search-3ds-01.txt`
- `data/reference/pricecharting-pal-search-wii-01.txt`

Prixel sample pages:

- https://prixel.fr/consoles/nintendo/gamecube/resident-evil-4-1/
- https://prixel.fr/portables/nintendo-portables/game-boy-advance/the-legend-of-zelda-the-minish-cap/
- https://prixel.fr/consoles/sony/playstation/the-fifth-element/
- https://prixel.fr/portables/nintendo-portables/3ds/the-legend-of-zelda-ocarina-of-time-3d/
- https://prixel.fr/consoles/nintendo/wii/hasbro-family-game-night-4-1/

CeX context comes from `data/cex-review.md`; CeX sell price is a retailer customer-sale reference, not the same market as peer-to-peer completed-sale valuations.

## What the sample tells us

The signal is not a redundant copy of PriceCharting. CIB is fairly close on several examples, while Loose and especially New can diverge materially. Crucially, large differences often come with Prixel warnings or thin recent-sale counts. That makes `stability`, recent transaction counts and warning flags potentially valuable confidence inputs if official access becomes available.

The region model is also useful but requires strict matching. Prixel can have different EUR/JAP/USA pages for the same title; title-only matching would be unsafe. Any future integration must require platform + region + edition/variant + condition, with fail-closed behavior when identity is ambiguous.

## Decision against issue #223 criteria

| Criterion | Result | Evidence / implication |
|---|---|---|
| Adds useful European signal | **PASS** | European completed-sale sources, EUR prices, peer-to-peer focus and meaningful divergence from PriceCharting. |
| Adequate relevant coverage | **PASS for spike** | Priority platforms and representative common/scarce titles are present; site claims >50k-game catalogue. |
| Exact game/variant matching can be safe | **CONDITIONAL** | Region/edition data exists, but future integration must fail closed and never match by title alone. |
| Stable legitimate automated access | **FAIL / BLOCKER** | No documented public API/export found; public legal terms require prior written authorization for reproduction/publication/adaptation. |
| Acceptable latency/maintenance | **NOT TESTABLE YET** | Cannot responsibly benchmark an unsupported access path. Evaluate only if an official interface is offered. |

## If official access becomes available

Ask Prixel for:

- supported API or licensed data-feed format;
- stable product IDs and explicit platform/region/edition fields;
- condition-specific valuations and recent-sale counts;
- stability/warning/confidence fields;
- update cadence and rate limits;
- permission and limits for automated lookup, local caching, derived calculations and internal storage;
- commercial terms for this use case.

Then run a larger 20–30-title read-only validation across cheap/common, mid-value and scarce/expensive games before proposing production code. If validated, Prixel should initially be an **additional conservative confidence/cross-check signal**, not a replacement for PriceCharting or CeX and not an automatic BUY promoter.

## Final outcome

Issue #223's research question is answered: **Prixel is valuable enough to revisit, but automated integration is blocked on official access/permission.** No production behavior, thresholds or data-source code should change from this spike.