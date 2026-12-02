import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const workflow = await fs.readFile(new URL('../.github/workflows/olx-fresh-listings.yml', import.meta.url), 'utf8');
const jobsIndex = workflow.indexOf('\njobs:');
const publishIndex = workflow.indexOf('\n  publish:');
const valuationIndex = workflow.indexOf('\n  valuation:');

assert.ok(jobsIndex >= 0 && publishIndex > jobsIndex && valuationIndex > publishIndex);
const workflowHeader = workflow.slice(0, jobsIndex);
const publishJob = workflow.slice(publishIndex, valuationIndex);

assert.doesNotMatch(
  workflowHeader,
  /\nconcurrency:\s*\n\s*group: olx-fresh-listings/,
  'inert workflow_run/schedule/push triggers must not own workflow-level Fresh concurrency'
);
assert.match(publishJob, /\n\s*concurrency:\s*\n\s*group: olx-fresh-listings\s*\n\s*cancel-in-progress: true/,
  'only an executing Fresh publish job may supersede an older Fresh publication');
assert.match(publishJob, /if: github\.event_name == 'workflow_dispatch'/,
  'the current recovery publish job remains manual-only while Direct OLX is healthy');

console.log('OLX Fresh job-level concurrency regression passed.');
