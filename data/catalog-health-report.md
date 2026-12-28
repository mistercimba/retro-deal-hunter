# Local market catalog health

Generated: 2026-12-28T17:45:04.171Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16537 | 0.00 h | fresh | 316 products |
| PriceCharting PAL | 17034 | 620.42 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 19
- Live CeX API request rate: 26.3%
- Cache hit rate: 73.7%
- Current-catalog replay local hit rate: 84.3% (538/638)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16537)
- Miss reasons: LOCAL_MATCH_FAILED=5236, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=48, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 7 | 0.03 h | 3.09 h | 3.09 h |
| Queue → first valuation attempt (latest run) | 9 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 622 | 1.04 h | 3.04 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 379 | 1.04 h | 3.05 h | 1628.51 h |
| First observation → notification (historical telemetry) | 29478 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

