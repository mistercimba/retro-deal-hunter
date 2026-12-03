// Discord digest: one short message after each successful Vinted, OLX or CeX run.
// Replaces the owner's external ChatGPT summary task. Deterministic, no AI, no state:
// every section only uses what that run produced, so nothing is re-posted later.
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readRetroHubTargets } from '../vendor/collection/hunter-target-read.mjs';

export const DISCORD_LIMIT = 2000;
const TOP_LISTINGS = 8;
const TOP_CEX_LINES = 12;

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
const link = (url) => `<${url}>`; // angle brackets suppress Discord link previews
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

const star = (wishlist, title, platform) => (wishlistMatch(wishlist, title, platform) ? '⭐ ' : '');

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

function dealLines(shortlist, source, wishlist, feedback) {
  return (shortlist?.items ?? [])
    .filter((item) => item?.source === source && Array.isArray(item?.notification?.deltas) && item.notification.deltas.length > 0 && !isHidden(feedback, keyOf(source, item.id)) && !isMagicCards(item))
    .map((item) => `${isWatched(feedback, keyOf(source, item.id)) ? '👀 ' : ''}${star(wishlist, item.title, item.platform)}${item.class} — ${clip(item.title, 70)} — **${euro(item.askPrice)}** (ref. ${euro(item.conservativeReferenceEur)}) ${link(item.url)}`);
}

export function buildVintedDigest({ delta, shortlist, priceDrops, runStartedAt, wishlist = [], feedback = new Map() }) {
  if (!isFresh(delta?.meta?.generatedAt, runStartedAt)) return null;
  const all = (delta.items ?? []).filter((item) => item?.changeType === 'new' && !isHidden(feedback, keyOf('vinted', item.listingId)) && !isMagicCards(item));
  const watched = all.filter((item) => isWatched(feedback, keyOf('vinted', item.listingId)));
  const items = all.filter((item) => !watched.includes(item));
  const lines = [`${SOURCES.vinted.label} · ${time(delta.meta.generatedAt)} — ${all.length} anúncios novos`];
  if (watched.length) lines.push('', '**👀 A acompanhar**', ...watched.map((item) => `👀 [${item.platform ?? '?'}] ${clip(item.title, 60)} — **${euro(item.price)}** ${link(item.url)}`));
  const deals = isFresh(shortlist?.meta?.generatedAt, runStartedAt) ? dealLines(shortlist, 'vinted', wishlist, feedback) : [];
  if (deals.length) lines.push('', '**Negócios**', ...deals);
  const drops = dropLines(priceDrops, 'vinted', runStartedAt, feedback);
  if (drops.length) lines.push('', '**Descidas de preço**', ...drops);
  const wished = items.filter((item) => wishlistMatch(wishlist, item.title, item.platform));
  if (wished.length) lines.push('', '**⭐ Da tua Wishlist**', ...wished.slice(0, TOP_LISTINGS).map((item) => `⭐ [${item.platform ?? '?'}] ${clip(item.title, 60)} — **${euro(item.price)}** ${link(item.url)}`));
  const top = items.filter((item) => !wished.includes(item)).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0)).slice(0, TOP_LISTINGS)
    .map((item) => `• [${item.platform ?? item.category ?? '?'}] ${clip(item.title, 60)} — **${euro(item.price)}** ${link(item.url)}`);
  if (top.length) lines.push('', '**Mais relevantes**', ...top);
  return lines.join('\n');
}

export function buildOlxDigest({ candidates, shortlist, priceDrops, runStartedAt, wishlist = [], feedback = new Map() }) {
  if (!isFresh(candidates?.meta?.generatedAt, runStartedAt)) return null;
  // OLX has no reliable publication date; a listing detailed during this run and not rejected is "new here".
  const started = Date.parse(runStartedAt);
  const analysed = (candidates.items ?? []).filter((item) => Date.parse(item?.fetchedAt ?? '') >= started
    && !String(item?.verdict ?? '').startsWith('REJECT') && (item.priority ?? 0) > 0 && !isHidden(feedback, keyOf('olx', item.id)) && !isMagicCards(item));
  const watched = analysed.filter((item) => isWatched(feedback, keyOf('olx', item.id)));
  const fresh = analysed.filter((item) => !watched.includes(item));
  const lines = [`${SOURCES.olx.label} · ${time(candidates.meta.generatedAt)} — ${analysed.length} anúncios analisados e não rejeitados nesta execução`];
  if (watched.length) lines.push('', '**👀 A acompanhar**', ...watched.map((item) => `👀 [${item.platform ?? '?'}] ${clip(item.title, 60)} — **${euro(item.effectivePrice ?? item.price)}** ${link(item.url)}`));
  const deals = isFresh(shortlist?.meta?.generatedAt, runStartedAt) ? dealLines(shortlist, 'olx', wishlist, feedback) : [];
  if (deals.length) lines.push('', '**Negócios**', ...deals);
  const drops = dropLines(priceDrops, 'olx', runStartedAt, feedback);
  if (drops.length) lines.push('', '**Descidas de preço**', ...drops);
  const wished = fresh.filter((item) => wishlistMatch(wishlist, item.title, item.platform));
  if (wished.length) lines.push('', '**⭐ Da tua Wishlist**', ...wished.slice(0, TOP_LISTINGS).map((item) => `⭐ [${item.platform ?? '?'}] ${clip(item.title, 60)} — **${euro(item.effectivePrice ?? item.price)}** ${link(item.url)}`));
  const top = fresh.filter((item) => !wished.includes(item)).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0)).slice(0, TOP_LISTINGS)
    .map((item) => `• [${item.platform ?? '?'}] ${clip(item.title, 60)} — **${euro(item.effectivePrice ?? item.price)}** ${link(item.url)}`);
  if (top.length) lines.push('', '**Mais relevantes**', ...top);
  return lines.join('\n');
}

function dropLines(priceDrops, source, runStartedAt, feedback) {
  if (!isFresh(priceDrops?.meta?.generatedAt, runStartedAt)) return [];
  return (priceDrops.items ?? []).filter((d) => !isHidden(feedback, keyOf(source, d.id ?? d.listingId)) && !isMagicCards(d)).slice(0, 5)
    .map((d) => `${isWatched(feedback, keyOf(source, d.id ?? d.listingId)) ? '👀 ' : ''}📉 ${clip(d.title, 60)} — ${euro(d.previousPrice ?? d.oldPrice)} → **${euro(d.price ?? d.currentPrice)}** ${link(d.url)}`);
}

const CEX_LABELS = Object.freeze({
  NEW_ONLINE: '🆕 Entrou', RESTOCK: '🔁 Voltou ao stock', OUT_OF_STOCK: '✅ Vendido / esgotou',
  SELL_PRICE_DROP: '📉 Desceu', CASH_PRICE_INCREASE: '💶 Paga mais em dinheiro', VOUCHER_PRICE_INCREASE: '🎟️ Paga mais em vale',
});
const CEX_ORDER = ['NEW_ONLINE', 'RESTOCK', 'SELL_PRICE_DROP', 'OUT_OF_STOCK', 'CASH_PRICE_INCREASE', 'VOUCHER_PRICE_INCREASE'];

export function buildCexDigest({ events, runStartedAt, wishlist = [], feedback = new Map() }) {
  if (!isFresh(events?.meta?.generatedAt, runStartedAt) || events.meta.status !== 'ok' || events.meta.bootstrap) return null;
  const all = (events.events ?? []).filter((e) => !isHidden(feedback, keyOf('cex', e.boxId)));
  const watchedCex = all.filter((e) => isWatched(feedback, keyOf('cex', e.boxId)));
  const counts = CEX_ORDER.map((type) => [type, all.filter((e) => e.type === type).length]).filter(([, n]) => n > 0);
  const lines = [`${SOURCES.cex.label} · ${time(events.meta.generatedAt)} — ${all.length} mudanças no catálogo`];
  if (counts.length) lines.push(counts.map(([type, n]) => `${CEX_LABELS[type]}: ${n}`).join(' · '));
  const alerts = (events.dealAlerts ?? []).slice(0, 5).map((a) => `🔥 ${clip(a.boxName ?? a.title, 60)} [${a.platform ?? '?'}] — **${euro(a.currentPrice ?? a.sellPrice)}** ${link(a.cexUrl ?? a.url)}`);
  if (watchedCex.length) lines.push('', '**👀 A acompanhar**', ...watchedCex.map((e) => `👀 ${CEX_LABELS[e.type] ?? e.type}: ${clip(e.boxName, 55)} [${e.platform ?? '?'}] **${euro(e.currentPrice ?? e.sellPrice)}** ${link(e.cexUrl)}`));
  if (alerts.length) lines.push('', '**Alertas de preço**', ...alerts);
  const wished = all.filter((e) => !watchedCex.includes(e) && ['NEW_ONLINE', 'RESTOCK', 'SELL_PRICE_DROP'].includes(e.type) && wishlistMatch(wishlist, e.boxName, e.platform));
  if (wished.length) lines.push('', '**⭐ Da tua Wishlist**', ...wished.slice(0, TOP_CEX_LINES).map((e) => `⭐ ${CEX_LABELS[e.type]}: ${clip(e.boxName, 55)} [${e.platform ?? '?'}] **${euro(e.currentPrice ?? e.sellPrice)}** ${link(e.cexUrl)}`));
  const detail = all.filter((e) => !wished.includes(e) && !watchedCex.includes(e)).sort((a, b) => CEX_ORDER.indexOf(a.type) - CEX_ORDER.indexOf(b.type)).slice(0, TOP_CEX_LINES).map((e) => {
    const price = e.type === 'SELL_PRICE_DROP' ? ` ${euro(e.previousPrice)} → **${euro(e.currentPrice)}**`
      : e.currentPrice != null ? ` **${euro(e.currentPrice)}**` : '';
    return `${CEX_LABELS[e.type] ?? e.type}: ${clip(e.boxName, 55)} [${e.platform ?? '?'}]${price} ${link(e.cexUrl)}`;
  });
  if (detail.length) lines.push('', ...detail);
  return lines.join('\n');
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
    return buildVintedDigest({ delta: await readJson(root, 'data/fresh-delta-vinted.json'), shortlist: await readJson(root, 'data/deal-shortlist.json'),
      priceDrops: await readJson(root, 'data/vinted-price-drops.json'), runStartedAt, wishlist, feedback });
  }
  if (source === 'olx') {
    return buildOlxDigest({ candidates: await readJson(root, 'data/olx-candidates.json'), shortlist: await readJson(root, 'data/deal-shortlist.json'),
      priceDrops: await readJson(root, 'data/olx-price-drops.json'), runStartedAt, wishlist, feedback });
  }
  if (source === 'cex') return buildCexDigest({ events: await readJson(root, 'data/cex-catalog-events.json'), runStartedAt, wishlist, feedback });
  return null;
}

export async function sendDigest({ webhookUrl, content, fetcher = fetch }) {
  if (!/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(webhookUrl ?? '')) throw new Error('Discord webhook is not configured');
  // One attempt, no retry: a duplicate digest is worse than a missing one.
  const response = await fetcher(`${webhookUrl}?wait=true`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ content: fitDiscord(content), allowed_mentions: { parse: [] }, flags: 4 }),
  });
  return response.status;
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
  if (process.env.DIGEST_DRY_RUN === 'true') { console.log(fitDiscord(content)); return; }
  const status = await sendDigest({ webhookUrl: process.env.DISCORD_SHADOW_WEBHOOK_URL, content });
  console.log(`Discord digest for ${source}: HTTP ${status}, ${fitDiscord(content).length} characters.`);
  if (status < 200 || status >= 300) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
