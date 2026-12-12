# Local market catalog health

Generated: 2026-12-12T13:50:12.705Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16534 | 0.02 h | fresh | 117 products |
| PriceCharting PAL | 17034 | 232.50 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 32
- Live CeX API request rate: 71.9%
- Cache hit rate: 28.1%
- Current-catalog replay local hit rate: 72.9% (145/199)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16534)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 12 | 0.01 h | 0.01 h | 0.01 h |
| Queue → first valuation attempt (latest run) | 12 | 0.01 h | 0.01 h | 0.01 h |
| First observation → safe reference (historical telemetry) | 146 | 1.05 h | 214.76 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 77 | 1.20 h | 467.48 h | 906.02 h |
| First observation → notification (historical telemetry) | 29663 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

