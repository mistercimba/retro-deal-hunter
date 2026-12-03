# Local market catalog health

Generated: 2026-12-03T21:48:02.905Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16531 | 0.00 h | fresh | 192 products |
| PriceCharting PAL | 17034 | 24.47 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 42
- Live CeX API request rate: 38.1%
- Cache hit rate: 61.9%
- Current-catalog replay local hit rate: 68.2% (103/151)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10625/16531)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 7 | 0.00 h | 0.01 h | 0.01 h |
| Queue → first valuation attempt (latest run) | 10 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 76 | 0.82 h | 44.02 h | 904.17 h |
| First observation → Watch+ (historical telemetry) | 31 | 1.20 h | 25.81 h | 149.69 h |
| First observation → notification (historical telemetry) | 29802 | 0.00 h | 0.00 h | 0.15 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

