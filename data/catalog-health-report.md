# Local market catalog health

Generated: 2026-12-22T20:05:06.673Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16536 | 0.02 h | fresh | 169 products |
| PriceCharting PAL | 17034 | 478.75 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 27
- Live CeX API request rate: 29.6%
- Cache hit rate: 70.4%
- Current-catalog replay local hit rate: 80.2% (287/358)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16536)
- Miss reasons: LOCAL_MATCH_FAILED=5236, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 7 | 0.01 h | 0.01 h | 0.01 h |
| Queue → first valuation attempt (latest run) | 7 | 0.01 h | 0.01 h | 0.01 h |
| First observation → safe reference (historical telemetry) | 322 | 1.05 h | 7.79 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 154 | 1.05 h | 28.04 h | 1628.51 h |
| First observation → notification (historical telemetry) | 29536 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

