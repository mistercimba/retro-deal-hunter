import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { atomicWriteText } from './atomic-write.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const ID_PATTERN = /^\d{1,24}$/;

export const VINTED_OBSERVED_LEDGER_POLICY = Object.freeze({
  version: 1,
  maxAgeMs: 90 * DAY_MS,
  maxItems: 55000,
  maxInputItems: 2000,
  maxPricePoints: 8,
  maxFileBytes: 32 * 1024 * 1024,
  idMaxLength: 24,
  labelMaxLength: 48
});

export const VINTED_OBSERVED_LEDGER_PATH = 'data/vinted-observed-market-ledger.json';
export const VINTED_OBSERVED_LEDGER_INPUT_PATH = 'data/candidates.json';

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isoTime(value) {
  const time = typeof value === 'number' ? value : Date.parse(String(value ?? ''));
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function textField(value, maxLength = VINTED_OBSERVED_LEDGER_POLICY.labelMaxLength) {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return clean ? clean.slice(0, maxLength) : null;
}

function ask(value, currency) {
  const amount = typeof value === 'string' && value.trim() ? Number(value) : value;
  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  if (!Number.isFinite(amount) || amount <= 0 || !/^[A-Z]{3}$/.test(code)) return null;
  return { amount: Math.round(amount * 100) / 100, currency: code };
}

function validId(value) {
  const id = String(value ?? '');
  return id.length <= VINTED_OBSERVED_LEDGER_POLICY.idMaxLength && ID_PATTERN.test(id) ? id : null;
}

function normalizePoint(point) {
  if (!isRecord(point)) return null;
  const observedAt = isoTime(point.observedAt);
  const observedAsk = ask(point.amount, point.currency);
  return observedAt && observedAsk ? { observedAt, ...observedAsk } : null;
}

function capPricePoints(points) {
  if (points.length <= VINTED_OBSERVED_LEDGER_POLICY.maxPricePoints) return points;
  return [points[0], ...points.slice(-(VINTED_OBSERVED_LEDGER_POLICY.maxPricePoints - 1))];
}

function normalizeExistingEntry(id, entry) {
  if (!validId(id) || !isRecord(entry)) return null;
  const firstSeenAt = isoTime(entry.firstSeenAt);
  const lastSeenAt = isoTime(entry.lastSeenAt);
  if (!firstSeenAt || !lastSeenAt) return null;
  const points = Array.isArray(entry.observedAsks)
    ? entry.observedAsks.map(normalizePoint).filter(Boolean)
    : [];
  const firstAsk = ask(entry.firstObservedAsk?.amount, entry.firstObservedAsk?.currency);
  const lastAsk = ask(entry.lastObservedAsk?.amount, entry.lastObservedAsk?.currency);
  const normalizedPoints = points.length
    ? points
    : firstAsk
      ? [{ observedAt: firstSeenAt, ...firstAsk }]
      : lastAsk
        ? [{ observedAt: lastSeenAt, ...lastAsk }]
        : [];
  return {
    id,
    firstSeenAt,
    lastSeenAt,
    firstObservedAsk: firstAsk ?? (normalizedPoints[0] ? { amount: normalizedPoints[0].amount, currency: normalizedPoints[0].currency } : null),
    lastObservedAsk: lastAsk ?? (normalizedPoints.at(-1) ? { amount: normalizedPoints.at(-1).amount, currency: normalizedPoints.at(-1).currency } : null),
    observedAsks: capPricePoints(normalizedPoints),
    platform: textField(entry.platform, 32),
    category: textField(entry.category, 48),
    condition: textField(entry.condition, 32),
    presence: 'observed_in_successful_snapshot'
  };
}

const JSONL_FORMAT = 'vinted-observed-market-ledger-jsonl';

function serializeLedgerMetadata(payload) {
  return JSON.stringify({ format: JSONL_FORMAT, version: payload.version, generatedAt: payload.generatedAt });
}

export function serializeVintedObservedMarketLedger(payload) {
  return `${[serializeLedgerMetadata(payload), ...Object.values(payload.items).map((entry) => JSON.stringify(entry))].join('\n')}\n`;
}

export function parseVintedObservedMarketLedger(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  if (isRecord(parsed) && parsed.version === 1 && isRecord(parsed.items)) return parsed;
  if (isRecord(parsed) && parsed.format === JSONL_FORMAT && parsed.version === 1 && typeof parsed.generatedAt === 'string') {
    return { version: parsed.version, generatedAt: parsed.generatedAt, items: {} };
  }

  const lines = String(text).trimEnd().split(/\r?\n/);
  let metadata;
  try { metadata = JSON.parse(lines[0]); } catch {
    throw new Error('Vinted observed-market ledger is not valid JSON or JSONL.');
  }
  if (!isRecord(metadata) || metadata.format !== JSONL_FORMAT || metadata.version !== 1 || typeof metadata.generatedAt !== 'string') {
    throw new Error('Vinted observed-market ledger has an unsupported JSONL header.');
  }
  const items = {};
  for (const line of lines.slice(1)) {
    let entry;
    try { entry = JSON.parse(line); } catch {
      throw new Error('Vinted observed-market ledger contains an invalid JSONL record.');
    }
    const id = validId(entry?.id);
    if (!isRecord(entry) || !id || Object.hasOwn(items, id)) {
      throw new Error('Vinted observed-market ledger contains an invalid or duplicate JSONL record.');
    }
    items[id] = entry;
  }
  return { version: metadata.version, generatedAt: metadata.generatedAt, items };
}

function compareNewestFirst(left, right) {
  const timeDelta = Date.parse(right[1].lastSeenAt) - Date.parse(left[1].lastSeenAt);
  return timeDelta || left[0].localeCompare(right[0]);
}

function boundItems(items, generatedAt, nowMs) {
  const cutoff = nowMs - VINTED_OBSERVED_LEDGER_POLICY.maxAgeMs;
  const entries = Object.entries(items)
    .filter(([id, entry]) => validId(id) && isRecord(entry) && Date.parse(entry.lastSeenAt) >= cutoff)
    .sort(compareNewestFirst)
    .slice(0, VINTED_OBSERVED_LEDGER_POLICY.maxItems);
  const metadata = { version: 1, generatedAt, items: {} };
  let bytes = Buffer.byteLength(serializeLedgerMetadata(metadata), 'utf8') + 1;
  const boundedEntries = [];
  for (const [id, entry] of entries) {
    const lineBytes = Buffer.byteLength(JSON.stringify(entry), 'utf8') + 1;
    if (bytes + lineBytes > VINTED_OBSERVED_LEDGER_POLICY.maxFileBytes) break;
    bytes += lineBytes;
    boundedEntries.push([id, entry]);
  }
  return { ...metadata, items: Object.fromEntries(boundedEntries) };
}

export function buildVintedObservedMarketLedger({ previous = null, candidates, now = Date.now() } = {}) {
  if (!Number.isFinite(now)) throw new TypeError('now must be a finite timestamp.');
  if (!isRecord(candidates) || !Array.isArray(candidates.items)) throw new TypeError('Vinted candidates must contain an items array.');
  if (previous !== null && (!isRecord(previous) || previous.version !== 1 || !isRecord(previous.items))) {
    throw new TypeError('Existing Vinted observed-market ledger has an unsupported or invalid schema.');
  }
  const generatedAt = new Date(now).toISOString();
  const items = {};
  const oldItems = isRecord(previous?.items) ? previous.items : {};
  for (const [id, raw] of Object.entries(oldItems).slice(0, VINTED_OBSERVED_LEDGER_POLICY.maxItems * 4)) {
    const entry = normalizeExistingEntry(id, raw);
    if (entry) items[id] = entry;
  }

  const observedAt = isoTime(candidates.meta?.generatedAt) ?? generatedAt;
  for (const row of candidates.items.slice(0, VINTED_OBSERVED_LEDGER_POLICY.maxInputItems)) {
    if (!isRecord(row)) continue;
    const id = validId(row.id);
    const observedAsk = ask(row.price, row.currency);
    if (!id || !observedAsk) continue;

    const old = items[id];
    const firstSeenAt = old?.firstSeenAt ?? observedAt;
    const oldLastSeen = old ? Date.parse(old.lastSeenAt) : Number.NEGATIVE_INFINITY;
    const lastSeenAt = oldLastSeen > Date.parse(observedAt) ? old.lastSeenAt : observedAt;
    const firstObservedAsk = old?.firstObservedAsk ?? observedAsk;
    let observedAsks = old?.observedAsks ?? [{ observedAt, ...observedAsk }];
    const lastPoint = observedAsks.at(-1);
    if (old && (lastPoint?.amount !== observedAsk.amount || lastPoint?.currency !== observedAsk.currency)) {
      observedAsks = [...observedAsks, { observedAt, ...observedAsk }];
      observedAsks = capPricePoints(observedAsks);
    }
    const triage = isRecord(row.triage) ? row.triage : {};
    items[id] = {
      id,
      firstSeenAt,
      lastSeenAt,
      firstObservedAsk,
      lastObservedAsk: observedAsk,
      observedAsks,
      platform: textField(triage.platform ?? row.sourcePlatform, 32) ?? old?.platform ?? null,
      category: textField(triage.category, 48) ?? old?.category ?? null,
      condition: textField(row.condition, 32) ?? old?.condition ?? null,
      presence: 'observed_in_successful_snapshot'
    };
  }

  return boundItems(items, generatedAt, now);
}

async function readJson(file, { optional = false, ledger = false } = {}) {
  try {
    const text = await fs.readFile(file, 'utf8');
    return ledger ? parseVintedObservedMarketLedger(text) : JSON.parse(text);
  } catch (error) {
    if (optional && error?.code === 'ENOENT') return null;
    throw error;
  }
}

export async function updateVintedObservedMarketLedger({
  root = process.cwd(),
  now = Date.now(),
  candidatesPath = VINTED_OBSERVED_LEDGER_INPUT_PATH,
  ledgerPath = VINTED_OBSERVED_LEDGER_PATH,
  readJsonFile = readJson,
  writeText = atomicWriteText
} = {}) {
  const inputFile = path.resolve(root, candidatesPath);
  const ledgerFile = path.resolve(root, ledgerPath);
  const [candidates, previous] = await Promise.all([
    readJsonFile(inputFile),
    readJsonFile(ledgerFile, { optional: true, ledger: true })
  ]);
  const next = buildVintedObservedMarketLedger({ previous, candidates, now });
  const serialized = serializeVintedObservedMarketLedger(next);
  await writeText(ledgerFile, serialized);
  return { path: ledgerFile, itemCount: Object.keys(next.items).length, byteLength: Buffer.byteLength(serialized, 'utf8') };
}

async function main() {
  try {
    const result = await updateVintedObservedMarketLedger();
    console.log(`Vinted observed-market shadow ledger: ${result.itemCount} bounded records, ${result.byteLength} bytes.`);
  } catch (error) {
    console.warn(`Vinted observed-market shadow ledger skipped without affecting product outputs: ${error.message}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
