import assert from 'node:assert/strict';
import { decideRun, latestProductionSlot } from './olx-schedule-policy.mjs';

const state = (completedAt, overrides = {}) => ({ status: 'success', triggerSource: 'external_scheduler', completedAt, ...overrides });
assert.equal(latestProductionSlot(new Date('2026-09-02T11:53:00Z')).toISOString(), '2026-09-02T11:23:00.000Z');
assert.equal(decideRun({ state: state('2026-09-02T11:45:00Z'), now: new Date('2026-09-02T11:53:00Z') }).execute, false, 'on-time fallback skips after this-slot success');
assert.equal(decideRun({ state: undefined, now: new Date('2026-09-02T11:53:00Z') }).execute, true, 'missing external executes');
assert.equal(decideRun({ state: state('2026-09-02T09:30:00Z', { status: 'failure' }), now: new Date('2026-09-02T11:53:00Z') }).execute, true, 'failed external executes');
assert.equal(decideRun({ state: state('2026-09-02T17:40:00Z'), now: new Date('2026-09-02T18:53:00Z') }).execute, false, 'fallback delayed hours skips after later-slot success');
assert.equal(decideRun({ state: state('2026-09-02T05:40:00Z'), now: new Date('2026-09-02T11:53:00Z') }).execute, true, 'previous-slot success is genuinely old');
const active = [{ event: 'workflow_dispatch', status: 'in_progress', conclusion: null, created_at: '2026-09-02T11:50:00Z' }];
assert.equal(decideRun({ state: undefined, workflowRuns: active, now: new Date('2026-09-02T11:53:00Z') }).execute, true, 'running dispatch without success cannot suppress fallback');
const failed = [{ event: 'workflow_dispatch', conclusion: 'failure', created_at: '2026-09-02T11:50:00Z' }];
assert.equal(decideRun({ state: state('2026-09-02T11:40:00Z'), workflowRuns: failed, now: new Date('2026-09-02T11:53:00Z') }).execute, true, 'newer failed dispatch invalidates success');
assert.equal(decideRun({ state: state('2026-09-02T17:20:00Z'), now: new Date('2026-09-02T17:23:00Z'), mode: 'external_retry' }).execute, true, 'recent previous-slot success cannot suppress a new production slot');
assert.equal(decideRun({ state: state('2026-09-02T17:27:00Z'), now: new Date('2026-09-02T17:31:00Z'), mode: 'external_retry' }).execute, false, 'same-slot accidental retry deduplicates');
assert.equal(decideRun({ state: state('2026-09-02T17:10:00Z'), now: new Date('2026-09-02T17:25:00Z'), mode: 'external_retry' }).execute, true, 'previous-slot success executes even when less than 20 minutes old');
for (const invalidState of [undefined, state('2026-09-02T17:24:00Z', { status: 'failure' }), state('2026-09-02T17:26:00Z')]) {
  assert.equal(decideRun({ state: invalidState, now: new Date('2026-09-02T17:25:00Z'), mode: 'external_retry' }).execute, true, 'missing, failed, and future state execute');
}
console.log('OLX native fallback deduplication policy tests passed.');
