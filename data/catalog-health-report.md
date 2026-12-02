# Local market catalog health

Generated: 2026-12-02T09:37:55.775Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16531 | 0.00 h | fresh | 506 products |
| PriceCharting PAL | 17034 | 10.91 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 13
- Live CeX API request rate: 69.2%
- Cache hit rate: 30.8%
- Current-catalog replay local hit rate: 75.6% (87/115)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10625/16531)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 2 | 0.00 h | 0.06 h | 0.06 h |
| Queue → first valuation attempt (latest run) | 2 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 70 | 1.78 h | 44.02 h | 904.17 h |
| First observation → Watch+ (historical telemetry) | 26 | 0.06 h | 142.29 h | 149.69 h |
| First observation → notification (historical telemetry) | 29841 | 0.00 h | 0.00 h | 0.15 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

