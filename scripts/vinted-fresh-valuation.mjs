// Which new Vinted listings of a run are worth a CeX request (#44).
// Owner decision 22/12: any Vinted game, Switch included, may raise a 🔥 alert.
// A run brings far more new listings than the CeX request budget allows, so the local CeX
// catalog, even when stale, is used as a price hint to pick the likely deals. The hint never
// becomes a reference: every listing picked here is still valued against a live CeX answer.
import { listingExpectedProductKind } from './cex-match.mjs';
import { matchMarketplaceCexLocal } from './cex-marketplace-local.mjs';
import { scoreDeal } from './deal-score.mjs';
import { vintedDeltaItems } from './discord-digest.mjs';
import { isCutListing } from './listing-cut.mjs';
import { buildMarketplaceValuation } from './marketplace-valuation.mjs';
import { hasOlxBundleSignal } from './targets/listing-kinds.mjs';
import { preDetailRejectReason } from './vinted-review-queue.mjs';

export const DEFAULT_MAX_FRESH_VALUATIONS = 20;
// Prices move between the catalog and today, so the hint is looser than the 🔥 limits (60%, 10 €).
export const HINT_MAX_RATIO = 0.7;
export const HINT_MIN_SPREAD_EUR = 7;

// The CeX matcher ignores these words and would price the accessory as a game with a short name.
const PERIPHERAL = /\b(?:c[aâá]mara|c[aâ]mera|webcam|joy[- ]?cons?|dock)\b/i;

function freshListing(item) {
  return {
    source: 'vinted',
    id: String(item.id),
    url: item.url,
    title: item.title,
    description: '',
    platform: item.platform,
    price: item.price,
    currency: item.currency,
    isBundle: false,
    sourceTriage: { category: item.category, confidence: item.confidence, isBundle: false, isConsoleLead: false }
  };
}

function isSingleGame(item) {
  return Boolean(item.id && item.url && item.title && item.platform)
    && Number(item.price) > 0
    && item.confidence === 'high'
    && !item.isBundle
    && !hasOlxBundleSignal(item.title)
    && !isCutListing(item.title)
    && !PERIPHERAL.test(item.title)
    && !preDetailRejectReason({ title: item.title });
}

/** Expected deal of one listing against the local catalog, or null when it is not worth a request. */
export function catalogDealHint(item, catalogIndex, { now = new Date(), pricechartingCache = {}, fxRate = null } = {}) {
  const listing = freshListing(item);
  const expectedProductKind = listingExpectedProductKind(listing);
  const target = { query: item.title, platform: item.platform, expectedProductKind };
  const local = matchMarketplaceCexLocal(target, catalogIndex, { now });
  const result = local.result ?? local.staleResult;
  if (!result?.match) return null;

  const lookups = [{ ...target, quantity: 1, confidence: result.confidence, match: result.match, baseline: null, alternatives: [] }];
  const valuation = buildMarketplaceValuation({ listing: { ...listing, lookups }, lookups, pricechartingCache, fxRate });
  const reference = Number(valuation.conservativeReferenceEur);
  const ask = Number(item.price);
  // No reference here means the listing cannot become 🔥 from its title alone (e.g. a disc game of
  // unknown condition), so a request would be wasted.
  if (!(reference > 0) || ask / reference > HINT_MAX_RATIO || reference - ask < HINT_MIN_SPREAD_EUR) return null;
  const deal = scoreDeal({ listing: { ...listing, lookups }, valuation });
  if (deal.class === 'Pass') return null;
  return { ratio: ask / reference, spreadEur: reference - ask, class: deal.class };
}

/** Review-shaped rows for the new listings that look cheap, best ratio first. */
export function freshVintedToValue(delta, catalogIndex, {
  reviewedIds = new Set(), max = DEFAULT_MAX_FRESH_VALUATIONS, now = new Date(), pricechartingCache = {}, fxRate = null
} = {}) {
  if (!catalogIndex) return [];
  return vintedDeltaItems(delta)
    .filter((item) => isSingleGame(item) && !reviewedIds.has(String(item.id)))
    .map((item) => ({ item, hint: catalogDealHint(item, catalogIndex, { now, pricechartingCache, fxRate }) }))
    .filter(({ hint }) => hint)
    .sort((a, b) => a.hint.ratio - b.hint.ratio || b.hint.spreadEur - a.hint.spreadEur)
    .slice(0, Math.max(0, max))
    .map(({ item }) => ({
      candidate: {
        id: String(item.id), url: item.url, title: item.title, price: item.price, currency: item.currency,
        triage: { platform: item.platform, category: item.category, confidence: item.confidence, isBundle: false, isConsoleLead: false }
      }
    }));
}
