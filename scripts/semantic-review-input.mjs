import { bundleParseIsValuable } from './bundle-parser.mjs';
import { isReproduction } from './listing-text-signals.mjs';
import { parseListingSemantics } from './semantic-listing-parser.mjs';

function semanticInput(title, description) {
  const parsed = parseListingSemantics({ title, description });
  if (!parsed.hasWantedContext) return { keep: true, title, description, parsed };
  if (!parsed.offeredTitle) return { keep: false, title: '', description: parsed.offeredDescription, parsed };
  return {
    keep: true,
    title: parsed.offeredTitle,
    description: parsed.offeredDescription,
    parsed
  };
}

const GENERIC_CATALOGUE_TITLE = /^\s*jogos?\s+(?:para\s+)?(?:nintendo\s+)?(?:switch|game\s*cube|wii(?:\s*u)?|ds|3ds|(?:playstation|ps)\s*[12])(?:\s*(?:e|\/|&|\+)\s*(?:switch|game\s*cube|wii(?:\s*u)?|ds|3ds|(?:playstation|ps)\s*[12]))?\s*(?:completos?)?\s*$/i;
const GENERIC_LIST_TITLE = /^\s*jogos?\s+(?:para\s+)?(?:nintendo\s+)?(?:switch|game\s*cube|wii(?:\s*u)?|ds|3ds|(?:playstation|ps)\s*[12])\s*[-:–—]\s*.+(?:,|\betc\b)/i;
const EXPLICIT_WHOLE_LOT = /\b(?:lote\s+(?:completo|inteiro)|bundle|conjunto|pack|todos\s+os\s+jogos\s+por|vendo\s+tudo|tudo\s+por|pre[cç]o\s+do\s+lote)\b/i;
const CATALOGUE_BODY_SIGNAL = /\b(?:pre[cç]o\s+unit[aá]rio|cada\s+(?:jogo|um)|vendid[oa]s?|reservad[oa]s?)\b|(?:^|[\s;•-])\d+(?:[.,]\d{1,2})?\s*€/im;

function unsafeGenericCatalogue(item) {
  const title = String(item?.title ?? '');
  const description = String(item?.description ?? '');
  const genericTitle = GENERIC_CATALOGUE_TITLE.test(title) || GENERIC_LIST_TITLE.test(title);
  if (!genericTitle || EXPLICIT_WHOLE_LOT.test(`${title} ${description}`)) return false;
  if (item?.dealType === 'Bundle' && !CATALOGUE_BODY_SIGNAL.test(description)) return false;
  return item?.dealType !== 'Bundle' || CATALOGUE_BODY_SIGNAL.test(description);
}

function visualBundleValuationDetail(row, detail, result) {
  const parsed = row?.visualBundleParse;
  if (!bundleParseIsValuable(parsed)) {
    return { ...detail, title: result.title, description: result.description };
  }
  const components = parsed.components.map((component) => {
    const quantity = Number(component?.quantity) > 1 ? `${Number(component.quantity)}x ` : '';
    return `• ${quantity}${String(component?.title ?? '').trim()}`;
  }).filter((line) => line !== '• ');
  const description = ['Lote completo confirmado por análise visual', ...components].join('\n');
  return {
    ...detail,
    title: result.title,
    description,
    sellerDescription: result.description,
    visualBundleDerived: true
  };
}

export function sanitizeOlxReviewPayload(payload = {}) {
  const items = [];
  let semanticFilteredCount = 0;
  let semanticSanitizedCount = 0;
  let valuationFilteredCount = 0;

  for (const item of Array.isArray(payload.items) ? payload.items : []) {
    // Keep the listing in the normal OLX review surface, but do not let a
    // generic/unit-priced catalogue or description-proven non-functional offer
    // become a synthetic single-game/console CeX/PC deal.
    if (item?.skipAutomatedValuation || item?.descriptionEvidence?.recommendationBlocked || unsafeGenericCatalogue(item)) {
      valuationFilteredCount += 1;
      continue;
    }

    const result = semanticInput(item?.title ?? '', item?.description ?? '');
    if (!result.keep) {
      semanticFilteredCount += 1;
      continue;
    }
    if (!result.parsed.hasWantedContext) {
      items.push(item);
      continue;
    }
    semanticSanitizedCount += 1;
    items.push({ ...item, title: result.title, description: result.description, semanticEvidence: result.parsed });
  }

  return {
    payload: { ...payload, items },
    meta: { semanticFilteredCount, semanticSanitizedCount, valuationFilteredCount }
  };
}

export function sanitizeVintedReviewPayload(payload = {}) {
  const items = [];
  let semanticFilteredCount = 0;
  let semanticSanitizedCount = 0;
  let valuationFilteredCount = 0;

  for (const row of Array.isArray(payload.items) ? payload.items : []) {
    if (row?.skipAutomatedValuation) {
      valuationFilteredCount += 1;
      continue;
    }

    const candidate = row?.candidate ?? {};
    const detail = row?.detail ?? {};
    // Checked on the seller's own text: a lot read from the photos replaces it with its own list.
    if (isReproduction(detail.title ?? candidate.title, detail.description)) {
      valuationFilteredCount += 1;
      continue;
    }
    const result = semanticInput(detail.title ?? candidate.title ?? '', detail.description ?? '');
    if (!result.keep) {
      semanticFilteredCount += 1;
      continue;
    }
    if (result.parsed.hasWantedContext) semanticSanitizedCount += 1;
    items.push({
      ...row,
      ...(result.parsed.hasWantedContext && { semanticEvidence: result.parsed }),
      detail: visualBundleValuationDetail(row, detail, result)
    });
  }

  return {
    payload: { ...payload, items },
    meta: { semanticFilteredCount, semanticSanitizedCount, valuationFilteredCount }
  };
}
