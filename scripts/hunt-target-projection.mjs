import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { atomicWriteJson } from './atomic-write.mjs';
import { createHuntPriorityMatcher } from './hunt-priority-matcher.mjs';
import { DEFAULT_HUNT_PRIORITIES_PATH, readHuntPriorities } from './hunt-priorities.mjs';

export const HUNT_TARGET_PROJECTION_VERSION = 1;

function compactCondition(condition) {
  return {
    label: condition?.label ?? null,
    maxPayEur: condition?.maxPayEur ?? null,
    dealTargetEur: condition?.dealTargetEur ?? null,
    basis: condition?.basis ?? null,
    confidence: condition?.confidence ?? null
  };
}

function compactMatch(match) {
  return {
    targetId: match.targetId,
    priority: match.priority,
    state: match.state,
    targetType: match.targetType,
    rolloutPhase: match.rolloutPhase,
    matchingMode: match.matchingMode,
    matchConfidence: match.matchConfidence,
    matchReasons: [...(match.matchReasons ?? [])],
    matchedName: match.matchedName ?? null,
    region: match.region ?? null,
    fulfillment: match.fulfillment ?? null,
    conditions: (match.conditions ?? []).map(compactCondition)
  };
}

function withoutHuntTarget(item) {
  const { huntTarget: _previousHuntTarget, ...base } = item ?? {};
  return base;
}

function disabledMeta(reason = 'snapshot-unavailable') {
  return {
    version: HUNT_TARGET_PROJECTION_VERSION,
    status: 'disabled',
    mode: null,
    snapshotGeneratedAt: null,
    source: null,
    matchedItemCount: 0,
    matchedTargetCount: 0,
    reason
  };
}

export function projectHuntTarget(listing, matcher) {
  const matches = typeof matcher === 'function' ? matcher(listing) : [];
  if (!Array.isArray(matches) || matches.length === 0) return null;
  const compact = matches.map(compactMatch);
  return {
    version: HUNT_TARGET_PROJECTION_VERSION,
    mode: 'shadow',
    primary: compact[0],
    matches: compact
  };
}

export function applyHuntTargetProjection(payload, projector) {
  const sourceItems = Array.isArray(payload?.items) ? payload.items : [];
  const cleanItems = sourceItems.map(withoutHuntTarget);

  if (projector?.status !== 'ok') {
    return {
      ...payload,
      meta: {
        ...(payload?.meta ?? {}),
        huntPriorities: disabledMeta(projector?.reason)
      },
      items: cleanItems
    };
  }

  let matchedItemCount = 0;
  let matchedTargetCount = 0;
  try {
    const items = cleanItems.map((base) => {
      const huntTarget = projectHuntTarget(base, projector.match);
      if (!huntTarget) return base;
      matchedItemCount += 1;
      matchedTargetCount += huntTarget.matches.length;
      return { ...base, huntTarget };
    });

    return {
      ...payload,
      meta: {
        ...(payload?.meta ?? {}),
        huntPriorities: {
          version: HUNT_TARGET_PROJECTION_VERSION,
          status: 'ok',
          mode: 'shadow',
          snapshotGeneratedAt: projector.snapshotGeneratedAt ?? null,
          source: projector.source ?? null,
          matchedItemCount,
          matchedTargetCount
        }
      },
      items
    };
  } catch {
    return {
      ...payload,
      meta: {
        ...(payload?.meta ?? {}),
        huntPriorities: disabledMeta('projection-error')
      },
      items: cleanItems
    };
  }
}

export async function loadHuntTargetProjector({ configFile = DEFAULT_HUNT_PRIORITIES_PATH } = {}) {
  const result = await readHuntPriorities(configFile);
  if (result.status !== 'ok') {
    return {
      status: 'disabled',
      reason: 'snapshot-unavailable',
      mode: null,
      snapshotGeneratedAt: null,
      source: null,
      match: () => [],
      error: result.error
    };
  }
  if (result.snapshot.mode !== 'shadow') {
    return {
      status: 'disabled',
      reason: 'snapshot-not-shadow',
      mode: result.snapshot.mode,
      snapshotGeneratedAt: result.snapshot.generatedAt,
      source: result.snapshot.source,
      match: () => [],
      error: `hunt target projection only accepts shadow snapshots; received ${result.snapshot.mode}`
    };
  }
  try {
    return {
      status: 'ok',
      reason: null,
      mode: 'shadow',
      snapshotGeneratedAt: result.snapshot.generatedAt,
      source: result.snapshot.source,
      match: createHuntPriorityMatcher(result.snapshot),
      error: null
    };
  } catch (error) {
    return {
      status: 'disabled',
      reason: 'snapshot-invalid',
      mode: null,
      snapshotGeneratedAt: null,
      source: null,
      match: () => [],
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

export async function projectHuntTargetsFile(file, {
  configFile = DEFAULT_HUNT_PRIORITIES_PATH,
  projector = null
} = {}) {
  const absolute = path.resolve(file);
  const payload = JSON.parse(await fs.readFile(absolute, 'utf8'));
  const activeProjector = projector ?? await loadHuntTargetProjector({ configFile });
  const next = applyHuntTargetProjection(payload, activeProjector);
  await atomicWriteJson(absolute, next);
  return { payload: next, projector: activeProjector };
}

async function cli() {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('usage: node scripts/hunt-target-projection.mjs <output.json> [output.json ...]');
    process.exitCode = 1;
    return;
  }
  for (const file of files) {
    const { payload, projector } = await projectHuntTargetsFile(file);
    const meta = payload?.meta?.huntPriorities ?? {};
    console.log(
      `Hunt target projection ${meta.status ?? projector.status}: ${file}; ${meta.matchedItemCount ?? 0} items / ${meta.matchedTargetCount ?? 0} targets${meta.reason ? `; ${meta.reason}` : ''}.`
    );
    if (meta.status === 'disabled' && projector?.error) {
      console.warn(`Hunt target projection detail: ${projector.error}`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await cli();
}
