import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { atomicWriteJson } from './atomic-write.mjs';
import {
  DEFAULT_HUNT_PRIORITIES_PATH,
  normalizeHuntPrioritiesSnapshot
} from './hunt-priorities.mjs';

export async function importHuntPriorities({ inputFile, outputFile = DEFAULT_HUNT_PRIORITIES_PATH } = {}) {
  if (!inputFile) throw new Error('hunt priorities import: inputFile is required');
  const sourcePath = path.resolve(inputFile);
  const destinationPath = path.resolve(outputFile);
  const raw = JSON.parse(await fs.readFile(sourcePath, 'utf8'));
  const snapshot = normalizeHuntPrioritiesSnapshot(raw);
  if (snapshot.mode !== 'shadow') {
    throw new Error(`hunt priorities import: only shadow snapshots are allowed during the active OLX audit; received ${snapshot.mode}`);
  }
  await atomicWriteJson(destinationPath, snapshot);
  return snapshot;
}

async function cli() {
  const inputFile = process.argv[2];
  const outputFile = process.argv[3] ?? DEFAULT_HUNT_PRIORITIES_PATH;
  if (!inputFile) {
    console.error('usage: node scripts/import-hunt-priorities.mjs <validated-input.json> [output.json]');
    process.exitCode = 2;
    return;
  }
  try {
    const snapshot = await importHuntPriorities({ inputFile, outputFile });
    console.log(`hunt priorities imported: ${snapshot.targets.length} targets -> ${path.resolve(outputFile)}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await cli();
}
