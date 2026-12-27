# Local market catalog health

Generated: 2026-12-27T01:04:07.499Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16536 | 0.00 h | fresh | 34 products |
| PriceCharting PAL | 17034 | 579.73 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 25
- Live CeX API request rate: 68.0%
- Cache hit rate: 32.0%
- Current-catalog replay local hit rate: 82.1% (454/553)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10627/16536)
- Miss reasons: LOCAL_MATCH_FAILED=5236, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=48, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 25 | 0.06 h | 0.07 h | 0.07 h |
| Queue → first valuation attempt (latest run) | 25 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 537 | 1.04 h | 3.04 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 311 | 1.04 h | 3.06 h | 1628.51 h |
| First observation → notification (historical telemetry) | 29484 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

