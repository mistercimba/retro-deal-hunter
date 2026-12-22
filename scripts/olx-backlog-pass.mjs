// One-off pass (#65, asked by the owner on 22/12): compares the OLX listings that were already waiting in the
// queue with the Wishlist, opens only the matches to see whether they are still for sale, and sends one list.
// Privacy as in the digest: the Wishlist stays in memory and the log carries counts only, never an error text.
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { readRetroHubTargets } from '../vendor/collection/hunter-target-read.mjs';
import { affordableRows, compileWishlist, leftOutLine, OLX_CARDS_SINCE, readFeedbackDecisions, sendDigest } from './discord-digest.mjs';
import { qualityRejectReason } from './olx-quality-filter.mjs';
import { loadCexReference } from './wishlist-price-reference.mjs';

export const MAX_PAGES = 200;
const PAUSE_MS = 1_500;
const MAX_FAILURES_IN_A_ROW = 5;
const LINES_PER_MESSAGE = 8;
export const MAX_LINES = 40;
const HIDDEN = new Set(['ignored', 'notInterested', 'rejected', 'sold', 'acquired']);

const row = (entry) => ({ source: 'olx', id: entry.id, title: entry.title, description: entry.description ?? '', price: entry.price, currency: entry.currency, url: entry.url,
  searches: (entry.searchMatches ?? []).map((match) => match.query), unopened: true });

/** Waiting cards never compared before, whose title and price fit the Wishlist. Latest seen on OLX first. */
export function backlogMatches({ queue, seen, wishlist, reference, feedback = new Map() }) {
  const entries = Object.values(queue?.entries ?? {}).filter((entry) => entry?.title && entry.url
    && Date.parse(entry.firstDiscoveredAt) < Date.parse(OLX_CARDS_SINCE) && !seen?.ids?.[entry.id]
    && !HIDDEN.has(feedback.get(`olx:${entry.id}`)) && !qualityRejectReason(entry));
  const lastSeen = new Map(entries.map((entry) => [entry.id, String(entry.lastDiscoveredAt)]));
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return affordableRows(wishlist, entries.map(row), reference)
    .sort((a, b) => lastSeen.get(b.item.id).localeCompare(lastSeen.get(a.item.id)))
    .map(({ item }) => byId.get(item.id));
}

/** The page of a listing that is gone has no price; a sold one says so. */
export const isForSale = (detail) => Number(detail?.price) > 0 && !/SoldOut|OutOfStock|Discontinued/i.test(String(detail.availability ?? ''));

export async function openMatches({ matches, open, wishlist, reference, pause = () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS)) }) {
  const count = { matches: matches.length, opened: 0, gone: 0, failed: 0, dropped: 0, stopped: false };
  const live = [];
  let failures = 0;
  for (const entry of matches.slice(0, MAX_PAGES)) {
    if (count.opened + count.failed + count.gone > 0) await pause();
    let detail;
    try { detail = await open(entry); } catch (error) {
      if ([404, 410].includes(Number(error?.status))) { count.gone += 1; failures = 0; continue; }
      count.failed += 1;
      failures += 1;
      if ([403, 429].includes(Number(error?.status)) || failures >= MAX_FAILURES_IN_A_ROW) { count.stopped = true; break; }
      continue;
    }
    failures = 0;
    count.opened += 1;
    if (!isForSale(detail)) { count.gone += 1; continue; }
    const current = { ...entry, title: detail.title || entry.title, description: detail.description, price: detail.price, currency: detail.currency };
    if (qualityRejectReason(current)) { count.dropped += 1; continue; }
    live.push(row(current));
  }
  const rows = affordableRows(wishlist, live, reference);
  count.dropped += live.length - rows.length;
  return { rows, count };
}

/** All of them, or the furthest below the price limit when there are too many for one sitting. */
export function pickRows(rows, reference) {
  if (rows.length <= MAX_LINES) return rows;
  const share = ({ item, match }) => Number(item.price) / (match.ceilingEur ?? reference(match, item.title, item.description) ?? Infinity) || 1;
  return [...rows].sort((a, b) => share(a) - share(b)).slice(0, MAX_LINES);
}

export function backlogMessages(rows, total = rows.length) {
  const messages = [];
  for (let i = 0; i < rows.length; i += LINES_PER_MESSAGE) messages.push(rows.slice(i, i + LINES_PER_MESSAGE).map(leftOutLine).join('\n'));
  if (messages.length) messages[0] = `🟢 **OLX** · anúncios que estavam na fila — ${total} da wishlist ainda à venda${total > rows.length ? ` (os ${rows.length} mais baratos face à CeX)` : ''}\n${messages[0]}`;
  return messages;
}

async function main() {
  const token = process.env.RETRO_HUB_TARGETS_READ_TOKEN;
  const [read, decisions] = [await readRetroHubTargets({ token }), await readFeedbackDecisions({ token })];
  const reference = await loadCexReference('data/reference/cex-pt-catalog.json');
  if (read.status !== 'ok' || decisions.status !== 'ok' || !reference) throw new Error('inputs');
  const wishlist = compileWishlist(read.projection.targets);
  const json = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
  const matches = backlogMatches({ queue: await json('data/olx-review-queue.json'), seen: await json('data/olx-seen.json'), wishlist, reference, feedback: decisions.feedback });
  console.log(`Backlog: ${matches.length} waiting listings fit the Wishlist (${wishlist.length} targets).`);
  const [{ extractOlxDetail }, { fetchOlxText }, { closeSharedOlxPlaywrightSession }] = await Promise.all([
    import('./search-olx.mjs'), import('./olx-fetch-client.mjs'), import('./olx-playwright-fetch.mjs')]);
  let result;
  try {
    result = await openMatches({ matches, wishlist, reference, open: async (entry) => extractOlxDetail(await fetchOlxText(entry.url, { maxAttempts: 2, timeoutMs: 30_000 }), entry) });
  } finally { await closeSharedOlxPlaywrightSession(); }
  const { rows, count } = result;
  console.log(`Backlog: ${JSON.stringify(count)}, ${rows.length} to show (${rows.filter((r) => !r.confirmed).length} with the console to confirm).`);
  if (process.env.SEND !== 'true') { console.log('Count only: nothing sent.'); return; }
  let sent = 0;
  for (const content of backlogMessages(pickRows(rows, reference), rows.length)) {
    const status = await sendDigest({ webhookUrl: process.env.DISCORD_SHADOW_WEBHOOK_URL, content });
    if (status < 200 || status >= 300) { console.log(`Discord HTTP ${status} after ${sent} message(s).`); process.exitCode = 1; return; }
    sent += 1;
  }
  console.log(`Sent ${sent} message(s).`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(() => { console.error('Backlog pass failed (details withheld: public log).'); process.exitCode = 1; });
}
