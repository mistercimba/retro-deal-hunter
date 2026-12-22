# Local market catalog health

Generated: 2026-12-22T17:45:57.087Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16537 | 0.02 h | fresh | 1947 products |
| PriceCharting PAL | 17034 | 476.43 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 18
- Live CeX API request rate: 50.0%
- Cache hit rate: 50.0%
- Current-catalog replay local hit rate: 79.0% (267/338)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16537)
- Miss reasons: LOCAL_MATCH_FAILED=5237, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 5 | 0.01 h | 0.04 h | 0.04 h |
| Queue → first valuation attempt (latest run) | 5 | 0.01 h | 0.01 h | 0.01 h |
| First observation → safe reference (historical telemetry) | 316 | 1.05 h | 12.02 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 148 | 1.06 h | 138.02 h | 1628.51 h |
| First observation → notification (historical telemetry) | 29543 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

