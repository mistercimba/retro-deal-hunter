import fs from 'node:fs/promises';

export const PRODUCTION_UTC_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
export const EXTERNAL_RETRY_DEDUP_MINUTES = 20;
const ACTIVE_RUN_STATUSES = ['queued', 'waiting', 'pending', 'requested', 'in_progress'];

export function latestProductionSlot(now) {
  const candidate = new Date(now);
  candidate.setUTCSeconds(0, 0);
  for (let daysBack = 0; daysBack <= 1; daysBack += 1) {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysBack));
    for (const hour of [...PRODUCTION_UTC_HOURS].reverse()) {
      const slot = new Date(day);
      slot.setUTCHours(hour, 20, 0, 0);
      if (slot <= candidate) return slot;
    }
  }
  throw new Error('Could not resolve latest Vinted production slot.');
}

export function decideRun({ state, workflowRuns = [], now = new Date(), mode = 'native_fallback' }) {
  const completedAt = state?.version === 1 && state?.status === 'success' &&
    ['external_scheduler', 'manual'].includes(state?.triggerSource)
    ? Date.parse(state?.completedAt) : Number.NaN;
  const ageMinutes = (now.getTime() - completedAt) / 60_000;
  const evidence = {
    lastSuccessAt: Number.isFinite(completedAt) ? state.completedAt : 'missing',
    lastSuccessAgeMinutes: Number.isFinite(ageMinutes) ? Math.max(0, ageMinutes) : null
  };
  const latestSlot = latestProductionSlot(now);
  const freshnessBoundary = mode === 'external_retry'
    ? Math.max(latestSlot.getTime(), now.getTime() - EXTERNAL_RETRY_DEDUP_MINUTES * 60_000)
    : latestSlot.getTime();
  // The external scheduler already started this slot and is still working: a second scan would only
  // repeat it and race it to publish (#70). If it fails, the next hourly slot covers it.
  const activeDispatch = mode === 'native_fallback' && workflowRuns.some((run) => run?.event === 'workflow_dispatch' &&
    ACTIVE_RUN_STATUSES.includes(run?.status) && Date.parse(run?.created_at) >= latestSlot.getTime());
  if (activeDispatch) return { execute: false, reason: 'a dispatch for the latest slot is still running', ...evidence };
  if (!Number.isFinite(completedAt) || ageMinutes < 0 || completedAt < freshnessBoundary) {
    return { execute: true, reason: 'successful production state is missing, invalid, or stale', ...evidence };
  }
  const failedAfterSuccess = workflowRuns.some((run) => run?.event === 'workflow_dispatch' &&
    ['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure'].includes(run?.conclusion) &&
    Date.parse(run?.created_at) > completedAt);
  if (failedAfterSuccess) return { execute: true, reason: 'a newer dispatch failed or was cancelled', ...evidence };
  return {
    execute: false,
    reason: mode === 'external_retry'
      ? `successful production scan is at most ${EXTERNAL_RETRY_DEDUP_MINUTES} minutes old`
      : `successful production scan covers latest slot ${latestSlot.toISOString()}`,
    ...evidence
  };
}

async function main() {
  const command = process.argv[2];
  const statePath = process.env.VINTED_PRODUCTION_RUN_STATE || 'data/vinted-production-run.json';
  if (command === 'record-success') {
    const state = {
      version: 1,
      status: 'success',
      triggerSource: process.env.VINTED_TRIGGER_SOURCE,
      completedAt: new Date().toISOString(),
      runId: process.env.GITHUB_RUN_ID || null
    };
    await fs.writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`);
    console.log(`Recorded successful ${state.triggerSource} production scan at ${state.completedAt}.`);
    return;
  }
  if (command !== 'decide') throw new Error('Usage: vinted-schedule-policy.mjs <decide|record-success>');
  let state;
  let workflowRuns = [];
  try { state = JSON.parse(await fs.readFile(statePath, 'utf8')); } catch {}
  if (process.env.VINTED_WORKFLOW_RUNS_PATH) {
    try {
      const response = JSON.parse(await fs.readFile(process.env.VINTED_WORKFLOW_RUNS_PATH, 'utf8'));
      if (!Array.isArray(response.workflow_runs)) throw new Error('workflow_runs is missing');
      workflowRuns = response.workflow_runs;
    } catch {
      state = undefined;
      console.log('Actions API response was invalid; conservatively executing.');
    }
  }
  const decision = decideRun({ state, workflowRuns, mode: process.env.VINTED_DECISION_MODE || 'native_fallback' });
  console.log(JSON.stringify(decision));
  if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT,
    `execute=${decision.execute}\nreason=${decision.reason}\nlast_success_at=${decision.lastSuccessAt}\nlast_success_age_minutes=${decision.lastSuccessAgeMinutes ?? 'unknown'}\n`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await main();
