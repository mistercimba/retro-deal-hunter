# Local market catalog health

Generated: 2026-12-26T07:51:40.444Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16537 | 0.00 h | fresh | 0 products |
| PriceCharting PAL | 17034 | 562.53 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 24
- Live CeX API request rate: 91.7%
- Cache hit rate: 8.3%
- Current-catalog replay local hit rate: 79.5% (383/482)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16537)
- Miss reasons: LOCAL_MATCH_FAILED=5236, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=48, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 10 | 0.01 h | 0.01 h | 0.02 h |
| Queue → first valuation attempt (latest run) | 10 | 0.01 h | 0.01 h | 0.01 h |
| First observation → safe reference (historical telemetry) | 456 | 1.04 h | 3.23 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 254 | 1.04 h | 4.27 h | 1628.51 h |
| First observation → notification (historical telemetry) | 29489 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

