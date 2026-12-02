import {
  getDefaultPricechartingLocalCatalogIndex,
  lookupPricechartingLocalDetailed
} from './pricecharting-local-catalog.mjs';

const finite = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  ? Number(value)
  : null;

export function resolveMarketplaceLocalPricechartingCandidate(
  candidate,
  catalogIndex = getDefaultPricechartingLocalCatalogIndex()
) {
  if (!candidate || !catalogIndex) return null;
  const detailed = lookupPricechartingLocalDetailed({
    platform: candidate.platform,
    title: candidate.boxName
  }, catalogIndex);
  if (!detailed || !['high', 'medium'].includes(detailed.confidence)) return null;

  return Object.freeze({
    platform: candidate.platform,
    queryTitle: candidate.boxName,
    identitySource: candidate.identitySource ?? null,
    matchConfidence: detailed.confidence,
    matchedBy: detailed.matchedBy,
    title: detailed.match.title ?? null,
    url: detailed.match.pricechartingUrl ?? null,
    looseUsd: finite(detailed.match.loose),
    cibUsd: finite(detailed.match.cib),
    newUsd: finite(detailed.match.new),
    catalogSource: catalogIndex.source ?? null,
    catalogGeneratedAt: catalogIndex.generatedAt ?? null
  });
}

export function marketplaceLocalPricechartingHasAllPrices(reference) {
  return Boolean(reference)
    && Number.isFinite(reference.looseUsd)
    && Number.isFinite(reference.cibUsd)
    && Number.isFinite(reference.newUsd);
}
