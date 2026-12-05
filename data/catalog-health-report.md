# Local market catalog health

Generated: 2026-12-05T13:48:57.769Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16531 | 0.00 h | fresh | 151 products |
| PriceCharting PAL | 17034 | 64.48 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 29
- Live CeX API request rate: 13.8%
- Cache hit rate: 86.2%
- Current-catalog replay local hit rate: 76.0% (111/146)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10625/16531)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 5 | 0.00 h | 0.00 h | 0.00 h |
| Queue → first valuation attempt (latest run) | 5 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 84 | 1.20 h | 142.29 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 32 | 1.20 h | 142.29 h | 902.03 h |
| First observation → notification (historical telemetry) | 29781 | 0.00 h | 0.00 h | 0.14 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

