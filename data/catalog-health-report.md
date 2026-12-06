# Local market catalog health

Generated: 2026-12-06T13:50:03.110Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16530 | 0.02 h | fresh | 142 products |
| PriceCharting PAL | 17034 | 88.50 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 41
- Live CeX API request rate: 36.6%
- Cache hit rate: 63.4%
- Current-catalog replay local hit rate: 67.5% (108/160)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10624/16530)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 7 | 0.00 h | 0.04 h | 0.04 h |
| Queue → first valuation attempt (latest run) | 8 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 89 | 1.04 h | 147.24 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 34 | 1.20 h | 147.24 h | 906.02 h |
| First observation → notification (historical telemetry) | 29754 | 0.00 h | 0.00 h | 0.14 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

