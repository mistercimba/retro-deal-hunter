// What CeX Portugal charges for a Wishlist game: the price limit when the owner set no ceiling (#46).
// Reads the versioned CeX catalog only: no network, no AI.
import { loadCexPtLocalCatalog } from './cex-local-catalog.mjs';
import { pickMatch, PRODUCT_KINDS } from './cex-match.mjs';
import { CEX_TITLE_ALIASES } from './cex-title-aliases.mjs';
import { listingCompleteness } from './listing-text-signals.mjs';

const CEX_PLATFORMS = Object.freeze({
  '3ds': '3DS', ds: 'DS', gb: 'Game Boy', gbc: 'GBC', gba: 'GBA', gc: 'GameCube', n64: 'N64', nes: 'NES', snes: 'SNES',
  ps1: 'PS1', ps2: 'PS2', switch: 'Switch', wii: 'Wii', wiiu: 'Wii U',
});

// CeX sells many games in up to three states, at very different prices
// (NES: 12 € without a box, 115 € complete), each named by the end of the title.
const STATE_SUFFIX = /,\s*(\+ (?:\dx )?manuals?, caixa|sem manual, caixa|sem caixa)\s*$/i;
const STATES = Object.freeze({ '+ manual, caixa': 'CIB', 'sem manual, caixa': 'BoxedNoManual', 'sem caixa': 'Loose' });
const split = (boxName) => {
  const suffix = String(boxName ?? '').match(STATE_SUFFIX);
  return { base: String(boxName ?? '').replace(STATE_SUFFIX, '').trim().toLowerCase(), state: suffix ? STATES[suffix[1].toLowerCase().replace(/\dx manuals?/, 'manual')] : 'any' };
};

// CeX also writes a name its own way («Duck Tales», «Astroboy, Omega Factor», «Grandia (2 Discos)»),
// so names are first compared without spaces, punctuation, brackets or articles, and with II = 2.
const ROMAN = Object.freeze({ ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9' });
export function compactTitle(text) {
  return String(text ?? '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/&/g, ' and ')
    .split(/[^a-z0-9]+/).filter((word) => word && word !== 'the').map((word) => ROMAN[word] ?? word).join('');
}
const PLATINUM = /,?\s*\bplat(?:inum)?\b\.?(?:\s*ed\b\.?)?/i;
const MINT = /,\s*perfeito\s*(?:\([^)]*\)\s*)?$/i;
// «Mario Kart Wii» is listed twice; the cardboard sleeve came with the console and is cheaper.
const SLEEVE = /cardboard sleeve/i;
const beforeSubtitle = (text) => String(text ?? '').split(/:|\s-\s/)[0];

function describe(box) {
  const full = String(box.boxName ?? '').replace(/\s*\(exp\. pak game\)\s*$/i, '');
  const { base, state } = split(full);
  const name = base.replace(PLATINUM, '').replace(/,\s*$/, '');
  return { name, state, platinum: PLATINUM.test(base), sleeve: SLEEVE.test(base), bracket: /\(/.test(name), price: Number(box.sellPrice) };
}

/** The CeX rows with the same name, or with the same numbered name and a subtitle only one side writes. */
function rowsByName(title, platform, boxes) {
  const rows = boxes.filter((box) => !MINT.test(String(box.boxName ?? ''))).map(describe);
  const own = compactTitle(title);
  const wanted = CEX_TITLE_ALIASES[platform]?.[own] ?? own;
  let same = rows.filter((row) => compactTitle(row.name) === wanted);
  if (!same.length) {
    // Only with a number: «Gran Turismo 2» can be nothing else, «Castlevania» could be any of them.
    const short = compactTitle(beforeSubtitle(title));
    const numbered = (name) => /\d$/.test(name);
    if (numbered(short)) {
      same = rows.filter((row) => compactTitle(row.name) === short || (short === wanted && compactTitle(beforeSubtitle(row.name)) === short));
      const names = [...new Set(same.map((row) => compactTitle(row.name)))].sort((a, b) => a.length - b.length);
      if (!names.every((name) => name.startsWith(names[0]))) same = [];
    }
  }
  if (same.some((row) => !row.sleeve)) same = same.filter((row) => !row.sleeve);
  // «Super Mario World» before «Super Mario World (Red Box)».
  return same.some((row) => !row.bracket) ? same.filter((row) => !row.bracket) : same;
}

const byState = (rows) => {
  const prices = {};
  for (const row of rows) prices[row.state] = Math.min(prices[row.state] ?? Infinity, row.price);
  return Object.keys(prices).length ? prices : null;
};

/** { any?, Loose?, BoxedNoManual?, CIB? } in euros, or null without a credible match. */
export function cexPrices(target, catalogIndex, { platinum = false } = {}) {
  const platform = CEX_PLATFORMS[target?.platform];
  const boxes = (catalogIndex?.byPlatform?.get(platform) ?? []).filter((box) => box.productKind === PRODUCT_KINDS.GAME && Number(box.sellPrice) > 0);
  if (!boxes.length) return null;
  const query = String(target.title ?? '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  const named = rowsByName(query, target.platform, boxes);
  if (named.length) return byState(named.filter((row) => row.platinum === platinum)) ?? byState(named);

  const result = pickMatch(query, platform, boxes, PRODUCT_KINDS.GAME);
  if (!result?.match || !['high', 'medium'].includes(result.confidence)) return null;
  const { base } = split(result.match.boxName);
  return byState(boxes.map((box) => ({ ...split(box.boxName), price: Number(box.sellPrice) })).filter((row) => row.base === base));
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
    const platinum = /\bplatinum\b/i.test(title ?? '');
    const key = `${target.platform}\n${target.title}\n${platinum}`;
    if (!cache.has(key)) cache.set(key, cexPrices(target, catalogIndex, { platinum }));
    return priceForState(cache.get(key), listingCompleteness(title, description));
  };
}

export async function loadCexReference(filePath) {
  try { return createCexReference(await loadCexPtLocalCatalog(filePath)); } catch { return null; }
}
