# Local market catalog health

Generated: 2026-12-27T13:44:56.404Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16536 | 0.00 h | fresh | 211 products |
| PriceCharting PAL | 17034 | 592.42 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 35
- Live CeX API request rate: 28.6%
- Cache hit rate: 71.4%
- Current-catalog replay local hit rate: 82.0% (469/572)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10627/16536)
- Miss reasons: LOCAL_MATCH_FAILED=5236, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=48, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 11 | 0.00 h | 0.01 h | 0.01 h |
| Queue → first valuation attempt (latest run) | 13 | 0.00 h | 0.01 h | 0.01 h |
| First observation → safe reference (historical telemetry) | 549 | 1.04 h | 3.04 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 321 | 1.04 h | 3.05 h | 1628.51 h |
| First observation → notification (historical telemetry) | 29487 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

