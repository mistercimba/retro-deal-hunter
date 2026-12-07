# Local market catalog health

Generated: 2026-12-07T02:58:35.754Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16530 | 0.00 h | fresh | 52 products |
| PriceCharting PAL | 17034 | 101.64 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 61
- Live CeX API request rate: 16.4%
- Cache hit rate: 83.6%
- Current-catalog replay local hit rate: 64.5% (120/186)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10624/16530)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 7 | 0.00 h | 0.04 h | 0.04 h |
| Queue → first valuation attempt (latest run) | 10 | 0.00 h | 0.00 h | 0.01 h |
| First observation → safe reference (historical telemetry) | 92 | 1.20 h | 147.24 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 36 | 1.20 h | 147.24 h | 906.02 h |
| First observation → notification (historical telemetry) | 29742 | 0.00 h | 0.00 h | 0.14 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

