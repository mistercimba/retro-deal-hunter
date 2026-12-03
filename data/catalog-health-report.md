# Local market catalog health

Generated: 2026-12-03T09:48:54.769Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16531 | 0.00 h | fresh | 3 products |
| PriceCharting PAL | 17034 | 12.48 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 14
- Live CeX API request rate: 78.6%
- Cache hit rate: 21.4%
- Current-catalog replay local hit rate: 73.3% (88/120)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10625/16531)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 5 | 0.00 h | 0.02 h | 0.02 h |
| Queue → first valuation attempt (latest run) | 5 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 74 | 0.82 h | 44.02 h | 904.17 h |
| First observation → Watch+ (historical telemetry) | 28 | 0.08 h | 142.29 h | 149.69 h |
| First observation → notification (historical telemetry) | 29813 | 0.00 h | 0.00 h | 0.15 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

