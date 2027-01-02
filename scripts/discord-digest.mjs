// Discord digest: one short message after a Vinted, OLX or CeX run that found something
// from the Wishlist, followed by the owner or very cheap (#40); silent otherwise.
// Replaces the owner's external ChatGPT summary task. Deterministic, no AI, no state:
// every section only uses what that run produced, so nothing is re-posted later.
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readRetroHubTargets } from '../vendor/collection/hunter-target-read.mjs';
import { consoleVerdict, searchedConsoles } from './listing-console.mjs';
import { isCutListing, isJapanese, isPackagingOnly } from './listing-cut.mjs';
import { isReproduction, listingAuthenticity } from './listing-text-signals.mjs';
import { normalize as normalizeListing } from './targets/vinted-text.mjs';
import { obviousNoise } from './triage.mjs';
import { qualityRejectReason } from './olx-quality-filter.mjs';
import { loadCexReference } from './wishlist-price-reference.mjs';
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
/** The Collection may write «Sony PlayStation 2». */
export const consoleKey = (platform) => platformKey(platform) ?? platformKey(String(platform ?? '').replace(/^\s*sony\s+/i, ''));
// A lone F, V or X is part of the name: «Mega Man» is not «Mega Man V», «Project Zero» is not «F-Zero».
const titleTokens = (title) => normalize(title).split(' ').filter((t) => t && !STOPWORDS.has(t) && (t.length >= 2 || /[\dfvx]/.test(t)));

// The owner asked for no Magic: The Gathering alerts (02/12). General searches can still
// catch a card lot, so the digest drops them too.
const MAGIC_CARDS = /magic\s*:?\s*the\s+gathering|\bmtg\b|\bcartas?\s+(de\s+)?magic\b|\bmagic\s+cards?\b/i;
export function isMagicCards(item) {
  return item?.platform === 'Magic Bulk' || MAGIC_CARDS.test(String(item?.title ?? item?.boxName ?? ''));
}

export function compileWishlist(targets = []) {
  return targets.map((t) => ({ title: t.title, platform: consoleKey(t.platform), platformName: t.platform, tokens: titleTokens(t.title), priority: t.priority, ceilingEur: t.ceilingEur }))
    .filter((t) => t.tokens.length > 0);
}

// A number right after the whole title names another game: «Dino Crisis 2» is not the wanted «Dino Crisis».
// Only when every mention has one, so a lot with both games still counts, and not when it counts things («2 discos»).
const SERIES_NUMBER = /^(?:[2-9]|ii|iii|iv|v|vi|vii|viii|ix)$/;
const COUNTED = /^(?:cds?|dvds?|dis[ckq]\w*|dischi|jo[ug]\w*|jeux|juegos|giochi|games|players?|spelers?|spieler|manettes?|comandos?|mandos?|controllers?)$/;
export function isOtherNumber(wanted, title) {
  const words = normalize(title).split(' ');
  const own = normalize(wanted).replace(/^(?:the|a) /, '').split(' ');
  const ends = words.flatMap((_, at) => (own.every((word, index) => words[at + index] === word) ? [at + own.length] : []));
  return own[0] !== '' && ends.length > 0 && ends.every((end) => SERIES_NUMBER.test(words[end] ?? '') && !COUNTED.test(words[end + 1] ?? ''));
}

/** The title names the game only to say it is not there: «Metal Slug X PS1 (no tombi, no suikoden)». */
const DENIED = new Set(['no', 'not', 'nao', 'sem', 'sin', 'sans', 'senza', 'ohne', 'geen', 'zonder', 'pas']);
function isDenied(words, tokens) {
  const mentions = words.flatMap((word, at) => (word === tokens[0] ? [at] : []));
  return mentions.length > 0 && mentions.every((at) => DENIED.has(words[at - 1]));
}

/** «gran turismo - air land battle - ddr 2» is not Gran Turismo 2: the number must come near the word before it. */
function isScattered(words, tokens) {
  return tokens.some((token, index) => index > 0 && (token === 'v' || SERIES_NUMBER.test(token))
    && !words.some((word, at) => word === token && words.slice(Math.max(0, at - 4), at).includes(tokens[index - 1])));
}

// Wishlist only: releases the owner does not collect and things that share a game's name.
const OTHER_RELEASE = /\bntsc\b|\bmario story\b|\brockman\b|\bhoshi no kirby\b|\bsuper famicom\b/;
const GAME_AND_WATCH = /\bgame (?:and |e |et |y |n )?watch\b/;
// Limited Run reissues and merchandising of old games; on Switch they are ordinary games.
const REISSUE = /\blimited run\b/;
function isOtherProduct(target, text) {
  return (OTHER_RELEASE.test(text) && !/\bpal\b/.test(text)) || (GAME_AND_WATCH.test(text) && !/\bwatch\b/.test(normalize(target.title)))
    || (REISSUE.test(text) && target.platform !== 'switch');
}

/** Conservative: every significant word of the Wishlist title must appear, no other number of the series, and platforms must agree when both are known. */
export function wishlistMatch(wishlist, title, platform) {
  if (!wishlist?.length) return null;
  const text = normalize(title);
  const list = text.split(' ');
  const words = new Set(list);
  const listingPlatform = platformKey(platform);
  return wishlist.find((t) => t.tokens.every((token) => words.has(token)) && !(t.platform && listingPlatform && t.platform !== listingPlatform)
    && !isOtherNumber(t.title, title) && !isDenied(list, t.tokens) && !isScattered(list, t.tokens) && !isOtherProduct(t, text)) ?? null;
}

/** 'hit' | 'confirm' (title does not name the console) | null */
export function judgeListing(target, item) {
  const title = String(item?.title ?? '');
  const price = Number(item?.price);
  if (!item?.id || !title || !Number.isFinite(price) || price <= 0 || (item.currency && item.currency !== 'EUR')) return null;
  if (target.ceilingEur != null && price > Number(target.ceilingEur)) return null;
  if (!wishlistMatch([target], title, null)) return null;
  if (isCutListing(title) || isMagicCards(item) || obviousNoise(normalizeListing(title))) return null;
  if (/^\s*(?:compro|procuro|troco)\b/i.test(title)) return null;
  const verdict = consoleVerdict(target, title);
  return verdict === 'confirmed' ? 'hit' : verdict === 'unknown' ? 'confirm' : null;
}

// --- Wishlist games the usual path does not show (#61, #63) -------------------------------
// The triage drops these listings, because the console cannot be proved. For a Wishlist game they are
// kept when the listing text names its console, or when a search for that console found them; in the
// second case the line says «por confirmar». A title or description naming only another console never passes.
// Stricter than the usual match, because less is known: «Max Payne 2» is not the wanted «Max Payne».
const NOT_THE_GAME = /\bporta[- ]?chaves\b|^\s*(?:manettes?|comandos?|controllers?|amiibos?)\b/i;
const sequelNumbers = (text) => normalize(String(text ?? '').replace(/\b\d+\s*\/\s*10\b/g, ' ')).split(' ').filter((word) => /^(?:[2-9]|ii|iii|iv|vi|vii|viii|ix)$/.test(word));
const otherSequel = (target, title) => { const own = new Set(sequelNumbers(target.title)); return sequelNumbers(title).some((number) => !own.has(number)); };
const UNCONFIRMED_ONLY = 'Supported platform not confirmed from listing content';

/** `items`: { id, title, price, currency, url, description?, searches, unopened? }. `unopened` (#63): no other path reads it, so a title that names the console counts too. */
export function wishlistWithoutConsole(wishlist, items) {
  const found = [];
  for (const item of items) {
    if (NOT_THE_GAME.test(item.title) || isReproduction(item.title, item.description)) continue;
    const searched = searchedConsoles(item.searches);
    let best = null;
    for (const match of wishlist ?? []) {
      if (!match.platform) continue;
      const judged = judgeListing(match, item);
      if (judged === 'hit' && item.unopened) { best = { item, match, confirmed: true }; break; }
      if (judged !== 'confirm' || otherSequel(match, item.title)) continue;
      const verdict = consoleVerdict(match, `${item.title}\n${item.description ?? ''}`);
      if (verdict === 'confirmed') { best = { item, match, confirmed: true }; break; }
      if (verdict === 'unknown' && !best && searched.has(match.platform)) best = { item, match, confirmed: false };
    }
    if (best) found.push(best);
  }
  return found;
}

/** New Vinted listings of the run that the triage left out of the fresh delta. */
export function vintedLeftOut(raw, delta, runStartedAt) {
  if (!isFresh(raw?.meta?.generatedAt, runStartedAt)) return [];
  const published = new Set((delta?.items ?? []).map((item) => String(item.listingId)));
  return (raw.items ?? []).filter((item) => item?.id && !published.has(String(item.id)))
    .map((item) => ({ source: 'vinted', id: item.id, title: item.title, price: item.price, currency: item.currency, url: item.url, searches: item.searchMatches }));
}

// Since #63 an OLX card is compared with the Wishlist in the run that finds it, so opening it later is not news.
// The cards found before that had a pass of their own (#65).
/** OLX opens a listing again every few hours. True only the first time the digest can know about it. */
export function isFirstOlxSight(id, queue, seen, runStartedAt) {
  const started = Date.parse(runStartedAt);
  const eligible = Date.parse(seen?.ids?.[id]?.firstSeenAt ?? '');
  if (eligible < started) return false;
  const met = Date.parse(queue?.timings?.[id]?.firstDirectObservedAt ?? '');
  return !Number.isFinite(met) || met >= started;
}

/** Listings the usual path does not show: opened ones without a proved console, and cards still waiting to be opened. */
export function olxLeftOut(candidates, queue, seen, runStartedAt) {
  const started = Date.parse(runStartedAt);
  const row = (item, unopened) => ({ source: 'olx', id: item.id, title: item.title, description: item.description ?? '', price: item.effectivePrice ?? item.price, currency: item.currency, url: item.url, searches: (item.searchMatches ?? []).map((match) => match.query), unopened });
  const read = (candidates?.items ?? []).filter((item) => !item.detailError);
  const handled = new Set(read.map((item) => String(item.id)));
  const first = (item) => isFirstOlxSight(item.id, queue, seen, runStartedAt);
  const opened = read.filter((item) => item.platform === 'Unconfirmed' && Date.parse(item.fetchedAt ?? '') >= started
    && (item.rejectReasons ?? []).every((reason) => reason === UNCONFIRMED_ONLY)
    // Never in olx-seen.json, so without a first date it cannot be called new.
    && queue?.timings?.[item.id]?.firstDirectObservedAt && first(item));
  const waiting = Object.values(queue?.entries ?? {}).filter((entry) => Date.parse(entry.firstDiscoveredAt ?? '') >= started
    && !handled.has(String(entry.id)) && first(entry) && !qualityRejectReason(entry));
  return [...opened.map((item) => row(item, false)), ...waiting.map((entry) => row(entry, true))];
}

// --- Opening the page of a very cheap Vinted listing (#80) ----------------------------------
// Vinted searches give only the title, and what gives a reproduction away is in the description.
// Opened before the alert when the price is at most half of CeX's; a page that cannot be read changes nothing.
export const MAX_PAGES = 8;
const PAGES_DEADLINE_MS = 3 * 60_000;
const CHEAP_SHARE = 0.5;
const CARTRIDGE = new Set(['gb', 'gbc', 'gba', 'ds', 'nes', 'snes', 'n64']);

/** The page says it is a reproduction, Japanese or for another console. Naming no console is fine. */
export const contradictedByDetail = (target, detail) => {
  const text = `${detail?.title ?? ''}\n${detail?.description ?? ''}`;
  return isJapanese(text) || isReproduction(detail?.title, detail?.description) || !['confirmed', 'unknown'].includes(consoleVerdict(target, text));
};

/** A cheap cartridge whose seller never says it is original deserves a look before buying. */
const originNote = (item, match) => {
  if (!item.page || !CARTRIDGE.has(match.platform)) return '';
  return { unstated: ' · ⚠️ não diz ser original', uncertain: ' · ⚠️ pode ser reprodução' }[listingAuthenticity(item.title, item.description).status] ?? '';
};

/** `pages`: id → { title, description } read from the listing's page. */
const withPage = (pages) => (item) => {
  const page = pages?.get(String(item.id));
  return page ? { ...item, description: page.description ?? '', page } : item;
};
const pageAgrees = ({ item, match }) => !item.page || !contradictedByDetail(match, item.page);

/** Opens the pages, cheapest against CeX first. Returns what could be read, and counts for the log. */
export async function readCheapPages(rows, { createProvider, budget = MAX_PAGES, deadlineMs = PAGES_DEADLINE_MS }) {
  const wanted = [...new Map(rows.map((row) => [String(row.item.id), row])).values()].sort((a, b) => a.share - b.share);
  const pages = new Map();
  const meta = { wanted: wanted.length, read: 0, failed: 0 };
  if (!wanted.length) return { pages, meta };
  const provider = createProvider({ budget });
  let expired = false;
  let timer;
  const deadline = new Promise((resolve) => { timer = setTimeout(() => { expired = true; resolve(); }, deadlineMs); });
  const readAll = async () => {
    for (const { item } of wanted.slice(0, budget)) {
      if (expired) return;
      try {
        const page = await provider.fetch({ url: item.url });
        if (expired) return;
        pages.set(String(item.id), page);
        meta.read += 1;
      } catch (error) {
        meta.failed += 1;
        // A block or a missing browser will not get better within the run; a removed listing is only itself.
        if (![404, 410].includes(Number(error?.status))) return;
      }
    }
  };
  // The digest never waits for a stuck browser.
  await Promise.race([readAll(), deadline]);
  clearTimeout(timer);
  await Promise.race([Promise.resolve(provider.close?.()).catch(() => {}), new Promise((resolve) => { setTimeout(resolve, 10_000).unref(); })]);
  return { pages, meta };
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
//   🎯 Wishlist games at or below the owner's ceiling, or the CeX price without one (and their price drops);
//   🔥 CeX catalog alerts with a BUY verdict (very cheap against the reference).
// Very cheap Vinted/OLX listings (🔥 Strong Deal / GRANDA BLAST) keep arriving as the instant
// alert (discord-natural-alerts.mjs) and are not repeated here.
// A run with nothing on that list sends no message at all (QUIET_WHEN_EMPTY).
export const QUIET_WHEN_EMPTY = true;
const UNCONFIRMED_NOTE = ' por confirmar';
const MAX_WISHLIST = 8;
const MAX_WATCHED = 5;
const MAX_CEX_DEALS = 3;

const isCut = (item) => isMagicCards(item) || isCutListing(item?.title ?? item?.boxName);
const underCeiling = (match, price) => match.ceilingEur == null || (Number.isFinite(Number(price)) && Number(price) <= Number(match.ceilingEur));
// Vinted/OLX: the owner's ceiling rules; without one, what CeX charges for the game (22/12). A game CeX
// does not list is still shown, and says so. Without the catalog (`reference` null) nothing is hidden.
function priceCheck(match, item, price, reference) {
  if (match.ceilingEur != null || !reference) return { ok: underCeiling(match, price), note: ceilingNote(match) };
  const cex = reference(match, item.title, item.description);
  if (cex == null) return { ok: true, note: ' (sem preço CeX)' };
  return { ok: Number.isFinite(Number(price)) && Number(price) <= cex, note: ` (CeX ${euro(cex)})`, share: Number(price) / cex };
}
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

/** Matches within the price limit, certain ones first, then the cheapest. */
function affordableRows(wishlist, items, reference) {
  return wishlistWithoutConsole(wishlist, items)
    .map((row) => ({ ...row, check: priceCheck(row.match, row.item, row.item.price, reference) }))
    .filter((row) => row.check.ok)
    .sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || Number(a.item.price) - Number(b.item.price));
}

const leftOutLine = ({ item, match, confirmed, check }) => `🎯 ${titleLink(item.title, item.url)}${confirmed ? ` [${match.platformName}]` : ''} — **${euro(item.price)}**${check.note}${originNote(item, match)}${confirmed ? '' : ` · ${match.platformName}${UNCONFIRMED_NOTE}`}`;

/** False for an accessory or another number of the series: «every word of the title» lets those through. */
export const looksLikeTheGame = (target, title) => !NOT_THE_GAME.test(title) && !otherSequel(target, title);

/** Very cheap Wishlist games found by name (#46). Not in the Ofertas page: no «reportar» link. `rows`: { item, platformName, cex } */
export function buildNameSearchMessage({ source, at, rows }) {
  if (!rows.length) return '';
  const lines = [...rows].sort((a, b) => a.item.price / a.cex - b.item.price / b.cex)
    .map(({ item, platformName, cex }) => `🎯 ${titleLink(item.title, item.url)} [${platformName}] — **${euro(item.price)}** (CeX ${euro(cex)})`);
  return [`${SOURCES[source].label} · ${time(at)} — ${rows.length} da wishlist, muito ${rows.length === 1 ? 'barato' : 'baratos'}`, ...lines].join('\n');
}

/** Shared Vinted/OLX layout. `items` are this run's new listings, already normalised. */
function listingDigest({ label, at, items, priceDrops, source, runStartedAt, wishlist, feedback, reference, leftOut = [], onCheap = null }) {
  // First pass only: what is cheap enough for its page to be read before the alert.
  const noteCheap = (rows) => {
    for (const { item, check } of rows) if (onCheap && check.share <= CHEAP_SHARE) onCheap({ item, share: check.share });
    return rows;
  };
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
  const wished = noteCheap(open.filter((item) => !shown.has(String(item.id)) && !item.repeated)
    .map((item) => ({ item, match: wishlistMatch(wishlist, item.title, item.platform) }))
    .filter((w) => w.match && pageAgrees(w))
    .map((w) => ({ ...w, check: priceCheck(w.match, w.item, w.item.price, reference) }))
    .filter((w) => w.check.ok))
    .sort((a, b) => Number(a.item.price) - Number(b.item.price))
    .slice(0, MAX_WISHLIST);
  for (const { item, match, check } of wished) {
    shown.add(String(item.id));
    lines.push(`🎯 ${titleLink(item.title, item.url)}${platformTag(item.platform)} — **${euro(item.price)}**${check.note}${originNote(item, match)}${report(source, item.id)}`);
  }
  counts.wishlist = wished.length;

  // After the certain ones, so they never take their place. Not in the Ofertas page: no «reportar» link.
  const withoutConsole = noteCheap(affordableRows(wishlist, leftOut.filter((item) => !shown.has(String(item.id)) && !isHidden(feedback, keyOf(source, item.id))), reference).filter(pageAgrees))
    .slice(0, MAX_WISHLIST - counts.wishlist);
  for (const row of withoutConsole) {
    shown.add(String(row.item.id));
    lines.push(leftOutLine(row));
  }
  counts.wishlist += withoutConsole.length;

  // Price drops only for a Wishlist game under the ceiling or a listing the owner follows.
  if (isFresh(priceDrops?.meta?.generatedAt, runStartedAt)) {
    for (const d of priceDrops.items ?? []) {
      const id = String(d.id ?? d.listingId ?? '');
      const key = keyOf(source, id);
      if (!id || shown.has(id) || isHidden(feedback, key) || isCut(d)) continue;
      const price = d.price ?? d.currentPrice;
      const match = wishlistMatch(wishlist, d.title, d.platform);
      const follow = isWatched(feedback, key);
      const check = match && !follow ? priceCheck(match, d, price, reference) : null;
      if (!follow && !check?.ok) continue;
      if (counts.wishlist + counts.watched >= MAX_WISHLIST + MAX_WATCHED) break;
      shown.add(id);
      lines.push(`${follow ? '👀' : '🎯'} 📉 ${titleLink(d.title, d.url)}${platformTag(d.platform)} — ${euro(d.previousPrice ?? d.oldPrice)} → **${euro(price)}**${follow ? '' : check.note}${report(source, id)}`);
      if (follow) counts.watched += 1; else counts.wishlist += 1;
    }
  }
  return finish(label, at, counts, lines);
}

/** The new Vinted listings of a fresh delta, as the digest sees them (before owner decisions). */
export function vintedDeltaItems(delta) {
  return (delta?.items ?? []).filter((item) => item?.changeType === 'new' && !isMagicCards(item))
    .map((item) => ({ source: 'vinted', id: item.listingId, title: item.title, platform: item.platform ?? null, price: item.price, url: item.url, currency: item.currency ?? 'EUR',
      category: item.category ?? null, confidence: item.confidence ?? null,
      isBundle: Boolean(item.isBundle) || /\bbundle\b/i.test(item.category ?? '') }));
}

// --- Digests per source ------------------------------------------------------------------------
export function buildVintedDigest({ delta, raw = null, priceDrops, runStartedAt, wishlist = [], feedback = new Map(), reference = null, pages = null, onCheap = null }) {
  if (!isFresh(delta?.meta?.generatedAt, runStartedAt)) return null;
  const items = vintedDeltaItems(delta).filter((item) => !isHidden(feedback, keyOf('vinted', item.id))).map(withPage(pages));
  return listingDigest({ label: SOURCES.vinted.label, at: time(delta.meta.generatedAt), items, priceDrops, source: 'vinted', runStartedAt, wishlist, feedback, reference,
    leftOut: vintedLeftOut(raw, delta, runStartedAt).map(withPage(pages)), onCheap });
}

export function buildOlxDigest({ candidates, queue = null, seen = null, priceDrops, runStartedAt, wishlist = [], feedback = new Map(), reference = null }) {
  if (!isFresh(candidates?.meta?.generatedAt, runStartedAt)) return null;
  // A listing opened in this run and not rejected. Most were opened before: `repeated` keeps them out of 🎯, not of 👀.
  const started = Date.parse(runStartedAt);
  const items = (candidates.items ?? []).filter((item) => Date.parse(item?.fetchedAt ?? '') >= started
    && !String(item?.verdict ?? '').startsWith('REJECT') && !isHidden(feedback, keyOf('olx', item.id)) && !isMagicCards(item))
    .map((item) => ({ source: 'olx', id: item.id, title: item.title, description: item.description ?? '', platform: item.platform ?? null, price: item.effectivePrice ?? item.price, url: item.url,
      repeated: Boolean(seen) && !isFirstOlxSight(item.id, queue, seen, runStartedAt) }));
  return listingDigest({ label: SOURCES.olx.label, at: time(candidates.meta.generatedAt), items, priceDrops, source: 'olx', runStartedAt, wishlist, feedback, reference,
    leftOut: olxLeftOut(candidates, queue, seen, runStartedAt) });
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

export async function buildDigest({ source, root, runStartedAt, wishlist = [], feedback = new Map(), createProvider = null }) {
  const reference = source !== 'cex' && wishlist.length ? await loadCexReference(path.join(root, 'data/reference/cex-pt-catalog.json')) : null;
  if (source === 'vinted') {
    const input = { delta: await readJson(root, 'data/fresh-delta-vinted.json'), raw: await readJson(root, 'data/new.json'),
      priceDrops: await readJson(root, 'data/vinted-price-drops.json'), runStartedAt, wishlist, feedback, reference };
    const cheap = [];
    const first = buildVintedDigest({ ...input, onCheap: (row) => cheap.push(row) });
    if (!first || !createProvider || !cheap.length) return first;
    try {
      const { pages, meta } = await readCheapPages(cheap, { createProvider });
      console.log(`Very cheap listings: ${meta.wanted}, pages read: ${meta.read}, failed: ${meta.failed}.`); // counts only
      return buildVintedDigest({ ...input, pages });
    } catch { console.log('Very cheap listings: pages not read; alerts sent from the titles.'); return first; }
  }
  if (source === 'olx') {
    return buildOlxDigest({ candidates: await readJson(root, 'data/olx-candidates.json'),
      queue: await readJson(root, 'data/olx-review-queue.json'), seen: await readJson(root, 'data/olx-seen.json'),
      priceDrops: await readJson(root, 'data/olx-price-drops.json'), runStartedAt, wishlist, feedback, reference });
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

/** False when the producer run skipped its search job because another run covered the slot: the fresh
 *  data is then the other run's, which sends its own digest (#72). Any doubt counts as searched. */
export async function producerSearched({ repository, runId, token, apiUrl = 'https://api.github.com', fetcher = fetch }) {
  if (!repository || !runId || !token) return true;
  try {
    const response = await fetcher(`${apiUrl}/repos/${repository}/actions/runs/${runId}/jobs`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10_000),
    });
    if (response.status !== 200) return true;
    const { jobs } = await response.json();
    return !(Array.isArray(jobs) && jobs.some((job) => job?.conclusion === 'skipped'));
  } catch { return true; }
}

async function main([command, ...args]) {
  if (command !== 'run') throw new Error('usage: discord-digest.mjs run <workflow name> <run started at ISO>');
  const [workflowName, runStartedAt] = args;
  const source = sourceForWorkflow(workflowName);
  if (!source) { console.log(`No digest for workflow "${workflowName}".`); return; }
  const searched = await producerSearched({
    repository: process.env.GITHUB_REPOSITORY, runId: process.env.PRODUCER_RUN_ID, token: process.env.GH_TOKEN, apiUrl: process.env.GITHUB_API_URL,
  });
  if (!searched) { console.log(`This ${source} run did not search: another run covered it; nothing sent.`); return; }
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
  const createProvider = source === 'vinted' ? (await import('./vinted-detail-provider.mjs')).createVintedDetailProvider : null;
  const content = await buildDigest({ source, root: process.cwd(), runStartedAt, wishlist, feedback, createProvider });
  if (content === null) { console.log(`No fresh ${source} output for the run started at ${runStartedAt}; nothing sent.`); return; }
  if (!content) { console.log(`Nothing from the Wishlist, followed or very cheap in this ${source} run; nothing sent.`); return; }
  if (process.env.DIGEST_DRY_RUN === 'true') { console.log(splitDiscord(content).join('\n───\n')); return; }
  const status = await sendDigest({ webhookUrl: process.env.DISCORD_SHADOW_WEBHOOK_URL, content });
  console.log(`Discord digest for ${source}: HTTP ${status}, ${splitDiscord(content).length} message(s), ${content.length} characters, ${content.split(UNCONFIRMED_NOTE).length - 1} with the console to confirm.`);
  if (status < 200 || status >= 300) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
