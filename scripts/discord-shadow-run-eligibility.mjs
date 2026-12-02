import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

export const ATTESTED_EXTERNAL_SCHEDULER_RUN = Object.freeze({
  id: '36179076104',
  workflowId: 333396246,
  headSha: '39c45b0a0a8b548c7d8af59375be37f9d3a6136c',
  actor: 'mistercimba',
  previousRunId: '36107139014',
});

const ALLOWED_WORKFLOWS = new Set(['OLX Retro Search', 'Vinted Retro Search']);
const validDate = (value) => Number.isFinite(Date.parse(value));

function stateMatchesRun(state, run) {
  const started = Date.parse(run.run_started_at || run.created_at);
  const updated = Date.parse(run.updated_at);
  const completed = Date.parse(state?.completedAt);
  return state?.version === 1 && state?.status === 'success' &&
    String(state?.runId) === String(run?.id) &&
    validDate(state?.completedAt) && Number.isFinite(started) &&
    Number.isFinite(updated) && completed >= started && completed <= updated;
}

/**
 * Native schedules retain the existing success/main/workflow gates.
 * One already-completed external-scheduler dispatch is narrowly attested by its
 * immutable run metadata and the before/after production state. Arbitrary
 * workflow_dispatch runs are never treated as natural evidence.
 */
export function classifyDiscordShadowProducerRun({ run, currentState, previousState }) {
  if (!run || !ALLOWED_WORKFLOWS.has(run.name) ||
      run.conclusion !== 'success' || run.head_branch !== 'main' ||
      Number(run.run_attempt) !== 1) {
    return { accepted: false, reason: 'producer-run-metadata-not-eligible' };
  }
  if (run.event === 'schedule') {
    return { accepted: true, reason: 'native-schedule' };
  }
  const attested = ATTESTED_EXTERNAL_SCHEDULER_RUN;
  const sourceProven = run.event === 'workflow_dispatch' &&
    String(run.id) === attested.id &&
    Number(run.workflow_id) === attested.workflowId &&
    run.head_sha === attested.headSha &&
    run.actor?.login === attested.actor &&
    run.triggering_actor?.login === attested.actor &&
    currentState?.triggerSource === 'external_scheduler' &&
    stateMatchesRun(currentState, run) &&
    previousState?.version === 1 &&
    previousState?.status === 'success' &&
    previousState?.triggerSource === 'external_scheduler' &&
    String(previousState?.runId) === attested.previousRunId &&
    validDate(previousState?.completedAt) &&
    Date.parse(previousState.completedAt) < Date.parse(run.created_at) - 20 * 60_000;
  return sourceProven
    ? { accepted: true, reason: 'attested-external-scheduler-dispatch' }
    : { accepted: false, reason: 'workflow-dispatch-not-attested-as-external-scheduler' };
}

async function main() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath || !process.env.GITHUB_OUTPUT) throw new Error('Producer run gate context is unavailable');
  const eventPayload = JSON.parse(await fs.readFile(eventPath, 'utf8'));
  const run = eventPayload.workflow_run;
  if (!run) throw new Error('Producer run metadata is unavailable');
  let decision = classifyDiscordShadowProducerRun({ run });
  if (run.event === 'workflow_dispatch' && String(run.id) === ATTESTED_EXTERNAL_SCHEDULER_RUN.id) {
    const statePath = run.name === 'Vinted Retro Search'
      ? 'data/vinted-production-run.json'
      : 'data/olx-production-run.json';
    let currentState;
    let previousState;
    try {
      currentState = JSON.parse(await fs.readFile(statePath, 'utf8'));
      const previousText = execFileSync('git', ['show', `${run.head_sha}:${statePath}`], { encoding: 'utf8' });
      previousState = JSON.parse(previousText);
    } catch {
      decision = { accepted: false, reason: 'external-scheduler-state-evidence-unavailable' };
    }
    if (currentState && previousState) {
      decision = classifyDiscordShadowProducerRun({ run, currentState, previousState });
    }
  }
  await fs.appendFile(process.env.GITHUB_OUTPUT, `accepted=${decision.accepted}\nreason=${decision.reason}\n`);
  process.stdout.write(`Producer run gate: ${decision.accepted ? 'accepted' : 'rejected'} (${decision.reason}).\n`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((error) => {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  });
}
