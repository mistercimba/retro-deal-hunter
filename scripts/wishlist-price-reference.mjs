// What CeX Portugal charges for a Wishlist game: the price limit when the owner set no ceiling (#46).
// Reads the versioned CeX catalog only: no network, no AI.
import { loadCexPtLocalCatalog } from './cex-local-catalog.mjs';
import { pickMatch, PRODUCT_KINDS } from './cex-match.mjs';
import { listingCompleteness } from './listing-text-signals.mjs';

const CEX_PLATFORMS = Object.freeze({
  '3ds': '3DS', ds: 'DS', gb: 'Game Boy', gbc: 'GBC', gba: 'GBA', gc: 'GameCube', n64: 'N64', nes: 'NES', snes: 'SNES',
  ps1: 'PS1', ps2: 'PS2', switch: 'Switch', wii: 'Wii', wiiu: 'Wii U',
});

// CeX sells many games in up to three states, at very different prices
// (NES: 12 € without a box, 115 € complete), each named by the end of the title.
const STATE_SUFFIX = /,\s*(\+ manual, caixa|sem manual, caixa|sem caixa)\s*$/i;
const STATES = Object.freeze({ '+ manual, caixa': 'CIB', 'sem manual, caixa': 'BoxedNoManual', 'sem caixa': 'Loose' });
const split = (boxName) => {
  const suffix = String(boxName ?? '').match(STATE_SUFFIX);
  return { base: String(boxName ?? '').replace(STATE_SUFFIX, '').trim().toLowerCase(), state: suffix ? STATES[suffix[1].toLowerCase()] : 'any' };
};

/** { any?, Loose?, BoxedNoManual?, CIB? } in euros, or null without a credible match. */
export function cexPrices(target, catalogIndex) {
  const platform = CEX_PLATFORMS[target?.platform];
  const boxes = (catalogIndex?.byPlatform?.get(platform) ?? []).filter((box) => box.productKind === PRODUCT_KINDS.GAME && Number(box.sellPrice) > 0);
  if (!boxes.length) return null;
  const query = String(target.title ?? '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  const result = pickMatch(query, platform, boxes, PRODUCT_KINDS.GAME);
  if (!result?.match || !['high', 'medium'].includes(result.confidence)) return null;
  const { base } = split(result.match.boxName);
  const prices = {};
  for (const box of boxes) {
    const row = split(box.boxName);
    if (row.base === base) prices[row.state] = Math.min(prices[row.state] ?? Infinity, Number(box.sellPrice));
  }
  return Object.keys(prices).length ? prices : null;
}

/** The price for the state the listing claims; the lowest one when it does not say. */
export function priceForState(prices, completeness) {
  if (!prices) return null;
  const wanted = completeness === 'New' ? 'CIB' : completeness;
  return prices[wanted] ?? Math.min(...Object.values(prices));
}

/** (target, title, description) → euros or null. Each game is looked up once. */
export function createCexReference(catalogIndex) {
  const cache = new Map();
  return (target, title, description = '') => {
    const key = `${target.platform}\n${target.title}`;
    if (!cache.has(key)) cache.set(key, cexPrices(target, catalogIndex));
    return priceForState(cache.get(key), listingCompleteness(title, description));
  };
}

export async function loadCexReference(filePath) {
  try { return createCexReference(await loadCexPtLocalCatalog(filePath)); } catch { return null; }
}
