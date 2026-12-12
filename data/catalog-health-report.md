# Local market catalog health

Generated: 2026-12-12T02:55:05.732Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16533 | 0.00 h | fresh | 1 products |
| PriceCharting PAL | 17034 | 221.58 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 53
- Live CeX API request rate: 45.3%
- Cache hit rate: 54.7%
- Current-catalog replay local hit rate: 74.7% (162/217)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10627/16533)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 9 | 0.00 h | 0.00 h | 0.00 h |
| Queue → first valuation attempt (latest run) | 11 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 135 | 1.05 h | 218.03 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 72 | 1.20 h | 467.48 h | 906.02 h |
| First observation → notification (historical telemetry) | 29675 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

