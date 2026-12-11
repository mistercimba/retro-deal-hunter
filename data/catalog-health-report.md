# Local market catalog health

Generated: 2026-12-11T17:49:58.571Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16533 | 0.02 h | fresh | 173 products |
| PriceCharting PAL | 17034 | 212.50 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 6
- Live CeX API request rate: 100.0%
- Cache hit rate: 0.0%
- Current-catalog replay local hit rate: 75.8% (125/165)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10627/16533)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 1 | 0.05 h | 0.05 h | 0.05 h |
| Queue → first valuation attempt (latest run) | 1 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 130 | 1.05 h | 218.03 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 65 | 1.21 h | 518.04 h | 906.02 h |
| First observation → notification (historical telemetry) | 29678 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

