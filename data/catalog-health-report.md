# Local market catalog health

Generated: 2026-12-07T13:48:01.616Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16530 | 0.00 h | fresh | 115 products |
| PriceCharting PAL | 17034 | 112.47 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 42
- Live CeX API request rate: 9.5%
- Cache hit rate: 90.5%
- Current-catalog replay local hit rate: 61.8% (105/170)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10624/16530)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 7 | 0.00 h | 0.02 h | 0.02 h |
| Queue → first valuation attempt (latest run) | 8 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 95 | 1.25 h | 149.69 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 39 | 1.20 h | 149.69 h | 906.02 h |
| First observation → notification (historical telemetry) | 29741 | 0.00 h | 0.00 h | 0.14 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

