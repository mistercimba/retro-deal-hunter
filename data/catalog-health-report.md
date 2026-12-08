# Local market catalog health

Generated: 2026-12-08T09:48:56.459Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16530 | 0.00 h | fresh | 14 products |
| PriceCharting PAL | 17034 | 132.48 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 36
- Live CeX API request rate: 16.7%
- Cache hit rate: 83.3%
- Current-catalog replay local hit rate: 63.4% (104/164)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10624/16530)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 5 | 0.00 h | 0.03 h | 0.03 h |
| Queue → first valuation attempt (latest run) | 7 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 97 | 1.25 h | 212.69 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 41 | 1.20 h | 149.69 h | 906.02 h |
| First observation → notification (historical telemetry) | 29730 | 0.00 h | 0.00 h | 0.14 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

