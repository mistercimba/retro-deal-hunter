# Local market catalog health

Generated: 2026-12-13T13:48:56.777Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16534 | 0.00 h | fresh | 157 products |
| PriceCharting PAL | 17034 | 256.48 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 83
- Live CeX API request rate: 20.5%
- Cache hit rate: 79.5%
- Current-catalog replay local hit rate: 67.5% (181/268)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16534)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 22 | 0.01 h | 2.99 h | 2.99 h |
| Queue → first valuation attempt (latest run) | 23 | 0.00 h | 0.01 h | 0.01 h |
| First observation → safe reference (historical telemetry) | 164 | 1.05 h | 149.69 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 82 | 1.20 h | 386.03 h | 906.02 h |
| First observation → notification (historical telemetry) | 29639 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

