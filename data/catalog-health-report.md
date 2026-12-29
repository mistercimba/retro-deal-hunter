# Local market catalog health

Generated: 2026-12-29T17:44:55.263Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16537 | 0.00 h | fresh | 334 products |
| PriceCharting PAL | 17034 | 644.41 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 42
- Live CeX API request rate: 21.4%
- Cache hit rate: 78.6%
- Current-catalog replay local hit rate: 84.8% (530/625)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16537)
- Miss reasons: LOCAL_MATCH_FAILED=5236, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=48, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 25 | 0.03 h | 0.03 h | 0.05 h |
| Queue → first valuation attempt (latest run) | 28 | 0.00 h | 0.01 h | 0.01 h |
| First observation → safe reference (historical telemetry) | 651 | 1.04 h | 3.04 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 397 | 1.04 h | 3.05 h | 1628.51 h |
| First observation → notification (historical telemetry) | 29493 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

