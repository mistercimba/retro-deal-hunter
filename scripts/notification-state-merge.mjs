import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalizeNotificationState, pruneNotificationState } from './notification-state.mjs';

function time(value) {
  const parsed = Date.parse(value ?? '');
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}

function latestIso(...values) {
  const valid = values.filter((value) => Number.isFinite(Date.parse(value ?? '')));
  if (!valid.length) return null;
  return new Date(Math.max(...valid.map((value) => Date.parse(value)))).toISOString();
}

function earliestIso(...values) {
  const valid = values.filter((value) => Number.isFinite(Date.parse(value ?? '')));
  if (!valid.length) return null;
  return new Date(Math.min(...valid.map((value) => Date.parse(value)))).toISOString();
}

function snapshotRichness(snapshot = {}) {
  const scalar = ['price', 'condition', 'identifiedTitle', 'platform', 'identityStatus', 'valuation', 'recommendation'];
  return scalar.reduce((sum, key) => sum + Number(snapshot?.[key] !== null && snapshot?.[key] !== undefined && snapshot?.[key] !== ''), 0)
    + Math.min(5, Array.isArray(snapshot?.components) ? snapshot.components.length : 0)
    + Number(snapshot?.isBundle === true);
}

function preferredSnapshot(left, right) {
  if (!left) return right?.snapshot ?? null;
  if (!right) return left?.snapshot ?? null;
  const leftObserved = time(left.lastObservedAt ?? left.firstObservedAt);
  const rightObserved = time(right.lastObservedAt ?? right.firstObservedAt);
  if (leftObserved !== rightObserved) return leftObserved > rightObserved ? left.snapshot : right.snapshot;
  return snapshotRichness(left.snapshot) >= snapshotRichness(right.snapshot) ? left.snapshot : right.snapshot;
}

function preferredLastNotification(left, right) {
  const leftNotification = left?.lastNotification ?? null;
  const rightNotification = right?.lastNotification ?? null;
  if (!leftNotification) return rightNotification;
  if (!rightNotification) return leftNotification;
  const leftAt = time(leftNotification.at ?? left?.notifiedAt);
  const rightAt = time(rightNotification.at ?? right?.notifiedAt);
  return leftAt >= rightAt ? leftNotification : rightNotification;
}

function mergeRecord(left, right) {
  if (!left) return right;
  if (!right) return left;
  return {
    snapshot: preferredSnapshot(left, right),
    firstObservedAt: earliestIso(left.firstObservedAt, right.firstObservedAt),
    lastObservedAt: latestIso(left.lastObservedAt, right.lastObservedAt, left.firstObservedAt, right.firstObservedAt),
    notifiedAt: latestIso(left.notifiedAt, right.notifiedAt),
    lastNotification: preferredLastNotification(left, right),
    notificationCount: Math.max(Number(left.notificationCount) || 0, Number(right.notificationCount) || 0)
  };
}

export function mergeNotificationStates(leftPayload = {}, rightPayload = {}) {
  const left = normalizeNotificationState(leftPayload);
  const right = normalizeNotificationState(rightPayload);
  const keys = new Set([...Object.keys(left.items), ...Object.keys(right.items)]);
  const items = {};
  for (const key of [...keys].sort()) {
    items[key] = mergeRecord(left.items[key] ?? null, right.items[key] ?? null);
  }
  return pruneNotificationState({
    version: 1,
    updatedAt: latestIso(left.updatedAt, right.updatedAt),
    items
  });
}

async function main() {
  const [leftPath, rightPath, outputPath] = process.argv.slice(2);
  if (!leftPath || !rightPath || !outputPath) {
    throw new Error('Usage: node scripts/notification-state-merge.mjs <left.json> <right.json> <output.json>');
  }
  const [left, right] = await Promise.all([
    fs.readFile(leftPath, 'utf8').then(JSON.parse),
    fs.readFile(rightPath, 'utf8').then(JSON.parse)
  ]);
  const merged = mergeNotificationStates(left, right);
  await fs.mkdir(path.dirname(path.resolve(outputPath)), { recursive: true });
  await fs.writeFile(outputPath, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) await main();
