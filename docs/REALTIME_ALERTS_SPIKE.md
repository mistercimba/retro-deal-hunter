# Realtime Alerts + Unified Discovery Spike

Date: 2026-09-14

## Purpose

Capture the architecture ideas discussed after direct OLX recovery so they are not lost, without changing production behavior yet. This spike is intentionally future-facing. The active roadmap NEXT ACTION remains the direct OLX Deal Recall / Time-to-Deal audit.

Guiding rule: only ship a change when it helps us find a good deal earlier, with more confidence, or with less operational risk.

## Candidate architecture

### 1. Fan-in discovery feed

Keep crawlers independent, but unify their useful discovery output:

- OLX Direct Heavy remains the primary/authoritative OLX path.
- OLX Fresh remains an independent low-latency/fallback scout.
- Vinted remains independent.
- All three may project compact, deduplicated discoveries into one shared feed keyed by `source + listingId`.
- Do **not** dump all raw Heavy search results into the feed; only new/re-evaluated candidates that already passed the relevant discovery/quality gates.
- Keep rich detail, visual evidence, bundle parsing and valuation in their existing dedicated outputs.

Goal: `fresh-listings.json` becomes the reliable answer to “what appeared?”, while deep outputs answer “what did we learn later?”.

### 2. Immediate high-confidence alert lane

Add a direct webhook path (Telegram and/or Discord) only after final deal classification and hard blockers.

Initial alert policy candidate:

- `🔥 GRANDA BLAST` -> immediate push.
- `🔥 Strong Deal` -> immediate push.
- `👀 Watch` / `Pass` -> no realtime push; leave to ChatGPT Hunter / deep analysis.
- Do not trigger from raw Deal Score alone.
- Continue to respect identity, condition, CeX/valuation safety, repro/fake, optical loose/disc-only and buyer-profile hard gates.

Current Deal Score v4 economics remain the starting point, not a new parallel policy:

- GRANDA BLAST: ask <= 25% of conservative realizable reference, spread >= EUR 25, score >= 78, plus existing identity/condition/CeX safety requirements.
- Strong Deal: ask <= 60% of conservative realizable reference, spread >= EUR 10, score >= 58, plus existing hard gates.

### 3. Future `URGENT DISCOVERY` lane

Potential second phase, deliberately distinct from BUY/Strong/Blast:

- for high-priority grails or obviously absurd bundles that may disappear before full enrichment;
- message must explicitly say `VERIFICAR JÁ`, never imply BUY;
- possible examples: Zelda NES, other top-priority collector targets, or visually obvious underpriced bundles;
- should only be implemented after measuring noise/false positives from the first high-confidence webhook phase.

### 4. Notification ledger state machine

Reuse `data/notification-state.json`; do not create a second dedupe ledger.

Separate observation state from alert-delivery state.

Candidate monotonic alert state:

`observed -> Strong sent -> Blast sent`

Rules:

- same listing may be observed repeatedly by Fresh, Heavy, price-drop and deep surfaces;
- one canonical identity remains `source + listingId`;
- first transition into Strong may alert once;
- first transition into Blast may alert once;
- Strong -> Blast is a material upgrade and may alert again;
- repeated Strong -> Strong / Blast -> Blast with no material delta stays silent;
- downgrades never produce realtime push;
- material price drops may re-alert a listing that was already Strong/Blast.

### 5. Price-drop policy

Reuse the existing marketplace definition rather than adding another realtime-only threshold:

- absolute drop >= EUR 5; **and**
- percentage drop >= 20%.

Examples:

- EUR 50 -> EUR 39 = material (EUR 11, 22%).
- EUR 50 -> EUR 45 = not material (EUR 5, 10%).
- EUR 20 -> EUR 15 = material (EUR 5, 25%).

If the price drop also changes classification (for example Strong -> Blast), the classification upgrade is the primary alert reason.

### 6. Delivery semantics

Preferred contract:

- discovery: at-least-once;
- processing: idempotent by `source + listingId`;
- webhook delivery: at-least-once;
- notification ledger confirms delivery only after the webhook returns HTTP 2xx.

Do **not** persist `strongSentAt` / `blastSentAt` before successful delivery.

Accepted trade-off: if the destination receives a message but the runner dies before Git state is committed, a later run may rarely duplicate the alert. This is preferable to falsely recording delivery and permanently missing an important deal.

Exactly-once delivery via transactional outbox / destination idempotency is out of scope unless real duplicate pain justifies the extra infrastructure.

### 7. Actionable notification UX

Realtime payload should minimize decision latency and cognitive load. Candidate fields:

- classification (`GRANDA BLAST` / `Strong Deal` / future `VERIFICAR JÁ`);
- title + platform;
- current ask;
- previous ask when relevant;
- conservative reference;
- ask/reference ratio;
- absolute spread;
- one-line reason / material delta;
- direct listing link.

For an upgrade caused by price drop, prefer language such as:

`🚨 GRANDA BLAST — upgrade from Strong`
`EUR 80 -> EUR 55`
`Ask now 24% of conservative reference`
`Open listing`

### 8. Direct marketplace link, not an intermediate view

Default recommendation for the realtime alert:

- link straight to the canonical OLX/Vinted listing URL;
- let normal mobile universal-link/app-link handling open the native marketplace app when supported, with browser fallback;
- do not insert an internal redirect/intermediate page into the critical path merely for tracking or presentation;
- preserve all useful context directly in the notification message so the first tap can go straight to the seller/listing.

An optional secondary internal/context link could be considered later, but it should never replace the direct marketplace CTA in the urgent path.

Reason: an intermediate page adds latency and a new failure surface exactly where reaction time matters most.

### 9. Visual analysis: asynchronous without brokers

Do not introduce Redis/RabbitMQ at current scale.

If repeated evidence shows visual work materially delays deal decisions:

- persist a bounded `visual analysis pending` state/queue in normal repo state;
- let a separate GitHub Actions workflow process deferred visual candidates independently;
- update the existing evidence/valuation outputs when complete;
- keep discovery and high-confidence alert paths unblocked.

Only consider a real message broker if GitHub-workflow-based async processing becomes measurably inadequate.

### 10. Database migration: deferred

Do not replace JSON/Git with SQLite/MongoDB merely for architectural neatness.

Current advantages of JSON + Git:

- audit trail and diffs;
- reproducible state transitions;
- easy rollback;
- no persistent service/cost;
- compatible with ephemeral GitHub-hosted runners;
- existing stale-generation and semantic merge protections.

Revisit database storage only with evidence such as:

- JSON parse/read/write cost becoming a real bottleneck;
- repository growth becoming operationally material;
- very large historical observation sets;
- frequent complex historical queries;
- state contention that cannot be safely handled through existing publication guards.

If that threshold is reached, evaluate storage separately from crawler architecture; do not casually commit a mutable SQLite database into Git.

### 11. Notification payload is part of the critical path

Treat alert formatting as operational infrastructure, not cosmetic UI. The alert itself is the decision surface immediately before action.

Candidate presentation rules:

- first line carries the verdict and ask price so the user can triage from the lock screen;
- emphasize the critical numbers supported by the destination formatting: ask, conservative reference, spread and ask/reference ratio;
- use a small, stable emoji vocabulary as metadata rather than decoration, for example `🔥` for GRANDA BLAST, `📉` for material price drop and `📦` for bundle;
- keep the body short enough that the important economics are visible without expanding the message;
- use a native URL button/component where the selected destination supports one, pointing directly at the canonical marketplace URL;
- provider-specific formatting must not change the underlying alert semantics or require a separate deal policy.

A candidate compact payload shape:

`🔥 GRANDA BLAST — EUR 55`
`GameCube bundle — OLX`
`Ref EUR 230 | Spread EUR 175 | Ask 24%`
`📉 EUR 80 -> EUR 55` (only when relevant)
`[Abrir anúncio]`

The exact presentation should be tested on a real phone screen before production rollout; desktop readability is secondary for this use case.

### 12. Test alerts without contaminating production state

Do **not** make the live market the first webhook test, and do **not** inject a fake GRANDA BLAST into the production `notification-state.json`.

Preferred staged test plan:

1. Create deterministic test fixtures for at least: new Strong, new GRANDA BLAST, Strong -> Blast upgrade, material price drop without class upgrade, non-material price drop and hard-blocked candidate.
2. Keep message formatting as a pure/deterministic function and regression-test the generated payload text/components from those fixtures.
3. Test the delivery adapter against mocked HTTP outcomes: `2xx` permits delivery-state persistence; timeout/5xx/non-success must leave delivery unconfirmed and retryable.
4. Use a separate test destination (test Discord webhook/channel or Telegram test chat/bot target) for an explicit manually triggered end-to-end canary. Prefix test messages clearly with `TEST`.
5. Keep production ledger/state isolated during canary testing, for example through an explicit test state path or no-persist/dry-run mode.
6. Only after formatter, retry and phone-rendering checks pass, wire the adapter into the real final-classification stage with production dispatch initially gated by configuration.
7. First production alerts should come from genuine Strong/GRANDA BLAST decisions; do not manufacture marketplace state merely to exercise production delivery.

Reason: we want to validate both the human UX and the failure semantics before a genuine time-sensitive deal depends on the new channel.

### 13. Implementation seam: decide first, render second, deliver last

When implementation begins, the first code seam should be the **notification decision/state transition**, not the Telegram/Discord formatter.

Start with deterministic fixtures that freeze the desired transitions, then make the ledger logic produce a provider-neutral `AlertIntent` (name illustrative) from current listing/valuation state plus prior notification state.

Conceptual flow:

`listing + valuation + prior ledger -> AlertIntent -> formatter -> transport -> delivery acknowledgement -> ledger commit`

The `AlertIntent` should contain only already-decided alert semantics, for example:

- canonical key (`source + listingId`);
- alert level (`strong`, `blast`, future `urgent-discovery`);
- material reason (`new-strong`, `new-blast`, `strong-to-blast`, `material-price-drop`);
- relevant deltas and economics already calculated by the policy layer;
- canonical marketplace URL;
- whether delivery is required for the requested channel.

The exact schema can be refined during implementation, but the ownership boundary should remain strict:

- **state/decision layer owns business semantics and idempotency**;
- **formatter owns presentation only** and must not infer classification, retry eligibility or hard-gate policy;
- **transport owns I/O only** and must not mutate delivery state before a successful response;
- **ledger commit owns acknowledgement** after HTTP 2xx.

Why this order:

- the formatter becomes trivial and safe to snapshot-test once it receives a normalized intent;
- Telegram and Discord can share the same decision semantics;
- retry/dedupe behavior is testable without a network;
- future destinations can be added without copying deal logic;
- a presentation change cannot accidentally alter whether a deal should alert.

Implementation preference: **fixtures first, state transition second, formatter third, transport fourth**. This is not a reason to start the realtime-alert project before the current P1 Deal Recall / Time-to-Deal audit; it only records the preferred internal order once that work is selected.

## Questions to answer before implementation

1. Telegram vs Discord vs both for the first production channel?
2. Exact secret/config handling in GitHub Actions and how to test delivery without spamming production.
3. Which pipeline stage owns webhook dispatch so it sees the **final** classification and buyer-profile decision.
4. How to evolve `notification-state.json` schema compatibly to separate observed state from per-channel delivered alert level.
5. Whether one delivery field is enough initially or whether channel-specific delivery state (`telegram`, `discord`) is needed from day one.
6. How delivery retries interact with the existing semantic notification-ledger conflict/rebase handling.
7. Whether Heavy candidates should publish to the unified discovery feed before detail, after detail, or after refine; choose the earliest safe projection that does not contaminate the feed with junk.
8. Measure false-positive/noise rate before enabling any future `URGENT DISCOVERY` lane.
9. Confirm canonical marketplace URLs reliably invoke native apps through normal mobile app/universal-link behavior; avoid custom URL schemes unless genuinely necessary and stable.
10. Which destination gives the best phone notification UX for verdict-first text plus a direct canonical-URL button.
11. Define the safest test-mode contract: separate destination plus isolated state path vs explicit no-persist/dry-run mode.
12. Define the minimum stable provider-neutral `AlertIntent` schema without duplicating Deal Score/valuation policy inside the notification layer.

## Non-goals for the first implementation

- no Redis/RabbitMQ;
- no MongoDB/hosted DB migration;
- no exactly-once distributed delivery guarantee;
- no widening Deal Score thresholds;
- no bypassing identity/condition/repro safety gates;
- no intermediate dashboard required for opening an urgent listing;
- no coupling OLX Heavy, OLX Fresh and Vinted into one crawler process;
- no fake production ledger entries merely to test webhook presentation or delivery;
- no business-policy inference inside provider-specific formatters or HTTP adapters.

## Suggested implementation order — only after current P1 audit

1. Prove whether unifying Heavy discoveries into the shared Fresh feed improves coverage/time-to-deal.
2. Freeze deterministic fixtures for notification transitions and the provider-neutral alert-intent contract.
3. Refactor/extend notification-ledger logic so a pure decision/state-transition layer owns observed-vs-delivered semantics, upgrades, material price drops and retry eligibility.
4. Implement deterministic formatter(s) that consume only the normalized alert intent; no business-policy inference in Telegram/Discord formatting.
5. Add one webhook transport behind configuration/secrets with mocked failure/success delivery tests and persist delivery only after HTTP 2xx.
6. Validate an explicit `TEST` canary against a separate destination while keeping production state isolated.
7. Alert only final Strong/GRANDA BLAST classifications initially.
8. Measure delivery latency, duplicate rate, false positives, phone readability and actual usefulness.
9. Consider `URGENT DISCOVERY` only after the high-confidence lane is quiet and trustworthy.
10. Consider separate visual workflow only if visual deferral is shown to cost real deals.
11. Revisit database/broker infrastructure only from measured pain.
