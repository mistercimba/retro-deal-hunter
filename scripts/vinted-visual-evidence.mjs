import { createHash } from 'node:crypto';
import {
  createOlxListingEvidence,
  hasBlockingOlxEvidenceConflict,
  safeVisualComponentsForBundle,
  stableOlxImageUrl,
  withOlxVisualEvidence
} from './olx-listing-evidence.mjs';
import {
  bundleParseIsValuable,
  mergeVisualBundleComponents,
  parseBundleDescription
} from './bundle-parser.mjs';
import { bundleBudgetPriorityBonus } from './bundle-priority-signals.mjs';
import { resolveVintedVisualPlatform } from './vinted-platform-evidence.mjs';

export const VINTED_VISUAL_STATE_VERSION = 2;
const VAGUE_VISUAL_TITLE = /\b(?:lote|lot|bundle|pack|conjunto|cole[cç][aã]o|collection|jogos?\s+antigos?|retro\s+games?|videojogos?|v[aá]rios?\s+jogos?)\b/i;
const PHOTO_HINT = /\b(?:foto|fotos|photo|photos|imagem|imagens|image|images|inspect)\b/i;

function rowPhotos(row) {
  const detail = row?.detail ?? {};
  const values = [
    ...(Array.isArray(detail.photoUrls) ? detail.photoUrls : []),
    detail.imageUrl,
    row?.candidate?.photoUrl
  ].filter(Boolean);
  return [...new Map(values.map((url) => [stableOlxImageUrl(url), url])).values()];
}

function visualTrigger(row) {
  const triage = row?.candidate?.triage ?? {};
  const detail = row?.detail ?? {};
  const text = `${detail.title ?? row?.candidate?.title ?? ''} ${detail.description ?? ''}`;
  const warnings = Array.isArray(triage.warnings) ? triage.warnings.join(' ') : String(triage.warnings ?? '');
  return Boolean(triage.isBundle || triage.isConsoleLead || VAGUE_VISUAL_TITLE.test(text) || PHOTO_HINT.test(warnings));
}

function cheapBundlePriority(row) {
  const detail = row?.detail ?? {};
  const candidate = row?.candidate ?? {};
  const parsed = parseBundleDescription({
    title: detail.title ?? candidate.title ?? '',
    description: detail.description ?? '',
    effectiveListingPrice: detail.price ?? candidate.price ?? null,
    marketplace: 'vinted'
  });
  return bundleParseIsValuable(parsed) ? bundleBudgetPriorityBonus(parsed.signals) : 0;
}

function visualPriority(row) {
  const triage = row?.candidate?.triage ?? {};
  const detail = row?.detail ?? {};
  const text = `${detail.title ?? row?.candidate?.title ?? ''} ${detail.description ?? ''}`;
  const warnings = Array.isArray(triage.warnings) ? triage.warnings.join(' ') : String(triage.warnings ?? '');
  return Number(Boolean(triage.isBundle)) * 10_000
    + Number(PHOTO_HINT.test(warnings)) * 4_000
    + Number(VAGUE_VISUAL_TITLE.test(text)) * 2_000
    + Number(Boolean(triage.isConsoleLead)) * 1_000
    + cheapBundlePriority(row)
    + (Number(triage.score) || 0);
}

const PROTECTED_VISUAL_BUCKETS = ['zelda-nes', 'zelda-other', 'gamecube', 'ps1-ps2', 'bundle'];
const VISUAL_BUCKETS = [...PROTECTED_VISUAL_BUCKETS, 'other'];

function visualPriorityBucket(row) {
  const triage = row?.candidate?.triage ?? {};
  const category = String(triage.category ?? '').toLowerCase();
  const platform = String(triage.platform ?? '');
  if (category === 'zelda-nes') return 'zelda-nes';
  if (category.startsWith('zelda-')) return 'zelda-other';
  if (platform === 'GameCube') return 'gamecube';
  if (platform === 'PS1' || platform === 'PS2') return 'ps1-ps2';
  if (triage.isBundle) return 'bundle';
  return 'other';
}

function visualBucketCounts(entries = []) {
  const counts = Object.fromEntries(VISUAL_BUCKETS.map((bucket) => [bucket, 0]));
  for (const entry of entries) counts[entry.bucket] = (counts[entry.bucket] ?? 0) + 1;
  return counts;
}

function selectProtectedVisualEntries(entries, limit) {
  const selected = [];
  const selectedIds = new Set();
  for (const bucket of PROTECTED_VISUAL_BUCKETS) {
    if (selected.length >= limit) break;
    const entry = entries.find((candidate) => candidate.bucket === bucket && !selectedIds.has(candidate.id));
    if (!entry) continue;
    selected.push(entry);
    selectedIds.add(entry.id);
  }
  for (const entry of entries) {
    if (selected.length >= limit) break;
    if (selectedIds.has(entry.id)) continue;
    selected.push(entry);
    selectedIds.add(entry.id);
  }
  return selected;
}

export function vintedVisualInputFingerprint(row) {
  const detail = row?.detail ?? {};
  const stable = {
    title: String(detail.title ?? row?.candidate?.title ?? '').trim(),
    description: String(detail.description ?? '').trim(),
    price: detail.price ?? row?.candidate?.price ?? null,
    currency: detail.currency ?? row?.candidate?.currency ?? 'EUR',
    images: rowPhotos(row).map(stableOlxImageUrl)
  };
  return createHash('sha256').update(JSON.stringify(stable)).digest('hex');
}

function baseEvidence(row) {
  const detail = row?.detail ?? {};
  return createOlxListingEvidence({
    title: detail.title ?? row?.candidate?.title ?? '',
    price: detail.price ?? row?.candidate?.price ?? null,
    currency: detail.currency ?? row?.candidate?.currency ?? 'EUR',
    description: detail.description ?? '',
    images: rowPhotos(row)
  });
}

function visualBundleParse(row, evidence) {
  const components = safeVisualComponentsForBundle(evidence);
  if (!components.length) return null;
  const detail = row?.detail ?? {};
  const price = detail.price ?? row?.candidate?.price ?? null;
  const textParse = parseBundleDescription({
    title: detail.title ?? row?.candidate?.title ?? '',
    description: detail.description ?? '',
    effectiveListingPrice: price,
    marketplace: 'vinted'
  });
  const base = bundleParseIsValuable(textParse) ? textParse : {
    ...textParse,
    components: [],
    parsedComponentCount: 0,
    truncated: false
  };
  return mergeVisualBundleComponents(base, components, price);
}

function visualPlatformCorrection(evidence) {
  const def = resolveVintedVisualPlatform(safeVisualComponentsForBundle(evidence));
  if (!def) return null;
  return {
    platform: def.platform,
    category: def.category,
    label: def.label,
    source: 'visual'
  };
}

function compatibleStateItems(state) {
  return state?.version === VINTED_VISUAL_STATE_VERSION && state?.items && typeof state.items === 'object'
    ? state.items
    : {};
}

function completedCachedState(entry, fingerprint) {
  return entry?.fingerprint === fingerprint
    && entry?.listingEvidence?.visualEvidenceStatus === 'completed';
}

function boundedStateItems(items, maxEntries = 1500) {
  return Object.fromEntries(Object.entries(items)
    .sort(([, left], [, right]) => Date.parse(right?.analyzedAt ?? 0) - Date.parse(left?.analyzedAt ?? 0))
    .slice(0, maxEntries));
}

export function selectVintedVisualRows(rows = [], state = { items: {} }, limit = 4) {
  const stateItems = compatibleStateItems(state);
  const entries = [];
  let cachedCount = 0;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const id = String(row?.candidate?.id ?? row?.detail?.id ?? '');
    const photos = rowPhotos(row);
    if (!id || !photos.length || !visualTrigger(row)) continue;
    const fingerprint = vintedVisualInputFingerprint(row);
    if (completedCachedState(stateItems[id], fingerprint)) {
      cachedCount += 1;
      continue;
    }
    entries.push({ index, id, fingerprint, priority: visualPriority(row), bucket: visualPriorityBucket(row), photoCount: photos.length });
  }
  entries.sort((left, right) => right.priority - left.priority || left.id.localeCompare(right.id));
  const bounded = Math.max(0, Math.floor(Number(limit) || 0));
  const selected = selectProtectedVisualEntries(entries, bounded);
  const selectedIds = new Set(selected.map((entry) => entry.id));
  const deferred = entries.filter((entry) => !selectedIds.has(entry.id));
  return {
    eligibleCount: entries.length + cachedCount,
    cachedCount,
    rankedByBucket: visualBucketCounts(entries),
    selectedByBucket: visualBucketCounts(selected),
    deferredByBucket: visualBucketCounts(deferred),
    selected,
    deferredByBudget: Math.max(0, entries.length - bounded)
  };
}

function riskFindings(evidence) {
  return (evidence?.visualEvidence ?? []).filter((finding) =>
    finding.confidence >= 0.85
    && ['repro-risk', 'fake-risk', 'counterfeit-risk', 'packaging-only'].includes(finding.type));
}

export async function enrichVintedVisualRows(rows = [], {
  provider = null,
  state = { version: VINTED_VISUAL_STATE_VERSION, items: {} },
  maxListings = 4,
  maxImages = 6,
  signal = null,
  now = () => new Date()
} = {}) {
  const working = rows.map((row) => ({ ...row }));
  const stateItems = { ...compatibleStateItems(state) };
  let cachedReuseCount = 0;

  for (let index = 0; index < working.length; index += 1) {
    const row = working[index];
    const id = String(row?.candidate?.id ?? row?.detail?.id ?? '');
    if (!id || !visualTrigger(row) || !rowPhotos(row).length) continue;
    const fingerprint = vintedVisualInputFingerprint(row);
    const cached = stateItems[id];
    if (!completedCachedState(cached, fingerprint)) continue;
    working[index] = {
      ...row,
      listingEvidence: cached.listingEvidence,
      visualBundleParse: cached.visualBundleParse ?? null,
      skipAutomatedValuation: cached.blockingAutomatedValuation === true,
      visualEvidenceCacheHit: true,
      visualPlatformCorrection: visualPlatformCorrection(cached.listingEvidence)
    };
    cachedReuseCount += 1;
  }

  const selection = selectVintedVisualRows(working, { version: VINTED_VISUAL_STATE_VERSION, items: stateItems }, maxListings);
  let completedCount = 0;
  let failedCount = 0;
  let deferredCount = 0;
  let notConfiguredCount = 0;

  for (const selected of selection.selected) {
    const row = working[selected.index];
    let evidence = baseEvidence(row);
    let parsed = null;
    let blocking = false;
    let platformCorrection = null;

    if (!provider) {
      evidence = { ...evidence, visualEvidenceStatus: 'not-configured' };
      notConfiguredCount += 1;
    } else {
      try {
        const findings = await provider.analyze({
          images: evidence.images.slice(0, Math.max(1, Number(maxImages) || 1)),
          listingEvidence: evidence,
          signal
        });
        if (!Array.isArray(findings)) throw new TypeError('Vinted visual provider analyze() must return findings[]');
        evidence = { ...withOlxVisualEvidence(evidence, findings), visualEvidenceStatus: 'completed' };
        blocking = hasBlockingOlxEvidenceConflict(evidence);
        parsed = visualBundleParse(row, evidence);
        platformCorrection = visualPlatformCorrection(evidence);
        completedCount += 1;
        stateItems[selected.id] = {
          fingerprint: selected.fingerprint,
          analyzedAt: now().toISOString(),
          listingEvidence: evidence,
          visualBundleParse: parsed,
          blockingAutomatedValuation: blocking
        };
      } catch (error) {
        const message = String(error?.message ?? error);
        const deferred = Boolean(signal?.aborted) || /(?:deadline|budget exhausted)/i.test(message);
        evidence = { ...evidence, visualEvidenceStatus: deferred ? 'deferred' : 'failed', visualEvidenceError: message.slice(0, 500) };
        if (deferred) deferredCount += 1;
        else failedCount += 1;
      }
    }

    working[selected.index] = {
      ...row,
      listingEvidence: evidence,
      visualBundleParse: parsed,
      skipAutomatedValuation: blocking,
      visualPlatformCorrection: platformCorrection
    };
  }

  const discoveries = [];
  for (const row of working) {
    const evidence = row?.listingEvidence;
    if (evidence?.visualEvidenceStatus !== 'completed') continue;
    const components = safeVisualComponentsForBundle(evidence);
    const risks = riskFindings(evidence);
    if (!components.length && !risks.length) continue;
    const detail = row?.detail ?? {};
    const candidate = row?.candidate ?? {};
    discoveries.push({
      source: 'vinted',
      listingId: String(candidate.id ?? detail.id ?? ''),
      title: detail.title ?? candidate.title ?? '',
      price: detail.price ?? candidate.price ?? null,
      currency: detail.currency ?? candidate.currency ?? 'EUR',
      platform: row?.visualPlatformCorrection?.platform ?? candidate?.triage?.platform ?? candidate?.triage?.label ?? null,
      url: detail.url ?? candidate.url ?? null,
      components,
      risks,
      blockingAutomatedValuation: row.skipAutomatedValuation === true,
      visualBundleValuable: bundleParseIsValuable(row.visualBundleParse),
      visualBundleParse: row.visualBundleParse ?? null,
      visualPlatformCorrection: row.visualPlatformCorrection ?? null,
      visualInputFingerprint: vintedVisualInputFingerprint(row)
    });
  }

  return {
    rows: working,
    state: {
      version: VINTED_VISUAL_STATE_VERSION,
      updatedAt: now().toISOString(),
      items: boundedStateItems(stateItems)
    },
    discoveries,
    meta: {
      enabled: Boolean(provider),
      eligibleCount: selection.eligibleCount,
      selectedCount: selection.selected.length,
      cachedReuseCount,
      rankedByBucket: selection.rankedByBucket,
      selectedByBucket: selection.selectedByBucket,
      deferredByBucket: selection.deferredByBucket,
      completedCount,
      failedCount,
      deferredCount,
      notConfiguredCount,
      deferredByBudget: selection.deferredByBudget,
      maxListings: Math.max(0, Math.floor(Number(maxListings) || 0)),
      maxImages: Math.max(1, Math.floor(Number(maxImages) || 1)),
      provider: provider?.name ?? null,
      providerStats: typeof provider?.stats === 'function' ? provider.stats() : null
    }
  };
}
