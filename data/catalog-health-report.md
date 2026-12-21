# Local market catalog health

Generated: 2026-12-21T19:26:35.590Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16535 | 132.54 h | stale | 0 products |
| PriceCharting PAL | 17034 | 454.11 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 40
- Live CeX API request rate: 20.0%
- Cache hit rate: 80.0%
- Current-catalog replay local hit rate: 0.0% (0/338)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16535)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 13 | 0.00 h | 0.05 h | 3.01 h |
| Queue → first valuation attempt (latest run) | 17 | 0.00 h | 0.01 h | 0.01 h |
| First observation → safe reference (historical telemetry) | 290 | 1.05 h | 12.03 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 126 | 1.05 h | 142.29 h | 906.02 h |
| First observation → notification (historical telemetry) | 29534 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

