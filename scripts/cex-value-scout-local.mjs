import {
  getDefaultPricechartingLocalCatalogIndex,
  lookupPricechartingLocalDetailed
} from './pricecharting-local-catalog.mjs';
import { normalizeTitle } from './pricecharting.mjs';

export const CEX_SCOUT_LOCAL_CLEANUP_VERSION = 'cex-cleanup-2';

const finite = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  ? Number(value)
  : null;

const SAFE_CEX_SUFFIXES = [
  /\s*[,;-]\s*sem\s+manual(?:\s*[,;-]\s*caixa)?\s*$/i,
  /\s*[,;-]\s*sem\s+caixa\s*$/i,
  /\s*[,;-]\s*\+\s*manual\s*[,;-]\s*caixa\s*$/i,
  /\s*[,;-]\s*caixa\s*$/i,
  /\s*[,;-]\s*solo\s+juego\s*$/i,
  /\s*[,;-]\s*juego\s+solo\s*$/i,
  /\s*[,;-]\s*(?:disc|disk|game|cart|cartridge)\s+only\s*$/i,
  /\s*[,;-]\s*no\s+gun\s*$/i,
  /\s*[,;-]\s*sem\s+pistola\s*$/i,
  /\s*[,;-]\s*without\s+gun\s*$/i
];

const SAFE_CEX_PARENTHETICAL_ANNOTATIONS = [
  /\s*\(\s*(?:no\s+card|no\s+figure|no\s+toy|no\s+manual|no\s+box|no\s+case|sem\s+manual|sem\s+caixa|sem\s+dlc|no\s+dlc|without\s+dlc|solo\s+juego|juego\s+solo)\s*\)\s*/i,
  /\s*\(\s*\d+\s+discos?\s*\)\s*/i,
  /\s*\(\s*disney['’]s\s*\)\s*/i
];

const SAFE_CEX_TITLE_CLEANUPS = [...SAFE_CEX_SUFFIXES, ...SAFE_CEX_PARENTHETICAL_ANNOTATIONS];

export function cexScoutLocalTitleCandidates(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return [];

  const out = [raw];
  let cleaned = raw;
  let changed = false;
  do {
    changed = false;
    for (const pattern of SAFE_CEX_TITLE_CLEANUPS) {
      const next = cleaned.replace(pattern, '').trim();
      if (next && next !== cleaned) {
        cleaned = next;
        changed = true;
      }
    }
  } while (changed && cleaned);

  if (cleaned && normalizeTitle(cleaned) !== normalizeTitle(raw)) out.push(cleaned);
  return [...new Set(out)];
}

export function resolveCexScoutLocalPricecharting(
  game,
  catalogIndex = getDefaultPricechartingLocalCatalogIndex()
) {
  if (!game?.platform || !game?.boxName || !catalogIndex) return null;

  const candidates = cexScoutLocalTitleCandidates(game.boxName);
  for (let index = 0; index < candidates.length; index += 1) {
    const queryTitle = candidates[index];
    const detailed = lookupPricechartingLocalDetailed({
      platform: game.platform,
      title: queryTitle
    }, catalogIndex);
    if (!detailed) continue;

    const cleanedConditionSuffix = index > 0;
    return Object.freeze({
      platform: game.platform,
      queryTitle: game.boxName,
      lookupTitle: queryTitle,
      title: detailed.match.title ?? null,
      url: detailed.match.pricechartingUrl ?? null,
      matchConfidence: detailed.confidence,
      matchedBy: cleanedConditionSuffix ? `cex-condition-${detailed.matchedBy}` : detailed.matchedBy,
      looseUsd: finite(detailed.match.loose),
      cibUsd: finite(detailed.match.cib),
      newUsd: finite(detailed.match.new),
      looseVolumeAnnual: null,
      cibVolumeAnnual: null,
      source: 'local-pal-catalog',
      catalogSource: catalogIndex.source ?? null,
      catalogGeneratedAt: catalogIndex.generatedAt ?? null
    });
  }

  return null;
}

export function withLegacyCexScoutVolumes(localReference, legacyResult) {
  if (!localReference) return null;
  if (!legacyResult) return localReference;

  const sameIdentity = (
    localReference.url && legacyResult.url && localReference.url === legacyResult.url
  ) || (
    localReference.title && legacyResult.title
    && normalizeTitle(localReference.title) === normalizeTitle(legacyResult.title)
  );
  if (!sameIdentity) return localReference;

  return Object.freeze({
    ...localReference,
    looseVolumeAnnual: finite(legacyResult.looseVolumeAnnual),
    cibVolumeAnnual: finite(legacyResult.cibVolumeAnnual)
  });
}
