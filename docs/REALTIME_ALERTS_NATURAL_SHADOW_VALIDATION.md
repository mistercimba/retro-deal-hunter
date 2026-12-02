# Natural Discord shadow validation — historical no-send observer

> This document records the read-only observer baseline. Its no-send and no-ack claims describe that observer only. The bounded post-merge sender is documented in [REALTIME_ALERTS_NATURAL_DISCORD_DELIVERY.md](REALTIME_ALERTS_NATURAL_DISCORD_DELIVERY.md).

## Trigger and qualification

The observer runs after successful `OLX Retro Search` or `Vinted Retro Search` completions on `main`. Native `schedule` runs retain their existing path. A `workflow_dispatch` is rejected by default; the gate accepts only the one independently reviewed external-scheduler run recorded below, when the event metadata, persisted `triggerSource`, and pre-run production state all match. The exception is pinned to that run ID and cannot make other manual dispatches eligible. No producer workflow is changed.

A run is a **qualifying positive-intent sample** only when the producer completion passes the source gate, the current shortlist is marked `current`, and at least one eligible final decision becomes an intent. A successful observation with zero intents is recorded as aggregate-only and does not validate the positive-intent case.

At merge baseline `584454e68841bc21568a3079f03e069f62dd634a`, `data/deal-shortlist.json` was generated at `2026-09-25T11:37:24.833Z` UTC, was `current` with 5 rows, and had zero `Strong Deal` / `GRANDA BLAST` rows. This baseline preceded the recorded first observer validation below.

## Read-only flow

The observer checks out the current `main` snapshot after the producer completes and reads `data/deal-shortlist.json`. It does not edit the file, commit or publish anything. It accepts only the already-computed final `🔥 Strong Deal` and `🔥 GRANDA BLAST` classes, preserving the `source + listingId` identity tuple internally so equal textual IDs from OLX and Vinted remain separate.

Inputs are capped at 5,000 rows and output is capped at 10 intents. The temporary manifest contains only source, a truncated hash of the source-qualified listing identity, final class, and a stable opaque intent key. It contains no raw listing IDs, title, URL, seller, image, price, or marketplace payload. The manifest stays in runner temporary storage and is not uploaded. Job logs and the GitHub Actions summary contain aggregates only: upstream run metadata, input/unique/duplicate/conflict counts, intent counts by source, cap deferrals, qualification flag and timestamp.

The module performs no marketplace or Discord HTTP requests, invokes no sender, reads no secret or webhook, accesses no `notification-state`, and writes no product or publication data. GitHub Actions checks out the repository to read the existing shortlist; that platform checkout is the only network-dependent input step.

`sendEnabled=false` is fixed in code. HTTP is never attempted, so `http2xxAt` remains null and no acknowledgement is persisted. The existing 2xx acknowledgement rule remains a pure deterministic contract only.

## Natural observation — aggregate-only / zero-intent sample

On 2026-09-25, the natural Vinted producer run [36138400270](https://github.com/mistercimba/vinted-retro-search/actions/runs/36138400270) completed successfully on `main` at `903ccdf0829c44a42c4bac45135acb5d7a74c778`, with event `schedule`. Its observer [36138499758](https://github.com/mistercimba/vinted-retro-search/actions/runs/36138499758) also completed successfully on `main`. The observer checked out that exact `main` SHA and read the existing shortlist, whose metadata was `current` with 5 rows.

The aggregate result was **0 intents total (OLX 0, Vinted 0)**, with `sendEnabled=false`; this is an **aggregate-only / zero-intent sample**, not a qualifying positive-intent sample. It does not satisfy the pending positive-path validation.

A second natural observation followed. The observer run [36157515170](https://github.com/mistercimba/vinted-retro-search/actions/runs/36157515170) completed successfully on `main` at `1e525b1153d19c67f78c1e127d91bc3842b22174`. Its workflow gate accepts only a successful native `schedule` producer completion on `main`; the observer itself was not manually dispatched. It checked out the current shortlist, marked `current` with 5 rows, and reported **0 intents total (OLX 0, Vinted 0)**. This is another **aggregate-only / zero-intent** sample and does not validate the positive-intent case.

The observer summary and source code confirm `sendEnabled=false` and HTTP not attempted. The observer made no marketplace or Discord HTTP requests, called no sender, read no secret or webhook, accessed no `notification-state`, and made no publication or product-data write. Logs contain aggregate counts only and no listing IDs. The workflow's GitHub checkout is the only network-dependent input step; ordinary scheduled producer work is outside this observer-only boundary.


The observer logs report only aggregate counts and contain no listing IDs. No marketplace or Discord HTTP request was made; no sender was invoked; no secrets or webhook were read; no `notification-state` was accessed; and no publication or product-data write occurred. The temporary output remained runner-local. These claims describe the observer flow; the producer's ordinary Vinted scheduled work is outside this no-send observer boundary.

## First observer validation — aggregate-only / zero-intent

Vinted producer run [36179076104](https://github.com/mistercimba/vinted-retro-search/actions/runs/36179076104) completed successfully on `main` at `39c45b0a0a8b548c7d8af59375be37f9d3a6136c`, with GitHub event `workflow_dispatch`, run attempt 1, and run metadata timestamps 19:20:30–19:25:33 UTC. Its workflow log selected `triggerSource=external_scheduler`; the dispatch was not forced. The pre-run state at the run's head SHA showed the previous successful external-scheduler run at 07:24:34 UTC, outside the 20-minute retry deduplication window. The post-run state matched ID `36179076104`, `status=success`, and `triggerSource=external_scheduler`, with completion timestamp 19:25:21 UTC.

The observer's original event-only gate would have skipped this run. The revised gate records a narrowly attested exception for this exact run ID after checking workflow identity, main ref/SHA, success, attempt, actor metadata, the matching post-run state, and the prior state. Any other `workflow_dispatch` remains rejected. Because the run has already completed, this is a deterministic retrospective observer validation from its recorded metadata and the exact shortlist revision; no workflow was replayed or dispatched.

The shortlist at post-run commit `1f75e208da3c8fe488c7c5eb31ec8d4164201df8` was `current`, generated at 19:25:13 UTC, and contained 7 rows. It had **0 Strong Deal / GRANDA BLAST decisions**, producing **0 intents total (OLX 0, Vinted 0)**. Record this as **aggregate-only / zero-intent**, not positive-intent validation.

This observer validation itself performs no marketplace or Discord HTTP requests, reads no webhook or secret, invokes no sender, accesses no `notification-state`, and publishes no data. `sendEnabled=false` remains fixed. The producer's ordinary Vinted discovery and publishing work is outside the observer-only boundary.

## Test coverage

Synthetic deterministic tests cover final-class filtering, source-qualified dedupe, raw-ID redaction, conflicting decisions, stale/malformed/oversized input, the 10-intent limit, 2xx-only acknowledgement semantics, aggregate-only summary output, and native-schedule plus narrowly attested external-dispatch provenance guards. An arbitrary manual dispatch, mismatched prior state, wrong run ID, wrong branch or unsuccessful completion is rejected. The natural observer is not manually dispatched as part of this PR.
