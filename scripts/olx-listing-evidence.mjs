import { createHash } from 'node:crypto';
import { mergeComponentEditionEvidence } from './bundle-component-edition.mjs';
import {
  inferExplicitMarketplacePlatform,
  normalizeMarketplacePlatform,
  summarizeMarketplaceIdentity
} from './marketplace-identity.mjs';

const CONFIDENCE = { none: 0, low: 0.35, medium: 0.65, high: 0.9 };
const VISUAL_COMPONENT_TYPES = new Set(['game', 'console', 'accessory']);
const BLOCKING_VISUAL_TYPES = new Set(['repro-risk', 'fake-risk', 'counterfeit-risk', 'packaging-only']);
export const OLX_EVIDENCE_SCHEMA_VERSION = 5;

export function stableOlxImageUrl(value) {
  try {
    const url = new URL(String(value));
    url.hash = '';
    // OLX/CDN transformation and signature parameters change independently of
    // the underlying photograph. Keep identity-bearing path parameters only.
    for (const key of [...url.searchParams.keys()]) {
      if (/^(?:w|h|width|height|quality|q|format|fm|fit|crop|cache|v|ver|version|token|signature|sig|expires|_.*)$/i.test(key)) {
        url.searchParams.delete(key);
      }
    }
    url.searchParams.sort();
    return url.toString();
  } catch {
    return String(value ?? '').trim();
  }
}

function normalizeComparableIdentity(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/^(?:(?:o|a|os|as|um|uma|uns|umas|the|an)\s+)+/, '');
}

function normalizeConfidence(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  if (typeof value === 'string' && Object.hasOwn(CONFIDENCE, value.toLowerCase())) return CONFIDENCE[value.toLowerCase()];
  if (value !== '' && value !== null && value !== undefined) {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return Math.max(0, Math.min(1, numeric));
  }
  return 0;
}

function confidenceBand(value) {
  const confidence = normalizeConfidence(value);
  if (confidence >= 0.85) return 'confirmed';
  if (confidence >= 0.6) return 'supporting';
  if (confidence > 0) return 'low';
  return 'none';
}

export function normalizeVisualFindings(findings = [], imageCount = null) {
  if (!Array.isArray(findings)) return [];
  return findings.flatMap((finding) => {
    if (!finding || typeof finding !== 'object') return [];
    const type = String(finding.type ?? '').trim().toLowerCase();
    const label = String(finding.label ?? '').trim();
    const sourceImageIndex = finding.sourceImageIndex;
    if (!type || !label || !Number.isInteger(sourceImageIndex) || sourceImageIndex < 0) return [];
    if (Number.isInteger(imageCount) && imageCount > 0 && sourceImageIndex >= imageCount) return [];
    const normalized = {
      ...finding,
      type,
      label,
      confidence: normalizeConfidence(finding.confidence),
      sourceImageIndex,
      excluded: finding.excluded === true,
      platform: normalizeMarketplacePlatform(finding.platform) ?? inferExplicitMarketplacePlatform(label),
      edition: String(finding.edition ?? '').trim() || null,
      region: String(finding.region ?? '').trim() || null
    };
    if (finding.count !== undefined) {
      const count = Number(finding.count);
      if (Number.isFinite(count) && count >= 0) normalized.count = count;
      else delete normalized.count;
    }
    return [normalized];
  });
}

function extractExclusions(value) {
  const clauses = String(value ?? '').split(/(?:\r?\n|[.!?;])/).map((part) => part.trim()).filter(Boolean);
  const exclusions = [];
  for (const clause of clauses) {
    const prefix = clause.match(/\b(?:sem|without|n[aã]o\s+inclui|n[aã]o\s+acompanha|n[aã]o\s+vem\s+com|not\s+included)\s+(.+)$/i);
    if (prefix?.[1]) exclusions.push(prefix[1].trim());
    const suffix = clause.match(/^(.+?)\s+(?:n[aã]o\s+(?:est[aá]\s+)?inclu[ií]d[oa]s?|not\s+included|excluded)\b/i);
    if (suffix?.[1]) exclusions.push(suffix[1].trim());
  }
  return exclusions;
}

function textSignals(title, description) {
  const text = `${title} ${description}`;
  const perItem = /(?:€\s*)?(\d+(?:[.,]\d{1,2})?)\s*€?\s*(?:cada|por\s+jogo|por\s+carta)/i.exec(description);
  const materialFromPhotos = /\bmaterial\s+(?:d[ao]s?|nas?)\s+fotos\b/i.test(description);
  const statedCount = /\b(\d+)\s*(?:jogos|games|jeux|itens|items)\b/i.exec(description);
  const soldSignal = /\b(?:vendid[oa]s?|sold)\b/i.test(description);
  const exclusionSignal = soldSignal
    || /(?:\bsem\s+|\bwithout\s+|\bnot\s+included\b|\bexcluded\b|\bn[aã]o\s+(?:inclui|acompanha|vem\s+com)\b|\bn[aã]o\s+(?:est[aá]\s+)?inclu[ií]d[oa]s?)/i.test(text);
  const positiveVisualInclusion = /\b(?:inclui|inclu[ií]d[oa]s?|includes?|included)\b[^.!?;]*(?:fotos?|photos?|imagens?|images?)/i.test(description)
    || /\b(?:jogos?|games?|itens?|items)\s+(?:d[ao]s?|nas?|from(?:\s+the)?)\s+(?:fotos?|photos?|imagens?|images?)\b/i.test(description);
  return {
    bundle: /\b(?:lote|lot|bundle|conjunto|v[aá]rios jogos|\d+\s*(?:jogos|games|itens))\b/i.test(text),
    perItemPrice: perItem ? Number(perItem[1].replace(',', '.')) : null,
    materialFromPhotos,
    statedCount: statedCount ? Number(statedCount[1]) : null,
    soldSignal,
    exclusionSignal,
    positiveVisualInclusion,
    exclusions: [...new Set([title, description].flatMap(extractExclusions).map(normalizeComparableIdentity).filter(Boolean))]
  };
}

function findingBlocksAutomatedValuation(finding) {
  return finding.confidence >= 0.85 && (
    finding.blocksAutomatedValuation === true
    || finding.reproRisk === true
    || finding.fakeRisk === true
    || finding.packagingOnly === true
    || BLOCKING_VISUAL_TYPES.has(finding.type)
  );
}

function conflictsFor(evidence) {
  const conflicts = [];
  const { textEvidence, visualEvidence } = evidence;
  if (textEvidence.perItemPrice != null) conflicts.push({ type: 'price-per-item', severity: 'high', message: `Description states ${textEvidence.perItemPrice} EUR per item; advertised price is not a whole-lot price.` });
  if (textEvidence.materialFromPhotos) conflicts.push({ type: 'contents-defined-by-photos', severity: 'medium', message: 'Description defines contents as the material shown in photos.' });
  const visibleCount = visualEvidence.filter((finding) => finding.type === 'item-count' && finding.confidence >= 0.6)
    .reduce((max, finding) => Math.max(max, Number(finding.count) || 0), 0);
  if (textEvidence.statedCount && visibleCount && visibleCount !== textEvidence.statedCount) {
    conflicts.push({ type: 'text-visual-count', severity: 'high', textCount: textEvidence.statedCount, visibleCount, message: 'Photos and listing text disagree on the advertised item count.' });
  }
  if (textEvidence.exclusionSignal && visualEvidence.some((finding) => VISUAL_COMPONENT_TYPES.has(finding.type) && finding.confidence >= 0.6)) {
    conflicts.push({ type: 'excluded-item-visible', severity: 'high', message: 'An item visible in photos may be explicitly excluded by the listing text.' });
  }
  if (visualEvidence.some(findingBlocksAutomatedValuation)) {
    conflicts.push({ type: 'visual-blocking-risk', severity: 'high', message: 'High-confidence visual evidence blocks automated valuation.' });
  }
  if (evidence.identityStatus === 'mismatch') {
    conflicts.push({
      type: 'metadata-mismatch',
      code: 'METADATA_MISMATCH',
      severity: 'high',
      message: 'High-confidence visual identity contradicts the advertised listing metadata.',
      reasons: evidence.identityReasons
    });
  }
  return conflicts;
}

export function createOlxListingEvidence({
  title = '', platform = null, price = null, currency = 'EUR', description = '', images = [], visualFindings = []
}) {
  const uniqueImages = [...new Map(images.filter(Boolean).map((url) => [stableOlxImageUrl(url), url])).values()];
  const visualEvidence = normalizeVisualFindings(visualFindings, uniqueImages.length || null);
  const textEvidence = textSignals(String(title), String(description));
  const identity = summarizeMarketplaceIdentity({
    advertisedTitle: title,
    advertisedPlatform: platform ?? inferExplicitMarketplacePlatform(title),
    visualFindings: visualEvidence,
    isBundle: textEvidence.bundle
  });
  const evidence = {
    schemaVersion: OLX_EVIDENCE_SCHEMA_VERSION,
    advertisedTitle: String(title),
    advertisedPlatform: identity.advertisedPlatform,
    advertisedPrice: price,
    currency,
    description: String(description),
    images: uniqueImages,
    textEvidence,
    visualEvidence,
    visualTitle: identity.visualTitle,
    visualPlatform: identity.visualPlatform,
    visualEdition: identity.visualEdition,
    visualRegion: identity.visualRegion,
    visualConfidence: identity.visualConfidence,
    identityStatus: identity.status,
    identityReasons: identity.reasons,
    identity,
    conflicts: [],
    confidence: visualEvidence.length ? 'medium' : 'text-only'
  };
  evidence.conflicts = conflictsFor(evidence);
  return evidence;
}

export function withOlxVisualEvidence(evidence, findings) {
  return createOlxListingEvidence({
    title: evidence.advertisedTitle,
    platform: evidence.advertisedPlatform,
    price: evidence.advertisedPrice,
    currency: evidence.currency,
    description: evidence.description,
    images: evidence.images,
    visualFindings: findings
  });
}

function visualIdentity(finding) {
  if (finding.identityKey) return `${finding.type}|${normalizeComparableIdentity(finding.identityKey)}`;
  let label = normalizeComparableIdentity(finding.label);
  if (['console', 'accessory'].includes(finding.type)) label = label.replace(/^(?:nintendo|sony|sega|microsoft)\s+/, '');
  if (finding.type === 'console') label = label.replace(/\s+(?:console|consola|system|sistema)$/, '').trim();
  return `${finding.type}|${label}`;
}

/** Only confident, positively included photo identities are valuation candidates. */
export function confirmedVisualComponents(evidence) {
  const components = new Map();
  for (const finding of evidence?.visualEvidence ?? []) {
    if (!VISUAL_COMPONENT_TYPES.has(finding.type) || finding.confidence < 0.85 || finding.excluded) continue;
    const identity = visualIdentity(finding);
    const existing = components.get(identity);
    if (existing) {
      mergeComponentEditionEvidence(existing, finding);
      existing.confidence = Math.max(existing.confidence, finding.confidence);
      existing.sourceImageIndexes = [...new Set([...existing.sourceImageIndexes, finding.sourceImageIndex])].sort((a, b) => a - b);
    } else {
      components.set(identity, {
        label: finding.label,
        type: finding.type,
        platform: finding.platform ?? null,
        edition: finding.edition ?? null,
        region: finding.region ?? null,
        confidence: finding.confidence,
        sourceImageIndex: finding.sourceImageIndex,
        sourceImageIndexes: [finding.sourceImageIndex]
      });
    }
  }
  return [...components.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([, component]) => component);
}

export function hasBlockingOlxEvidenceConflict(evidence) {
  return (evidence?.conflicts ?? []).some((conflict) => conflict.severity === 'high'
    && ['visual-blocking-risk', 'text-visual-count', 'metadata-mismatch'].includes(conflict.type));
}

export function safeVisualComponentsForBundle(evidence) {
  if (hasBlockingOlxEvidenceConflict(evidence) || evidence?.textEvidence?.perItemPrice != null) return [];
  const components = confirmedVisualComponents(evidence);
  const confirmedVisibleCount = (evidence?.visualEvidence ?? []).filter((finding) =>
    finding.type === 'item-count' && finding.confidence >= 0.85 && Number.isFinite(Number(finding.count)))
    .reduce((max, finding) => Math.max(max, Number(finding.count)), 0);
  if (confirmedVisibleCount && confirmedVisibleCount !== components.length) return [];
  if (!evidence?.textEvidence?.exclusionSignal) return components;

  // Conservative invariant: seller exclusions never become visual valuation
  // targets. Remaining photo identities are usable only when vision explicitly
  // marks an excluded item and the seller positively defines what in the photos
  // is included. Otherwise the exclusion remains unresolved and blocks visual
  // whole-lot promotion.
  const explicitlyExcluded = (evidence?.visualEvidence ?? []).some((finding) =>
    VISUAL_COMPONENT_TYPES.has(finding.type) && finding.confidence >= 0.6 && finding.excluded === true);
  if (!explicitlyExcluded || !evidence?.textEvidence?.positiveVisualInclusion) return [];
  return components;
}

export function visualEvidenceImpliesBundle(evidence) {
  return safeVisualComponentsForBundle(evidence).length >= 2;
}

/** Remove photo identities that semantic parsing identified as wanted/trade targets. */
export function excludeVisualComponentsMatchingText(components = [], segments = []) {
  const wanted = segments.map(normalizeComparableIdentity).filter(Boolean);
  return components.filter((component) => {
    const label = normalizeComparableIdentity(component?.label);
    return !label || !wanted.some((target) => label === target || label.includes(`${target} `) || target.includes(`${label} `));
  });
}

export function olxEvidenceFingerprint(evidence) {
  const images = (evidence?.images ?? []).map(stableOlxImageUrl);
  const visualEvidence = normalizeVisualFindings(evidence?.visualEvidence, images.length || null).map((finding) => ({
    type: finding.type,
    identity: visualIdentity(finding),
    platform: finding.platform ?? null,
    edition: finding.edition ?? null,
    region: finding.region ?? null,
    confidence: confidenceBand(finding.confidence),
    sourceImage: images[finding.sourceImageIndex] ?? (images.length ? null : finding.sourceImageIndex),
    count: finding.count ?? null,
    excluded: finding.excluded === true,
    blocksAutomatedValuation: finding.blocksAutomatedValuation === true,
    reproRisk: finding.reproRisk === true,
    fakeRisk: finding.fakeRisk === true,
    packagingOnly: finding.packagingOnly === true
  })).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  const stable = {
    advertisedTitle: evidence?.advertisedTitle ?? '',
    advertisedPlatform: evidence?.advertisedPlatform ?? null,
    advertisedPrice: evidence?.advertisedPrice ?? null,
    description: evidence?.description ?? '',
    images: [...images].sort(),
    identityStatus: evidence?.identityStatus ?? 'unresolved',
    visualEvidence
  };
  return createHash('sha256').update(JSON.stringify(stable)).digest('hex');
}

// Provider-neutral boundary. Discovery cards never call this function; it is
// intended only after a listing has consumed a detail slot.
export async function analyzeOlxListingPhotos(evidence, provider = null, options = {}) {
  if (!provider) return { ...evidence, visualEvidenceStatus: 'not-configured' };
  if (!evidence.images.length) return { ...evidence, visualEvidenceStatus: 'no-images' };
  try {
    const selectedImages = Array.isArray(options.images) ? options.images : evidence.images;
    const findings = await provider.analyze({ images: selectedImages, listingEvidence: evidence, signal: options.signal });
    if (!Array.isArray(findings)) throw new TypeError('OLX visual provider analyze() must return an array of findings');
    return { ...withOlxVisualEvidence(evidence, findings), visualEvidenceStatus: 'completed' };
  } catch (error) {
    const rawVisualEvidenceError = String(error?.message ?? error);
    const phaseDeadlineExceeded = options.signal?.aborted || /phase deadline exceeded/i.test(rawVisualEvidenceError);
    const visualEvidenceError = phaseDeadlineExceeded
      ? 'OLX visual analysis deferred: phase wall-clock budget exhausted for this run'
      : rawVisualEvidenceError;
    const visualEvidenceStatus = phaseDeadlineExceeded || /\b(?:shared\s+)?budget exhausted\b/i.test(visualEvidenceError) ? 'deferred' : 'failed';
    return { ...evidence, visualEvidenceStatus, visualEvidenceError };
  }
}
