# Bounded natural Discord delivery

**Status:** merged; real natural delivery is proven for OLX and Vinted. Development and PR checks use mocked transport.

**Destination:** existing `discord-shadow-canary` Environment and configured webhook, which targets the administrator-confirmed private Discord channel.  
**Authorization:** the repository administrator explicitly authorized this bounded post-merge real-listing flow on 2026-09-30.

## Trigger and producer provenance

`.github/workflows/discord-natural-alert-delivery.yml` listens only for completed `OLX Retro Search` and `Vinted Retro Search` runs. It proceeds only for a successful first attempt on `main` and validates the immutable workflow ID, event kind, natural source, and the exact published shortlist.

The producer adds a small `meta.publisherRun` marker to its current shortlist in the same published data commit. It records workflow, workflow ID, run ID, attempt, event, `triggerSource` and whether the workflow dispatch was forced. The delivery gate requires that marker and shortlist generation time to match the completed upstream run.

- Native scheduled publications require `event=schedule` and `triggerSource=native_schedule_fallback`.
- External scheduler publications require `event=workflow_dispatch`, `triggerSource=external_scheduler`, `force=false`, the documented source cadence slot (OLX at 05:23, 11:23, 17:23 or 23:23 UTC; Vinted at 07:20 or 19:20 UTC, within five minutes), and the source production-state record to match the same successful run ID and completion window.
- Manual/forced dispatches, reruns, failed runs, stale output, a different publisher run ID, and unsupported events fail closed.

The cadence check follows the repository's existing natural-run convention. GitHub records an external scheduler as `workflow_dispatch`; the published source marker, non-forced input and expected slot together provide the repository's attestation.

## Final intent and deduplication

The workflow reads `data/deal-shortlist.json` from current `main` or, when another producer has already replaced it, the version that the triggering run published in its own `main` commit (#59). It does not score, revalue, reorder or re-evaluate safety gates. A candidate must already be classified as `🔥 Strong Deal` or `🔥 GRANDA BLAST`, have `notification.shouldNotify=true`, a non-empty existing notification delta, a valid source-qualified notification key, and a decision timestamp.

Candidates retain shortlist order. All not-yet-reserved candidates of a producer run go in its single message (#52). If they do not fit, the «reportar» links are dropped first and then the last candidates, which are counted as suppressed. A candidate that cannot be rendered safely is skipped without blocking the others. A stable intent key is a SHA-256 over the source-qualified listing identity, final class, decision timestamp and sorted existing deltas. The persistent `data/discord-delivery-state.json` stores that hash, a truncated identity hash and aggregate decision fields; it stores no raw listing ID, title, URL, seller data or listing payload. At 30,000 entries the workflow fails closed instead of pruning dedupe evidence.

The delivery job shares the `cex-shared-state` concurrency group with the OLX and Vinted shortlist-publishing jobs. GitHub acquires this job-level lock before the first step, so checkout and validation of `main` begin only after the lock is held; the single job keeps it through the Discord POST and outcome publication. This also serializes sender runs with each other. If a newer producer publishes first (OLX at :23 right after Vinted at :20), its `meta.publisherRun` replaces the older run marker. The delivery then looks, through the GitHub API, for the shortlist commit made during its own run and applies the same exact-run validation to it, together with the production state of that commit. Runs that finished more than 60 minutes ago are never recovered, and any missing or mismatched evidence leaves the delivery rejected. The qualification log says `snapshot=recovered` or `snapshot=current`. A serialized workflow reserves every chosen intent in the delivery ledger and pushes that claim to `main` **before** the Discord POST. A rerun sees the claim and cannot send the same intent again. Each Discord POST is attempted once, has a 3-second timeout, does not follow redirects and has no retry. After a 2xx response only, the sender records `status=acknowledged`, the HTTP code and acknowledgement time. Non-2xx and transport errors are recorded without an acknowledgement; the one-shot claim is terminal, so an uncertain result cannot create a duplicate message.

This deliberately favors no duplicate over automatic recovery after an ambiguous failure. A missed or uncertain delivery needs separate review; it is never replayed automatically.

## Message and permissions

With one candidate, the single message contains the final class, source, sanitized listing title, current ask price when present, and validated public listing URL. With several, it has one line per listing with a masked link, price, stated condition and «reportar» link. Only the expected OLX/Vinted Portugal hosts are accepted; Discord mention parsing is disabled. The payload remains in runner temporary storage.

GitHub Actions receives only `contents: write`, required to persist the one-shot claim and post-send outcome. The webhook secret is mapped only to the send step in the existing Environment. Logs and the Actions summary contain aggregate counts, outcome, HTTP status and measured request duration; they omit listing identifiers and message payloads. The existing hash-only delivery record also retains validated `elapsedMs` from the one transport attempt, for successful and failed requests. Missing/invalid timing is `null`/unmeasured, including configuration rejection or no attempt. Historical records remain compatible and receive no invented measurements.

## Deterministic verification and readiness

The PR checks use mocked transport to cover accepted/rejected provenance, shared-lock ordering and lifetime, recovery of a run's own output when a newer shortlist replaces it, rejection when that cannot be proven or is too old, exact-run publication matching, current/final eligibility, existing dedupe, one-message cap, reservation, HTTP 2xx acknowledgement, non-2xx/timeout/no-retry behavior, URL allowlisting, and listing-ID-free persistent state. The workflow is not manually dispatched, and the tests make no live Discord request.

Natural snapshots from 2026-09-27 through 2026-09-30 supplied a short observation window of 19 current outputs, 1,126 evaluated listing rows and 3 rows with `shouldNotify=true` across all surfaced classes (2 OLX, 1 Vinted). Only one also passed the final Strong Deal/GRANDA BLAST class gate: an OLX Strong Deal; the Vinted row and one OLX row were outside those classes, and no GRANDA BLAST appeared. This historical sample is not a sustained volume estimate.

### Natural delivery evidence reviewed on 2026-10-15

| Source | Producer | Delivery | Observed result |
|---|---|---|---|
| OLX, 2026-10-11 | [38104505338](https://github.com/mistercimba/vinted-retro-search/actions/runs/38104505338) | [38105274051](https://github.com/mistercimba/vinted-retro-search/actions/runs/38105274051) | One Strong Deal, one attempt, HTTP 204, persisted acknowledgement |
| Vinted, 2026-10-14 | [38569115497](https://github.com/mistercimba/vinted-retro-search/actions/runs/38569115497) | [38569782415](https://github.com/mistercimba/vinted-retro-search/actions/runs/38569782415) | One GRANDA BLAST, one attempt, HTTP 204, persisted acknowledgement |

Exact sender logs and `data/discord-delivery-state.json` agree. This closes first-natural-delivery validation for both sources. Neither old sender log nor ledger retained the transport duration, so claim-to-ack timestamps cannot establish HTTP latency. The persistence/log/summary repair makes that measurement reviewable on the next naturally eligible send. Sustained volume, latency percentiles and broader realtime readiness remain unestablished; the two successful deliveries alone do not establish them. No delivery is replayed or dispatched to fill that evidence gap.
