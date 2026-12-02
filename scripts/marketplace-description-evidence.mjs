const normalize = (value) => String(value ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/\s+/g, ' ')
  .trim();

const money = (value) => {
  const parsed = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) ? Number(parsed.toFixed(2)) : null;
};

const BROKEN_PATTERN = /\b(?:nao\s+(?:arranca|liga|funciona)|nao\s+le(?:\s+o)?\s+(?:cd|dvd|disco)|avariad[oa]|com\s+defeito|defeituos[oa]|para\s+pecas|sucata|for\s+parts|does\s+not\s+(?:power|turn\s+on|read)|not\s+working|broken)\b/i;
const FUNCTIONAL_PATTERN = /\b(?:100\s*%\s+funcional|totalmente\s+funcional|perfeitamente\s+funcional|funciona\s+perfeitamente|a\s+funcionar\s+perfeitamente|fully\s+(?:functional|working)|works\s+perfectly)\b/i;
const MISSING_CABLES_PATTERN = /\b(?:sem\s+cabos?|without\s+cables?)\b/i;
const MISSING_CONTROLLERS_PATTERN = /\b(?:(?:sem|nem)\s+(?:comandos?|controladores?)|without\s+(?:controllers?|pads?))\b/i;
const PRICE_PATTERN = /(?:€\s*)?(\d+(?:[.,]\d{1,2})?)\s*€/gi;

function statusForText(value) {
  const text = normalize(value);
  if (!text) return 'unknown';
  if (BROKEN_PATTERN.test(text)) return 'broken';
  if (FUNCTIONAL_PATTERN.test(text)) return 'functional';
  return 'unknown';
}

function priceVariants(description) {
  const source = String(description ?? '');
  if (!source.trim()) return [];
  const variants = [];
  const lines = source.split(/\r?\n|[;•]+/).map((line) => line.trim()).filter(Boolean);

  for (const line of lines) {
    for (const match of line.matchAll(PRICE_PATTERN)) {
      const priceEur = money(match[1]);
      if (priceEur === null) continue;
      variants.push({
        priceEur,
        status: statusForText(line),
        evidence: line.slice(0, 220)
      });
    }
  }

  if (variants.length) return variants;

  for (const match of source.matchAll(PRICE_PATTERN)) {
    const priceEur = money(match[1]);
    if (priceEur === null) continue;
    const start = Math.max(0, match.index - 100);
    const end = Math.min(source.length, match.index + match[0].length + 100);
    const context = source.slice(start, end).trim();
    variants.push({ priceEur, status: statusForText(context), evidence: context.slice(0, 220) });
  }
  return variants;
}

export function parseMarketplaceDescriptionEvidence({ description, price } = {}) {
  const rawDescription = String(description ?? '').trim();
  const headlinePriceEur = money(price);
  if (!rawDescription) {
    return {
      detailStatus: 'pending',
      evaluationConfidence: 'limited',
      functionalStatus: 'unknown',
      headlinePriceEur,
      headlineVariantStatus: 'unknown',
      effectivePriceEur: headlinePriceEur,
      completeness: 'unknown',
      missingAccessories: [],
      priceVariants: [],
      conditionNotes: ['description-unavailable'],
      recommendationBlocked: false,
      blockerReason: null
    };
  }

  const normalized = normalize(rawDescription);
  const variants = priceVariants(rawDescription);
  const matchingHeadline = headlinePriceEur === null
    ? []
    : variants.filter((variant) => Math.abs(variant.priceEur - headlinePriceEur) < 0.01);
  const headlineVariantStatus = matchingHeadline.some((variant) => variant.status === 'broken')
    ? 'broken'
    : matchingHeadline.some((variant) => variant.status === 'functional')
      ? 'functional'
      : 'unknown';
  const functionalPrices = variants.filter((variant) => variant.status === 'functional').map((variant) => variant.priceEur);
  const genericBroken = BROKEN_PATTERN.test(normalized);
  const genericFunctional = FUNCTIONAL_PATTERN.test(normalized);
  const functionalStatus = headlineVariantStatus !== 'unknown'
    ? headlineVariantStatus
    : genericBroken && genericFunctional
      ? 'mixed'
      : genericBroken
        ? 'broken'
        : genericFunctional
          ? 'functional'
          : 'unknown';

  const missingAccessories = [];
  if (MISSING_CABLES_PATTERN.test(normalized)) missingAccessories.push('cables');
  if (MISSING_CONTROLLERS_PATTERN.test(normalized)) missingAccessories.push('controllers');

  const conditionNotes = [];
  if (variants.length > 1) conditionNotes.push('multiple-price-variants');
  if (headlineVariantStatus === 'broken') conditionNotes.push('headline-price-unit-broken');
  if (missingAccessories.includes('cables')) conditionNotes.push('missing-cables');
  if (missingAccessories.includes('controllers')) conditionNotes.push('missing-controllers');
  if (genericBroken && headlineVariantStatus === 'unknown') conditionNotes.push('broken-or-for-parts-wording');

  const recommendationBlocked = headlineVariantStatus === 'broken'
    || (genericBroken && !genericFunctional && variants.every((variant) => variant.status !== 'functional'));
  const effectivePriceEur = recommendationBlocked && functionalPrices.length
    ? Math.min(...functionalPrices)
    : headlinePriceEur;

  return {
    detailStatus: 'available',
    evaluationConfidence: 'description-aware',
    functionalStatus,
    headlinePriceEur,
    headlineVariantStatus,
    effectivePriceEur,
    completeness: missingAccessories.length ? 'missing-accessories' : 'not-explicit',
    missingAccessories,
    priceVariants: variants,
    conditionNotes,
    recommendationBlocked,
    blockerReason: recommendationBlocked
      ? headlineVariantStatus === 'broken' ? 'headline-price-unit-broken' : 'broken-or-for-parts'
      : null
  };
}

export function applyMarketplaceDescriptionEvidence(item = {}) {
  const descriptionEvidence = parseMarketplaceDescriptionEvidence(item);
  return {
    ...item,
    detailStatus: descriptionEvidence.detailStatus,
    evaluationConfidence: descriptionEvidence.evaluationConfidence,
    descriptionEvidence,
    ...(descriptionEvidence.effectivePriceEur !== null && descriptionEvidence.effectivePriceEur !== Number(item?.price)
      ? { effectivePrice: descriptionEvidence.effectivePriceEur, priceNote: 'description-adjusted functional option' }
      : {}),
    ...(descriptionEvidence.recommendationBlocked
      ? { skipAutomatedValuation: true, automatedValuationBlocker: `description:${descriptionEvidence.blockerReason}` }
      : {})
  };
}
