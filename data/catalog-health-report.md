# Local market catalog health

Generated: 2026-12-05T03:09:38.760Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16531 | 0.00 h | fresh | 0 products |
| PriceCharting PAL | 17034 | 53.83 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 38
- Live CeX API request rate: 5.3%
- Cache hit rate: 94.7%
- Current-catalog replay local hit rate: 71.2% (109/153)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10625/16531)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 6 | 0.00 h | 0.00 h | 0.00 h |
| Queue → first valuation attempt (latest run) | 9 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 82 | 0.82 h | 44.02 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 32 | 0.19 h | 25.81 h | 149.69 h |
| First observation → notification (historical telemetry) | 29782 | 0.00 h | 0.00 h | 0.14 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

