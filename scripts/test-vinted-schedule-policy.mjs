import assert from 'node:assert/strict';
import { decideRun, latestProductionSlot } from './vinted-schedule-policy.mjs';

const state = (completedAt, overrides = {}) => ({ version: 1, status: 'success', triggerSource: 'external_scheduler', completedAt, ...overrides });

assert.equal(latestProductionSlot(new Date('2026-09-02T19:50:00Z')).toISOString(), '2026-09-02T19:20:00.000Z');
assert.equal(latestProductionSlot(new Date('2026-09-02T07:19:00Z')).toISOString(), '2026-09-01T19:20:00.000Z');
assert.equal(decideRun({ state: state('2026-09-02T19:30:00Z'), now: new Date('2026-09-02T19:50:00Z') }).execute, false, 'fallback skips after same-slot external success');
assert.equal(decideRun({ state: state('2026-09-02T19:30:00Z', { triggerSource: 'manual' }), now: new Date('2026-09-02T19:50:00Z') }).execute, false, 'fallback skips after same-slot manual success');
assert.equal(decideRun({ state: state('2026-09-02T07:40:00Z'), now: new Date('2026-09-02T19:50:00Z') }).execute, true, 'previous-slot success cannot suppress a new slot');
assert.equal(decideRun({ state: state('2026-09-02T19:24:00Z'), now: new Date('2026-09-02T19:29:00Z'), mode: 'external_retry' }).execute, false, 'same-slot external retry deduplicates');
assert.equal(decideRun({ state: state('2026-09-02T19:10:00Z'), now: new Date('2026-09-02T19:25:00Z'), mode: 'external_retry' }).execute, true, 'recent previous-slot success does not suppress the next slot');

for (const invalidState of [
  undefined,
  state('2026-09-02T19:25:00Z', { version: 2 }),
  state('2026-09-02T19:25:00Z', { status: 'failure' }),
  state('2026-09-02T19:25:00Z', { triggerSource: 'native_schedule_fallback' }),
  state('2026-09-02T19:51:00Z')
]) {
  assert.equal(decideRun({ state: invalidState, now: new Date('2026-09-02T19:50:00Z') }).execute, true, 'missing, invalid, failed, non-production, and future state execute');
}

const failed = [{ event: 'workflow_dispatch', conclusion: 'failure', created_at: '2026-09-02T19:40:00Z' }];
assert.equal(decideRun({ state: state('2026-09-02T19:30:00Z'), workflowRuns: failed, now: new Date('2026-09-02T19:50:00Z') }).execute, true, 'newer failed dispatch causes execution');
const cancelled = [{ event: 'workflow_dispatch', conclusion: 'cancelled', created_at: '2026-09-02T19:40:00Z' }];
assert.equal(decideRun({ state: state('2026-09-02T19:30:00Z'), workflowRuns: cancelled, now: new Date('2026-09-02T19:50:00Z') }).execute, true, 'newer cancelled dispatch causes execution');

console.log('Vinted production scheduling policy tests passed.');
