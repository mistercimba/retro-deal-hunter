# Realtime alerts — external Discord shadow canary readiness review

> Historical external-gate snapshot (2026-09-25). The administrator's 2026-09-30 authorization and confirmed Environment/webhook scope are recorded in [REALTIME_ALERTS_ADMIN_INPUT_RECONCILIATION.md](REALTIME_ALERTS_ADMIN_INPUT_RECONCILIATION.md). The bounded natural sender in this PR supersedes the historical wiring/send authorization blockers only for its one-message scope; HTTP 2xx latency and broader readiness evidence remain pending.

**Review result:** the administrative checklist is actionable as a request for evidence, but no external gate is closed by repository documentation. Inputs not supplied by an administrator remain explicitly unassigned, unverified, or unmeasured. This review invents no person, live Environment, channel, webhook, identifier, URL, permission value, cost, approval, or measurement.

## Gate status rules

- `BLOCKED`: required external owner, configuration, access, destination, or authorization has not been confirmed; dependent wiring/sending cannot proceed.
- `PENDING`: the measurement/evidence has not been collected. It remains pending until its prerequisite owner/access/authorization gates are resolved.
- `CLOSED`: required evidence has been supplied, meets its stated criteria, and has a named reviewer and review date. A deterministic mock or proposed resource name is not external evidence.

Each gate in the register below has one current status. Prerequisites and later measurement phases are described separately; a gate is never represented with a compound status.

## Readiness gate register

| Gate | Status | Exact close evidence |
|---|---|---|
| Offline v2/shadow contract and deterministic preflight | `CLOSED` | Existing deterministic regression/hosted PR evidence only; this does not prove external readiness |
| Named owner assignments and acceptance | `BLOCKED` | Named accountable identities and dated acceptance for each role listed below |
| GitHub Environment capability, protection and workflow permissions | `BLOCKED` | Repository administrator's read-only confirmations listed below; no Environment is created or changed |
| Private test destination and webhook custody | `BLOCKED` | Discord custodian's nonsecret privacy/isolation and credential-scope confirmations listed below; no channel/webhook is created or changed |
| Authorization to prepare wiring | `BLOCKED` | Separate dated approval to prepare/review a bounded wiring PR, with the fields specified below |
| Authorization for a real test send | `BLOCKED` | Separate dated approval to send, granted by the named approvers for the confirmed test destination and bounded window |
| Natural volume/runtime evidence | `PENDING` | Current per-lane counts are documented in the runtime audit; 20 successful natural runs per source are an informational checkpoint, not a binary readiness gate or proof of adequate p90 precision. Reassess runtime summaries with explicit sample size/uncertainty from existing natural runs only |
| HTTP 2xx latency evidence | `BLOCKED` | First requires verified test configuration, separate wiring approval, separately reviewed wiring and send authorization; then collect at least 30 eligible successful HTTP 2xx observations per source for event p50/p90 |
| Existing pipeline time-to-deal evidence | `PENDING` | Read-only compatible lifecycle observations under the existing Deal Recall audit's inclusion rules; missing timestamps remain null |
| Actual billed-cost evidence | `CLOSED` | Comparable seven-complete-UTC-day Actions usage report is recorded in the runtime audit and issue #324: $11.128 net account-wide / $10.942 net for this repository (2026-09-18–24). Exact shifted 10:05–10:05 interval remains unavailable; no spend is inferred from runtime |

The two authorization gates are independent. Wiring approval is not permission to send. Send approval is not implied by a test secret being present. Measurements are observational evidence and do not authorize wiring or sending.

## Simple handoff checklist — 2026-09-27

### 1. Already closed

- [x] Offline v2/shadow contracts and deterministic preflight. This is repository-level evidence only; it does not establish external readiness.
- [x] Comparable Actions billing for the seven complete UTC days **2026-09-18–24**: **$11.128 USD net account-wide** and **$10.942 USD net for this repository**. The exact shifted interval **2026-09-18 10:05–2026-09-25 10:05 UTC** remains unavailable.

### 2. The administrator can confirm now

These are read-only or nonsecret confirmations. Supplying them does **not** authorize wiring or sending.

- [ ] Name the accountable repository/cutover owner, GitHub Environment administrator, Discord destination/webhook custodian, canary operator, and billing owner; each accepts the role and dates that acceptance.
- [ ] Confirm whether protected GitHub Actions Environments are available; list the actual protection controls and approved approvers/deployment refs; describe the future workflow/job access model and minimum permissions.
- [ ] Confirm whether a test-only Environment is approved/available, how its credential can be isolated from production jobs, and the approved nonsecret key name/scope. Do not supply the credential.
- [ ] Confirm a private, dedicated Discord test destination, its nonsecret label and access restrictions; confirm whether a dedicated test webhook is allowed and name its lifecycle owner, rotation/revocation process and incident contact. Do not supply a webhook URL or token.

### 3. Wiring or real-send requires separate explicit authorization

- [ ] **Before wiring:** a dated approval to prepare/review a bounded wiring PR, with approver identities, approved Environment/destination, allowed payload fields, attempt/timeout limits, operator, stop/disable path and expiry. This authorizes preparation/review only; it does not authorize sending.
- [ ] **Before any real-send:** a separate dated send approval specifying the confirmed private destination, payload, test window, maximum sends/timeouts, named operator and stop decision-maker, disable/revocation path and expiry. A configured secret or wiring approval is not send authorization.
- [ ] **HTTP 2xx latency:** remains blocked until the approved wiring and separate send authorization exist; only then could eligible successful HTTP 2xx observations be measured under the stated gate.

### Still pending evidence

Natural volume/runtime and compatible pipeline time-to-deal evidence remain pending. The 20-success figure is an informational checkpoint, not an authorization or a readiness threshold. Current bounded decision: **NOT READY**. This checklist authorizes no implementation, dispatch, HTTP request or send.

## Owners and exact responsibilities

| Owner role | Responsibility | Current status |
|---|---|---|
| Repository / roadmap / cutover owner | Approve scope and go/no-go; own v2 migration/rollback decision; review a separate implementation PR | `BLOCKED — no named owner supplied` |
| GitHub repository / Environment administrator | Confirm Environment capability, protection options, deployment/reviewer policy, workflow access, secret scope and minimum required permissions | `BLOCKED — no named owner supplied` |
| Discord workspace / channel / webhook custodian | Confirm test-channel privacy and membership; own webhook lifecycle, rotation/revocation and incident contact | `BLOCKED — no named owner supplied` |
| Canary operator | Monitor any separately authorized bounded run; capture evidence, apply stop criteria and disable/escalate | `BLOCKED — no named owner supplied` |
| Billing owner | Supply actual billed-minute/cost evidence for matched windows and explain allocation limits | `BLOCKED — no named owner supplied` |

No name is inferred from repository authorship or access. Supply each owner's account/identity, role, acknowledgement date (UTC), and accepted responsibility.

## Exact administrator inputs required before any wiring

Only the following nonsecret inputs/confirmations are requested before any separate wiring proposal. Each is currently absent from the evidence reviewed here.

### Repository / GitHub administrator

1. Named administrator identity and acceptance of the GitHub administrator role.
2. Read-only yes/no confirmation that protected GitHub Actions Environments are available for this repository.
3. Confirmation whether the previously proposed test-only Environment label is approved/available, or the administrator-approved label to use. A proposed label does not mean an Environment exists.
4. Read-only list of protection controls actually available and the controls approved for a future test: reviewer/approval rules, permitted deployment refs, wait/self-review behavior, and authorized approvers. Do not assume or preselect values.
5. Confirmation of the exact future workflow/job access model and the minimum repository/Actions/token permissions it requires; identify which workflow/job may reference the Environment and its scoped secret. The administrator supplies the actual permission values; none are assumed here.
6. Nonsecret confirmation that any eventual test credential can be scoped to the test Environment and kept unavailable to normal production jobs. Confirm the approved secret-key name or provide the approved nonsecret name; do not provide a secret value, URL, token, or screenshot containing one.

### Discord administrator/custodian

1. Named custodian identity and acceptance of privacy, membership review, webhook lifecycle and incident responsibilities.
2. Nonsecret destination label; verified channel identifier only if required for a later implementation; confirmation that the channel is private, dedicated to testing, isolated from production/user-facing channels, and restricted to approved testers/operators.
3. Confirmation that a dedicated test webhook is permitted for that destination and identification of its lifecycle owner/provisioning, rotation, revocation and incident procedure. Do not provide its URL or credential.
4. Confirmation of the nonsecret test-secret key name and whether the later test-only secret is present in the approved Environment scope; report existence/scope only, never its value.

### Repository approvers and named operator

5. Separate dated authorization to prepare/review a bounded wiring PR: approver identities/roles; approved nonsecret Environment and destination labels; allowed redacted payload fields; attempt/timeout ceiling; named operator; monitoring and stop/disable path; expiry/review date. This does not authorize sending.
6. If and when a real test send is desired, separate dated send authorization: approver identities/roles; confirmed private destination; permitted payload; test window; maximum send count/timeout; named operator; stop decision-maker; disable/credential-revocation path; expiry. This is not requested or granted by this PR.

These are administrator-provided facts, not values to be filled by this repository proposal. Do not add actual secret values, channel/webhook URLs, private invite links, or other credentials to GitHub documentation/issues.

## Evidence-only inputs (not configuration or authorization)

- **Natural volume/runtime:** per source, existing successful workflow/run reference, start/end UTC, input rows, unique `source + listingId` identities, coalesced duplicates, existing-final-eligible and suppressed counts, and existing total workflow runtime. Use ≥20 successful natural runs per source before run-level p50/p90. No manual dispatch, cadence change or extra marketplace traffic.
- **HTTP 2xx latency:** after configuration, wiring, and send authorization only: source, hashed event key, existing observation and final-eligibility timestamps, attempt start, status, response timestamp and `http2xxAt` only for status 200–299. Keep failed/timeouts unacknowledged; any retry waits for a later natural run. Require ≥30 eligible and successfully acknowledged HTTP 2xx events per source before event-level p50/p90.
- **Time-to-deal:** use only existing Deal Recall audit lifecycle timestamps under its inclusion rules. T0→T4 is a pipeline timing proxy; it is not proof of purchase, sale, or a completed deal. Keep it distinct from alert HTTP latency.
- **Billed cost:** matched windows, workflow/runner, natural run count, actual billed minutes and amount/currency from the account billing source, evidence reference in issue #324, and allocation caveats. Do not estimate dollars from runtime.

See `docs/REALTIME_ALERTS_CANARY_EVIDENCE_TEMPLATES.md`. All measurement tables there intentionally have blank data rows until actual evidence exists. Do not populate them with examples or deterministic mock values.

## Review boundary

This readiness review is documentation and deterministic tests only. It does not create/change secrets, Environments, webhooks, channels, permissions, workflows, production behavior or operational state, and it sends no notification. Any wiring/implementation needs a separate reviewed PR and explicit authorization. Any real send needs separate explicit authorization.
