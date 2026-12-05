# Local market catalog health

Generated: 2026-12-05T21:48:48.389Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16531 | 0.00 h | fresh | 236 products |
| PriceCharting PAL | 17034 | 72.48 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 28
- Live CeX API request rate: 46.4%
- Cache hit rate: 53.6%
- Current-catalog replay local hit rate: 70.5% (105/149)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10625/16531)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 4 | 0.00 h | 0.00 h | 0.00 h |
| Queue → first valuation attempt (latest run) | 8 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 87 | 1.04 h | 142.29 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 34 | 1.04 h | 142.29 h | 902.03 h |
| First observation → notification (historical telemetry) | 29763 | 0.00 h | 0.00 h | 0.14 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

