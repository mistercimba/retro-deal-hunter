// Discord digest: one short message after a Vinted, OLX or CeX run that found something
// from the Wishlist, followed by the owner or very cheap (#40); silent otherwise.
// Replaces the owner's external ChatGPT summary task. Deterministic, no AI, no state:
// every section only uses what that run produced, so nothing is re-posted later.
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readRetroHubTargets } from '../vendor/collection/hunter-target-read.mjs';
import { isJapanese, isPackagingOnly } from './listing-cut.mjs';
import { reportUrl } from './collection-links.mjs';

export { reportUrl };

export { isJapanese, isPackagingOnly };

export const DISCORD_LIMIT = 2000;

const SOURCES = Object.freeze({
  vinted: { label: '🟣 **Vinted**', workflow: 'Vinted Retro Search' },
  olx: { label: '🟢 **OLX**', workflow: 'OLX Retro Search' },
  cex: { label: '🔴 **CeX**', workflow: 'CeX Value Scout' },
});

export function sourceForWorkflow(name) {
  return Object.entries(SOURCES).find(([, value]) => value.workflow === name)?.[0] ?? null;
}

const euro = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? `${n.toLocaleString('pt-PT', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })} €` : '? €';
};
const clip = (text, max) => {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};
const time = (iso) => new Date(iso).toLocaleTimeString('pt-PT', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit' });
// Angle brackets suppress Discord link previews. Vinted item URLs work without the title slug,
// which keeps each line short enough for the «reportar» link (#574).
const link = (url) => `<${String(url ?? '').replace(/^(https:\/\/www\.vinted\.[a-z.]+\/items\/\d+)-[^/?#]*$/, '$1')}>`;
// «reportar» opens the listing in the Collection's Ofertas with the report reasons showing (#574, part 2).
const report = (source, id) => { const url = reportUrl(source, id); return url ? ` · [reportar](<${url}>)` : ''; };
const isFresh = (generatedAt, runStartedAt) => {
  const g = Date.parse(generatedAt ?? ''), s = Date.parse(runStartedAt ?? '');
  return Number.isFinite(g) && Number.isFinite(s) && g >= s;
};


// --- Wishlist matching -------------------------------------------------------------------
// The live Wishlist is read from the private Collection API at run time and kept in memory
// only: it is never written to disk, logged or committed (this repository is public).
const PLATFORM_ALIASES = Object.freeze({
  nds: 'ds', ds: 'ds', 'nintendo ds': 'ds', '3ds': '3ds', 'nintendo 3ds': '3ds',
  gb: 'gb', 'game boy': 'gb', gbc: 'gbc', 'game boy color': 'gbc', gba: 'gba', 'game boy advance': 'gba', 'gameboy advance': 'gba',
  nes: 'nes', snes: 'snes', 'super nintendo': 'snes', n64: 'n64', 'nintendo 64': 'n64',
  gc: 'gc', ngc: 'gc', gamecube: 'gc', 'nintendo gamecube': 'gc', wii: 'wii', 'nintendo wii': 'wii', 'wii u': 'wiiu', 'nintendo wii u': 'wiiu',
  switch: 'switch', 'nintendo switch': 'switch', ps1: 'ps1', psx: 'ps1', playstation: 'ps1', ps2: 'ps2', 'playstation 2': 'ps2',
  ps3: 'ps3', 'playstation 3': 'ps3', psp: 'psp', 'master system': 'sms', sms: 'sms', 'mega drive': 'md', genesis: 'md',
  dreamcast: 'dc', dc: 'dc', saturn: 'saturn', 'game gear': 'gg',
});
const STOPWORDS = new Set(['the', 'of', 'and', 'a', 'an', 'de', 'do', 'da', 'e', 'le', 'la', 'les', 'el', 'edition', 'edicao', 'pal', 'version', 'legend']);
const normalize = (text) => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const platformKey = (value) => PLATFORM_ALIASES[normalize(value)] ?? null;
const titleTokens = (title) => normalize(title).split(' ').filter((t) => t && !STOPWORDS.has(t) && (t.length >= 2 || /\d/.test(t)));

// The owner asked for no Magic: The Gathering alerts (02/12). General searches can still
// catch a card lot, so the digest drops them too.
const MAGIC_CARDS = /magic\s*:?\s*the\s+gathering|\bmtg\b|\bcartas?\s+(de\s+)?magic\b|\bmagic\s+cards?\b/i;
export function isMagicCards(item) {
  return item?.platform === 'Magic Bulk' || MAGIC_CARDS.test(String(item?.title ?? item?.boxName ?? ''));
}

export function compileWishlist(targets = []) {
  return targets.map((t) => ({ title: t.title, platform: platformKey(t.platform), tokens: titleTokens(t.title), priority: t.priority, ceilingEur: t.ceilingEur }))
    .filter((t) => t.tokens.length > 0);
}

/** Conservative: every significant word of the Wishlist title must appear, and platforms must agree when both are known. */
export function wishlistMatch(wishlist, title, platform) {
  if (!wishlist?.length) return null;
  const words = new Set(normalize(title).split(' '));
  const listingPlatform = platformKey(platform);
  return wishlist.find((t) => t.tokens.every((token) => words.has(token)) && !(t.platform && listingPlatform && t.platform !== listingPlatform)) ?? null;
}

const star = (wishlist, title, platform) => (wishlistMatch(wishlist, title, platform) ? '🎯 ' : '');

// --- Owner decisions (Acompanhar / Ignorar in the Collection's Ofertas page) --------------
// Read from the private Collection at run time, in memory only, like the Wishlist.
const HIDDEN_STATUSES = new Set(['ignored', 'notInterested', 'rejected', 'sold', 'acquired']);
export function compileFeedback(decisions = {}) {
  return new Map(Object.entries(decisions).filter(([key, status]) => /^(vinted|olx|cex):[^\s]{1,512}$/.test(key) && typeof status === 'string'));
}
const isHidden = (feedback, key) => HIDDEN_STATUSES.has(feedback?.get(key));
const isWatched = (feedback, key) => feedback?.get(key) === 'watch';
const keyOf = (source, id) => `${source}:${id}`;

export async function readFeedbackDecisions({ token, url = 'https://retro-collection-psi.vercel.app/api/hunter/feedback', fetchImpl = fetch } = {}) {
  if (typeof token !== 'string' || token.length < 32 || /\s/.test(token)) return { status: 'unavailable', reason: 'not-configured' };
  try {
    const response = await fetchImpl(url, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return { status: 'unavailable', reason: 'http-failure' };
    if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) return { status: 'invalid', reason: 'response-shape' };
    const text = await response.text();
    if (text.length > 512 * 1024) return { status: 'invalid', reason: 'byte-limit' };
    const value = JSON.parse(text);
    if (value?.status !== 'ok' || value.schemaVersion !== 1 || !value.decisions || typeof value.decisions !== 'object' || Array.isArray(value.decisions)) return { status: 'invalid', reason: 'response-shape' };
    return { status: 'ok', feedback: compileFeedback(value.decisions) };
  } catch { return { status: 'unavailable', reason: 'read-failure' }; }
}

// --- What reaches Discord (#40) -----------------------------------------------------------
// Owner decision 15/12: no fixed preferences (Zelda, lots, consoles) in Discord any more.
// A digest only lists, one line per game:
//   👀 listings the owner marked «Acompanhar» in the Collection's Ofertas page;
//   🎯 Wishlist games at or below the owner's ceiling (and their price drops);
//   🔥 CeX catalog alerts with a BUY verdict (very cheap against the reference).
// Very cheap Vinted/OLX listings (🔥 Strong Deal / GRANDA BLAST) keep arriving as the instant
// alert (discord-natural-alerts.mjs) and are not repeated here.
// A run with nothing on that list sends no message at all (QUIET_WHEN_EMPTY).
export const QUIET_WHEN_EMPTY = true;
const MAX_WISHLIST = 8;
const MAX_WATCHED = 5;
const MAX_CEX_DEALS = 3;

const isCut = (item) => isMagicCards(item) || isJapanese(item?.title ?? item?.boxName) || isPackagingOnly(item?.title ?? item?.boxName);
const underCeiling = (match, price) => match.ceilingEur == null || (Number.isFinite(Number(price)) && Number(price) <= Number(match.ceilingEur));
// The title itself is the link (masked link, preview suppressed): no long URL on screen.
const titleLink = (title, url, max = 60) => {
  const text = clip(title, max).replace(/[[\]()<>*_`~|]/g, ' ').replace(/\s+/g, ' ').trim() || 'anúncio';
  const href = link(url).slice(1, -1);
  return /^https:\/\//.test(href) ? `[${text}](<${href}>)` : text;
};
// Only a real platform is shown (OLX can carry a target name such as «Zelda» there).
const platformTag = (platform) => (platformKey(platform) ? ` [${platform}]` : '');
const ceilingNote = (match) => (match?.ceilingEur != null ? ` (teto ${euro(match.ceilingEur)})` : '');

function header(label, at, counts) {
  const parts = [
    counts.wishlist ? `${counts.wishlist} da wishlist` : null,
    counts.watched ? `${counts.watched} a acompanhar` : null,
    counts.deals ? `${counts.deals} muito ${counts.deals === 1 ? 'barato' : 'baratos'}` : null,
  ].filter(Boolean);
  return `${label} · ${at} — ${parts.length ? parts.join(' · ') : 'nada da wishlist ✅'}`;
}

const finish = (label, at, counts, lines) => {
  if (!lines.length) return QUIET_WHEN_EMPTY ? '' : header(label, at, counts);
  return [header(label, at, counts), ...lines].join('\n');
};

/** Shared Vinted/OLX layout. `items` are this run's new listings, already normalised. */
function listingDigest({ label, at, items, priceDrops, source, runStartedAt, wishlist, feedback }) {
  const shown = new Set();
  const lines = [];
  const counts = { wishlist: 0, watched: 0, deals: 0 };

  const open = items.filter((item) => !isCut(item));
  const watched = open.filter((item) => isWatched(feedback, keyOf(source, item.id))).slice(0, MAX_WATCHED);
  for (const item of watched) {
    shown.add(String(item.id));
    lines.push(`👀 ${titleLink(item.title, item.url)}${platformTag(item.platform)} — **${euro(item.price)}**${report(source, item.id)}`);
  }
  counts.watched = watched.length;

  // Above the owner's ceiling the listing is not wanted at that price, so it is not shown.
  const wished = open.filter((item) => !shown.has(String(item.id)))
    .map((item) => ({ item, match: wishlistMatch(wishlist, item.title, item.platform) }))
    .filter((w) => w.match && underCeiling(w.match, w.item.price))
    .sort((a, b) => Number(a.item.price) - Number(b.item.price))
    .slice(0, MAX_WISHLIST);
  for (const { item, match } of wished) {
    shown.add(String(item.id));
    lines.push(`🎯 ${titleLink(item.title, item.url)}${platformTag(item.platform)} — **${euro(item.price)}**${ceilingNote(match)}${report(source, item.id)}`);
  }
  counts.wishlist = wished.length;

  // Price drops only for a Wishlist game under the ceiling or a listing the owner follows.
  if (isFresh(priceDrops?.meta?.generatedAt, runStartedAt)) {
    for (const d of priceDrops.items ?? []) {
      const id = String(d.id ?? d.listingId ?? '');
      const key = keyOf(source, id);
      if (!id || shown.has(id) || isHidden(feedback, key) || isCut(d)) continue;
      const price = d.price ?? d.currentPrice;
      const match = wishlistMatch(wishlist, d.title, d.platform);
      const follow = isWatched(feedback, key);
      if (!follow && !(match && underCeiling(match, price))) continue;
      if (counts.wishlist + counts.watched >= MAX_WISHLIST + MAX_WATCHED) break;
      shown.add(id);
      lines.push(`${follow ? '👀' : '🎯'} 📉 ${titleLink(d.title, d.url)}${platformTag(d.platform)} — ${euro(d.previousPrice ?? d.oldPrice)} → **${euro(price)}**${follow ? '' : ceilingNote(match)}${report(source, id)}`);
      if (follow) counts.watched += 1; else counts.wishlist += 1;
    }
  }
  return finish(label, at, counts, lines);
}

// --- Valuation hand-off (#30) ---------------------------------------------------------------
// enrich-cex still values these Vinted listings before the digest runs. They no longer reach
// Discord (#40); retiring the Zelda/lot/console search targets themselves is a separate step.
const MAX_PRIORITY_LOTS = 4;
const MAX_CONSOLES = 3;
const ZELDA_MAX_EUR = 150;
const LOT_MAX_EUR = 200;
const ACCESSORY = /\b(?:remote|wiimote|nunchuk|nunchuck|manettes?|controllers?|comandos?|mandos?|joy\s?cons?|volantes?|volants?|memory|memoire|memoria|cables?|cabos?|chargeurs?|chargers?|carregador|custodia|cover|capa|housse|etuis?|cases?|boitiers?|estojo|bolsa|sacoche|amiibo|figuras?|figurines?|posters?|stand|suportes?|supports?|skins?|stickers?|eyetoy|camera|camara|guitarra|guitar|microphones?|microfones?|tapete|balance board|sensor|adaptateur|adapter|alimentation)\b/;
const CONSOLE_NOUN = /\b(?:console|consola|consolle|konsole|consoles|consolas|handheld)\b/;
const ACCESSORY_FOR_CONSOLE = /\b(?:para|pour|for|per|de|da|do|of|fur)\s+(?:a\s+|la\s+)?(?:console|consola|consolle|konsole)\b/g;
// Words a bare console title can carry ("Nintendo Wii blanc", "PS2 Slim fonctionne", "Gameboy color roja").
const BARE_CONSOLE_WORDS = new Set(('nintendo sony sega playstation ps ps1 ps2 psx one wii u ds dsi lite xl ll 3ds 2ds new game boy gameboy gb color colour '
  + 'advance sp gba gbc gamecube cube ngc nes snes super famicom n64 64 mega drive megadrive master system saturn dreamcast slim fat mini classic '
  + 'noir noire blanc blanche black white roja rojo azul blue red rouge bleu silver argent pink rose rosa preta preto branca branco nera nero bianca bianco '
  + 'viola purple indigo orange laranja verde green vert jaune yellow grise gris gray grey cinzenta cinzento transparente atomic platinum '
  + 'funzionante funzionanti fonctionne fonctionnelle fonctionnel testata testato testada testado tested working funciona funcional perfect perfeito perfeita '
  + 'retro compatible original originale pal bon etat tbe good condition used usada usado occasion seule seul only sola solo avec with com con e et and de la le '
  + 'en em in the a o boite box caixa caja scatola cables cabos chargeur manette manettes comando comandos mando controller alimentation fonte edition limited '
  + 'modele model version versao vintage rare raro rara top scph dol rvl ntr usg twl ctr agb cgb dmg nus hvc snsp').split(' '));
const LOT_PLATFORM_ORDER = ['GameCube', 'PS1', 'PS2'];
const plain = (text) => normalize(text);

/** A "cheap console lead" only counts when the title really names hardware, not a game or an accessory. */
export function looksLikeConsole(title) {
  const t = plain(title).replace(ACCESSORY_FOR_CONSOLE, ' accessory ');
  if (CONSOLE_NOUN.test(t)) return true;
  if (ACCESSORY.test(t) || /\baccessory\b/.test(t)) return false;
  const rest = t.split(' ').filter((w) => w && !BARE_CONSOLE_WORDS.has(w) && !/^[a-z]*\d[\da-z-]*$/.test(w) && w.length > 1);
  return rest.length === 0;
}
const isZelda = (item) => /\bzelda\b/.test(plain(item.title)) && !ACCESSORY.test(plain(item.title)) && Number(item.price) <= ZELDA_MAX_EUR;
// A real lot names it (lot, pack, 5 jogos, + jeux…); "Jeu console Nintendo GameCube X" is a single game.
const LOT_WORD = /\b(?:lot|lote|lotes|lotto|pack|bundle|conjunto|set|colecao|collection|jogos|jeux|games|giochi|juegos|spellen|spiele)\b|\+\s*\d/;
const isPriorityLot = (item) => item.isBundle && item.platform && Number(item.price) <= LOT_MAX_EUR && LOT_WORD.test(plain(item.title)) && !ACCESSORY.test(plain(item.title)) && !/\b2\s+(?:jogos|jeux|games|giochi|juegos|spellen|spiele)\b/.test(plain(item.title));
const lotRank = (item) => { const i = LOT_PLATFORM_ORDER.indexOf(item.platform); return i < 0 ? LOT_PLATFORM_ORDER.length : i; };

/** Priority targets the valuation step values (Zelda, priority lots, cheap consoles). Not sent to Discord (#40). */
export function priorityHighlights(items) {
  const zelda = items.filter(isZelda);
  const lots = items.filter((item) => !zelda.includes(item) && isPriorityLot(item))
    .sort((a, b) => lotRank(a) - lotRank(b) || Number(a.price) - Number(b.price)).slice(0, MAX_PRIORITY_LOTS);
  const consoles = items.filter((item) => item.cheapConsole && !zelda.includes(item) && !lots.includes(item) && looksLikeConsole(item.title))
    .sort((a, b) => Number(a.price) - Number(b.price)).slice(0, MAX_CONSOLES);
  return { zelda, lots, consoles };
}

/** The new Vinted listings of a fresh delta, as the digest sees them (before owner decisions). */
export function vintedDeltaItems(delta) {
  return (delta?.items ?? []).filter((item) => item?.changeType === 'new' && !isMagicCards(item))
    .map((item) => ({ source: 'vinted', id: item.listingId, title: item.title, platform: item.platform ?? null, price: item.price, url: item.url, currency: item.currency ?? 'EUR',
      category: item.category ?? null, confidence: item.confidence ?? null,
      isBundle: Boolean(item.isBundle) || /\bbundle\b/i.test(item.category ?? ''), cheapConsole: /cheap console lead/i.test(item.category ?? '') }));
}

/** Highlighted Vinted listings worth valuing this run: priority targets that are not cut (#30). */
export function vintedHighlightsToValue(delta) {
  const { zelda, lots, consoles } = priorityHighlights(vintedDeltaItems(delta).filter((item) => !isCut(item)));
  return [...zelda, ...lots, ...consoles];
}

// --- Digests per source ------------------------------------------------------------------------
export function buildVintedDigest({ delta, priceDrops, runStartedAt, wishlist = [], feedback = new Map() }) {
  if (!isFresh(delta?.meta?.generatedAt, runStartedAt)) return null;
  const items = vintedDeltaItems(delta).filter((item) => !isHidden(feedback, keyOf('vinted', item.id)));
  return listingDigest({ label: SOURCES.vinted.label, at: time(delta.meta.generatedAt), items, priceDrops, source: 'vinted', runStartedAt, wishlist, feedback });
}

export function buildOlxDigest({ candidates, priceDrops, runStartedAt, wishlist = [], feedback = new Map() }) {
  if (!isFresh(candidates?.meta?.generatedAt, runStartedAt)) return null;
  // OLX has no reliable publication date; a listing detailed during this run and not rejected is "new here".
  const started = Date.parse(runStartedAt);
  const items = (candidates.items ?? []).filter((item) => Date.parse(item?.fetchedAt ?? '') >= started
    && !String(item?.verdict ?? '').startsWith('REJECT') && !isHidden(feedback, keyOf('olx', item.id)) && !isMagicCards(item))
    .map((item) => ({ source: 'olx', id: item.id, title: item.title, platform: item.platform ?? null, price: item.effectivePrice ?? item.price, url: item.url }));
  return listingDigest({ label: SOURCES.olx.label, at: time(candidates.meta.generatedAt), items, priceDrops, source: 'olx', runStartedAt, wishlist, feedback });
}

const CEX_LABELS = Object.freeze({
  NEW_ONLINE: 'Entrou', RESTOCK: 'Voltou ao stock', OUT_OF_STOCK: 'Esgotou', SELL_PRICE_DROP: 'Desceu',
});
const CEX_ORDER = ['NEW_ONLINE', 'RESTOCK', 'SELL_PRICE_DROP', 'OUT_OF_STOCK'];

/** boxId → {sell, cash, voucher, stores} from the CeX PT catalog the same run wrote. */
export function cexPriceIndex(catalog) {
  const index = new Map();
  for (const g of catalog?.games ?? []) {
    if (g?.boxId) index.set(String(g.boxId), { sell: g.sellPrice, cash: g.cashPrice, voucher: g.exchangePrice, stores: Array.isArray(g.stores) ? g.stores : [], online: g.online === true });
  }
  return index;
}

function cexLine(mark, e, info, suffix = '') {
  const sell = e.currentPrice ?? info?.sell;
  const name = `${titleLink(e.boxName, e.cexUrl, 55)}${platformTag(e.platform)}`;
  if (e.type === 'OUT_OF_STOCK') return `${mark} 💨 Esgotou: ${name}${sell != null ? ` — era ${euro(sell)}` : ''}`;
  const price = e.type === 'SELL_PRICE_DROP' && e.previousPrice != null ? ` — ${euro(e.previousPrice)} → **${euro(sell)}**` : sell != null ? ` — **${euro(sell)}**` : '';
  const where = info?.stores?.length ? ` · ${clip(info.stores[0], 30)}` : info?.online ? ' · online' : '';
  return `${mark} ${CEX_LABELS[e.type] ?? e.type}: ${name}${price}${suffix}${where}${report('cex', e.boxId)}`;
}

export function buildCexDigest({ events, catalog = null, runStartedAt, wishlist = [], feedback = new Map() }) {
  if (!isFresh(events?.meta?.generatedAt, runStartedAt) || events.meta.status !== 'ok' || events.meta.bootstrap) return null;
  const prices = cexPriceIndex(catalog);
  const all = (events.events ?? []).filter((e) => CEX_ORDER.includes(e.type) && !isHidden(feedback, keyOf('cex', e.boxId)) && !isCut(e));
  const shown = new Set();
  const lines = [];
  const counts = { wishlist: 0, watched: 0, deals: 0 };

  const watched = all.filter((e) => isWatched(feedback, keyOf('cex', e.boxId))).slice(0, MAX_WATCHED);
  watched.forEach((e) => { shown.add(e); lines.push(cexLine('👀', e, prices.get(String(e.boxId)))); });
  counts.watched = watched.length;

  const arriving = (e) => ['NEW_ONLINE', 'RESTOCK', 'SELL_PRICE_DROP'].includes(e.type);
  const wished = all.filter((e) => !shown.has(e))
    .map((e) => ({ e, match: wishlistMatch(wishlist, e.boxName, e.platform) }))
    .filter(({ e, match }) => match && (e.type === 'OUT_OF_STOCK' || (arriving(e) && underCeiling(match, e.currentPrice ?? prices.get(String(e.boxId))?.sell))))
    .sort((a, b) => CEX_ORDER.indexOf(a.e.type) - CEX_ORDER.indexOf(b.e.type)).slice(0, MAX_WISHLIST);
  wished.forEach(({ e, match }) => { shown.add(e); lines.push(cexLine('🎯', e, prices.get(String(e.boxId)), e.type === 'OUT_OF_STOCK' ? '' : ceilingNote(match))); });
  counts.wishlist = wished.length;

  // Very cheap: only the catalog's own BUY verdict, never WATCH.
  const deals = (events.dealAlerts ?? []).filter((a) => String(a.verdict ?? '').toUpperCase() === 'BUY' && !isCut(a)
    && !isHidden(feedback, keyOf('cex', a.boxId)) && ![...shown].some((e) => String(e.boxId) === String(a.boxId))).slice(0, MAX_CEX_DEALS);
  for (const a of deals) {
    const pct = Number.isFinite(Number(a.discountPct)) ? ` (−${Math.round(Math.abs(Number(a.discountPct)))}%)` : '';
    lines.push(`🔥 ${titleLink(a.boxName ?? a.title, a.cexUrl ?? a.url, 55)}${platformTag(a.platform)} — **${euro(a.currentPrice ?? a.sellPrice)}**${pct}${report('cex', a.boxId)}`);
  }
  counts.deals = deals.length;
  return finish(SOURCES.cex.label, time(events.meta.generatedAt), counts, lines);
}

export function fitDiscord(text) {
  if (text.length <= DISCORD_LIMIT) return text;
  const lines = text.split('\n');
  while (lines.length > 1 && lines.join('\n').length > DISCORD_LIMIT - 2) lines.pop();
  return `${lines.join('\n')}\n…`;
}

async function readJson(root, file) {
  try { return JSON.parse(await fs.readFile(path.join(root, file), 'utf8')); } catch { return null; }
}

export async function buildDigest({ source, root, runStartedAt, wishlist = [], feedback = new Map() }) {
  if (source === 'vinted') {
    return buildVintedDigest({ delta: await readJson(root, 'data/fresh-delta-vinted.json'),
      priceDrops: await readJson(root, 'data/vinted-price-drops.json'), runStartedAt, wishlist, feedback });
  }
  if (source === 'olx') {
    return buildOlxDigest({ candidates: await readJson(root, 'data/olx-candidates.json'),
      priceDrops: await readJson(root, 'data/olx-price-drops.json'), runStartedAt, wishlist, feedback });
  }
  if (source === 'cex') {
    return buildCexDigest({ events: await readJson(root, 'data/cex-catalog-events.json'), catalog: await readJson(root, 'data/reference/cex-pt-catalog.json'),
      runStartedAt, wishlist, feedback });
  }
  return null;
}

// One line per game keeps a digest short; if one still passes Discord's 2 000 characters it is split at section boundaries into at most MAX_MESSAGES messages; the last is trimmed.
export const MAX_MESSAGES = 3;
export function splitDiscord(text) {
  if (text.length <= DISCORD_LIMIT) return [text];
  // A section longer than one message is cut between entries (an entry keeps its «↳» line).
  const blocks = text.split('\n\n').flatMap((block) => {
    if (block.length <= DISCORD_LIMIT) return [block];
    const entries = block.split('\n').reduce((list, line) => {
      if (line.startsWith('   ↳') && list.length) list[list.length - 1] += `\n${line}`; else list.push(line);
      return list;
    }, []);
    const chunks = [''];
    for (const entry of entries) {
      const joined = chunks[chunks.length - 1] ? `${chunks[chunks.length - 1]}\n${entry}` : entry;
      if (joined.length <= DISCORD_LIMIT) chunks[chunks.length - 1] = joined; else chunks.push(entry);
    }
    return chunks;
  });
  const messages = [];
  let current = '';
  for (const block of blocks) {
    const next = current ? `${current}\n\n${block}` : block;
    if (next.length <= DISCORD_LIMIT) { current = next; continue; }
    if (current) messages.push(current);
    current = block;
  }
  if (current) messages.push(current);
  const kept = messages.slice(0, MAX_MESSAGES).map(fitDiscord);
  if (messages.length > MAX_MESSAGES) kept[kept.length - 1] = fitDiscord(`${kept[kept.length - 1]}\n…`);
  return kept;
}

export async function sendDigest({ webhookUrl, content, fetcher = fetch }) {
  if (!/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(webhookUrl ?? '')) throw new Error('Discord webhook is not configured');
  // One attempt per message, no retry: a duplicate digest is worse than a missing one.
  let status = 0;
  for (const message of splitDiscord(content)) {
    const response = await fetcher(`${webhookUrl}?wait=true`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ content: message, allowed_mentions: { parse: [] }, flags: 4 }),
    });
    status = response.status;
    if (status < 200 || status >= 300) break;
  }
  return status;
}

async function main([command, ...args]) {
  if (command !== 'run') throw new Error('usage: discord-digest.mjs run <workflow name> <run started at ISO>');
  const [workflowName, runStartedAt] = args;
  const source = sourceForWorkflow(workflowName);
  if (!source) { console.log(`No digest for workflow "${workflowName}".`); return; }
  let wishlist = [];
  const token = process.env.RETRO_HUB_TARGETS_READ_TOKEN;
  if (token) {
    const read = await readRetroHubTargets({ token });
    if (read.status === 'ok') wishlist = compileWishlist(read.projection?.targets ?? []);
    console.log(`Wishlist read: ${read.status}${read.reason ? ` (${read.reason})` : ''}, ${wishlist.length} targets.`); // counts only, never titles
  } else console.log('Wishlist read: not configured.');
  let feedback = new Map();
  if (token) {
    const decisions = await readFeedbackDecisions({ token });
    if (decisions.status === 'ok') feedback = decisions.feedback;
    console.log(`Owner decisions read: ${decisions.status}${decisions.reason ? ` (${decisions.reason})` : ''}, ${feedback.size} decisions.`); // counts only
  }
  const content = await buildDigest({ source, root: process.cwd(), runStartedAt, wishlist, feedback });
  if (content === null) { console.log(`No fresh ${source} output for the run started at ${runStartedAt}; nothing sent.`); return; }
  if (!content) { console.log(`Nothing from the Wishlist, followed or very cheap in this ${source} run; nothing sent.`); return; }
  if (process.env.DIGEST_DRY_RUN === 'true') { console.log(splitDiscord(content).join('\n───\n')); return; }
  const status = await sendDigest({ webhookUrl: process.env.DISCORD_SHADOW_WEBHOOK_URL, content });
  console.log(`Discord digest for ${source}: HTTP ${status}, ${splitDiscord(content).length} message(s), ${content.length} characters.`);
  if (status < 200 || status >= 300) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
