import assert from 'node:assert/strict';
import { decideRun, latestProductionSlot } from './vinted-schedule-policy.mjs';

const state = (completedAt, overrides = {}) => ({ version: 1, status: 'success', triggerSource: 'external_scheduler', completedAt, ...overrides });

assert.equal(latestProductionSlot(new Date('2026-09-02T19:50:00Z')).toISOString(), '2026-09-02T19:20:00.000Z');
assert.equal(latestProductionSlot(new Date('2026-09-02T07:19:00Z')).toISOString(), '2026-09-01T23:20:00.000Z');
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

// 29/12: dispatch at 13:20:29 still enriching when the native schedule started at 13:22:32 (#70).
const dispatchRun = (overrides = {}) => [{ event: 'workflow_dispatch', status: 'in_progress', conclusion: null, created_at: '2026-12-29T13:20:29Z', ...overrides }];
const doubleStart = (workflowRuns, mode) => decideRun({ state: state('2026-12-29T12:28:36Z'), workflowRuns, now: new Date('2026-12-29T13:23:04Z'), mode }).execute;
assert.equal(doubleStart(dispatchRun()), false, 'fallback skips while the same-slot dispatch is running');
assert.equal(doubleStart(dispatchRun({ status: 'queued' })), false, 'fallback skips while the same-slot dispatch is queued');
assert.equal(doubleStart(dispatchRun({ status: 'completed', conclusion: 'failure' })), true, 'fallback covers a failed dispatch');
assert.equal(doubleStart(dispatchRun({ created_at: '2026-12-29T12:20:29Z' })), true, 'a dispatch from the previous slot does not cover this one');
assert.equal(doubleStart(dispatchRun({ event: 'schedule' })), true, 'the fallback does not count itself');
assert.equal(doubleStart(dispatchRun(), 'external_retry'), true, 'an external dispatch does not count itself');

console.log('Vinted production scheduling policy tests passed.');
