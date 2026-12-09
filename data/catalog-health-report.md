# Local market catalog health

Generated: 2026-12-09T13:49:45.960Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16532 | 0.02 h | fresh | 162 products |
| PriceCharting PAL | 17034 | 160.50 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 15
- Live CeX API request rate: 13.3%
- Cache hit rate: 86.7%
- Current-catalog replay local hit rate: 71.6% (106/148)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10626/16532)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 3 | 0.00 h | 0.00 h | 0.00 h |
| Queue → first valuation attempt (latest run) | 4 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 102 | 1.25 h | 386.03 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 45 | 1.25 h | 518.04 h | 906.02 h |
| First observation → notification (historical telemetry) | 29721 | 0.00 h | 0.00 h | 0.14 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

