# Local market catalog health

Generated: 2026-12-12T21:48:44.999Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16534 | 0.00 h | fresh | 24 products |
| PriceCharting PAL | 17034 | 240.48 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 53
- Live CeX API request rate: 30.2%
- Cache hit rate: 69.8%
- Current-catalog replay local hit rate: 75.2% (173/230)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16534)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 12 | 0.00 h | 0.02 h | 0.04 h |
| Queue → first valuation attempt (latest run) | 15 | 0.00 h | 0.01 h | 0.01 h |
| First observation → safe reference (historical telemetry) | 156 | 1.05 h | 212.69 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 78 | 1.20 h | 467.48 h | 906.02 h |
| First observation → notification (historical telemetry) | 29650 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

