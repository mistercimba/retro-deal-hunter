import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const HUNT_PRIORITIES_VERSION = 1;
export const DEFAULT_HUNT_PRIORITIES_PATH = path.resolve('config/hunt-priorities.json');
export const HUNT_PRIORITIES = Object.freeze(['P1', 'P2', 'P3', 'P4']);
export const HUNT_STATES = Object.freeze(['active', 'hold', 'verify', 'excluded', 'acquired']);
export const HUNT_TARGET_TYPES = Object.freeze([
  'game',
  'replacement',
  'upgrade',
  'manual',
  'box',
  'accessory',
  'promo',
  'verification'
]);
export const HUNT_CONDITION_LABELS = Object.freeze(['Loose', 'CIB', 'Box+Manual', 'Manual', 'Box', 'Accessory', 'Other']);
export const HUNT_FULFILLMENT_RULES = Object.freeze(['any']);
export const HUNT_ROLLOUT_PHASES = Object.freeze(['A', 'B', 'C']);
export const HUNT_MATCHING_MODES = Object.freeze(['automatic', 'manual']);

const text = (value) => String(value ?? '').trim();

function fail(message) {
  throw new Error(`hunt priorities: ${message}`);
}

function finiteNonNegative(value, label, { nullable = true } = {}) {
  if (value === null || value === undefined || value === '') {
    if (nullable) return null;
    fail(`${label} is required`);
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) fail(`${label} must be a non-negative number or null`);
  return Number(number.toFixed(2));
}

function validIso(value, label) {
  const raw = text(value);
  if (!raw) fail(`${label} is required`);
  const time = Date.parse(raw);
  if (!Number.isFinite(time)) fail(`${label} must be a valid ISO date/time`);
  return new Date(time).toISOString();
}

function optionalInteger(value, label) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) fail(`${label} must be a non-negative integer or null`);
  return number;
}

function stringArray(value, label) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) fail(`${label} must be an array`);
  const normalized = value.map((entry) => text(entry)).filter(Boolean);
  if (normalized.length !== value.length) fail(`${label} must contain only non-empty strings`);
  return [...new Set(normalized)];
}

function normalizeConditions(value, targetId) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) fail(`target ${targetId} conditions must be an array`);
  const seen = new Set();
  return value.map((condition, index) => {
    if (!condition || typeof condition !== 'object' || Array.isArray(condition)) {
      fail(`target ${targetId} condition ${index} must be an object`);
    }
    const label = text(condition.label);
    if (!HUNT_CONDITION_LABELS.includes(label)) {
      fail(`target ${targetId} condition ${index} has invalid label ${label || '<empty>'}`);
    }
    const key = label.toLowerCase();
    if (seen.has(key)) fail(`target ${targetId} has duplicate condition ${label}`);
    seen.add(key);

    const maxPayEur = finiteNonNegative(condition.maxPayEur, `target ${targetId} ${label} maxPayEur`);
    const dealTargetEur = finiteNonNegative(condition.dealTargetEur, `target ${targetId} ${label} dealTargetEur`);
    if (maxPayEur !== null && dealTargetEur !== null && dealTargetEur > maxPayEur) {
      fail(`target ${targetId} ${label} dealTargetEur cannot exceed maxPayEur`);
    }

    return {
      label,
      maxPayEur,
      dealTargetEur,
      basis: text(condition.basis) || null,
      confidence: text(condition.confidence) || null
    };
  });
}

function normalizeFulfillment(value, targetId) {
  if (value === null || value === undefined) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`target ${targetId} fulfillment must be an object`);
  const groupId = text(value.groupId);
  const rule = text(value.rule);
  if (!groupId) fail(`target ${targetId} fulfillment.groupId is required`);
  if (!/^[a-z0-9][a-z0-9:._-]*$/.test(groupId)) fail(`target ${targetId} fulfillment.groupId must be a stable lowercase id`);
  if (!HUNT_FULFILLMENT_RULES.includes(rule)) fail(`target ${targetId} fulfillment.rule must be one of ${HUNT_FULFILLMENT_RULES.join(', ')}`);
  return { groupId, rule };
}

export function normalizeHuntTarget(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('target must be an object');
  const id = text(value.id);
  if (!id) fail('target id is required');
  if (id.toUpperCase() === 'NOVO') fail('target id NOVO is not a stable identity');
  if (!/^[a-z0-9][a-z0-9:._-]*$/.test(id)) fail(`target id ${id} must be a stable lowercase id`);

  const platform = text(value.platform);
  const title = text(value.title);
  if (!platform) fail(`target ${id} platform is required`);
  if (!title) fail(`target ${id} title is required`);

  const priority = value.priority === null || value.priority === undefined || value.priority === '' ? null : text(value.priority);
  const state = text(value.state) || 'active';
  const targetType = text(value.targetType) || 'game';
  if (priority !== null && !HUNT_PRIORITIES.includes(priority)) fail(`target ${id} priority must be one of ${HUNT_PRIORITIES.join(', ')} or null`);
  if (!HUNT_STATES.includes(state)) fail(`target ${id} state must be one of ${HUNT_STATES.join(', ')}`);
  if (!HUNT_TARGET_TYPES.includes(targetType)) fail(`target ${id} targetType must be one of ${HUNT_TARGET_TYPES.join(', ')}`);
  if (state === 'active' && priority === null) fail(`target ${id} active state requires P1-P4 priority`);
  if (['hold', 'verify', 'excluded'].includes(state) && priority !== null) {
    fail(`target ${id} state ${state} must not carry an active P1-P4 priority`);
  }

  const sourceItemId = text(value.sourceItemId) || null;
  const region = text(value.region) || null;
  const aliases = stringArray(value.aliases, `target ${id} aliases`);
  const conditions = normalizeConditions(value.conditions, id);
  const fulfillment = normalizeFulfillment(value.fulfillment, id);
  const rolloutPhase = text(value.rolloutPhase) || 'C';
  const matchingMode = text(value.matchingMode) || 'manual';
  if (!HUNT_ROLLOUT_PHASES.includes(rolloutPhase)) fail(`target ${id} rolloutPhase must be one of ${HUNT_ROLLOUT_PHASES.join(', ')}`);
  if (!HUNT_MATCHING_MODES.includes(matchingMode)) fail(`target ${id} matchingMode must be one of ${HUNT_MATCHING_MODES.join(', ')}`);
  if (matchingMode === 'automatic' && state !== 'active') fail(`target ${id} automatic matching requires active state`);
  if (matchingMode === 'automatic' && rolloutPhase !== 'A') fail(`target ${id} automatic matching requires rolloutPhase A`);
  if (matchingMode === 'automatic' && !['game', 'replacement'].includes(targetType)) {
    fail(`target ${id} automatic matching is limited to game/replacement targets in phase A`);
  }

  return {
    id,
    sourceItemId,
    platform,
    title,
    aliases,
    targetType,
    priority,
    state,
    region,
    conditions,
    fulfillment,
    rolloutPhase,
    matchingMode,
    sourcePlan: text(value.sourcePlan) || null,
    confidence: text(value.confidence) || null,
    auditDate: text(value.auditDate) || null,
    notes: text(value.notes) || null
  };
}

export function normalizeHuntPrioritiesSnapshot(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('snapshot must be an object');
  const version = Number(value.version);
  if (version !== HUNT_PRIORITIES_VERSION) fail(`unsupported version ${value.version}; expected ${HUNT_PRIORITIES_VERSION}`);
  if (!Array.isArray(value.targets)) fail('targets must be an array');

  const targets = value.targets.map(normalizeHuntTarget);
  const ids = new Set();
  for (const target of targets) {
    if (ids.has(target.id)) fail(`duplicate target id ${target.id}`);
    ids.add(target.id);
  }

  const groupMembers = new Map();
  for (const target of targets) {
    if (!target.fulfillment) continue;
    const group = groupMembers.get(target.fulfillment.groupId) ?? [];
    group.push(target.id);
    groupMembers.set(target.fulfillment.groupId, group);
  }
  for (const [groupId, members] of groupMembers) {
    if (members.length < 2) fail(`fulfillment group ${groupId} must contain at least two targets`);
  }

  const sourceRowCount = optionalInteger(value.sourceRowCount, 'sourceRowCount');
  if (sourceRowCount !== null && sourceRowCount > targets.length) {
    fail(`sourceRowCount ${sourceRowCount} cannot exceed normalized target count ${targets.length}`);
  }

  return {
    version,
    generatedAt: validIso(value.generatedAt, 'generatedAt'),
    source: text(value.source) || 'unknown',
    sourceSheet: text(value.sourceSheet) || null,
    sourceRowCount,
    mode: text(value.mode) || 'shadow',
    targets
  };
}

export async function readHuntPriorities(file = DEFAULT_HUNT_PRIORITIES_PATH) {
  try {
    const raw = JSON.parse(await fs.readFile(file, 'utf8'));
    return { status: 'ok', snapshot: normalizeHuntPrioritiesSnapshot(raw), error: null };
  } catch (error) {
    return {
      status: 'disabled',
      snapshot: null,
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

async function cli() {
  const file = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_HUNT_PRIORITIES_PATH;
  const result = await readHuntPriorities(file);
  if (result.status !== 'ok') {
    console.error(result.error);
    process.exitCode = 1;
    return;
  }
  console.log(`hunt priorities valid: ${result.snapshot.targets.length} targets (${result.snapshot.mode})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await cli();
}
