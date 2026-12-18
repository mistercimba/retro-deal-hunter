# Local market catalog health

Generated: 2026-12-18T07:07:25.423Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16535 | 48.22 h | stale | 0 products |
| PriceCharting PAL | 17034 | 369.79 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 12
- Live CeX API request rate: 25.0%
- Cache hit rate: 75.0%
- Current-catalog replay local hit rate: 0.0% (0/266)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16535)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 1 | 0.01 h | 0.01 h | 0.01 h |
| Queue → first valuation attempt (latest run) | 5 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 235 | 1.05 h | 28.04 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 104 | 1.06 h | 149.69 h | 906.02 h |
| First observation → notification (historical telemetry) | 29583 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

