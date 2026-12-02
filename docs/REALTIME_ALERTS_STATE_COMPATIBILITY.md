# Realtime alerts — notification-state compatibility check

**Review base:** `main` at `653d091c22264f65d51a3447501ce82575ce419b` (PR #356 merged).  
**Scope:** read-only code review plus deterministic tests; no production behavior or workflow changes.

## Current result

The proposed delivery substate from `docs/REALTIME_ALERTS_SHADOW_GATES.md` is **not compatible with the current v1 state path**:

- `normalizeNotificationState()` explicitly reconstructs each item from a fixed set of decision fields and resets the envelope version to v1.
- `mergeNotificationStates()` normalizes both inputs, merges those normalized records, creates a v1 envelope, then prunes it. Unknown `deliveryByChannel` fields therefore disappear before and during semantic rebase merge.
- `pruneNotificationState()` also normalizes first, then keeps the most recently observed identities up to the item cap. It has no delivery-pending awareness; even without reaching the cap, unknown delivery fields are stripped.

The deterministic proposal harness now imports these pure functions and asserts that a synthetic v2 item loses delivery substate under normalization, merge, and pruning, while its existing decision fields survive. These tests use in-memory objects only: no files, network, webhook, or production state are written.

## Consequence for the delivery-state gate

The PR #356 reference model demonstrates desired properties but does not prove compatibility with these production v1 helpers. A live delivery field cannot safely be added to the current payload as-is.

Before any integration, a separately reviewed schema decision must define:
- how v1 decision fields migrate without semantic changes;
- how all read/write paths and concurrent OLX/Vinted rebases preserve delivery acknowledgements and pending intents;
- how pending entries are protected from the 30,000-identity cap and how overflow fails closed;
- how downgrade/rollback reads the resulting state.

This is a design gate only. No choice to migrate the existing shared state or introduce another persisted ledger is made here. Both approaches require an explicit compatibility and ownership decision; do not infer that a reference-model merge is sufficient.

## Other gates still open

- **Discord isolation:** channel/webhook owner, dedicated test secret, test-mode switch and distinct test state path have not been supplied or verified.
- **Volume/runtime:** there is no multi-run qualifying-intent distribution or shadow runtime delta. Obtain counts from natural existing executions only; do not dispatch runs or add crawler traffic.
- **HTTP 2xx latency:** shadow mode has no request and must record no `http2xxAt`. Classification-to-2xx p50/p90 can only be measured after the isolated canary is explicitly authorized.
- **Cost:** runtime is not billing. Issue #324 remains open for account-level Actions spend/headroom evidence; do not infer monetary cost from workflow durations or the proposed 30-second ceiling.

The existing price-drop rule remains absolute decrease >= €5 **and** relative decrease >= 20%. The suggested maximum of 10 Discord attempts/run, 3 seconds per attempt and 30 seconds aggregate remains a proposal, not a validated capacity.

## Decision and next step

The compatibility failure is now deterministic and documented; the migration itself remains unapproved and unimplemented. The next exact step is to review/choose the delivery-state migration contract (shared-state v2 with every producer/merge path covered, or a separately justified store) and identify the isolated canary owner/configuration. Only after those decisions should natural-run shadow measurements be gathered and compared with cost/headroom evidence.

Until those gates are resolved, keep work to documentation and deterministic tests. No production integration, crawler, budget, cadence, scoring, valuation, filter, publication, or notification changes are authorized.
