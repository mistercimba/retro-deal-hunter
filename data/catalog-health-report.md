# Local market catalog health

Generated: 2026-12-10T13:49:12.580Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16532 | 0.00 h | fresh | 112 products |
| PriceCharting PAL | 17034 | 184.49 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 72
- Live CeX API request rate: 16.7%
- Cache hit rate: 83.3%
- Current-catalog replay local hit rate: 63.0% (133/211)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10626/16532)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 12 | 0.00 h | 0.02 h | 0.08 h |
| Queue → first valuation attempt (latest run) | 14 | 0.00 h | 0.01 h | 0.01 h |
| First observation → safe reference (historical telemetry) | 112 | 1.25 h | 436.25 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 53 | 1.25 h | 566.02 h | 906.02 h |
| First observation → notification (historical telemetry) | 29707 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

