# Local market catalog health

Generated: 2026-12-20T17:41:18.035Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16535 | 106.78 h | stale | 0 products |
| PriceCharting PAL | 17034 | 428.35 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 10
- Live CeX API request rate: 80.0%
- Cache hit rate: 20.0%
- Current-catalog replay local hit rate: 0.0% (0/285)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16535)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 4 | 0.04 h | 0.04 h | 0.04 h |
| Queue → first valuation attempt (latest run) | 4 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 265 | 1.05 h | 20.20 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 112 | 1.06 h | 147.24 h | 906.02 h |
| First observation → notification (historical telemetry) | 29547 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

