import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildHuntPrioritiesSnapshotFromCsv } from './hunt-priorities-import.mjs';

function compactCondition(condition) {
  const value = { label: condition.label };
  if (condition.maxPayEur !== null) value.maxPayEur = condition.maxPayEur;
  if (condition.dealTargetEur !== null) value.dealTargetEur = condition.dealTargetEur;
  if (condition.basis) value.basis = condition.basis;
  return value;
}

function compactTarget(target) {
  const value = {
    id: target.id,
    platform: target.platform,
    title: target.title,
    priority: target.priority,
    rolloutPhase: target.rolloutPhase
  };
  if (target.sourceItemId) value.sourceItemId = target.sourceItemId;
  if (target.aliases.length) value.aliases = target.aliases;
  if (target.targetType !== 'game') value.targetType = target.targetType;
  if (target.state !== 'active') value.state = target.state;
  if (target.region) value.region = target.region;
  if (target.conditions.length) value.conditions = target.conditions.map(compactCondition);
  if (target.fulfillment) value.fulfillment = target.fulfillment;
  if (target.matchingMode === 'automatic') value.matchingMode = 'automatic';
  if (target.confidence) value.confidence = target.confidence;
  if (target.auditDate) value.auditDate = target.auditDate;
  return value;
}

export function serializeHuntPrioritiesSnapshot(snapshot) {
  const lines = [
    '{',
    `  "version": ${snapshot.version},`,
    `  "generatedAt": ${JSON.stringify(snapshot.generatedAt)},`,
    `  "source": ${JSON.stringify(snapshot.source)},`,
    `  "sourceSheet": ${JSON.stringify(snapshot.sourceSheet)},`,
    `  "sourceRowCount": ${snapshot.sourceRowCount},`,
    `  "mode": ${JSON.stringify(snapshot.mode)},`,
    '  "targets": ['
  ];
  const targets = snapshot.targets.map(compactTarget);
  targets.forEach((target, index) => {
    lines.push(`    ${JSON.stringify(target)}${index < targets.length - 1 ? ',' : ''}`);
  });
  lines.push('  ]', '}', '');
  return lines.join('\n');
}

export async function buildHuntPrioritiesFile(inputFile, outputFile) {
  const csv = await fs.readFile(inputFile, 'utf8');
  const snapshot = buildHuntPrioritiesSnapshotFromCsv(csv);
  await fs.mkdir(path.dirname(outputFile), { recursive: true });
  await fs.writeFile(outputFile, serializeHuntPrioritiesSnapshot(snapshot), 'utf8');
  return snapshot;
}

async function cli() {
  const input = process.argv[2] ? path.resolve(process.argv[2]) : null;
  const output = process.argv[3] ? path.resolve(process.argv[3]) : path.resolve('config/hunt-priorities.json');
  if (!input) {
    console.error('usage: node scripts/build-hunt-priorities-snapshot.mjs <HUNT-PRIORITIES.csv> [config/hunt-priorities.json]');
    process.exitCode = 1;
    return;
  }
  const snapshot = await buildHuntPrioritiesFile(input, output);
  console.log(`hunt priorities snapshot built: ${snapshot.sourceRowCount} source rows -> ${snapshot.targets.length} targets (${snapshot.mode})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await cli();
