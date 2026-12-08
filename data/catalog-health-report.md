# Local market catalog health

Generated: 2026-12-08T17:49:17.143Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16530 | 0.00 h | fresh | 301 products |
| PriceCharting PAL | 17034 | 140.49 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 0
- Live CeX API request rate: —
- Cache hit rate: —
- Current-catalog replay local hit rate: 78.6% (103/131)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10624/16530)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 0 | — | — | — |
| Queue → first valuation attempt (latest run) | 0 | — | — | — |
| First observation → safe reference (historical telemetry) | 98 | 1.25 h | 214.76 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 42 | 1.20 h | 467.48 h | 906.02 h |
| First observation → notification (historical telemetry) | 29727 | 0.00 h | 0.00 h | 0.14 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

