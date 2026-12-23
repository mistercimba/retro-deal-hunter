# Local market catalog health

Generated: 2026-12-23T17:45:02.692Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16536 | 0.00 h | fresh | 313 products |
| PriceCharting PAL | 17034 | 500.42 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 14
- Live CeX API request rate: 35.7%
- Cache hit rate: 64.3%
- Current-catalog replay local hit rate: 79.4% (308/388)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16536)
- Miss reasons: LOCAL_MATCH_FAILED=5236, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 7 | 0.02 h | 0.03 h | 0.03 h |
| Queue → first valuation attempt (latest run) | 9 | 0.00 h | 0.01 h | 0.01 h |
| First observation → safe reference (historical telemetry) | 365 | 1.05 h | 5.26 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 188 | 1.05 h | 20.20 h | 1628.51 h |
| First observation → notification (historical telemetry) | 29519 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

