import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { buildVintedRunStatus, classifyVintedRun, isVintedRunStatusEntrypoint } from './vinted-run-status.mjs';

assert.deepEqual(classifyVintedRun({ outcome: 'success', exitCode: 0 }), {
  status: 'ok',
  reason: 'completed',
  message: 'Vinted live pipeline completed successfully.'
});




assert.equal(
  classifyVintedRun({ outcome: 'failure', exitCode: 1, logText: 'The command timed out after 480 seconds' }).reason,
  'timeout'
);
assert.equal(
  classifyVintedRun({ outcome: 'failure', exitCode: 2, logText: 'Unexpected parser error' }).reason,
  'pipeline_error'
);
assert.equal(
  classifyVintedRun({ outcome: 'failure', exitCode: '', logText: 'Process terminated unexpectedly' }).status,
  'failed',
  'An empty/missing step output must never be coerced to exit code 0.'
);

const payload = buildVintedRunStatus({
  outcome: 'failure',
  exitCode: 2,
  logText: 'Unexpected parser error',
  generatedAt: '2026-08-23T12:00:00.000Z'
});
assert.equal(payload.version, 1);
assert.equal(payload.generatedAt, '2026-08-23T12:00:00.000Z');
assert.equal(payload.status, 'failed');
assert.equal(payload.reason, 'pipeline_error');
assert.equal(payload.exitCode, 2);

const missingExitPayload = buildVintedRunStatus({
  outcome: 'failure',
  exitCode: '',
  logText: 'Process terminated unexpectedly',
  generatedAt: '2026-08-23T12:00:00.000Z'
});
assert.equal(missingExitPayload.status, 'failed');
assert.equal(missingExitPayload.exitCode, null);

const windowsLikeEntrypoint = 'D:\\a\\vinted-retro-search\\vinted-retro-search\\scripts\\vinted-run-status.mjs';
assert.equal(
  isVintedRunStatusEntrypoint(pathToFileURL(windowsLikeEntrypoint).href, windowsLikeEntrypoint),
  true,
  'CLI entrypoint detection must normalize Windows drive-letter paths through pathToFileURL'
);
assert.equal(
  isVintedRunStatusEntrypoint('file:///different/module.mjs', windowsLikeEntrypoint),
  false,
  'CLI entrypoint detection must reject a different module URL'
);

console.log('Vinted run status regression tests passed.');
