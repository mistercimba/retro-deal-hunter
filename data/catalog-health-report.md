# Local market catalog health

Generated: 2026-12-16T01:48:59.846Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16535 | 0.00 h | fresh | 36 products |
| PriceCharting PAL | 17034 | 316.48 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 1
- Live CeX API request rate: 0.0%
- Cache hit rate: 100.0%
- Current-catalog replay local hit rate: 81.7% (188/230)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16535)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 1 | 3.02 h | 3.02 h | 3.02 h |
| Queue → first valuation attempt (latest run) | 1 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 202 | 1.05 h | 45.06 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 99 | 1.20 h | 218.03 h | 906.02 h |
| First observation → notification (historical telemetry) | 29598 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

