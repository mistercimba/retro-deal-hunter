# Vinted observed-market ledger JSONL shadow validation — 2026-09-28

## Run evidence

This records the second attempt of workflow run [36391128031](https://github.com/mistercimba/vinted-retro-search/actions/runs/36391128031), executed on `main` on 2026-09-28 after attempt 1 failed.

- Attempt: **#2**
- Event: `workflow_dispatch`
- Overall conclusion: **SUCCESS**
- `discover` job: **SUCCESS**
- `enrich` job: **SUCCESS**
- Ledger writer step: **SUCCESS**
- Ledger `generatedAt`: **2026-09-28T08:33:15.804Z**
- Ledger records: **1,953**
- Ledger file: **773,953 UTF-8 bytes** (773,857 Unicode characters)
- Format: JSONL, comprising one metadata header followed by one valid JSON record per line
- Configured bounds: **32 MiB** and **55,000 records**; the observed file and record count are within both bounds.

The writer log reports 773,953 bytes. The current committed file was independently read: it has 1,954 lines including the header, and its first line carries the same `generatedAt` value. The 773,857 figure is the character count, not the UTF-8 byte count.

## Scope and interpretation

This is a **manual post-failure validation**, not a natural scheduled run. It demonstrates a successful ledger write in JSONL after the failed first attempt. It does not establish the full 90-day retention capacity over time; the policy remains in **shadow validation** pending subsequent natural writes.

The workflow completed its existing Vinted discovery and enrichment/valuation jobs. The discovery job also completed the existing “Publish Vinted fresh feed immediately” step successfully. Therefore this record does not claim that the run made no discovery, valuation, or feed-publication activity. No alert step appears in the two jobs for this run.

This PR is documentation-only: it changes no discovery, scoring, valuation, alert, product-publication, workflow, ledger, or other production code/data. It does not dispatch or rerun any workflow.
