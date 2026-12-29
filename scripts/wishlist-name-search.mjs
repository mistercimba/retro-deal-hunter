// Wishlist search by game name (#46). After a counting week the owner chose (29/12) to be told
// only about the very cheap ones the console searches never met; the rest is counted.
//
// Privacy contract (this repository, its Action logs and its caches are public):
//   - the Wishlist lives in memory only;
//   - logs carry counts, never a title, query, listing or raw error (browser errors contain the search URL);
//   - the saved state carries only keyed fingerprints (HMAC with a private secret), flags and dates;
//   - titles and links go only to the owner's Discord channel.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readRetroHubTargets } from '../vendor/collection/hunter-target-read.mjs';
import { buildNameSearchMessage, compileFeedback, compileWishlist, consoleKey, judgeListing, looksLikeTheGame, readFeedbackDecisions, sendDigest, sourceForWorkflow } from './discord-digest.mjs';
import { consoleVerdict, consolesIn } from './listing-console.mjs';
import { isJapanese } from './listing-cut.mjs';
import { isReproduction } from './listing-text-signals.mjs';
import { loadCexReference } from './wishlist-price-reference.mjs';

export { consolesIn, judgeListing };

// Owner decision 29/12: at most half the CeX price, and at least 10 € saved.
export const VERY_CHEAP = Object.freeze({ maxShare: 0.5, minSavingEur: 10 });
export const MAX_ALERTS_PER_RUN = 8;
const MAX_ALERT_CHECKS = 8;
// With no saved state every old listing looks new, so a game's first search stays silent for this long.
const BASELINE_DAYS = 3;
const KEEP_DAYS = 30;
export const LIMITS = Object.freeze({
  // names per run, listing pages opened per run to confirm the console, minimum minutes between runs
  vinted: { names: 10, details: 6, minGapMinutes: 45 },
  olx: { names: 12, details: 8, minGapMinutes: 120 },
});
const DAY_MS = 86_400_000;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const VINTED_GAMES_CATALOG = ['3002'];
const PAUSE_MS = 1_500;
const MAX_CONSECUTIVE_FAILURES = 3;
// 2: games without a ceiling are searched too; version 1 searched nothing, so the week starts again.
// 3: the CeX price depends on the state the listing claims, as in the Discord digest.
const STATE_VERSION = 3;
const HIDDEN = new Set(['ignored', 'notInterested', 'rejected', 'sold', 'acquired']);

// --- Fingerprints and state ----------------------------------------------------------------
export function createFingerprint(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('fingerprint secret unavailable');
  const key = crypto.createHmac('sha256', secret).update('wishlist-name-search/v1').digest();
  return (kind, value) => crypto.createHmac('sha256', key).update(`${kind}\n${value}`).digest('hex').slice(0, 24);
}

export function normalizeState(value, now) {
  if (value?.version !== STATE_VERSION || !Number.isFinite(Date.parse(value.startedAt))) {
    return { version: STATE_VERSION, startedAt: new Date(now).toISOString(), lastRunAt: {}, searched: { vinted: {}, olx: {} }, found: {}, totals: {} };
  }
  return value;
}

/** Forgets listings no search has returned for a month, so the state does not grow for ever. */
export function pruneFound(state, now) {
  const oldest = dayOf(now - KEEP_DAYS * DAY_MS);
  for (const [id, row] of Object.entries(state.found)) if ((row.last ?? row.day) < oldest) delete state.found[id];
}

export function ranRecently(state, source, now) {
  const last = Date.parse(state.lastRunAt?.[source] ?? '');
  return Number.isFinite(last) && now - last < LIMITS[source].minGapMinutes * 60_000;
}

// --- Choosing names ------------------------------------------------------------------------
/** A console is required to tell a game apart; a ceiling is not (on 22/12 no Wishlist game had one). */
export function searchableTargets(targets, fingerprint) {
  const usable = [];
  const skipped = { unknownConsole: 0 };
  let withCeiling = 0;
  for (const target of targets) {
    const platform = consoleKey(target.platform);
    const [compiled] = compileWishlist([target]);
    if (!platform || !compiled) { skipped.unknownConsole += 1; continue; }
    if (target.ceilingEur != null) withCeiling += 1;
    usable.push({ ...compiled, platform, id: fingerprint('target', target.key), query: searchText(target.title) });
  }
  return { usable, skipped, withCeiling };
}

export function searchText(title) {
  const text = String(title ?? '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/[^\p{L}\p{N}'’&.]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return text || String(title ?? '').trim();
}

export const isPriority = (target) => /^(grail|alta|high|p1)$/i.test(String(target.priority ?? '').trim());

/** Longest wait first; a priority game waits half as long. Never-searched games come first. */
export function selectTargets(targets, searched, limit, now) {
  return targets.map((target) => {
    const last = Date.parse(searched?.[target.id] ?? '');
    const wait = Number.isFinite(last) ? (now - last) * (isPriority(target) ? 2 : 1) : Infinity;
    return { target, wait };
  }).sort((a, b) => (a.wait === b.wait ? 0 : b.wait - a.wait)
    || Number(isPriority(b.target)) - Number(isPriority(a.target))
    || a.target.id.localeCompare(b.target.id))
    .slice(0, limit).map((row) => row.target);
}

// --- Judging a listing ---------------------------------------------------------------------
export const confirmedByDetail = (target, detail) => {
  const text = `${detail?.title ?? ''}\n${detail?.description ?? ''}`;
  return !isJapanese(text) && !isReproduction(detail?.title, detail?.description) && consoleVerdict(target, text) === 'confirmed';
};

/** Unlike `confirmedByDetail`, a page that names no console is fine: the title already did. */
export const contradictedByDetail = (target, detail) => {
  const text = `${detail?.title ?? ''}\n${detail?.description ?? ''}`;
  return isJapanese(text) || isReproduction(detail?.title, detail?.description) || !['confirmed', 'unknown'].includes(consoleVerdict(target, text));
};

// --- Price reference -----------------------------------------------------------------------
/** 'ceiling' (the owner's own), else against CeX: 'below' | 'above' | 'unknown'. */
export function priceBand(target, price, reference) {
  if (target.ceilingEur != null) return 'ceiling';
  if (reference == null) return 'unknown';
  return Number(price) <= reference ? 'below' : 'above';
}
const GOOD_BANDS = new Set(['ceiling', 'below']);

export const isVeryCheap = (price, cex) => Number(price) > 0 && Number(cex) > 0
  && Number(price) <= cex * VERY_CHEAP.maxShare && cex - Number(price) >= VERY_CHEAP.minSavingEur;

// --- One run -------------------------------------------------------------------------------
/**
 * `provider`: { search(query) → items, detail(item) → {title, description}, close() }.
 * `consoleSeen(id)`: whether the console searches have already met this listing.
 */
export async function runNameSearch({ source, targets, state, provider, fingerprint, consoleSeen, referenceFor = () => null, feedback = new Map(), now, pause = defaultPause }) {
  const limits = LIMITS[source];
  const day = dayOf(now);
  const baseline = now - Date.parse(state.startedAt) < BASELINE_DAYS * DAY_MS;
  const run = { searched: 0, empty: 0, failed: 0, blocked: false, listings: 0, details: 0, detailFailed: 0, unconfirmed: 0, fresh: 0, escaped: 0, escapedGood: 0, lines: 0, linesGood: 0, checks: 0, rejected: 0, alerts: [] };
  const linesFor = new Set();
  const goodLinesFor = new Set();
  let failuresInARow = 0;

  for (const target of selectTargets(targets, state.searched[source], limits.names, now)) {
    if (run.searched + run.failed > 0) await pause();
    let items;
    try {
      items = await provider.search(target.query);
    } catch (error) {
      run.failed += 1;
      failuresInARow += 1;
      if ([403, 429].includes(Number(error?.status))) run.blocked = true;
      if (run.blocked || failuresInARow >= MAX_CONSECUTIVE_FAILURES) break;
      continue;
    }
    failuresInARow = 0;
    run.searched += 1;
    run.listings += items.length;
    if (items.length === 0) run.empty += 1;
    const silent = baseline && !state.searched[source][target.id];
    state.searched[source][target.id] = new Date(now).toISOString();
    const cheap = [];

    // Cheapest first, so the pages opened to confirm the console go to the best prices.
    for (const item of [...items].sort((a, b) => Number(a.price) - Number(b.price))) {
      const verdict = judgeListing(target, item);
      if (!verdict || HIDDEN.has(feedback.get(`${source}:${item.id}`))) continue;
      const id = fingerprint(`listing:${source}`, item.id);
      if (state.found[id]) { state.found[id].last = day; continue; }
      let description = '';
      if (verdict === 'confirm') {
        // Not remembered when the console stays unknown or the budget ends: a later round may confirm it.
        if (run.details >= limits.details) { run.unconfirmed += 1; continue; }
        run.details += 1;
        await pause();
        let detail = null;
        try { detail = await provider.detail(item); } catch { run.detailFailed += 1; }
        if (!detail || !confirmedByDetail(target, detail)) { run.unconfirmed += 1; continue; }
        description = detail.description ?? '';
      }
      run.fresh += 1;
      const unseen = !consoleSeen(String(item.id));
      // Until #61 (22/12) a listing the console searches met, but whose title hides the console, never reached the digest.
      // Still counted, so the week stays comparable; the summary also gives the never-met ones alone.
      const escaped = unseen || verdict === 'confirm';
      const cex = referenceFor(target, item.title, description);
      const band = priceBand(target, item.price, cex);
      if (escaped) {
        run.escaped += 1;
        linesFor.add(target.id);
        if (GOOD_BANDS.has(band)) { run.escapedGood += 1; goodLinesFor.add(target.id); }
      }
      state.found[id] = { source, day, target: target.id, unseen, noConsole: verdict === 'confirm', band };
      // A listing the console searches met already has its own way to Discord.
      if (unseen && !silent && isVeryCheap(item.price, cex) && looksLikeTheGame(target, item.title)) cheap.push({ id, item, cex, opened: verdict === 'confirm' });
    }

    // One line per game: the cheapest whose page does not contradict the title (reproduction, Japanese, other state).
    for (const row of cheap) {
      if (run.alerts.length >= MAX_ALERTS_PER_RUN) break;
      let { cex } = row;
      if (!row.opened && run.checks < MAX_ALERT_CHECKS) {
        run.checks += 1;
        await pause();
        let detail = null;
        try { detail = await provider.detail(row.item); } catch { run.detailFailed += 1; }
        if (detail) {
          if (contradictedByDetail(target, detail)) { run.rejected += 1; continue; }
          cex = referenceFor(target, row.item.title, detail.description ?? '');
          if (!isVeryCheap(row.item.price, cex)) { run.rejected += 1; continue; }
        }
      }
      state.found[row.id].alerted = true;
      run.alerts.push({ item: row.item, platformName: target.platformName, cex });
      break;
    }
  }
  run.lines = linesFor.size;
  run.linesGood = goodLinesFor.size;
  const total = state.totals[source] ??= { runs: 0, searched: 0, failed: 0, blockedRuns: 0, lines: 0, linesGood: 0 };
  total.runs += 1;
  total.searched += run.searched;
  total.failed += run.failed;
  total.blockedRuns += run.blocked ? 1 : 0;
  total.lines += run.lines;
  total.linesGood += run.linesGood;
  total.alerts = { ...total.alerts, [day]: (total.alerts?.[day] ?? 0) + run.alerts.length };
  state.lastRunAt[source] = new Date(now).toISOString();
  return run;
}

const defaultPause = () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS));

/** Counts only. */
export function summaryLines(state, targetCount) {
  const lines = [`Counting since ${state.startedAt.slice(0, 10)}; listings not seen for ${KEEP_DAYS} days are forgotten.`];
  for (const source of ['vinted', 'olx']) {
    const total = state.totals[source];
    if (!total) continue;
    const found = Object.values(state.found).filter((row) => row.source === source);
    const escaped = found.filter((row) => row.unseen || row.noConsole);
    const games = new Set(escaped.map((row) => row.target)).size;
    lines.push(`${source} total: ${total.runs} runs, ${total.searched} searches, ${total.failed} failed, ${total.blockedRuns} blocked runs, ${Object.keys(state.searched[source]).length}/${targetCount} games covered.`);
    const band = (name) => escaped.filter((row) => row.band === name).length;
    lines.push(`${source} total: ${found.length} listings match the Wishlist; ${escaped.length} missed by the console searches (${escaped.filter((row) => row.unseen).length} never met, ${escaped.filter((row) => row.noConsole).length} without the console in the title), ${games} games.`);
    lines.push(`${source} missed by price: ${band('ceiling')} within the owner's ceiling, ${band('below')} at or below the CeX price, ${band('above')} above it, ${band('unknown')} without a CeX price.`);
    const never = (name) => escaped.filter((row) => row.unseen && row.band === name).length;
    lines.push(`${source} never met by price: ${never('ceiling')} within the owner's ceiling, ${never('below')} at or below the CeX price, ${never('above')} above it, ${never('unknown')} without a CeX price.`);
    lines.push(`${source} alerts per day: ${Object.entries(total.alerts ?? {}).slice(-14).map(([day, count]) => `${day}=${count}`).join(' ') || 'none yet'}`);
    const days = [...new Set(escaped.map((row) => row.day))].sort();
    if (days.length) lines.push(`${source} missed per day: ${days.slice(-14).map((day) => `${day}=${escaped.filter((row) => row.day === day).length}`).join(' ')}`);
  }
  return lines;
}

// --- Marketplace access --------------------------------------------------------------------
/** A catalogue page that loaded normally but lists nothing is an empty result, not a failure. */
export function isEmptyVintedResult(error) {
  const page = error?.vintedBrowserValidation;
  return Boolean(page) && Number(error.status) === 200 && page.blockedBy.length === 0 && page.itemLinkCount === 0 && page.bytes >= 5_000;
}

async function vintedProvider() {
  const browser = await import('./vinted-direct-browser.mjs');
  const session = await browser.openVintedDirectSession();
  return {
    async search(query) {
      try {
        const result = await browser.fetchVintedCatalogDirect({ session, query, catalogIds: VINTED_GAMES_CATALOG });
        return result.items.map((item) => ({ id: item.id, title: item.title, url: item.url, price: item.price.amount, currency: item.price.currency }));
      } catch (error) {
        if (isEmptyVintedResult(error)) return [];
        throw error;
      }
    },
    async detail(item) { return (await browser.fetchVintedItemDirect({ session, url: item.url })).item; },
    close: () => session.close(),
  };
}

async function olxProvider() {
  const [{ extractOlxDetail, extractOlxDiscoveries }, { fetchOlxText }, { closeSharedOlxPlaywrightSession }] = await Promise.all([
    import('./search-olx.mjs'), import('./olx-fetch-client.mjs'), import('./olx-playwright-fetch.mjs')]);
  const options = { maxAttempts: 2, timeoutMs: 30_000 };
  return {
    async search(query) {
      const url = new URL('https://www.olx.pt/ads/');
      url.searchParams.set('q', query);
      url.searchParams.set('search[order]', 'created_at:desc');
      return extractOlxDiscoveries(await fetchOlxText(url.toString(), options));
    },
    async detail(item) { return extractOlxDetail(await fetchOlxText(item.url, options), item); },
    close: () => closeSharedOlxPlaywrightSession(),
  };
}

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}

async function consoleSeenReader(source) {
  if (source === 'vinted') {
    const seen = new Set((await readJson('data/seen.json', [])).map(String));
    if (!seen.size) throw new Error('no history');
    return Object.assign((id) => seen.has(id), { ids: [...seen] });
  }
  const ids = (await readJson('data/olx-seen.json', {})).ids ?? {};
  if (!Object.keys(ids).length) throw new Error('no history');
  return Object.assign((id) => Object.hasOwn(ids, id), { ids: Object.keys(ids) });
}

export function metLater(state, source, ids, fingerprint) {
  if (!Object.values(state.found).some((row) => row.alerted && row.source === source)) return 0;
  return ids.filter((id) => state.found[fingerprint(`listing:${source}`, String(id))]?.alerted).length;
}

async function main([workflowName, statePath]) {
  const source = sourceForWorkflow(workflowName);
  if (!LIMITS[source] || !statePath) { console.log('Usage: wishlist-name-search.mjs <Vinted or OLX workflow name> <state file>'); process.exitCode = 1; return; }
  const now = Date.now();
  const state = normalizeState(await readJson(statePath, null), now);
  pruneFound(state, now);
  if (ranRecently(state, source, now)) { console.log(`Skipped: a ${source} name search already ran in the last ${LIMITS[source].minGapMinutes} minutes.`); return; }
  const token = process.env.RETRO_HUB_TARGETS_READ_TOKEN;
  const read = await readRetroHubTargets({ token });
  if (read.status !== 'ok') { console.log(`Wishlist read: ${read.status} (${read.reason}); nothing searched.`); process.exitCode = 1; return; }
  const fingerprint = createFingerprint(token);
  const { usable, skipped, withCeiling } = searchableTargets(read.projection.targets, fingerprint);
  console.log(`Wishlist read: ok, ${read.projection.targets.length} games; ${usable.length} searchable (${withCeiling} with a ceiling), ${skipped.unknownConsole} without a known console.`);
  const decisions = await readFeedbackDecisions({ token });
  const feedback = decisions.status === 'ok' ? decisions.feedback : compileFeedback();
  const consoleSeen = await consoleSeenReader(source);

  const referenceFor = await loadCexReference();
  if (!referenceFor) throw new Error('no CeX catalog');

  const provider = source === 'vinted' ? await vintedProvider() : await olxProvider();
  let run;
  try {
    run = await runNameSearch({ source, targets: usable, state, provider, fingerprint, consoleSeen, referenceFor, feedback, now });
  } finally { await provider.close().catch(() => {}); }
  await fs.mkdir(path.dirname(statePath), { recursive: true });
  await fs.writeFile(statePath, JSON.stringify(state));
  console.log(`${source} run: ${run.searched} searched (${run.empty} empty), ${run.failed} failed${run.blocked ? ', BLOCKED and stopped' : ''}; ${run.listings} listings read, ${run.details} opened to confirm the console (${run.detailFailed} failed), ${run.unconfirmed} left unconfirmed.`);
  console.log(`${source} run: ${run.fresh} new matching listings, ${run.escaped} missed by the console searches, ${run.escapedGood} of those within the ceiling or the CeX price.`);
  console.log(`${source} run: ${run.alerts.length} very cheap (at most half the CeX price, 10 € saved); ${run.checks} pages opened to check them, ${run.rejected} rejected.`);
  // Known duplicate risk: a listing alerted here can be met by the console searches later. Counted to see if it matters.
  console.log(`${source} alerted listings the console searches met later: ${metLater(state, source, consoleSeen.ids, fingerprint)}.`);
  summaryLines(state, usable.length).forEach((line) => console.log(line));
  if (run.searched === 0 && run.failed > 0) process.exitCode = 1;
  // After the state is on disk: a repeated alert is worse than a missing one.
  const message = buildNameSearchMessage({ source, at: new Date(now).toISOString(), rows: run.alerts });
  if (message) {
    const status = await sendDigest({ webhookUrl: process.env.DISCORD_SHADOW_WEBHOOK_URL, content: message });
    console.log(`Discord: HTTP ${status}, ${run.alerts.length} line(s).`);
    if (status < 200 || status >= 300) process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // Never print an error: browser and fetch errors contain the search URL, and with it the game.
  const fail = () => { console.error('Wishlist name search failed; details withheld because this log is public.'); process.exit(1); };
  process.on('uncaughtException', fail);
  process.on('unhandledRejection', fail);
  main(process.argv.slice(2)).catch(fail);
}
