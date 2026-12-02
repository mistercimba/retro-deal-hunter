import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const VINTED_RUN_STATUS_VERSION = 1;

function normalizedExitCode(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}


export function classifyVintedRun({ outcome, exitCode, logText = '' }) {
  const normalizedOutcome = String(outcome ?? '').trim().toLowerCase();
  const code = normalizedExitCode(exitCode);
  const text = String(logText ?? '');

  if (normalizedOutcome === 'success' || code === 0) {
    return {
      status: 'ok',
      reason: 'completed',
      message: 'Vinted live pipeline completed successfully.'
    };
  }


  if (/timed out|timeout/i.test(text)) {
    return {
      status: 'failed',
      reason: 'timeout',
      message: 'Vinted live pipeline timed out.'
    };
  }

  return {
    status: 'failed',
    reason: 'pipeline_error',
    message: 'Vinted live pipeline failed; inspect the workflow log for the underlying error.'
  };
}

export function buildVintedRunStatus({ outcome, exitCode, logText = '', generatedAt = new Date().toISOString() }) {
  const classification = classifyVintedRun({ outcome, exitCode, logText });
  return {
    version: VINTED_RUN_STATUS_VERSION,
    generatedAt,
    ...classification,
    exitCode: normalizedExitCode(exitCode)
  };
}

export async function writeVintedRunStatus({
  outputPath = path.resolve('data/vinted-run-status.json'),
  logPath = null,
  outcome = process.env.VINTED_SEARCH_OUTCOME,
  exitCode = process.env.VINTED_SEARCH_EXIT_CODE
} = {}) {
  let logText = '';
  if (logPath) {
    try {
      logText = await fs.readFile(logPath, 'utf8');
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
  const payload = buildVintedRunStatus({ outcome, exitCode, logText });
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`);
  return payload;
}

export function isVintedRunStatusEntrypoint(moduleUrl = import.meta.url, argvPath = process.argv[1]) {
  if (!argvPath) return false;
  return moduleUrl === pathToFileURL(argvPath).href;
}

if (isVintedRunStatusEntrypoint()) {
  const payload = await writeVintedRunStatus({ logPath: process.argv[2] ?? null });
  console.log(`Vinted run status: ${payload.status} (${payload.reason})`);
}
