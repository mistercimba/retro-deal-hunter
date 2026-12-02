import { editionTerms, normalize } from './cex-match.mjs';
import { normalizeComponentEvidence } from './bundle-component-condition.mjs';
import { componentHasEditionConflict, mergeComponentEditionEvidence } from './bundle-component-edition.mjs';
import { marketplaceValuationQueryIsSafe } from './marketplace-valuation-targets.mjs';

export const BUNDLE_PARSER_POLICY_VERSION = 'v5';

const WHOLE_LOT = /\b(?:all\s+for|everything\s+for|take\s+all|sold\s+(?:only\s+)?together|price\s+for\s+(?:the\s+)?(?:whole\s+)?(?:lot|bundle)|tudo\s+por|todos?\s+por|vendo\s+tudo|pre[cç]o\s+(?:do|pelo)\s+lote|lote\s+(?:completo|inteiro))\b/i;
const TITLE_LED_LOT = /^\s*(?:lote|pack|bundle|conjunto)\b/i;
const PER_ITEM = /\b(?:each|per\s+item|individually|sold\s+separately|separate\s+sale|prices?\s+(?:are\s+)?individual|cada(?:\s+jogo)?|(?:por|[àa])\s+unidade|pre[cç]os?\s+individuais?|(?:vendo|venda)\s+separad[oa]s?|vend(?:a|ido)\s+[àa]\s+unidade|pre[cç]o\s+por\s+(?:unidade|jogo)|lista\s+(?:com|de)\s+pre[cç]os|ver\s+lista|desde|a\s+partir\s+de|v[aá]rios\s+pre[cç]os)\b/i;
const COMPONENT_STATE = /\b(?:reservad[oa]s?|vendid[oa]s?|sold|reserved)\b/i;
const MONEY = /(?:€\s*\d+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?\s*€)/i;
const NOISE = /^(?:shipping|postage|delivery|payment|collection|pickup|contact|portes|envio|entrega|pagamento|transfer[eê]ncia|mb\s*way|localiza[cç][aã]o)\b/i;
const LABEL = /^(?:includes?|included|contents?|games?|items?|bundle|lot|inclui|inclu[ií]do|conte[uú]do|jogos?|lote|composto\s+por)\s*:\s*/i;
const INVENTORY_NOUN = '(?:jogos?|games?|itens?|items?|t[ií]tulos?)';

function titleInventoryQuantity(title) {
  const text = String(title ?? '').trim();
  const lot = text.match(new RegExp(`^(?:lote|pack|bundle|conjunto)\\s+(?:(?:de|com|of)\\s+)?(\\d{1,2})\\s+${INVENTORY_NOUN}\\b`, 'i'));
  if (lot) return Number(lot[1]);
  const leading = text.match(new RegExp(`^(\\d{1,2})\\s+${INVENTORY_NOUN}\\b`, 'i'));
  if (leading) return Number(leading[1]);
  if (/^(?:cole[cç][aã]o|collection)\b/i.test(text)) {
    const quantities = [...text.matchAll(new RegExp(`(\\d{1,2})\\s+${INVENTORY_NOUN}\\b`, 'gi'))];
    return Number(quantities.at(-1)?.[1]) || null;
  }
  return null;
}

function descriptionInventoryQuantity(description) {
  const text = String(description ?? '');
  const lot = text.match(new RegExp(`\\b(?:lote|pack|bundle|conjunto)\\s+(?:(?:de|com|of|with)\\s+)?(\\d{1,2})\\s+${INVENTORY_NOUN}\\b`, 'i'));
  if (lot) return Number(lot[1]);
  const explicit = text.match(new RegExp(`\\b(\\d{1,2})\\s+${INVENTORY_NOUN}\\b`, 'i'));
  return explicit ? Number(explicit[1]) : null;
}

function cleanComponent(value) {
  let text = String(value ?? '').trim()
    .replace(/^\s*(?:[-–—*•▪◦]|\d{1,2}[.)])\s*/, '')
    .replace(LABEL, '')
    .trim();
  text = text.split('\n').map((line) => line.trim()).find(Boolean) ?? '';
  if (!text || NOISE.test(text)) return null;
  if (WHOLE_LOT.test(text) || (PER_ITEM.test(text) && text.includes(':'))) {
    const colon = text.indexOf(':');
    if (colon < 0) return null;
    text = text.slice(colon + 1).trim();
    if (!text) return null;
  }

  let quantity = null;
  const prefix = text.match(/^(?:(\d{1,2})\s*[x×]\s*|[x×]\s*(\d{1,2})\s+)/i);
  if (prefix) {
    quantity = Number(prefix[1] ?? prefix[2]);
    text = text.slice(prefix[0].length).trim();
  } else {
    const suffix = text.match(/\s+[x×]\s*(\d{1,2})\s*$/i);
    if (suffix) {
      quantity = Number(suffix[1]);
      text = text.slice(0, suffix.index).trim();
    }
  }

  text = text
    .replace(/\s+(?:[-–—]|:)\s*(?:€\s*)?\d+(?:[.,]\d{1,2})?\s*€?(?:\s*(?:each|cada))?\s*$/i, '')
    .replace(/\s+(?:€\s*)\d+(?:[.,]\d{1,2})?\s*€(?:\s*(?:each|cada))?\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length < 2 || /^\d+$/.test(text) || NOISE.test(text) || !marketplaceValuationQueryIsSafe(text)) return null;
  return normalizeComponentEvidence({ title: text, quantity: quantity ?? 1 });
}

function splitDescription(description) {
  const text = String(description ?? '').replace(/\r\n?/g, '\n').trim();
  if (!text) return { parts: [], format: null };
  if (/[•▪◦]/.test(text)) return { parts: text.split(/[•▪◦]/), format: 'bullet' };
  if (/^\s*\d{1,2}[.)]\s+/m.test(text)) return { parts: text.split(/(?:^|\n)\s*\d{1,2}[.)]\s+/), format: 'numbered-list' };
  if (text.includes(';')) return { parts: text.split(';'), format: 'semicolon' };

  const labelled = text.match(LABEL);
  if (labelled) {
    const rest = text.slice(labelled[0].length).split('\n')[0];
    if (/\s(?:\+|\||,\s*)\s*/.test(rest)) return { parts: rest.split(/\s*(?:\+|\||,)\s*/), format: 'clear-delimiter' };
  }

  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  if (lines.length > 1) return { parts: lines, format: 'newline' };
  return { parts: [], format: null };
}

function bundleSignals(components, askingPrice) {
  const totalUnits = components.reduce((sum, component) => sum + (Number(component.quantity) || 1), 0);
  const boxedUnits = components
    .filter((component) => ['New', 'CIB', 'BoxedNoManual'].includes(component.completeness))
    .reduce((sum, component) => sum + (Number(component.quantity) || 1), 0);
  const identifiedUnits = components
    .filter((component) => component.title && component.mediaCondition !== 'absent')
    .reduce((sum, component) => sum + (Number(component.quantity) || 1), 0);
  return {
    totalUnits,
    boxedUnits,
    bundleUnitPrice: askingPrice && totalUnits ? Number((askingPrice / totalUnits).toFixed(2)) : null,
    boxedUnitPrice: askingPrice && boxedUnits ? Number((askingPrice / boxedUnits).toFixed(2)) : null,
    identifiedValueDensity: askingPrice && identifiedUnits ? Number((identifiedUnits / askingPrice).toFixed(4)) : null
  };
}

/** Pure parser for the marketplace listing fields used to decide its sale mode. */
export function parseBundleDescription(input) {
  const listing = input && typeof input === 'object' ? input : { description: input };
  const title = String(listing.title ?? '');
  const source = String(listing.description ?? '');
  const combined = `${title}\n${source}`;
  const rawListingPrice = listing.effectiveListingPrice ?? listing.effectivePrice ?? listing.price;
  const effectiveListingPrice = rawListingPrice === null || rawListingPrice === undefined || rawListingPrice === ''
    ? null
    : Number(rawListingPrice);
  const askingPrice = Number.isFinite(effectiveListingPrice) && effectiveListingPrice > 0 ? effectiveListingPrice : null;
  const titleQuantity = titleInventoryQuantity(title);
  const descriptionQuantity = descriptionInventoryQuantity(source);
  const declaredQuantities = [...new Set([titleQuantity, descriptionQuantity].filter((value) => Number.isFinite(value) && value > 0))];
  const quantitySignalsConflict = declaredQuantities.length > 1;
  const declaredQuantity = quantitySignalsConflict ? null : (declaredQuantities[0] ?? null);
  const { parts, format } = splitDescription(source);
  const componentLines = parts
    .map((part) => String(part).split('\n').map((line) => line.trim()).find(Boolean) ?? '')
    .filter((line) => !NOISE.test(line) && cleanComponent(line));
  const pricedComponentParts = componentLines.filter((line) => MONEY.test(line));
  const whole = WHOLE_LOT.test(combined) || TITLE_LED_LOT.test(title) || declaredQuantity !== null || quantitySignalsConflict;
  const negativeSignals = [];
  if (PER_ITEM.test(combined)) negativeSignals.push('per-item-or-separate-sale');
  if (componentLines.some((line) => COMPONENT_STATE.test(line) && !WHOLE_LOT.test(line))) negativeSignals.push('reserved-or-sold-component');
  if (pricedComponentParts.length > 0) negativeSignals.push('component-specific-price');
  const perItem = negativeSignals.length > 0;
  const warnings = [];
  let saleMode = perItem ? 'per-item' : whole && askingPrice !== null ? 'whole-lot' : 'unknown';
  if (whole && perItem) warnings.push('Negative per-item evidence overrides whole-lot signals.');

  const components = [];
  const seen = new Set();
  for (const part of parts) {
    const component = cleanComponent(part);
    if (!component) continue;
    const key = `${normalize(component.title)}|${normalize(component.platform)}|${component.quantity ?? ''}|${component.completeness}`;
    if (!seen.has(key)) {
      seen.add(key);
      components.push(component);
    }
  }

  const parsedQuantity = components.reduce((sum, component) => sum + (component.quantity ?? 1), 0);
  const componentListMatchesTitle = !quantitySignalsConflict && (declaredQuantity === null || parsedQuantity === declaredQuantity);
  if (quantitySignalsConflict || !componentListMatchesTitle) {
    if (!perItem) saleMode = 'unknown';
    if (quantitySignalsConflict) warnings.push('Title and description disagree on the advertised bundle quantity.');
    else warnings.push(`Parsed component count is inconsistent with the declared quantity (${declaredQuantity}).`);
  }

  if (components.length < 2) warnings.push('Fewer than two reliable bundle components were extracted.');
  if (!format) warnings.push('No supported component delimiter was found.');
  if (saleMode === 'unknown') warnings.push('No unambiguous whole-lot or per-item sale signal was found.');
  if (saleMode === 'per-item') warnings.push('Seller catalogue, unavailable components, or per-item list must not be valued as one lot.');
  if (whole && askingPrice === null) warnings.push('No effective listing-wide asking price was supplied.');

  let confidence = 'low';
  if (components.length >= 2 && format) confidence = saleMode === 'unknown' ? 'medium' : 'high';
  const parsedComponentCount = components.length;
  const truncated = parsedComponentCount > 20;
  if (truncated) {
    components.length = 20;
    warnings.push('Component list was truncated to 20 entries.');
  }
  return {
    components, parsedComponentCount, truncated, saleMode, confidence, format, warnings,
    marketplace: listing.marketplace ?? null,
    effectiveListingPrice: askingPrice,
    signals: bundleSignals(components, askingPrice),
    evidence: {
      positive: {
        titleLedLot: TITLE_LED_LOT.test(title),
        explicitQuantityInventory: declaredQuantity,
        titleQuantityInventory: titleQuantity,
        descriptionQuantityInventory: descriptionQuantity,
        quantitySignalsConflict,
        listingWideAskingPrice: askingPrice,
        componentListMatchesTitle
      },
      negative: negativeSignals
    }
  };
}

export function bundleParseIsValuable(result) {
  return result?.saleMode === 'whole-lot'
    && result?.truncated === false
    && result?.evidence?.positive?.quantitySignalsConflict !== true
    && result?.evidence?.positive?.componentListMatchesTitle !== false
    && ['high', 'medium'].includes(result?.confidence)
    && Array.isArray(result?.components)
    && result.components.length >= 2;
}

export function bundleLookupTargets(result, platform) {
  if (!bundleParseIsValuable(result)) return [];
  if (result.components.some(componentHasEditionConflict)) return [];
  const queries = result.components.map((component) => {
    const title = component.title;
    const edition = String(component.edition ?? '').trim();
    const wanted = Object.entries(editionTerms(edition)).filter(([, active]) => active);
    const inTitle = editionTerms(title);
    // Edition is part of product identity. Carry supported explicit labels in
    // the query so existing queue serialization, cache keys and strict matchers
    // retain it without interpreting an unknown edition as a branded reprint.
    return wanted.length && !wanted.every(([key]) => inTitle[key])
      ? `${title} (${edition})` : title;
  });
  if (queries.some((query) => !marketplaceValuationQueryIsSafe(query))) return [];
  return result.components.map((component, index) => {
    const target = {
      query: queries[index],
      platform: component.platform ?? platform,
      quantity: component.quantity ?? 1
    };
    for (const [key, value] of [
      ['completeness', component.completeness],
      ['mediaCondition', component.mediaCondition],
      ['condition', component.condition],
      ['componentConfidence', component.confidence]
    ]) {
      if (value == null || value === '' || value === 'Unknown' || value === 'unknown' || value === 'low') continue;
      Object.defineProperty(target, key, { value, enumerable: false, writable: true, configurable: true });
    }
    return target;
  });
}

/** Add already confidence-filtered visual identities without bypassing a
 * catalogue/per-item warning. A displayed listing-wide price is required. */
export function mergeVisualBundleComponents(result, visualComponents, effectiveListingPrice) {
  const base = result ?? {
    components: [], parsedComponentCount: 0, truncated: false, saleMode: 'unknown', confidence: 'low',
    format: null, warnings: [], marketplace: 'olx', effectiveListingPrice: null,
    signals: {}, evidence: { positive: {}, negative: [] }
  };
  const components = [];
  const seen = new Map();
  const visual = (visualComponents ?? []).map((item) => normalizeComponentEvidence({
    title: item.label,
    platform: item.platform,
    ...(item.edition == null ? {} : { edition: item.edition }),
    ...(item.editionConflict ? { editionConflict: true, editionObservations: item.editionObservations } : {}),
    completeness: item.completeness,
    mediaCondition: item.mediaCondition,
    condition: item.condition,
    quantity: item.quantity ?? 1,
    evidence: 'visual',
    confidence: item.confidence,
    sourceImageIndex: item.sourceImageIndex,
    sourceImageIndexes: item.sourceImageIndexes
  })).filter(Boolean);
  for (const component of [...(base.components ?? []), ...visual]) {
    if (!marketplaceValuationQueryIsSafe(component.title)
        || /^(?:n[aã]o\s+inclui|sem|not\s+included|excluded)\b/i.test(component.title)
        || /^(?:inclui|includes?)\b.*\b(?:fotos?|photos?|imagens?|images?)\b/i.test(component.title)) continue;
    const key = `${normalize(component.title)}|${normalize(component.platform)}`;
    if (!key) continue;
    if (seen.has(key)) {
      const existing = components[seen.get(key)];
      if (component.evidence === 'visual') {
        Object.assign(existing, {
          visualEvidence: true, visualConfidence: component.confidence,
          sourceImageIndex: component.sourceImageIndex, sourceImageIndexes: component.sourceImageIndexes
        });
        mergeComponentEditionEvidence(existing, component);
        if (existing.completeness === 'Unknown' && component.completeness !== 'Unknown') {
          Object.assign(existing, {
            completeness: component.completeness,
            mediaCondition: component.mediaCondition,
            condition: component.condition,
            confidence: component.confidence
          });
        }
      } else existing.quantity = (existing.quantity ?? 1) + (component.quantity ?? 1);
      continue;
    }
    seen.set(key, components.length);
    components.push({ ...component });
  }
  const price = Number(effectiveListingPrice);
  const perItem = base.saleMode === 'per-item' || (base.evidence?.negative ?? []).includes('per-item-or-separate-sale');
  const declaredQuantity = base.evidence?.positive?.explicitQuantityInventory ?? null;
  const quantitySignalsConflict = base.evidence?.positive?.quantitySignalsConflict === true;
  const mergedQuantity = components.reduce((sum, component) => sum + (component.quantity ?? 1), 0);
  const componentListMatchesTitle = !quantitySignalsConflict && (declaredQuantity === null || mergedQuantity === declaredQuantity);
  const truncated = base.truncated === true || components.length > 20;
  const hasVisualComponents = (visualComponents?.length ?? 0) > 0;
  const safeVisualLot = hasVisualComponents && !perItem && !truncated && !quantitySignalsConflict && componentListMatchesTitle
    && components.length >= 2 && Number.isFinite(price) && price > 0;
  const visualMergeIsUnsafe = hasVisualComponents && (!componentListMatchesTitle || truncated || quantitySignalsConflict);
  const askingPrice = Number.isFinite(price) && price > 0 ? price : base.effectiveListingPrice;
  return {
    ...base, components, parsedComponentCount: components.length, truncated,
    saleMode: safeVisualLot ? 'whole-lot' : visualMergeIsUnsafe ? 'unknown' : base.saleMode,
    confidence: safeVisualLot ? 'high' : visualMergeIsUnsafe ? 'low' : base.confidence,
    format: safeVisualLot ? (base.format ?? 'visual-evidence') : base.format,
    effectiveListingPrice: askingPrice,
    signals: bundleSignals(components, askingPrice),
    warnings: safeVisualLot ? (base.warnings ?? []).filter((warning) => !/Fewer than two|No supported component delimiter|No unambiguous whole-lot|Parsed component count is inconsistent|declared quantity/i.test(warning)) : (base.warnings ?? []),
    evidence: {
      ...base.evidence,
      positive: { ...(base.evidence?.positive ?? {}), componentListMatchesTitle, visualDerivedWholeLot: safeVisualLot },
      negative: base.evidence?.negative ?? []
    }
  };
}
