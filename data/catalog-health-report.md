# Local market catalog health

Generated: 2026-12-17T01:54:39.553Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16535 | 19.01 h | stale | 0 products |
| PriceCharting PAL | 17034 | 340.58 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 8
- Live CeX API request rate: 12.5%
- Cache hit rate: 87.5%
- Current-catalog replay local hit rate: 0.0% (0/244)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16535)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 2 | 0.00 h | 0.05 h | 0.05 h |
| Queue → first valuation attempt (latest run) | 3 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 214 | 1.05 h | 44.02 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 103 | 1.19 h | 149.69 h | 906.02 h |
| First observation → notification (historical telemetry) | 29578 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

