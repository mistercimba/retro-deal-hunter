# Local market catalog health

Generated: 2026-12-10T05:48:54.676Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16532 | 0.00 h | fresh | 395 products |
| PriceCharting PAL | 17034 | 176.48 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 50
- Live CeX API request rate: 22.0%
- Cache hit rate: 78.0%
- Current-catalog replay local hit rate: 69.6% (128/184)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10626/16532)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 8 | 0.03 h | 0.05 h | 0.05 h |
| Queue → first valuation attempt (latest run) | 11 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 106 | 1.25 h | 386.03 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 49 | 1.25 h | 518.04 h | 906.02 h |
| First observation → notification (historical telemetry) | 29714 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

