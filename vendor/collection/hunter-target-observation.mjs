import { validateTargetProjection, validateTargetRows } from './hunter-target-read.mjs';

// Offline observation only: never imported by a producer or used to score/notify.
const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const componentConfidence = value => typeof value === 'number' ? value : typeof value === 'string' && /^(?:0(?:\.\d{1,3})?|1(?:\.0{1,3})?)$/.test(value) ? Number(value) : NaN;
const platforms = new Map();
for (const aliases of [
  ['NES', 'Nintendo Entertainment System'], ['SNES', 'Super Nintendo', 'Super Nintendo Entertainment System'],
  ['N64', 'Nintendo 64'], ['GC', 'GameCube', 'Nintendo GameCube'], ['Wii', 'Nintendo Wii'], ['Wii U', 'Nintendo Wii U'],
  ['Switch', 'Nintendo Switch'], ['GB', 'Game Boy'], ['GBC', 'Game Boy Color'], ['GBA', 'GameBoy Advance', 'Game Boy Advance'],
  ['NDS', 'DS', 'Nintendo DS'], ['3DS', 'Nintendo 3DS'], ['PS1', 'PSX', 'Playstation', 'Playstation 1', 'Sony Playstation'],
  ['PS2', 'Playstation 2'], ['PS3', 'Playstation 3'],
]) for (const alias of aliases) platforms.set(normalize(alias), aliases[0]);
export const targetObservationPlatform = value => platforms.get(normalize(value)) ?? null;

export function inspectTargetRequirements(text) {
  const value = normalize(text);
  const pal = /\bpal\b|\bfisico europeu\b/.test(value) && !/\b(?:sem|nao|not|non|exceto)\b/.test(value);
  const loose = /\bloose\b|\bcartucho funcional\b/.test(value);
  const cib = /\bcib\b|\bcompleto\b/.test(value);
  const cibPreference = /\bcib (?:preferido|opcional|em oportunidade|se barato|se racional|se a diferenca)\b/.test(value);
  const condition = loose ? 'loose-acceptable' : cib && !cibPreference ? 'cib-required' : 'unmapped';
  const standardPreference = /\bstandard preferido\b/.test(value);
  const edition = /\bblack label\b/.test(value) ? 'black-label' : /\bstandard\b/.test(value) && !standardPreference ? 'standard' : null;
  return {
    status: 'partial', region: pal ? 'PAL' : null, condition, edition,
    cibPreferred: cibPreference, standardPreferred: standardPreference || (pal && !edition),
    authenticityRequired: /\bautenticidade confirmada\b/.test(value),
    workingRequired: /\bfuncional\b/.test(value),
    qualityRequired: /\bbom\b|\bgood\b|\bexcellent\b/.test(value),
    originalMeaningUnresolved: /\boriginal\b/.test(value) && !pal,
    manualRequirements: /\bmicrofone\b|\bsensor\b|\bconfirmar\b|\bedicao dupla\b|\buma versao\b/.test(value),
  };
}

function assess(target, offer) {
  const requirements = inspectTargetRequirements(target.requirementsText);
  const conflicts = [], unknown = ['raw-title-identity-unverified', 'requirements-partially-mapped'];
  const region = normalize(offer.region), edition = normalize(offer.edition);
  if (requirements.region === 'PAL') {
    if (/^(?:ntsc|ntsc u|ntsc j|usa|japan|japanese|jp)$/.test(region)) conflicts.push('region-conflict');
    else if (region !== 'pal' && region !== 'europe' && region !== 'eu') unknown.push('region-unverified');
  } else unknown.push('target-region-unmapped');
  if (requirements.edition) {
    if (/^(?:platinum|classics|greatest hits|nintendo selects|players choice)$/.test(edition)) conflicts.push('edition-conflict');
    else unknown.push('edition-or-label-unverified'); // A generic Standard label does not prove Black Label.
  }
  // A Scout reference condition must never become evidence about the copy.
  const condition = offer.source === 'cex' ? '' : normalize(offer.condition);
  if (requirements.condition === 'cib-required' && condition === 'loose') conflicts.push('condition-conflict');
  else unknown.push('physical-condition-unverified'); // Even producer CIB is inference, not attestation.
  if (requirements.originalMeaningUnresolved) unknown.push('original-meaning-unresolved');
  if (requirements.authenticityRequired) unknown.push('authenticity-unverified');
  if (requirements.workingRequired) unknown.push('working-state-unverified');
  if (requirements.qualityRequired) unknown.push('quality-unverified');
  if (requirements.manualRequirements) unknown.push('manual-requirements-unmapped');
  const editionPreference = !requirements.standardPreferred ? 'not-requested'
    : /^(?:standard(?: |$)|black label(?: |$))/.test(edition) ? 'preferred'
      : /^(?:platinum|classics|greatest hits|nintendo selects|players choice)$/.test(edition) ? 'alternative' : 'unknown';
  let personalBudget = 'unknown';
  const price = offer.price?.currency === 'EUR' ? offer.price.amount : null;
  const validMoney = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  if (target.ceilingEur !== null && validMoney(price)) {
    personalBudget = price > target.ceilingEur ? 'ask-over-ceiling'
      : validMoney(offer.totalEur) && offer.totalEur >= price ? (offer.totalEur <= target.ceilingEur ? 'total-within-ceiling' : 'total-over-ceiling') : 'ask-only-within-ceiling';
  }
  return {
    assessment: conflicts.length ? 'incompatible-observation' : 'unverified-candidate',
    reasons: [...conflicts, ...unknown], personalBudget, editionPreference,
    economicClassification: typeof offer.classification === 'string' ? offer.classification : null,
    economicScope: 'listing',
  };
}

export function observeTargetCandidates(projectionEnvelope, feed, { now = Date.now(), marketplaceSnapshot } = {}) {
  const read = validateTargetProjection(projectionEnvelope, now);
  if (read.status !== 'ok') return { status: read.status, reason: read.reason };
  return observeLoadedTargetCandidates(read.projection.targets, feed, { marketplaceSnapshot });
}

/** App-render context: cached Wishlist rows, never a fresh machine projection. */
export function observeLoadedTargetCandidates(targets, feed, { marketplaceSnapshot } = {}) {
  const checked = validateTargetRows(targets);
  if (checked.status !== 'ok') return checked;
  if (!feed || feed.schemaVersion !== 1 || !Array.isArray(feed.surfaces) || feed.surfaces.length > 3) return { status: 'invalid', reason: 'feed-contract' };
  const names = feed.surfaces.map(s => s?.surface);
  if (new Set(names).size !== names.length || names.some(name => !['fresh', 'marketplace', 'cex'].includes(name))) return { status: 'invalid', reason: 'feed-surfaces' };
  const index = new Map(); let unsupportedTargets = 0;
  for (const target of checked.targets) {
    const platform = targetObservationPlatform(target.platform), title = normalize(target.title);
    if (!platform) { unsupportedTargets++; continue; }
    const key = JSON.stringify([platform, title]);
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(target);
  }
  const offers = new Map(), coverage = []; let rows = 0, usableSurfaces = 0;
  // Prefer evaluated rows over discovery for the same source+ID; never add counts across duplicate rows.
  for (const name of ['marketplace', 'cex', 'fresh']) {
    const surface = feed.surfaces.find(s => s.surface === name);
    if (!surface) continue;
    const usable = ['ok', 'partial'].includes(surface.status);
    coverage.push({ surface: name, status: surface.status, truncated: surface.truncated === true, loaded: usable && Array.isArray(surface.items) ? surface.items.length : 0 });
    if (!usable) continue;
    usableSurfaces++;
    if (!Array.isArray(surface.items) || surface.items.length > 500 || (rows += surface.items.length) > 1500) return { status: 'invalid', reason: 'offer-limit' };
    for (const offer of surface.items) {
      if (!offer || typeof offer.key !== 'string' || offer.key.length > 150 || typeof offer.title !== 'string' || !offer.title.trim() || offer.title.length > 300 || !['vinted', 'olx', 'cex'].includes(offer.source) || !offer.key.startsWith(offer.source + ':')) return { status: 'invalid', reason: 'offer-shape' };
      if (!offers.has(offer.key)) offers.set(offer.key, { offer, surface: name });
    }
  }
  if (!usableSurfaces) return { status: 'unavailable', reason: 'offer-surfaces-unavailable', coverage };
  const candidates = [], pairIndex = new Map();
  const marketplace = feed.surfaces.find(s => s.surface === 'marketplace');
  const componentRows = new Map();
  if (marketplaceSnapshot !== undefined) {
    if (!marketplace || !['ok', 'partial'].includes(marketplace.status) || !marketplace.generationId || marketplaceSnapshot?.generationId !== marketplace.generationId || marketplaceSnapshot?.meta?.valuationReportPolicyVersion !== marketplace.policyVersion || !Array.isArray(marketplaceSnapshot.items) || marketplaceSnapshot.items.length > 1000) return { status: 'invalid', reason: 'component-generation-or-policy' };
    const seen = new Set();
    for (const row of marketplaceSnapshot.items) {
      const key = row && `${row.source}:${row.listingId ?? row.id}`;
      if (seen.has(key)) return { status: 'invalid', reason: 'duplicate-component-listing' };
      seen.add(key);
      if (offers.get(key)?.surface !== 'marketplace' || row.bundleParse?.confidence !== 'high') continue;
      const components = row.bundleParse.components;
      if (!Array.isArray(components) || components.length > 100) return { status: 'invalid', reason: 'component-limit' };
      componentRows.set(key, { bundle: row.isBundle === true || components.length > 1, components: components.filter(c => c && typeof c.title === 'string' && c.title.length > 0 && c.title.length <= 300 && componentConfidence(c.confidence) >= 0.95 && componentConfidence(c.confidence) <= 1 && Number.isSafeInteger(c.quantity) && c.quantity > 0) });
    }
  }
  for (const { offer, surface } of offers.values()) {
    const platform = targetObservationPlatform(offer.platform);
    for (const target of platform ? index.get(JSON.stringify([platform, normalize(offer.title)])) ?? [] : []) {
      if (candidates.length >= 5000) return { status: 'invalid', reason: 'pair-limit' };
      pairIndex.set(JSON.stringify([target.key, offer.key]), candidates.length);
      candidates.push({ targetKey: target.key, offerKey: offer.key, surface, ...assess(target, offer) });
    }
    const seenComponents = new Set();
    for (const component of componentRows.get(offer.key)?.components ?? []) {
      const componentPlatform = targetObservationPlatform(component.platform);
      const identity = JSON.stringify([componentPlatform, normalize(component.title)]);
      if (!componentPlatform || seenComponents.has(identity)) continue;
      seenComponents.add(identity);
      for (const target of index.get(identity) ?? []) {
        const pair = JSON.stringify([target.key, offer.key]), existing = pairIndex.get(pair);
        if (existing === undefined && candidates.length >= 5000) return { status: 'invalid', reason: 'pair-limit' };
        // Whole-lot economics never become an allocated price/reference for one component.
        const result = assess(target, { ...offer, title: component.title, platform: component.platform, condition: null, region: null, edition: null });
        const candidate = { targetKey: target.key, offerKey: offer.key, surface, componentObservation: true, bundleObservation: componentRows.get(offer.key).bundle, ...result,
          personalBudget: 'unknown', reasons: [...result.reasons.filter(r => r !== 'raw-title-identity-unverified'), 'producer-component-identity-unverified', 'component-allocation-unknown'] };
        if (existing !== undefined) candidates[existing] = candidate;
        else { pairIndex.set(pair, candidates.length); candidates.push(candidate); }
      }
    }
  }
  return { status: 'ok', mode: 'offline-observation', verifiedMatches: 0, targetCount: checked.targets.length, unsupportedTargets, uniqueOffers: offers.size, coverage, candidates };
}

/** Historical comparison only. No legacy requirements/ceilings/aliases are imported into current targets. */
export function reconcileLegacyTargets(current, legacy) {
  const keys = rows => new Set(rows.map(t => JSON.stringify([targetObservationPlatform(t.platform), normalize(t.title)])).filter((_, i) => targetObservationPlatform(rows[i].platform)));
  const a = keys(current), b = keys(legacy);
  let overlap = 0; for (const key of a) if (b.has(key)) overlap++;
  return { currentIdentities: a.size, legacyIdentities: b.size, exactOverlap: overlap, currentOnly: a.size - overlap, legacyOnly: b.size - overlap, transfersApplied: 0 };
}

