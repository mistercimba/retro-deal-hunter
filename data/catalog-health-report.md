# Local market catalog health

Generated: 2026-12-03T12:08:05.966Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16531 | 0.00 h | fresh | 41 products |
| PriceCharting PAL | 17034 | 14.80 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 19
- Live CeX API request rate: 10.5%
- Cache hit rate: 89.5%
- Current-catalog replay local hit rate: 70.1% (89/127)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10625/16531)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 6 | 0.00 h | 0.02 h | 0.02 h |
| Queue → first valuation attempt (latest run) | 6 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 75 | 0.82 h | 44.02 h | 904.17 h |
| First observation → Watch+ (historical telemetry) | 29 | 0.19 h | 142.29 h | 149.69 h |
| First observation → notification (historical telemetry) | 29808 | 0.00 h | 0.00 h | 0.15 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

