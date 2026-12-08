import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeGeneration } from './atomic-write.mjs';
import { normalizeFeedbackState } from './feedback-state.mjs';
import { acceptOlxResult, filterSearchesByFeedback, pruneOlxSeenState } from './feedback-integration.mjs';
import { fetchOlxText } from './olx-fetch-client.mjs';
import { identifyOlxTarget } from './olx-quality-filter.mjs';
import { selectOlxSearches } from './olx-search-rotation.mjs';
import { inferOlxTargetFromText, isMagicBulkText, queryTermOverlap } from './olx-discovery-evidence.mjs';
import { analyzeOlxListingPhotos, createOlxListingEvidence, olxEvidenceFingerprint, OLX_EVIDENCE_SCHEMA_VERSION, stableOlxImageUrl, visualEvidenceImpliesBundle } from './olx-listing-evidence.mjs';
import { applyPrioritizedOlxVisualEvidence } from './olx-visual-budget-policy.mjs';
import {
  bootstrapOlxReviewQueue,
  finishOlxQueueRun,
  mergeOlxDiscoveries,
  normalizeOlxReviewQueue,
  selectOlxQueueEntries,
  terminalOlxCardReason
} from './olx-review-queue.mjs';

const ROOT = process.cwd();
const CONFIG_PATH = path.join(ROOT, 'config', 'olx-searches.json');
const FEEDBACK_PATH = path.join(ROOT, 'config', 'feedback.json');
const DATA_DIR = path.join(ROOT, 'data');
const CANDIDATES_JSON = path.join(DATA_DIR, 'olx-candidates.json');
const CANDIDATES_MD = path.join(DATA_DIR, 'olx-candidates.md');
const NEW_JSON = path.join(DATA_DIR, 'olx-new-review.json');
const NEW_MD = path.join(DATA_DIR, 'olx-new-review.md');
const SEEN_PATH = path.join(DATA_DIR, 'olx-seen.json');
const CACHE_PATH = path.join(DATA_DIR, 'olx-detail-cache.json');
const REVIEW_QUEUE_PATH = path.join(DATA_DIR, 'olx-review-queue.json');
const GENERATION_MANIFEST_PATH = path.join(DATA_DIR, 'search-olx-generation.json');

const TRIAGE_VERSION = 4;
const USER_AGENT = process.env.OLX_USER_AGENT || 'Mozilla/5.0 (compatible; retro-price-watch/1.0; +https://github.com/mistercimba/retro-deal-hunter)';
const SEARCH_DELAY_MS = Number(process.env.OLX_SEARCH_DELAY_MS || 700);
const DETAIL_DELAY_MS = Number(process.env.OLX_DETAIL_DELAY_MS || 900);
const DETAIL_LIMIT = Number(process.env.OLX_DETAIL_LIMIT || 60);
const DETAIL_CONCURRENCY = Math.min(3, Math.max(1, Math.trunc(Number(process.env.OLX_DETAIL_CONCURRENCY || 2)) || 2));
const DETAIL_PRIORITY_SHARE = Number(process.env.OLX_DETAIL_PRIORITY_SHARE || 0.8);
const DETAIL_AUDIT_LIMIT = Number(process.env.OLX_DETAIL_AUDIT_LIMIT || 1);
const MAX_RESULTS_PER_SEARCH = Number(process.env.OLX_MAX_RESULTS_PER_SEARCH || 40);
// Query coverage and HTTP requests are separate: reserve HTTP capacity for page depth.
const SEARCH_QUERY_LIMIT = Number(process.env.OLX_SEARCH_QUERY_LIMIT || 38);
const SEARCH_REQUEST_BUDGET = Number(process.env.OLX_SEARCH_REQUEST_BUDGET || 100);
const SEARCH_PAGE_SIZE = Number(process.env.OLX_SEARCH_PAGE_SIZE || 40);
const SEARCH_PAGE_CAP = Number(process.env.OLX_SEARCH_PAGE_CAP || 2);
const SEARCH_HIGH_VALUE_PAGE_CAP = Number(process.env.OLX_SEARCH_HIGH_VALUE_PAGE_CAP || 4);
const SEARCH_HIGH_CHURN_PAGE_CAP = Number(process.env.OLX_SEARCH_HIGH_CHURN_PAGE_CAP || 6);
const SEARCH_SEEN_STREAK = Number(process.env.OLX_SEARCH_SEEN_STREAK || 20);
const CACHE_TTL_MS = Number(process.env.OLX_CACHE_TTL_HOURS || 24) * 60 * 60 * 1000;
const VISUAL_PROVIDER_MODULE = process.env.OLX_VISUAL_PROVIDER_MODULE || '';
const VISUAL_PHASE_BUDGET_MS = Number(process.env.OLX_VISUAL_PHASE_BUDGET_MS || 180000);
const VISUAL_LISTING_BUDGET_MS = Number(process.env.OLX_VISUAL_LISTING_BUDGET_MS || 45000);
const VISUAL_MAX_IMAGES_PER_LISTING = Number(process.env.OLX_VISUAL_MAX_IMAGES_PER_LISTING || 6);

const DETAIL_GROUP_WEIGHTS = new Map([
  ['Bundle', 5],
  ['Magic Bulk', 4],
  ['Console Lead', 4],
  ['Zelda NES', 4],
  ['Zelda', 2],
  ['GameCube', 2],
  ['PS1', 2],
  ['PS2', 2],
  ['NES', 2],
  ['SNES', 2],
  ['N64', 2],
  ['Game Boy', 2],
  ['GBC', 2],
  ['GBA', 2],
  ['GBA SP', 2],
  ['DS', 2],
  ['3DS', 2],
  ['Wii', 2],
  ['Sega', 1]
]);

const CHEAP_CONSOLE_MAX = new Map([
  ['PS1', 45], ['PS2', 35], ['NES', 70], ['SNES', 80], ['N64', 70], ['GameCube', 65],
  ['Wii', 35], ['Wii U', 80], ['Game Boy', 65], ['GBC', 75], ['GBA', 75], ['GBA SP', 100],
  ['DS', 45], ['3DS', 90], ['Mega Drive', 55], ['Master System', 55], ['Mega-CD', 130],
  ['Saturn', 110], ['Dreamcast', 85]
]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function configuredOlxVisualProvider() {
  if (!VISUAL_PROVIDER_MODULE) return null;
  const specifier = VISUAL_PROVIDER_MODULE.startsWith('.') || VISUAL_PROVIDER_MODULE.startsWith('/')
    ? pathToFileURL(path.resolve(VISUAL_PROVIDER_MODULE)).href
    : VISUAL_PROVIDER_MODULE;
  const module = await import(specifier);
  const provider = module.default ?? module.visualProvider ?? module;
  if (typeof provider?.analyze !== 'function') throw new TypeError('OLX visual provider must expose analyze({ images, listingEvidence })');
  return provider;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function fetchText(url, options = {}) {
  return fetchOlxText(url, {
    ...options,
    requestOptions: {
      headers: {
        'user-agent': USER_AGENT,
        'accept-language': 'pt-PT,pt;q=0.9,en;q=0.7',
        accept: 'text/html,application/xhtml+xml'
      },
      redirect: 'follow'
    }
  });
}

export function createOlxDetailRateLimiter({
  delayMs = DETAIL_DELAY_MS,
  sleepClient = sleep,
  nowClient = Date.now
} = {}) {
  const pacingMs = Math.max(0, Number(delayMs) || 0);
  let nextStartAt = 0;
  let tail = Promise.resolve();

  return async function waitForDetailAttemptSlot() {
    const scheduled = tail.then(async () => {
      const now = Number(nowClient());
      const waitMs = Math.max(0, nextStartAt - now);
      if (waitMs > 0) await sleepClient(waitMs);
      const startedAt = Number(nowClient());
      nextStartAt = startedAt + pacingMs;
      return startedAt;
    });
    tail = scheduled.then(() => undefined, () => undefined);
    return scheduled;
  };
}

export async function fetchOlxDetails(entries, cache, {
  limit = DETAIL_LIMIT,
  concurrency = DETAIL_CONCURRENCY,
  fetchClient = fetchText,
  sleepClient = sleep,
  nowClient = Date.now,
  delayMs = DETAIL_DELAY_MS,
  visualProvider = null
} = {}) {
  const details = new Map();
  const failures = [];
  const processedIds = [];
  const results = new Array(entries.length);
  const maxConcurrency = Math.min(3, Math.max(1, Math.trunc(Number(concurrency)) || 1));
  const workerCount = Math.min(maxConcurrency, Math.max(1, entries.length));
  const waitForAttemptSlot = createOlxDetailRateLimiter({ delayMs, sleepClient, nowClient });
  let nextIndex = 0;
  let detailAttempts = 0;
  let detailSuccesses = 0;
  let detailListingsProcessed = 0;

  const runWorker = async () => {
    while (nextIndex < entries.length && detailAttempts < limit) {
      const index = nextIndex;
      nextIndex += 1;
      const direct = entries[index];
      try {
        const detail = extractOlxDetail(await fetchClient(direct.url, {
          beforeAttempt: async () => {
            if (detailAttempts >= limit) return false;
            detailAttempts += 1;
            await waitForAttemptSlot();
            return true;
          }
        }), direct);
        if (!detail.title && !detail.description && detail.price == null) {
          throw Object.assign(new Error('OLX detail response contained no listing data'), { retryable: true });
        }
        detail.listingEvidence = await analyzeOlxListingPhotos(detail.listingEvidence, visualProvider);
        results[index] = { direct, detail };
      } catch (error) {
        results[index] = {
          direct,
          failure: { id: direct.id, status: error?.status, retryable: error?.retryable, error: error.message }
        };
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

  cache.items ||= {};
  for (const result of results) {
    if (!result) continue;
    processedIds.push(result.direct.id);
    detailListingsProcessed += 1;
    if (result.detail) {
      cache.items[result.direct.id] = result.detail;
      details.set(result.direct.id, result.detail);
      detailSuccesses += 1;
    } else if (result.failure) {
      failures.push(result.failure);
    }
  }

  return {
    details,
    failures,
    processedIds,
    detailAttempts,
    detailSuccesses,
    detailFailures: failures.length,
    detailDeferred: Math.max(0, entries.length - detailListingsProcessed),
    detailConcurrency: workerCount,
    detailRateLimitMs: Math.max(0, Number(delayMs) || 0)
  };
}

function htmlDecode(value = '') {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function htmlDecodePreservingWhitespace(value = '') {
  return value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function stripTags(value = '') {
  return htmlDecode(value.replace(/<[^>]+>/g, ' '));
}

function canonicalizeOlxUrl(href) {
  try {
    const url = new URL(href, 'https://www.olx.pt');
    if (url.hostname !== 'www.olx.pt' && url.hostname !== 'olx.pt') return null;
    const match = url.pathname.match(/\/d\/anuncio\/[^?#]+?-(ID[A-Za-z0-9]+)\.html/i);
    if (!match) return null;
    return { id: match[1], url: `https://www.olx.pt${url.pathname}` };
  } catch {
    return null;
  }
}

function parseCardPrice(value = '') {
  const currency = /\$/.test(value) ? 'USD' : /£/.test(value) ? 'GBP' : /\bCHF\b/i.test(value) ? 'CHF' : 'EUR';
  const normalized = value.replace(/\s/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.');
  const match = normalized.match(/\d+(?:\.\d{1,2})?/);
  const price = match ? Number(match[0]) : NaN;
  return { price: Number.isFinite(price) ? price : null, currency };
}

function cardField(card, names) {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = card.match(new RegExp(`<[^>]+(?:data-testid|data-cy)=["'][^"']*${escaped}[^"']*["'][^>]*>([\\s\\S]*?)<\\/[^>]+>`, 'i'));
    if (match) return stripTags(match[1]);
  }
  return '';
}

function exactCardField(card, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = card.match(new RegExp(`<[^>]+(?:data-testid|data-cy)=["']${escaped}["'][^>]*>([\\s\\S]*?)<\\/[^>]+>`, 'i'));
  return match ? stripTags(match[1]) : '';
}

/** Normalize only information exposed by OLX's search-result cards. */
export function extractOlxDiscoveries(html) {
  const results = new Map();
  // OLX currently marks cards with l-card. Keeping the final whole-document
  // segment makes the fallback deliberately permissive when that shape changes.
  const segments = html.split(/(?=<[^>]+data-cy=["']l-card["'])/i);
  for (const segment of segments) {
    const card = segment.split(/(?=<[^>]+data-cy=["']l-card["'])/i)[0];
    for (const match of card.matchAll(/href=(?:"([^"]+)"|'([^']+)')/gi)) {
      const parsed = canonicalizeOlxUrl(match[1] || match[2]);
      if (!parsed || results.has(parsed.id)) continue;
      const title = cardField(card, ['ad-title', 'title']) || stripTags((card.match(/<h[234][^>]*>([\s\S]*?)<\/h[234]>/i) || [])[1] || '');
      const priceText = cardField(card, ['ad-price', 'price']);
      const context = cardField(card, ['location-date', 'location']) || cardField(card, ['category-location', 'category']);
      const separator = context.match(/^(.+?)\s+(?:-|·|\|)\s+(.+)$/);
      const publicationSignal = exactCardField(card, 'date') || exactCardField(card, 'published') || separator?.[2] || '';
      const category = cardField(card, ['category']);
      const location = exactCardField(card, 'location') || separator?.[1] || (category ? '' : context);
      results.set(parsed.id, {
        ...parsed,
        ...(title && { title }),
        ...(priceText && parseCardPrice(priceText)),
        ...(category && { category }),
        ...(location && { location }),
        ...(publicationSignal && { publicationSignal })
      });
    }
  }
  return [...results.values()];
}

function queryPageCap(search, { pageCap, highValuePageCap, highChurnPageCap }) {
  if (Number.isFinite(Number(search.pageCap))) return Math.max(1, Number(search.pageCap));
  if (search.highChurn || Number(search.churn) > 1) return highChurnPageCap;
  if (Number(search.priority) >= 120) return highValuePageCap;
  return pageCap;
}

/** Fetch bounded, newest-first result pages and expose why every query stopped. */
export async function fetchOlxSearchPages(searches, {
  baseUrl = 'https://www.olx.pt/ads/',
  seenIds = {},
  fetchClient = fetchText,
  sleepClient = sleep,
  delayMs = SEARCH_DELAY_MS,
  requestBudget = SEARCH_REQUEST_BUDGET,
  pageSize = SEARCH_PAGE_SIZE,
  seenStreakLimit = SEARCH_SEEN_STREAK,
  pageCap = SEARCH_PAGE_CAP,
  highValuePageCap = SEARCH_HIGH_VALUE_PAGE_CAP,
  highChurnPageCap = SEARCH_HIGH_CHURN_PAGE_CAP
} = {}) {
  const found = new Map();
  let requests = 0;
  const byDepthPriority = (a, b) =>
    Number(Boolean(b.highChurn)) - Number(Boolean(a.highChurn)) ||
    (Number(b.priority) || 0) - (Number(a.priority) || 0);
  const states = searches.map((search) => ({
    search,
    cap: queryPageCap(search, { pageCap, highValuePageCap, highChurnPageCap }),
    unique: new Set(),
    errors: [],
    pagesFetched: 0,
    seenStreak: 0,
    stopReason: null
  }));

  const fetchPage = async (state) => {
    const { search } = state;
    const url = new URL(baseUrl);
    url.searchParams.set('q', search.query);
    url.searchParams.set('search[order]', 'created_at:desc');
    url.searchParams.set('page', String(state.pagesFetched + 1));
    if (requests > 0) await sleepClient(delayMs);
    requests += 1;
    try {
      const links = extractOlxDiscoveries(await fetchClient(url.toString()));
      state.pagesFetched += 1;
      for (const link of links) {
        state.unique.add(link.id);
        if (seenIds?.[link.id]) state.seenStreak += 1;
        else state.seenStreak = 0;
        const entry = found.get(link.id) || { ...link, matches: [] };
        if (!entry.matches.some((match) => match.query === search.query)) entry.matches.push(search);
        found.set(link.id, entry);
        if (seenStreakLimit > 0 && state.seenStreak >= seenStreakLimit) break;
      }
      if (links.length < pageSize) state.stopReason = 'short-page';
      else if (seenStreakLimit > 0 && state.seenStreak >= seenStreakLimit) state.stopReason = 'seen-streak';
    } catch (error) {
      state.pagesFetched += 1;
      state.errors.push({ page: state.pagesFetched, status: error?.status, error: error.message });
      state.stopReason = 'error';
    }
  };

  for (const state of states) {
    if (requests >= requestBudget) break;
    await fetchPage(state);
  }

  while (requests < requestBudget) {
    const eligible = states
      .filter((state) => !state.stopReason && state.pagesFetched < state.cap)
      .sort((a, b) => byDepthPriority(a.search, b.search));
    if (!eligible.length) break;
    for (const state of eligible) {
      if (requests >= requestBudget) break;
      await fetchPage(state);
    }
  }

  const queries = states.map((state) => {
    const stopReason = state.stopReason || (state.pagesFetched >= state.cap ? 'page-cap' : 'request-budget');
    return {
      label: state.search.label,
      query: state.search.query,
      pageCap: state.cap,
      pagesFetched: state.pagesFetched,
      uniqueIds: state.unique.size,
      seenStreak: state.seenStreak,
      errors: state.errors,
      stopReason,
      truncated: stopReason !== 'short-page' && stopReason !== 'seen-streak'
    };
  });
  return { found, queries, requests, requestBudget, budgetExhausted: requests >= requestBudget };
}

function safeJsonParse(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function flattenLdJson(value, out = []) {
  if (!value) return out;
  if (Array.isArray(value)) {
    for (const item of value) flattenLdJson(item, out);
    return out;
  }
  if (typeof value === 'object') {
    out.push(value);
    if (value['@graph']) flattenLdJson(value['@graph'], out);
  }
  return out;
}

function extractLdJson(html) {
  const entries = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(re)) {
    const parsed = safeJsonParse(match[1].trim());
    flattenLdJson(parsed, entries);
  }
  return entries;
}

function firstMeta(html, key, attr = 'property') {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`<meta[^>]+${attr}=["']${escaped}["'][^>]+content=["']([^"']*)["'][^>]*>`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+${attr}=["']${escaped}["'][^>]*>`, 'i')
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) return htmlDecode(match[1]);
  }
  return '';
}

function collectImageUrls(value, out = [], imageContext = false) {
  if (typeof value === 'string') {
    if (imageContext && /^https?:\/\//i.test(value)) out.push(value);
  } else if (Array.isArray(value)) {
    for (const child of value) collectImageUrls(child, out, imageContext);
  } else if (value && typeof value === 'object') {
    for (const child of Object.values(value)) collectImageUrls(child, out, imageContext);
  }
  return out;
}

function listingGalleryImages(node) {
  const out = [];
  for (const key of ['images', 'photos', 'gallery', 'image']) {
    if (node && Object.hasOwn(node, key)) collectImageUrls(node[key], out, true);
  }
  return out;
}

function listingStateNodes(value, listingId, out = []) {
  if (Array.isArray(value)) for (const child of value) listingStateNodes(child, listingId, out);
  else if (value && typeof value === 'object') {
    const identity = [value.id, value.adId, value.listingId, value.url].filter(Boolean).map(String);
    if (identity.some((candidate) => candidate === listingId || candidate.includes(`-${listingId}.html`))) out.push(value);
    else for (const child of Object.values(value)) listingStateNodes(child, listingId, out);
  }
  return out;
}

export function extractOlxDetail(html, direct) {
  const ld = extractLdJson(html);
  const product = ld.find((x) => ['Product', 'Offer', 'IndividualProduct'].includes(x?.['@type'])) || {};
  const offer = product.offers || ld.find((x) => x?.['@type'] === 'Offer') || {};
  const title = product.name || firstMeta(html, 'og:title') || stripTags((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
  const description = product.description || firstMeta(html, 'og:description') || firstMeta(html, 'description', 'name');
  const structuredImages = ['image', 'images', 'photos'].flatMap((key) =>
    Object.hasOwn(product, key) ? collectImageUrls(product[key], [], true) : []);
  const pageStateImages = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)]
    .flatMap((match) => listingStateNodes(safeJsonParse(match[1].trim()), direct.id))
    .flatMap(listingGalleryImages);
  const images = [...new Map([...structuredImages, ...pageStateImages, firstMeta(html, 'og:image')]
    .filter(Boolean).map((url) => [stableOlxImageUrl(url), url])).values()];
  const image = images[0] || null;
  const rawPrice = offer.price ?? offer.lowPrice ?? product.price ?? '';
  const numericPrice = typeof rawPrice === 'number' ? rawPrice : Number(String(rawPrice).replace(',', '.').replace(/[^0-9.]/g, ''));
  const price = Number.isFinite(numericPrice) && numericPrice > 0 ? numericPrice : null;
  const currency = offer.priceCurrency || 'EUR';
  const availability = offer.availability || null;
  const locationMatch = html.match(/"location"\s*:\s*\{[^}]*"name"\s*:\s*"([^"]+)"/i);
  const location = locationMatch ? htmlDecode(locationMatch[1]) : '';
  const publishedMatch = html.match(/"(?:createdTime|created_at|createdAt|publicationDate)"\s*:\s*"([^"]+)"/i);
  const detail = {
    detailSchemaVersion: OLX_EVIDENCE_SCHEMA_VERSION,
    id: direct.id,
    url: direct.url,
    title: htmlDecode(String(title || '').replace(/\s*[-|]\s*OLX.*$/i, '')),
    description: htmlDecodePreservingWhitespace(String(description || '')),
    price,
    currency,
    image, images,
    availability,
    location,
    publishedAt: publishedMatch?.[1] || null,
    fetchedAt: new Date().toISOString()
  };
  detail.listingEvidence = createOlxListingEvidence(detail);
  return detail;
}

export function isCompleteOlxDetailCacheEntry(entry) {
  return entry?.detailSchemaVersion === OLX_EVIDENCE_SCHEMA_VERSION
    && entry?.listingEvidence?.schemaVersion === OLX_EVIDENCE_SCHEMA_VERSION
    && ['completed', 'not-configured', 'no-images', 'failed', 'deferred'].includes(entry?.listingEvidence?.visualEvidenceStatus)
    && Array.isArray(entry.images) && Array.isArray(entry.listingEvidence.images);
}

export async function refreshCachedOlxVisualEvidence(entry, visualProvider, now = Date.now()) {
  const fetchedAt = Date.parse(entry?.fetchedAt);
  if (!visualProvider || !['not-configured', 'failed', 'deferred'].includes(entry?.listingEvidence?.visualEvidenceStatus)
      || !isCompleteOlxDetailCacheEntry(entry) || !Number.isFinite(fetchedAt)
      || now - fetchedAt >= CACHE_TTL_MS) return entry;
  return { ...entry, listingEvidence: await analyzeOlxListingPhotos(entry.listingEvidence, visualProvider) };
}

export function needsOlxEvidenceReview(seenEntry, item) {
  return !seenEntry || seenEntry.triageVersion !== TRIAGE_VERSION
    || seenEntry.evidenceFingerprint !== olxEvidenceFingerprint(item?.listingEvidence);
}

export function selectOlxItemsForEvidenceReview(items, seen) {
  return items.filter((item) => needsOlxEvidenceReview(seen?.ids?.[item.id], item));
}

function contentText(item) {
  return `${item.title || ''} ${item.description || ''}`.toLowerCase();
}

export function inferPlatform(item) {
  const title = String(item.title || '').toLowerCase();
  const unsupportedTitle = /\b(?:psp|ps\s*vita|playstation\s+vita|ps[345]|playstation\s*[345]|xbox(?:\s*(?:360|one|series\s*[xs]))?|(?:jogo|game)\s+(?:de\s+)?pc)\b/.test(title);
  const supportedTitle = inferOlxTargetFromText(title);
  if (unsupportedTitle && !supportedTitle) return null;
  if (/\b(?:jogo|game)\s+(?:de\s+)?pc\b|\bpc\s+(?:game|gaming)\b/.test(title)) return null;
  return identifyOlxTarget(item, inferOlxTargetFromText).identifiedTarget;
}

export function queryIdentityEvidence(searchMatches, title, identifiedTarget) {
  return (Array.isArray(searchMatches) ? searchMatches : []).flatMap((match) => {
    const overlap = queryTermOverlap(match?.query, title);
    return overlap.length && identifiedTarget
      ? [{ label: match.label, query: match.query, overlapTerms: overlap, confidenceBonus: 5 }]
      : [];
  });
}

const IDENTIFIED_PLATFORM_PRIORITY = new Map([
  ['Magic Bulk', 125], ['GameCube', 80], ['PS1', 70], ['PS2', 70],
  ['Mega Drive', 70], ['Master System', 70], ['Mega-CD', 70], ['Saturn', 70], ['Dreamcast', 70],
  ['NES', 60], ['SNES', 60], ['N64', 60], ['Game Boy', 55], ['GBC', 55], ['GBA', 55],
  ['GBA SP', 55], ['DS', 50], ['3DS', 50], ['Wii', 45], ['Wii U', 45], ['Switch', 40], ['Zelda', 100]
]);

export function productTargetPriority({ identifiedTarget, identificationConfidence, dealType, title }, matchedQueryEvidence = []) {
  if (!identifiedTarget || !['high', 'medium'].includes(identificationConfidence)) return 0;
  let priority = identifiedTarget === 'Zelda NES' ? 150 : (IDENTIFIED_PLATFORM_PRIORITY.get(identifiedTarget) ?? 0);
  if (dealType === 'Bundle') priority = Math.max(priority, 120);
  if (dealType === 'Console lead') priority = Math.max(priority, 100);
  if (/\bzelda\b/i.test(title || '') && identifiedTarget !== 'Zelda NES') priority = Math.max(priority, 100);
  if (identificationConfidence === 'medium') priority = Math.max(0, priority - 10);
  const provenanceBonus = matchedQueryEvidence.length ? 5 : 0;
  return priority + provenanceBonus;
}

function hasBundleSignal(text) {
  return /\b(lote|lot|pack|bundle|cole[cç][aã]o|conjunto|v[aá]rios jogos|varios jogos|jogos inclu[ií]dos|games included|desocupar|\d+\s*(?:jogos|jeux|games))\b/i.test(text);
}

function isExplicitSingularGameTitle(title) {
  const normalized = String(title || '').trim();
  if (!/^(?:jogo|game|jeu)\b/i.test(normalized) || /^(?:jogos|games|jeux)\b/i.test(normalized)) return false;
  return !hasBundleSignal(normalized)
    && !/\b(?:com|with|inclui|includes?)\s+\d*\s*(?:jogos|games|jeux)\b|[+&]\s*(?:jogos|games|jeux)\b/i.test(normalized);
}

function parseEuro(value) {
  const number = Number(String(value).replace(',', '.'));
  return Number.isFinite(number) && number > 0 ? number : null;
}

function priceContext(item) {
  const text = String(item.description || '').replace(/\s+/g, ' ').trim();
  if (!text) return { bundlePrice: null, perItemPrice: null, fromPrice: null };

  const bundlePatterns = [
    /(?:pre[cç]o|valor)\s+(?:pelo|para\s+o|do)\s+(?:conjunto|lote)(?:\s+completo)?\s*[:\-]?\s*€?\s*(\d+(?:[.,]\d{1,2})?)\s*€?/i,
    /(?:conjunto|lote)(?:\s+completo)?\s*[:\-]\s*€?\s*(\d+(?:[.,]\d{1,2})?)\s*€?/i,
    /(\d+(?:[.,]\d{1,2})?)\s*€?\s+se\s+levar\s+(?:os\s+|as\s+)?(?:dois|duas|todos|todas|tudo)/i
  ];

  let bundlePrice = null;
  for (const pattern of bundlePatterns) {
    const match = text.match(pattern);
    if (match) {
      bundlePrice = parseEuro(match[1]);
      if (bundlePrice) break;
    }
  }

  const perItemMatch = text.match(/(?:€\s*)?(\d+(?:[.,]\d{1,2})?)\s*€?\s*(?:cada|por\s+jogo|por\s+carta)/i);
  const fromMatch = text.match(/(?:desde|a\s+partir\s+de)\s*€?\s*(\d+(?:[.,]\d{1,2})?)\s*€?/i);

  return {
    bundlePrice,
    perItemPrice: perItemMatch ? parseEuro(perItemMatch[1]) : null,
    fromPrice: fromMatch ? parseEuro(fromMatch[1]) : null
  };
}

function effectivePrice(item) {
  const context = priceContext(item);
  if (hasBundleSignal(contentText(item)) && context.bundlePrice) return context.bundlePrice;
  return item.price;
}

function priceNote(item) {
  const context = priceContext(item);
  if (context.bundlePrice && item.price != null && Math.abs(context.bundlePrice - item.price) > 0.01) {
    return `OLX mostra ${item.price} ${item.currency || 'EUR'}; descrição indica ${context.bundlePrice} ${item.currency || 'EUR'} pelo lote`;
  }
  if (context.perItemPrice) return `Descrição indica ${context.perItemPrice} ${item.currency || 'EUR'} cada`;
  if (context.fromPrice) return `Descrição indica preços desde ${context.fromPrice} ${item.currency || 'EUR'}`;
  return null;
}

export function looksLikeConsoleTitle(title, platform) {
  if (!platform || ['Magic Bulk', 'Zelda', 'Zelda NES'].includes(platform)) return false;
  if (/^\s*(?:jogo|game|jeu)\b/i.test(title)) return false;
  const model = /^(?:(?:nintendo|sega|sony)\s+)?(?:game\s*cube|gamecube|n64|nintendo\s*64|nes|snes|super\s+nintendo|wii(?:\s*u)?|3ds|ds|game\s*boy(?:\s*(?:color|advance(?:\s*sp)?))?|playstation\s*(?:1|2)|ps[12]|mega\s*drive|master\s*system|mega[\s-]*cd|sega\s*saturn|dreamcast)\b/i.exec(title.trim());
  if (model) {
    const tail = title.trim().slice(model[0].length).trim();
    if (!tail || /^(?:usad[ao]|desbloquead[ao]|a\s+funcionar|funcional|em\s+bom\s+estado|sem\s+jogo|com\s+comando|[+&/]\s*(?:comando|controller|cabos?))\b/i.test(tail)) return true;
    if (/^[-:]\s*\S/.test(tail)) return false;
  }

  if (/\b(comando|controller|gamepad|joystick|cabo|cable|adaptador|adapter|transformador|power supply|memory card|cart[aã]o de mem[oó]ria)\b/i.test(title)) return false;
  if (/\b(consola|console|system|sistema|slim|fat)\b/i.test(title)) return true;
  return platform === 'GBA SP';
}

function isCheapConsoleLead(item, platform) {
  const threshold = CHEAP_CONSOLE_MAX.get(platform);
  if (threshold == null || item.price == null) return false;
  return looksLikeConsoleTitle(String(item.title || ''), platform) && item.price <= threshold;
}

function isSegaPlatform(platform) {
  return ['Mega Drive', 'Master System', 'Mega-CD', 'Saturn', 'Dreamcast'].includes(platform);
}

export function dealType(item, platform) {
  if (platform === 'Magic Bulk') return 'Magic bulk';
  if (isExplicitSingularGameTitle(item.title)) return 'Single';
  if (hasBundleSignal(contentText(item))) return 'Bundle';
  if (isCheapConsoleLead(item, platform)) return 'Console lead';
  return 'Single';
}

export function shouldReject(item, platform, { visualBundle = false } = {}) {
  const text = contentText(item);
  const title = String(item.title || '').toLowerCase();
  const description = String(item.description || '').toLowerCase();
  const reasons = [];

  if (!item.deferred && !item.detailError && !platform) reasons.push('Supported platform not confirmed from listing content');
  if (/\bpsp\b/.test(text) && !/(ps1|ps2|gamecube|nes|snes|n64|game boy|gameboy|gba|gbc|\bds\b|3ds|wii|switch|mega drive|master system|mega.?cd|saturn|dreamcast|magic|mtg)/.test(text)) reasons.push('PSP excluded');
  if (/\bps3\b|playstation\s*3|\bps4\b|playstation\s*4|\bps5\b|playstation\s*5|xbox/.test(text) && !platform) reasons.push('Unsupported platform');
  if (/repro|reproduction|r[eé]plica|replica|bootleg|multicart|multi cart|cardmod/.test(text)) reasons.push('Possible reproduction/bootleg');
  if (/caixa vazia|s[oó] caixa|apenas caixa|only box|manual only|s[oó] manual|apenas manual|livreto|notice only/.test(text)) reasons.push('Not a game listing');

  if (platform === 'Magic Bulk' && !isMagicBulkText(text)) reasons.push('Magic listing is not clearly bulk/collection');

  const accessoryPattern = /\b(comando|controller|gamepad|joystick|cabo|cable|adaptador|adapter|sleeve|bolsa|case|carregador|charger|dock|zapper|amiibo|pin|poster|figura|figure|memory card|cart[aã]o de mem[oó]ria|transformador|power supply)\b/;
  const consolePattern = /\b(consola|console|game stick|retroid|r36s|mini nes|switch oled|switch lite|2ds|3ds xl|ds xl)\b/;
  const platformHardwarePattern = /\b(playstation\s*2|\bps2\b|playstation\s*(?:1|one)|\bps1\b|gamecube|nintendo\s*64|\bn64\b|super\s+nintendo|\bsnes\b|game\s*boy|gameboy|mega\s*drive|master\s*system|dreamcast|sega\s*saturn)\b/;
  const hardwareQualifier = /\b(slim|fat|consola|console|comando|controller|cabos?|cables?|transformador|power supply)\b/;
  const gameSignal = /\b(jogo|jogos|jeu|jeux|game|games|disc|disco|cartucho|cartridge|cd|dvd)\b/;
  const titleGameSignal = gameSignal.test(title);
  const titleBundleSignal = hasBundleSignal(title);
  const descriptionBundleSignal = hasBundleSignal(description);
  const likelyConsoleOnly = consolePattern.test(title) || (platformHardwarePattern.test(title) && hardwareQualifier.test(title));
  const cheapLead = isCheapConsoleLead(item, platform);

  if (accessoryPattern.test(title) && !titleGameSignal && !titleBundleSignal && !visualBundle) reasons.push('Accessory/non-game listing');
  if (likelyConsoleOnly && !titleGameSignal && !titleBundleSignal && !descriptionBundleSignal && !cheapLead && !visualBundle) reasons.push('Console/hardware listing above lead threshold');

  return [...new Set(reasons)];
}

export function dealScore(item, platform) {
  const text = contentText(item);
  const context = priceContext(item);
  const price = effectivePrice(item);
  let score = 0;

  if (platform === 'Zelda NES') score += 220;
  if (platform === 'Magic Bulk') score += 90;
  if (hasBundleSignal(text)) score += 60;
  if (/\b(consola|console|playstation\s*2|\bps2\b|gamecube|nintendo|mega\s*drive|master\s*system)\b/.test(text) && /\b(jogo|jogos|jeu|jeux|game|games)\b/.test(text)) score += 30;
  if (isCheapConsoleLead(item, platform)) score += isSegaPlatform(platform) ? 35 : 55;
  if (price != null && price <= 30) score += 15;
  else if (price != null && price <= 60) score += 10;
  if ((context.perItemPrice || context.fromPrice) && !context.bundlePrice && hasBundleSignal(text)) score -= 35;

  return score;
}

function primaryMatch(direct) {
  return [...direct.matches].sort((a, b) => b.priority - a.priority)[0];
}

function orderForDetail(found, seen) {
  const buckets = new Map();

  for (const direct of found) {
    const primary = primaryMatch(direct);
    const label = primary?.label || 'Other';
    const bucket = buckets.get(label) || { label, priority: primary?.priority || 0, items: [] };
    bucket.priority = Math.max(bucket.priority, primary?.priority || 0);
    bucket.items.push(direct);
    buckets.set(label, bucket);
  }

  for (const bucket of buckets.values()) {
    bucket.items.sort((a, b) => {
      const aSeen = Boolean(seen.ids?.[a.id]);
      const bSeen = Boolean(seen.ids?.[b.id]);
      if (aSeen !== bSeen) return aSeen ? 1 : -1;
      return 0;
    });
  }

  const groups = [...buckets.values()].sort((a, b) => b.priority - a.priority);
  const ordered = [];
  let remaining = true;

  while (remaining) {
    remaining = false;
    for (const group of groups) {
      const weight = DETAIL_GROUP_WEIGHTS.get(group.label) || 1;
      for (let i = 0; i < weight; i += 1) {
        const item = group.items.shift();
        if (!item) break;
        ordered.push(item);
        remaining = true;
      }
    }
  }

  return ordered;
}

function escapeMd(value = '') {
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function formatMoney(value, currency = 'EUR') {
  return value == null ? '—' : `${Number(value).toFixed(2).replace('.', ',')} ${currency}`;
}

function money(item) {
  const effective = item.effectivePrice ?? item.price;
  const base = formatMoney(effective, item.currency || 'EUR');
  if (item.priceNote) return `${base} (${item.priceNote})`;
  return base;
}

function toMarkdown(title, generatedAt, items, { isNew = false } = {}) {
  const rows = items.map((item) => `| ${escapeMd(item.dealType)} | ${escapeMd(item.platform)} | ${escapeMd(item.title || '(sem título)')} | ${escapeMd(money(item))} | ${escapeMd(item.location || '—')} | ${escapeMd(item.verdict)} | [Abrir anúncio](${item.url}) |`).join('\n');
  const note = isNew
    ? '> Fila deal-hunter: jogos potencialmente valiosos, lotes, consolas baratas como lead e Magic apenas em bulk/coleções. O preço efetivo do lote prevalece quando a descrição contradiz o teaser do OLX.'
    : '> Candidatos atuais do OLX. PSP excluída; Sega é recolhida com prioridade baixa; acessórios isolados e consolas acima dos thresholds de lead são removidos.';
  return `# ${title}\n\nGenerated: ${generatedAt}\nCandidates: ${items.length}\n\n${note}\n\n| Tipo | Plataforma | Título | Preço interpretado | Localização | Triage | Link direto |\n|---|---|---|---:|---|---|---|\n${rows || '| — | — | Sem candidatos | — | — | — | — |'}\n`;
}

async function main() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const config = await readJson(CONFIG_PATH, null);
  if (!config?.searches?.length) throw new Error('Missing OLX search configuration');
  const feedback = normalizeFeedbackState(await readJson(FEEDBACK_PATH, { version: 1, listings: {}, sellers: {}, wantedTargets: [] }));
  const eligibleSearches = filterSearchesByFeedback(config.searches, feedback, 'olx');
  const generatedAt = new Date().toISOString();
  const searchSelection = selectOlxSearches(eligibleSearches, {
    queryLimit: SEARCH_QUERY_LIMIT,
    now: Date.parse(generatedAt)
  });
  const searches = searchSelection.searches;

  const seen = await readJson(SEEN_PATH, { ids: {} });
  pruneOlxSeenState(seen, feedback);
  const cache = await readJson(CACHE_PATH, { items: {} });
  let reviewQueue = normalizeOlxReviewQueue(await readJson(REVIEW_QUEUE_PATH, null));
  reviewQueue = bootstrapOlxReviewQueue(reviewQueue, await readJson(CANDIDATES_JSON, null));
  const searchRun = await fetchOlxSearchPages(searches, {
    baseUrl: config.baseUrl,
    seenIds: seen.ids,
    pageSize: Math.min(SEARCH_PAGE_SIZE, MAX_RESULTS_PER_SEARCH),
    requestBudget: SEARCH_REQUEST_BUDGET
  });
  const found = searchRun.found;
  const searchErrors = searchRun.queries.flatMap((query) => query.errors.map((error) => ({ query: query.query, ...error })));

  const retryRequests = Object.fromEntries(Object.values(feedback.listings)
    .filter((record) => record.source === 'olx'
      && (record.retryRequestToken != null || record.retryRequestedAt != null
        || record.retryRequested === true || record.forceRetry === true))
    .map((record) => [String(record.listingId), record]));
  reviewQueue = mergeOlxDiscoveries(reviewQueue, [...found.values()], generatedAt, { retryRequests });
  const now = Date.now();
  let detailAttempts = 0;
  let detailSuccesses = 0;
  let detailDeferred = 0;
  const feedbackSuppressed = new Map();
  const candidates = [];
  const suppressedIds = [];
  const successfulIds = [];
  const detailFailures = [];
  const acceptedEntries = [];

  for (const entry of Object.values(reviewQueue.entries)) {
    const terminalCardReason = terminalOlxCardReason(entry);
    if (terminalCardReason) {
      feedbackSuppressed.set(entry.id, `terminal-card:${terminalCardReason}`);
      suppressedIds.push(entry.id);
      continue;
    }
    const cached = cache.items?.[entry.id];
    const decision = acceptOlxResult(entry, feedback, seen, cached);
    if (!decision.accepted) {
      feedbackSuppressed.set(entry.id, decision.reason);
      suppressedIds.push(entry.id);
    } else {
      acceptedEntries.push(entry);
    }
  }

  const visualProvider = await configuredOlxVisualProvider();
  const freshEntries = acceptedEntries.filter((entry) => {
    const cached = cache.items?.[entry.id];
    return isCompleteOlxDetailCacheEntry(cached)
      && cached?.fetchedAt && now - Date.parse(cached.fetchedAt) < CACHE_TTL_MS;
  });
  const staleQueue = { version: reviewQueue.version, entries: Object.fromEntries(
    acceptedEntries.filter((entry) => !freshEntries.includes(entry)).map((entry) => [entry.id, entry])
  ) };
  const selectedForFetch = selectOlxQueueEntries(staleQueue, DETAIL_LIMIT, now, {
    priorityShare: DETAIL_PRIORITY_SHARE,
    auditLimit: DETAIL_AUDIT_LIMIT,
    onSelectionDecision: (decision) => {
      console.log(`OLX detail selection reasons: ${JSON.stringify(decision)}`);
    }
  });
  detailDeferred = Object.keys(staleQueue.entries).length - selectedForFetch.length;
  const ordered = [...freshEntries, ...selectedForFetch];

  const detailRun = await fetchOlxDetails(selectedForFetch, cache, {
    limit: DETAIL_LIMIT,
    concurrency: DETAIL_CONCURRENCY,
    visualProvider: null
  });
  detailAttempts = detailRun.detailAttempts;
  detailSuccesses = detailRun.detailSuccesses;
  detailDeferred += detailRun.detailDeferred;
  detailFailures.push(...detailRun.failures);
  const selectedIds = [...freshEntries.map((entry) => entry.id), ...detailRun.processedIds];
  const visualRun = await applyPrioritizedOlxVisualEvidence(ordered, cache, visualProvider, {
    phaseBudgetMs: VISUAL_PHASE_BUDGET_MS,
    listingBudgetMs: VISUAL_LISTING_BUDGET_MS,
    maxImagesPerListing: VISUAL_MAX_IMAGES_PER_LISTING,
    onProgress: (event) => {
      if (event.type === 'attempt') {
        console.log(`OLX visual attempt ${event.index}/${event.total}: id=${event.id}, priority=${event.priority}, images=${event.selectedImages}/${event.totalImages}, listing deadline=${event.deadlineMs}ms (cap=${event.listingCapMs}ms), phase remaining=${Math.ceil(event.remainingMs / 1000)}s.`);
      } else if (event.type === 'result') {
        console.log(`OLX visual result ${event.index}/${event.total}: id=${event.id}, status=${event.status}, outcome=${event.outcome}, listing deadline=${event.deadlineMs}ms, phase elapsed=${Math.ceil(event.elapsedMs / 1000)}s.`);
      } else if (event.type === 'phase-budget-exhausted') {
        console.warn(`OLX visual phase wall-clock budget exhausted after ${Math.ceil(event.elapsedMs / 1000)}s; remaining visual work will be deferred.`);
      }
    }
  });

  for (const direct of ordered) {
    const cached = cache.items?.[direct.id];
    const feedbackDecision = acceptOlxResult(direct, feedback, seen, cached);
    if (!feedbackDecision.accepted) {
      feedbackSuppressed.set(direct.id, feedbackDecision.reason);
      continue;
    }
    const freshCache = isCompleteOlxDetailCacheEntry(cached)
      && cached?.fetchedAt && now - Date.parse(cached.fetchedAt) < CACHE_TTL_MS;
    let detail = freshCache ? cached : null;

    if (!detail) {
      detail = detailRun.details.get(direct.id);
      if (!detail) {
        const failure = detailFailures.find((item) => item.id === direct.id);
        detail = { ...direct, title: '', description: '', price: null, currency: 'EUR', detailError: failure?.error || 'Detail attempt deferred' };
      }
    }

    if (!detail.detailError) successfulIds.push(direct.id);

    const identification = identifyOlxTarget({ ...direct, ...detail }, inferOlxTargetFromText);
    const platform = identification.identifiedTarget;
    const visualBundle = !detail.deferred && visualEvidenceImpliesBundle(detail.listingEvidence);
    const rejectReasons = shouldReject(detail, platform, { visualBundle });
    const discoveryPriority = Math.max(0, ...direct.searchMatches.map((x) => Number(x.priority) || 0));
    const matchedQueryEvidence = queryIdentityEvidence(direct.searchMatches, detail.title, platform);
    const interpretedPrice = detail.deferred ? detail.price : effectivePrice(detail);
    const interpretedPriceNote = detail.deferred ? null : priceNote(detail);
    const interpretedPriceContext = detail.deferred ? { bundlePrice: null, perItemPrice: null, fromPrice: null } : priceContext(detail);
    const score = detail.deferred ? 0 : dealScore(detail, platform);
    const type = detail.deferred ? 'Unknown' : visualBundle ? 'Bundle' : dealType(detail, platform);
    const identifiedTargetPriority = productTargetPriority({
      ...identification, dealType: type, title: detail.title
    }, matchedQueryEvidence);

    candidates.push({
      ...detail,
      platform: platform || 'Unconfirmed',
      ...identification,
      discoveryPriority,
      identifiedTargetPriority,
      matchedQueryEvidence,
      dealType: type,
      bundleEvidence: visualBundle ? 'visual-high-confidence' : undefined,
      priority: identifiedTargetPriority,
      dealScore: score,
      effectivePrice: interpretedPrice,
      priceNote: interpretedPriceNote,
      priceInterpretation: {
        advertisedPrice: detail.price,
        effectivePrice: interpretedPriceContext.perItemPrice && !interpretedPriceContext.bundlePrice ? null : interpretedPrice,
        saleMode: interpretedPriceContext.perItemPrice && !interpretedPriceContext.bundlePrice ? 'per-item' : interpretedPriceContext.bundlePrice ? 'whole-lot' : 'advertised',
        note: interpretedPriceNote
      },
      skipAutomatedValuation: Boolean(interpretedPriceContext.perItemPrice && !interpretedPriceContext.bundlePrice),
      triageVersion: TRIAGE_VERSION,
      searchMatches: direct.searchMatches.map(({ label, query }) => ({ label, query })),
      verdict: rejectReasons.length ? `REJECT: ${rejectReasons.join('; ')}` : detail.deferred ? 'DEFERRED' : detail.detailError ? 'DETAIL ERROR' : 'REVIEW',
      rejectReasons
    });
  }

  candidates.sort((a, b) => b.dealScore - a.dealScore || b.priority - a.priority || (a.effectivePrice ?? a.price ?? Infinity) - (b.effectivePrice ?? b.price ?? Infinity));
  const eligible = candidates.filter((x) => !x.rejectReasons.length && x.platform !== 'Unconfirmed');
  const newItems = selectOlxItemsForEvidenceReview(eligible, seen);
  finishOlxQueueRun(reviewQueue, { selectedIds, successfulIds, failures: detailFailures, suppressedIds });

  const output = {
    meta: {
      generatedAt,
      triageVersion: TRIAGE_VERSION,
      detailStrategy: 'deal-hunter-weighted-round-robin-with-unseen-first',
      detailConcurrency: detailRun.detailConcurrency,
      detailRateLimitMs: detailRun.detailRateLimitMs,
      priceContextAware: true,
      searchCount: searches.length,
      configuredSearchCount: config.searches.length,
      searchSelection: {
        ...searchSelection.meta,
        requestBudget: SEARCH_REQUEST_BUDGET,
        paginationRequestCapacity: Math.max(0, SEARCH_REQUEST_BUDGET - searches.length)
      },
      disabledByAcquiredTargetCount: config.searches.length - searches.length,
      feedbackSuppressedCount: feedbackSuppressed.size,
      feedbackSuppressedReasons: Object.fromEntries([...feedbackSuppressed.values()].reduce((counts, reason) => counts.set(reason, (counts.get(reason) ?? 0) + 1), new Map())),
      directLinksFound: found.size,
      candidates: candidates.length,
      eligible: eligible.length,
      newCandidates: newItems.length,
      detailAttempts,
      detailSuccesses,
      detailFailures: detailFailures.length,
      detailDeferred,
      reviewQueueRemaining: Object.keys(reviewQueue.entries).length,
      detailFailureDetails: detailFailures,
      searchErrors,
      searchPagination: {
        requests: searchRun.requests,
        requestBudget: searchRun.requestBudget,
        budgetExhausted: searchRun.budgetExhausted,
        queries: searchRun.queries
      },
      visualAnalysis: visualRun
    },
    items: candidates
  };
  const newOutput = { meta: { ...output.meta, candidates: newItems.length }, items: newItems };

  for (const item of eligible) {
    seen.ids ||= {};
    seen.ids[item.id] = {
      firstSeenAt: seen.ids[item.id]?.firstSeenAt || generatedAt,
      lastSeenAt: generatedAt,
      lastPrice: item.price,
      lastEffectivePrice: item.effectivePrice,
      url: item.url,
      triageVersion: TRIAGE_VERSION,
      evidenceFingerprint: olxEvidenceFingerprint(item.listingEvidence)
    };
  }

  await writeGeneration({
    manifestPath: GENERATION_MANIFEST_PATH,
    json: [
      { path: CANDIDATES_JSON, payload: output },
      { path: NEW_JSON, payload: newOutput },
      { path: SEEN_PATH, payload: seen },
      { path: CACHE_PATH, payload: cache },
      { path: REVIEW_QUEUE_PATH, payload: reviewQueue }
    ],
    text: [
      { path: CANDIDATES_MD, contents: toMarkdown('OLX retro candidates', generatedAt, eligible) },
      { path: NEW_MD, contents: toMarkdown('New OLX retro candidates', generatedAt, newItems, { isNew: true }) }
    ]
  });

  console.log(`OLX search selection: ${searchSelection.meta.selectedCount}/${searchSelection.meta.querySelectionLimit} queries selected; always-on ${searchSelection.meta.alwaysOnCount}, rotating ${searchSelection.meta.rotatingCount}/${searchSelection.meta.secondaryEligibleCount}; slot ${searchSelection.meta.rotationSlot}, offset ${searchSelection.meta.rotationOffset}, cycles ${searchSelection.meta.rotationCycles}; HTTP ceiling ${SEARCH_REQUEST_BUDGET}, pagination capacity ${Math.max(0, SEARCH_REQUEST_BUDGET - searches.length)}.`);
  console.log(`OLX: ${found.size} direct links, ${eligible.length} eligible, ${newItems.length} new/re-evaluated, ${detailAttempts} detail attempts; detail concurrency ${detailRun.detailConcurrency}, rate limit ${detailRun.detailRateLimitMs}ms.`);
  if (visualRun.enabled) {
    const stats = visualRun.provider ?? {};
    console.log(`OLX visual: ${visualRun.queuedForVisual} queued, ${visualRun.attemptedListings} attempted, ${visualRun.completedThisRun} completed, ${visualRun.failedThisRun} failed, ${visualRun.deferredThisRun} deferred; ${visualRun.imagesSelected} images selected (max ${visualRun.maxImagesPerListing}/listing), phase ${Math.ceil(visualRun.elapsedMs / 1000)}s/${Math.ceil(visualRun.phaseBudgetMs / 1000)}s; API requests ${stats.apiRequests ?? 0}/${stats.maxListings ?? 'n/a'}, primary ${stats.primaryApiRequests ?? 0}, fallback ${stats.fallbackApiRequests ?? 0}, retries ${stats.transientRetries ?? 0}.`);
  }
  if (searchErrors.length) console.warn(`OLX search errors: ${searchErrors.length}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
