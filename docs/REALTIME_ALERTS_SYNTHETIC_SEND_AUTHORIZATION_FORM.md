# Discord synthetic real-send authorization form — one message

## Status and boundary

**Template only; no authorization is granted by this document or its review/merge.** All fields requiring a future administrator's decision remain blank. Do not use this form to enable a send until it has been completed, explicitly approved, and dated by the administrator in a separate authorization.

This form is limited to **one synthetic connectivity message** through the existing Discord Synthetic Canary workflow on `main`, using only the `discord-shadow-canary` Environment and the already administrator-confirmed private test channel. It does not authorize listing alerts, use of the bounded shadow-alert sender, producer runs, retries, replays, or any second send.

The bounded shadow wiring remains at `send_enabled=false` and `send_confirmation=NO_SEND`. The synthetic workflow confirmation remains `NO_SEND` unless and until the separate dated administrator authorization below is approved and still valid. This form does not change configuration or permissions.

## Authorization — complete only in a separate dated approval

### Approver and approval record

- Administrator/approver name and account: **[to be completed]**
- Explicit approval statement: **[to be completed; must expressly authorize this one synthetic message only]**
- Approval date and time (UTC, ISO 8601): **[to be completed]**
- Approval record/reference: **[to be completed]**

### Destination

- Private Discord test channel label (nonsecret): **[to be completed]**
- Channel identifier, if needed (not a webhook or secret): **[to be completed]**
- Confirmation channel is private and restricted to approved testers: **[to be completed: yes/no]**
- Discord destination custodian: **[to be completed]**

Do not record a webhook URL, token, secret value, or credential in this form.

### Permitted window and validity

- Authorized start (UTC, ISO 8601): **[to be completed]**
- Authorized end (UTC, ISO 8601): **[to be completed]**
- Authorization expiry (UTC, ISO 8601): **[to be completed]**
- Use limit: **single use; one workflow invocation only** (approval expires after the invocation or at the expiry time, whichever comes first).

No invocation is within scope before the start time or after the end/expiry time. A failed, skipped, timed-out, or uncertain invocation does not authorize a retry or rerun; it requires a new separate dated approval.

### Exact permitted payload

The only authorized message body is this fixed text, verbatim:

> TEST/SYNTHETIC — Discord connectivity check. No listing or production data.

No additional fields, listing information, URLs, attachments, embeds, or follow-up messages are permitted.

### Maximum sends and timeouts

- Maximum workflow invocations: **1**
- Maximum Discord POST requests: **1 total**
- Maximum Discord messages: **1 total**
- Retries, automatic retries, manual retries, and workflow reruns: **0**
- Maximum HTTP request timeout: **10,000 ms**
- Maximum send job duration: **2 minutes**
- Redirects: **not followed**

These are ceilings matching the existing synthetic workflow. A lower limit may be approved; a higher limit is outside this form and requires separate review and authorization.

### Operator and stop authority

- Named operator (account/identity) who will invoke and monitor the one authorized run: **[to be completed]**
- Named stop authority (person who can order the test stopped): **[to be completed]**
- Stop trigger and decision/escalation path: **[to be completed]**
- Operator acknowledgement that any uncertainty, unexpected destination/payload, failed preflight, timeout, or non-2xx result means stop with no retry: **[to be completed]**

### Revocation and rollback

- Named revocation/rollback owner: **[to be completed]**
- Revocation contact/path: **[to be completed]**
- Agreed rollback steps: keep the synthetic workflow at `NO_SEND`; do not start or rerun a workflow; if a run is active, stop/cancel it where possible; revoke the dedicated test webhook through the approved Discord administration process; confirm revocation without exposing credentials; retain only the minimal result record already defined by the workflow.
- Revocation/rollback details specific to this authorization: **[to be completed]**

If approval is withdrawn before invocation, the operator must not invoke the workflow and the administrator must record the revocation. Revocation after a message has been sent cannot retract that message; revoke the dedicated test webhook and record the stop outcome.

## Required acknowledgements

The administrator and operator must confirm in the separate approval record that:

- this authorizes only the single fixed synthetic message to the named private test destination and during the stated UTC window;
- it does not authorize listing alerts or any other Discord communication;
- the synthetic path is separate from OLX/Vinted producers and the production sender, and does not write `notification-state`;
- no secret or webhook URL is included in this authorization record;
- `send_enabled=false` and `send_confirmation=NO_SEND` remain the defaults for the bounded shadow workflow, and `NO_SEND` remains the synthetic workflow default absent this valid approval;
- no dispatch, HTTP request, or message send is performed by preparing or approving this form.

## Approval signatures

- Administrator/approver: **[to be completed]**
- Approval timestamp (UTC): **[to be completed]**
- Operator acknowledgement and timestamp (UTC): **[to be completed]**
- Stop authority acknowledgement and timestamp (UTC): **[to be completed]**
- Revocation/rollback owner acknowledgement and timestamp (UTC): **[to be completed]**

Any blank required field, expired window, withdrawn approval, or mismatch between the approval and this scope leaves the workflow at `NO_SEND`. A new or broader test requires a new, separate, dated authorization.
