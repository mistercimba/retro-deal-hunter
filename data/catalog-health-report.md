# Local market catalog health

Generated: 2026-12-14T01:26:11.839Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16534 | 0.00 h | fresh | 26 products |
| PriceCharting PAL | 17034 | 268.10 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 20
- Live CeX API request rate: 55.0%
- Cache hit rate: 45.0%
- Current-catalog replay local hit rate: 78.3% (170/217)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16534)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=622, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 2 | 0.02 h | 0.03 h | 0.03 h |
| Queue → first valuation attempt (latest run) | 5 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 173 | 1.06 h | 147.24 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 86 | 1.20 h | 386.03 h | 906.02 h |
| First observation → notification (historical telemetry) | 29626 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

