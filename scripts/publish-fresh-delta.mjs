import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { freshDeltaPathForSource, publishFreshDelta } from './fresh-delta.mjs';
import { DEFAULT_FRESH_LISTINGS_PATH } from './fresh-listings.mjs';

const execFileAsync = promisify(execFile);
const DEFAULT_VINTED_CANDIDATES_PATH = path.resolve('data/new-candidates.json');
export const PREVIOUS_FRESH_FEED_MAX_BUFFER_BYTES = 16 * 1024 * 1024;

function validIso(value) {
  const parsed = Date.parse(value ?? '');
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

async function readJsonStrict(file, label) {
  let raw;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (error) {
    throw new Error(`${label} is unavailable: ${error.message}`, { cause: error });
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`${label} is malformed JSON: ${error.message}`, { cause: error });
  }
}

async function readPreviousCommittedFreshFeed({ cwd = process.cwd() } = {}) {
  let raw;
  try {
    const { stdout } = await execFileAsync('git', ['show', 'HEAD:data/fresh-listings.json'], {
      cwd,
      encoding: 'utf8',
      maxBuffer: PREVIOUS_FRESH_FEED_MAX_BUFFER_BYTES
    });
    raw = stdout;
  } catch (error) {
    throw new Error('Fresh delta cannot read the previously committed retained feed from HEAD.', { cause: error });
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`Previously committed Fresh retained feed is malformed JSON: ${error.message}`, { cause: error });
  }
}

export function assertVintedFreshInputComplete(payload) {
  if (!payload || Array.isArray(payload) || typeof payload !== 'object') {
    throw new Error('Vinted Fresh delta requires a completed new-candidates payload.');
  }
  if (!Array.isArray(payload.items)) throw new Error('Vinted Fresh new-candidates items must be an array.');
  if (!validIso(payload?.meta?.triagedAt)) throw new Error('Vinted Fresh new-candidates payload has no valid triagedAt.');
  const newCandidateCount = Number(payload?.meta?.newCandidateCount);
  if (!Number.isInteger(newCandidateCount) || newCandidateCount < 0) {
    throw new Error('Vinted Fresh new-candidates payload has no valid newCandidateCount.');
  }
  if (newCandidateCount !== payload.items.length) {
    throw new Error(
      `Vinted Fresh new-candidates count mismatch: meta.newCandidateCount=${newCandidateCount}, items.length=${payload.items.length}.`
    );
  }
  return { payload, newCandidateCount };
}

export async function publishCurrentFreshDelta({
  source,
  feedPath = DEFAULT_FRESH_LISTINGS_PATH,
  deltaPath,
  vintedCandidatesPath = DEFAULT_VINTED_CANDIDATES_PATH,
  previousPayload,
  cwd = process.cwd(),
  provenance
} = {}) {
  if (!['olx', 'vinted'].includes(source)) throw new Error(`Usage: node scripts/publish-fresh-delta.mjs <olx|vinted>`);
  const feed = await readJsonStrict(feedPath, 'Fresh retained feed');
  if (source === 'vinted') {
    const candidates = assertVintedFreshInputComplete(
      await readJsonStrict(vintedCandidatesPath, 'Vinted Fresh new-candidates payload')
    );
    if (Number(feed?.meta?.observedThisRun) !== candidates.newCandidateCount) {
      throw new Error(
        `Vinted Fresh delta input mismatch: retained observedThisRun=${feed?.meta?.observedThisRun ?? 'missing'}, newCandidateCount=${candidates.newCandidateCount}.`
      );
    }
  }
  const previous = previousPayload ?? await readPreviousCommittedFreshFeed({ cwd });
  const outputPath = deltaPath ?? freshDeltaPathForSource(source, { cwd });
  const delta = await publishFreshDelta(previous, feed, {
    source,
    file: outputPath,
    cwd,
    producer: `${source}-fresh`,
    provenance
  });
  console.log(
    `Fresh ${source} delta: ${delta.meta.itemCount} new of ${delta.meta.observedThisRun} observed current-run items -> ${path.relative(cwd, outputPath)}.`
  );
  return delta;
}

async function main() {
  const source = String(process.argv[2] ?? '').toLowerCase();
  return publishCurrentFreshDelta({ source });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
