// Discord digest: one short message after each successful Vinted, OLX or CeX run.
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
import { evaluateListing, evaluationLine, VERDICT_HEADINGS } from './listing-evaluation.mjs';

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

// --- Relevance filter (#26) ---------------------------------------------------------------
// Only what is worth a look reaches Discord; everything else is counted in one footer line.
// Japanese releases and packaging-only listings never appear, not even as deals.
const MAX_PRIORITY_LOTS = 4;
const MAX_CONSOLES = 3;
const MAX_WISHLIST = 8;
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
const isCut = (item) => isMagicCards(item) || isJapanese(item?.title ?? item?.boxName) || isPackagingOnly(item?.title ?? item?.boxName);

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
const underCeiling = (match, price) => match.ceilingEur == null || (Number.isFinite(Number(price)) && Number(price) <= Number(match.ceilingEur));
const listingLine = (mark, item, extra = '') => `${mark} [${item.platform ?? '?'}] ${clip(item.title, 60)} — **${euro(item.price)}**${extra} ${link(item.url)}${report(item.source, item.id)}`;

function dealLines(shortlist, source, wishlist, feedback) {
  return (shortlist?.items ?? [])
    .filter((item) => item?.source === source && Array.isArray(item?.notification?.deltas) && item.notification.deltas.length > 0 && !isHidden(feedback, keyOf(source, item.id)) && !isCut(item))
    .map((item) => ({ id: String(item.id ?? ''), deal: item, line: `${isWatched(feedback, keyOf(source, item.id)) ? '👀 ' : ''}${star(wishlist, item.title, item.platform)}${item.class} — ${clip(item.title, 70)} — **${euro(item.askPrice)}** (ref. ${euro(item.conservativeReferenceEur)}) ${link(item.url)}${report(source, item.id)}` }));
}

// --- Evaluation of each highlighted listing (#30) ------------------------------------------
// The stored valuation (data/cex-review.json) when there is one; for a shortlist deal without
// it, the deal's own CeX/PriceCharting references. Never a guessed verdict.
const VERDICT_ORDER = ['good', 'fair', 'expensive', 'check', 'unrated'];
function reviewFromDeal(deal) {
  if (!deal) return null;
  return { valuation: {
    pricecharting: { selectedReferenceEur: deal.pricecharting?.selectedReferenceEur ?? null },
    cex: { identitySellTotal: deal.cex?.sellEur ?? null, identityCashTotal: deal.cex?.cashEur ?? null },
  } };
}
function evaluated(entry, source, reviews) {
  const review = reviews?.get(keyOf(source, entry.id)) ?? reviewFromDeal(entry.deal);
  const evaluation = evaluateListing(entry.listing, review);
  return { ...entry, verdict: evaluation.verdict, lines: [entry.line, `   ↳ ${evaluationLine(evaluation)}`] };
}

function dropLines(priceDrops, source, runStartedAt, feedback) {
  if (!isFresh(priceDrops?.meta?.generatedAt, runStartedAt)) return [];
  return (priceDrops.items ?? []).filter((d) => !isHidden(feedback, keyOf(source, d.id ?? d.listingId)) && !isCut(d)).slice(0, 5)
    .map((d) => `${isWatched(feedback, keyOf(source, d.id ?? d.listingId)) ? '👀 ' : ''}📉 ${clip(d.title, 60)} — ${euro(d.previousPrice ?? d.oldPrice)} → **${euro(d.price ?? d.currentPrice)}** ${link(d.url)}${report(source, d.id ?? d.listingId)}`);
}

/** Shared Vinted/OLX layout. `items` are this run's new listings, already normalised. */
/** Priority targets the digest highlights (Zelda, priority lots, cheap consoles). Also used by the
 *  valuation step so highlighted listings get a stored valuation before the digest is sent (#30). */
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

function listingDigest({ label, at, items, shortlist, priceDrops, source, runStartedAt, wishlist, feedback, reviews = new Map() }) {
  const shown = new Set();
  const sections = [];
  const add = (title, lines) => { if (lines.length) sections.push('', title, ...lines); return lines.length; };
  let highlights = 0;

  const watched = items.filter((item) => isWatched(feedback, keyOf(source, item.id)));
  watched.forEach((item) => shown.add(item));
  highlights += add('**👀 A acompanhar**', watched.map((item) => listingLine('👀', item)));

  const deals = isFresh(shortlist?.meta?.generatedAt, runStartedAt) ? dealLines(shortlist, source, wishlist, feedback) : [];
  const dealIds = new Set(deals.map((d) => d.id));
  items.forEach((item) => { if (dealIds.has(String(item.id))) shown.add(item); });
  highlights += add('**📉 Descidas de preço**', dropLines(priceDrops, source, runStartedAt, feedback));

  const open = items.filter((item) => !shown.has(item) && !isCut(item));
  const wished = open.map((item) => ({ item, match: wishlistMatch(wishlist, item.title, item.platform) })).filter((w) => w.match);
  // Above the owner's ceiling the listing is not wanted at that price: it is only counted.
  wished.forEach((w) => shown.add(w.item));
  const wishedUnder = wished.filter((w) => underCeiling(w.match, w.item.price)).slice(0, MAX_WISHLIST);

  const rest = open.filter((item) => !shown.has(item));
  const { zelda, lots, consoles } = priorityHighlights(rest);
  [...zelda, ...lots, ...consoles].forEach((item) => shown.add(item));

  // Deals, Wishlist hits and priority targets are grouped by verdict, each with one explanation line (#30).
  const listingOf = (item) => ({ title: item.title, price: item.price, isBundle: item.isBundle });
  const entries = [
    ...deals.map((d) => ({ id: d.id, deal: d.deal, listing: { title: d.deal.title, price: d.deal.askPrice, isBundle: d.deal.isBundle }, line: d.line })),
    ...wishedUnder.map(({ item, match }) => ({ id: String(item.id), listing: listingOf(item), line: listingLine('🎯', item, match.ceilingEur != null ? ` · teu teto ${euro(match.ceilingEur)}` : '') })),
    ...zelda.map((item) => ({ id: String(item.id), listing: listingOf(item), line: listingLine('⭐ Zelda', item) })),
    ...lots.map((item) => ({ id: String(item.id), listing: listingOf(item), line: listingLine('⭐ Lote', item) })),
    ...consoles.map((item) => ({ id: String(item.id), listing: listingOf(item), line: listingLine('🕹️ Consola', item) })),
  ].map((entry) => evaluated(entry, source, reviews));
  for (const verdict of VERDICT_ORDER) {
    const group = entries.filter((entry) => entry.verdict === verdict);
    if (group.length) { sections.push('', `**${VERDICT_HEADINGS[verdict]}**`, ...group.flatMap((entry) => entry.lines)); highlights += group.length; }
  }

  const header = `${label} · ${at} — ${items.length} novos`;
  if (!highlights) return `${header}, nada em destaque ✅`;
  const unshown = items.filter((item) => !shown.has(item)).length;
  const lines = [`${header} · ${highlights} em destaque`, ...sections];
  if (unshown) lines.push('', `+${unshown} sem destaque (jogos soltos comuns) · ver tudo em Ofertas`);
  return lines.join('\n');
}

export function buildVintedDigest({ delta, shortlist, priceDrops, runStartedAt, wishlist = [], feedback = new Map(), reviews = new Map() }) {
  if (!isFresh(delta?.meta?.generatedAt, runStartedAt)) return null;
  const items = vintedDeltaItems(delta).filter((item) => !isHidden(feedback, keyOf('vinted', item.id)));
  return listingDigest({ label: SOURCES.vinted.label, at: time(delta.meta.generatedAt), items, shortlist, priceDrops, source: 'vinted', runStartedAt, wishlist, feedback, reviews });
}

export function buildOlxDigest({ candidates, shortlist, priceDrops, runStartedAt, wishlist = [], feedback = new Map(), reviews = new Map() }) {
  if (!isFresh(candidates?.meta?.generatedAt, runStartedAt)) return null;
  // OLX has no reliable publication date; a listing detailed during this run and not rejected is "new here".
  const started = Date.parse(runStartedAt);
  const items = (candidates.items ?? []).filter((item) => Date.parse(item?.fetchedAt ?? '') >= started
    && !String(item?.verdict ?? '').startsWith('REJECT') && (item.priority ?? 0) > 0 && !isHidden(feedback, keyOf('olx', item.id)) && !isMagicCards(item))
    .map((item) => ({ source: 'olx', id: item.id, title: item.title, platform: item.platform ?? null, price: item.effectivePrice ?? item.price, url: item.url,
      isBundle: item.dealType === 'Bundle', cheapConsole: item.dealType === 'Console lead' }));
  return listingDigest({ label: SOURCES.olx.label, at: time(candidates.meta.generatedAt), items, shortlist, priceDrops, source: 'olx', runStartedAt, wishlist, feedback, reviews });
}

const CEX_LABELS = Object.freeze({
  NEW_ONLINE: '🆕 Entrou', RESTOCK: '🔁 Voltou ao stock', OUT_OF_STOCK: '💨 Esgotou',
  SELL_PRICE_DROP: '📉 Desceu', CASH_PRICE_INCREASE: '💶 Paga mais em dinheiro', VOUCHER_PRICE_INCREASE: '🎟️ Paga mais em vale',
});
const CEX_ORDER = ['NEW_ONLINE', 'RESTOCK', 'SELL_PRICE_DROP', 'OUT_OF_STOCK', 'CASH_PRICE_INCREASE', 'VOUCHER_PRICE_INCREASE'];

/** boxId → {sell, cash, voucher, stores} from the CeX PT catalog the same run wrote. */
export function cexPriceIndex(catalog) {
  const index = new Map();
  for (const g of catalog?.games ?? []) {
    if (g?.boxId) index.set(String(g.boxId), { sell: g.sellPrice, cash: g.cashPrice, voucher: g.exchangePrice, stores: Array.isArray(g.stores) ? g.stores : [], online: g.online === true });
  }
  return index;
}

function cexLine(mark, e, info) {
  const sell = e.currentPrice ?? info?.sell;
  if (e.type === 'OUT_OF_STOCK') return `${mark}${CEX_LABELS.OUT_OF_STOCK}: ${clip(e.boxName, 55)} [${e.platform ?? '?'}]${sell != null ? ` — último preço ${euro(sell)}` : ''} ${link(e.cexUrl)}`;
  const price = e.type === 'SELL_PRICE_DROP' && e.previousPrice != null ? ` ${euro(e.previousPrice)} → **${euro(sell)}**` : sell != null ? ` **${euro(sell)}**` : '';
  const trade = info && (info.cash != null || info.voucher != null) ? ` · dinheiro ${euro(info.cash)} · vale ${euro(info.voucher)}` : '';
  const where = info?.stores?.length ? ` · ${clip(info.stores.slice(0, 2).join(', '), 40)}` : info?.online ? ' · online' : '';
  return `${mark}${CEX_LABELS[e.type] ?? e.type}: ${clip(e.boxName, 55)} [${e.platform ?? '?'}]${price}${trade}${where} ${link(e.cexUrl)}${report('cex', e.boxId)}`;
}

export function buildCexDigest({ events, catalog = null, runStartedAt, wishlist = [], feedback = new Map() }) {
  if (!isFresh(events?.meta?.generatedAt, runStartedAt) || events.meta.status !== 'ok' || events.meta.bootstrap) return null;
  const prices = cexPriceIndex(catalog);
  const all = (events.events ?? []).filter((e) => !isHidden(feedback, keyOf('cex', e.boxId)) && !isMagicCards(e));
  const shown = new Set();
  const sections = [];
  const add = (title, lines) => { if (lines.length) sections.push('', title, ...lines); return lines.length; };
  let highlights = 0;

  const watched = all.filter((e) => isWatched(feedback, keyOf('cex', e.boxId)));
  watched.forEach((e) => shown.add(e));
  highlights += add('**👀 A acompanhar**', watched.map((e) => cexLine('👀 ', e, prices.get(String(e.boxId)))));
  highlights += add('**🔥 Alertas de preço**', (events.dealAlerts ?? []).filter((a) => !isCut(a)).slice(0, 5)
    .map((a) => `🔥 ${clip(a.boxName ?? a.title, 60)} [${a.platform ?? '?'}] — **${euro(a.currentPrice ?? a.sellPrice)}** ${link(a.cexUrl ?? a.url)}${report('cex', a.boxId)}`));

  const open = all.filter((e) => !shown.has(e) && !isJapanese(e.boxName));
  const arriving = (e) => ['NEW_ONLINE', 'RESTOCK', 'SELL_PRICE_DROP'].includes(e.type);
  const wished = open.filter((e) => (arriving(e) || e.type === 'OUT_OF_STOCK') && wishlistMatch(wishlist, e.boxName, e.platform))
    .filter((e) => e.type === 'OUT_OF_STOCK' || underCeiling(wishlistMatch(wishlist, e.boxName, e.platform), e.currentPrice ?? prices.get(String(e.boxId))?.sell))
    .sort((a, b) => CEX_ORDER.indexOf(a.type) - CEX_ORDER.indexOf(b.type)).slice(0, MAX_WISHLIST);
  wished.forEach((e) => shown.add(e));
  highlights += add('**🎯 Da tua Wishlist**', wished.map((e) => cexLine('🎯 ', e, prices.get(String(e.boxId)))));
  const zelda = open.filter((e) => !shown.has(e) && arriving(e) && /\bzelda\b/.test(plain(e.boxName))).slice(0, MAX_PRIORITY_LOTS);
  zelda.forEach((e) => shown.add(e));
  highlights += add('**⭐ Alvos prioritários**', zelda.map((e) => cexLine('⭐ ', e, prices.get(String(e.boxId)))));

  const header = `${SOURCES.cex.label} · ${time(events.meta.generatedAt)} — ${all.length} mudanças no catálogo`;
  const rest = all.filter((e) => !shown.has(e));
  const counts = CEX_ORDER.map((type) => [type, rest.filter((e) => e.type === type).length]).filter(([, n]) => n > 0);
  const totals = counts.length ? `${highlights ? 'Resto' : 'Sem destaque'}: ${counts.map(([type, n]) => `${CEX_LABELS[type]} ${n}`).join(' · ')}` : null;
  if (!highlights) return [`${header}, nada em destaque ✅`, ...(totals ? [totals] : [])].join('\n');
  return [`${header} · ${highlights} em destaque`, ...sections, ...(totals ? ['', totals] : [])].join('\n');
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

/** Stored valuations by listing key (data/cex-review.json); read-only, public listing data. */
export function reviewIndex(review) {
  return new Map((review?.items ?? []).filter((item) => item?.source && item?.id != null).map((item) => [keyOf(item.source, item.id), item]));
}

export async function buildDigest({ source, root, runStartedAt, wishlist = [], feedback = new Map() }) {
  const reviews = source === 'cex' ? new Map() : reviewIndex(await readJson(root, 'data/cex-review.json'));
  if (source === 'vinted') {
    return buildVintedDigest({ delta: await readJson(root, 'data/fresh-delta-vinted.json'), shortlist: await readJson(root, 'data/deal-shortlist.json'),
      priceDrops: await readJson(root, 'data/vinted-price-drops.json'), runStartedAt, wishlist, feedback, reviews });
  }
  if (source === 'olx') {
    return buildOlxDigest({ candidates: await readJson(root, 'data/olx-candidates.json'), shortlist: await readJson(root, 'data/deal-shortlist.json'),
      priceDrops: await readJson(root, 'data/olx-price-drops.json'), runStartedAt, wishlist, feedback, reviews });
  }
  if (source === 'cex') {
    return buildCexDigest({ events: await readJson(root, 'data/cex-catalog-events.json'), catalog: await readJson(root, 'data/reference/cex-pt-catalog.json'),
      runStartedAt, wishlist, feedback });
  }
  return null;
}

// With one explanation line per listing (#30) a digest can pass Discord's 2 000 characters:
// it is split at section boundaries into at most MAX_MESSAGES messages; the last is trimmed.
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
  if (!content) { console.log(`No fresh ${source} output for the run started at ${runStartedAt}; nothing sent.`); return; }
  if (process.env.DIGEST_DRY_RUN === 'true') { console.log(splitDiscord(content).join('\n───\n')); return; }
  const status = await sendDigest({ webhookUrl: process.env.DISCORD_SHADOW_WEBHOOK_URL, content });
  console.log(`Discord digest for ${source}: HTTP ${status}, ${splitDiscord(content).length} message(s), ${content.length} characters.`);
  if (status < 200 || status >= 300) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
