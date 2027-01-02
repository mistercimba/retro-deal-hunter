# Local market catalog health

Generated: 2027-01-02T05:44:48.536Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16538 | 0.00 h | fresh | 1 products |
| PriceCharting PAL | 17034 | 728.41 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 71
- Live CeX API request rate: 33.8%
- Cache hit rate: 66.2%
- Current-catalog replay local hit rate: 83.5% (646/774)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16538)
- Miss reasons: LOCAL_MATCH_FAILED=5237, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=48, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 20 | 0.02 h | 3.05 h | 3.06 h |
| Queue → first valuation attempt (latest run) | 24 | 0.01 h | 0.01 h | 0.01 h |
| First observation → safe reference (historical telemetry) | 776 | 1.04 h | 3.05 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 475 | 1.05 h | 3.06 h | 1628.51 h |
| First observation → notification (historical telemetry) | 29476 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

