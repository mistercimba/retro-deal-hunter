import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteJson, atomicWriteText } from './atomic-write.mjs';
import {
  normalizeCatalogIds,
  normalizedMaxPages,
  normalizedPaginationPriority,
  selectRotatingQueries,
  shouldContinuePagination,
  validateRequestBudget
} from './vinted-search-policy.mjs';
import { createVintedDiscoveryProvider } from './vinted-discovery-provider.mjs';
import { normalizeVintedSearchItem } from './vinted-search-item.mjs';
import { normalizeFeedbackState } from './feedback-state.mjs';
import { acceptVintedResult, filterSearchesByFeedback, pruneVintedSeenSet } from './feedback-integration.mjs';
import { normalizeVintedSeenIds } from './vinted-seen-state.mjs';

const CONFIG_PATH = path.resolve('config/searches.json');
const FEEDBACK_PATH = path.resolve('config/feedback.json');
const DATA_DIR = path.resolve('data');
const LATEST_PATH = path.join(DATA_DIR, 'latest.json');
const NEW_PATH = path.join(DATA_DIR, 'new.json');
const SEEN_PATH = path.join(DATA_DIR, 'seen.json');
const REPORT_PATH = path.join(DATA_DIR, 'latest.md');

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

function itemKey(item) {
  return item.id || item.url;
}

function escapeTable(value) {
  return String(value ?? '—').replaceAll('|', '\\|').replaceAll('\n', ' ');
}

function priceLabel(item) {
  if (!item.price) return '—';
  return `${item.price}${item.currency ? ` ${item.currency}` : ''}`;
}

function buildMarkdown(result) {
  const lines = [
    '# Latest Vinted retro search',
    '',
    `Generated: ${result.meta.generatedAt}`,
    `Source: ${result.meta.source}`,
    `Market: ${result.meta.country}`,
    `Queries: ${result.meta.successfulQueries}/${result.meta.queryCount} successful`,
    `Search requests: ${result.meta.requestsUsed}/${result.meta.requestBudget} budget`,
    `Pagination page requests: ${result.meta.paginationPageRequests}`,
    `Retry attempts: ${result.meta.retryAttempts}`,
    `Unique actionable listings: ${result.items.length}`,
    `New since previous run: ${result.meta.newCount}`,
    `Seen IDs retained: ${result.meta.seenCount}`,
    '',
    '## New listings',
    ''
  ];

  const newItems = result.newItems;
  if (newItems.length === 0) {
    lines.push('No new listings found.', '');
  } else {
    lines.push('| Title | Price | Condition | Seller | Matched search | Link |');
    lines.push('|---|---:|---|---|---|---|');
    for (const item of newItems) {
      lines.push(
        `| ${escapeTable(item.title)} | ${escapeTable(priceLabel(item))} | ${escapeTable(item.condition)} | ${escapeTable(item.seller?.username)} | ${escapeTable(item.searchMatches.join(', '))} | [Open on Vinted](${item.url}) |`
      );
    }
    lines.push('');
  }

  lines.push('## All current results', '');
  lines.push('| Title | Price | Condition | Matched search | Link |');
  lines.push('|---|---:|---|---|---|');
  for (const item of result.items) {
    lines.push(
      `| ${escapeTable(item.title)} | ${escapeTable(priceLabel(item))} | ${escapeTable(item.condition)} | ${escapeTable(item.searchMatches.join(', '))} | [Open on Vinted](${item.url}) |`
    );
  }

  if (result.meta.errors.length > 0) {
    lines.push('', '## Search errors', '');
    for (const error of result.meta.errors) {
      lines.push(`- **${escapeTable(error.name)} page ${escapeTable(error.page)}:** ${escapeTable(error.error)}`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

const config = await readJson(CONFIG_PATH, null);
if (!config || !Array.isArray(config.queries) || config.queries.length === 0) {
  throw new Error('config/searches.json must contain at least one query.');
}

const country = String(config.country ?? 'PT').toUpperCase();
const order = String(config.order ?? 'newest_first');
const perPage = Math.min(Math.max(Number(config.perPage ?? 100), 1), 100);
const defaultMaxPages = normalizedMaxPages(config.defaultMaxPages, 1);
const stopAfterSeen = Math.min(Math.max(Number(config.stopAfterSeen ?? 5), 1), 100);

const feedback = normalizeFeedbackState(await readJson(FEEDBACK_PATH, { version: 1, listings: {}, sellers: {}, wantedTargets: [] }));
const configuredSearches = config.queries
  .map((search, index) => {
    const query = String(search?.query ?? '').trim();
    if (!query) return null;
    return {
      index,
      name: String(search.name ?? query),
      query,
      catalogIds: normalizeCatalogIds(search.catalogIds ?? search.catalog_ids),
      maxPages: normalizedMaxPages(search.maxPages, defaultMaxPages),
      paginationPriority: normalizedPaginationPriority(search.paginationPriority)
    };
  })
  .filter(Boolean);

if (configuredSearches.length === 0) {
  throw new Error('config/searches.json must contain at least one non-empty query.');
}
const searches = filterSearchesByFeedback(configuredSearches, feedback, 'vinted');
if (searches.length === 0) throw new Error('All Vinted searches are disabled by acquired wanted-target feedback.');

const requestBudget = validateRequestBudget(searches.length, process.env.VINTED_SEARCH_REQUEST_BUDGET ?? config.requestBudget ?? 6);
const defaultRotationIndex = Math.floor(Date.now() / (12 * 60 * 60 * 1000));
const rotation = selectRotatingQueries(searches, requestBudget, process.env.VINTED_ROTATION_INDEX ?? defaultRotationIndex);
const selectedSearches = rotation.selected;
console.log(`Vinted query rotation ${rotation.rotationIndex}: selected ${selectedSearches.map((search) => search.name).join(' | ')}`);
console.log(`Skipped/rotated: ${rotation.skipped.map((search) => search.name).join(' | ') || 'none'}`);

const discoveryProvider = createVintedDiscoveryProvider({ budget: requestBudget });
console.log(`Vinted discovery provider: ${discoveryProvider.id}`);

const previousSeen = await readJson(SEEN_PATH, []);
const previousSeenSet = new Set(normalizeVintedSeenIds(previousSeen));
pruneVintedSeenSet(previousSeenSet, feedback);

const deduped = new Map();
const errors = [];
let rank = 0;
let pageRequestsAttempted = 0;
const feedbackSuppressed = new Map();

const states = selectedSearches.map((search) => ({
  ...search,
  pageOneSucceeded: false,
  pagesFetched: 0,
  canContinue: false,
  lastSeenCount: 0,
  lastItemCount: 0
}));

async function fetchSearchPage(state, page, reserveAttempts = 0) {
  if (discoveryProvider.remainingBudget <= reserveAttempts) return false;

  pageRequestsAttempted += 1;
  const categoryLabel = state.catalogIds.length > 0 ? ` catalog=${state.catalogIds.join(',')}` : '';
  console.log(`Searching: ${state.name} (${state.query}) page=${page}${categoryLabel}`);

  try {
    const rawItems = await discoveryProvider.search({
      query: state.query,
      country,
      order,
      page,
      perPage,
      catalogIds: state.catalogIds,
      reserveAttempts
    });

    state.pagesFetched += 1;
    if (page === 1) state.pageOneSucceeded = true;

    const pageKeys = new Set();
    for (const rawItem of rawItems) {
      const item = normalizeVintedSearchItem(rawItem, state.name, rank++);
      if (!item) continue;
      const feedbackDecision = acceptVintedResult(item, feedback, previousSeenSet);
      if (!feedbackDecision.accepted) {
        feedbackSuppressed.set(String(item.id), feedbackDecision.reason);
        continue;
      }

      const key = itemKey(item);
      pageKeys.add(String(key));
      const existing = deduped.get(key);
      if (existing) {
        if (!existing.searchMatches.includes(state.name)) existing.searchMatches.push(state.name);
      } else {
        deduped.set(key, item);
      }
    }

    const seenCount = [...pageKeys].filter((key) => previousSeenSet.has(key)).length;
    state.lastSeenCount = seenCount;
    state.lastItemCount = rawItems.length;
    state.canContinue = shouldContinuePagination({
      page,
      maxPages: state.maxPages,
      itemCount: rawItems.length,
      perPage,
      seenCount,
      stopAfterSeen
    });

    if (!state.canContinue && page < state.maxPages) {
      const reason =
        rawItems.length < perPage
          ? 'short page'
          : seenCount >= stopAfterSeen
            ? `${seenCount} previously seen listings`
            : 'pagination policy';
      console.log(`Stopping pagination for ${state.name} after page ${page}: ${reason}.`);
    }

    return true;
  } catch (error) {
    console.error(`Search failed for ${state.name} page ${page}: ${error.message}`);
    errors.push({ name: state.name, query: state.query, page, error: error.message });
    state.canContinue = false;
    return false;
  }
}

// Pass 1: guarantee one page for the selected subset before spending budget on depth.
for (let index = 0; index < states.length; index += 1) {
  const state = states[index];
  const reserveAttempts = states.length - index - 1;
  await fetchSearchPage(state, 1, reserveAttempts);
}

const successfulQueries = states.filter((state) => state.pageOneSucceeded).length;
if (successfulQueries === 0) {
  await discoveryProvider.close?.();
  throw new Error('All configured Vinted searches failed; refusing to overwrite data.');
}

// Pass 2+: spend only the remaining budget on deeper pages, in objective priority order.
const paginationOrder = [...states].sort(
  (a, b) => b.paginationPriority - a.paginationPriority || a.index - b.index
);

for (let page = 2; discoveryProvider.remainingBudget > 0; page += 1) {
  let attempted = false;

  for (const state of paginationOrder) {
    if (discoveryProvider.remainingBudget <= 0) break;
    if (!state.canContinue || page > state.maxPages) continue;

    attempted = true;
    await fetchSearchPage(state, page);
  }

  if (!attempted) break;
}

const items = [...deduped.values()]
  .sort((a, b) => a._rank - b._rank)
  .map(({ _rank, ...item }) => item);

const seenSet = new Set(previousSeenSet);
const newItems = items.filter((item) => !previousSeenSet.has(String(itemKey(item))));

for (const item of items) seenSet.add(String(itemKey(item)));
const seen = [...seenSet];

const generatedAt = new Date().toISOString();
const failedQueries = states.filter((state) => !state.pageOneSucceeded).length;
const requestsUsed = discoveryProvider.attemptsUsed;
const retryAttempts = Math.max(0, requestsUsed - pageRequestsAttempted);
const paginationPageRequests = Math.max(0, pageRequestsAttempted - selectedSearches.length);
const meta = {
  generatedAt,
  source: discoveryProvider.sourceLabel,
  discoveryProvider: discoveryProvider.id,
  country,
  order,
  perPage,
  queryCount: selectedSearches.length,
  configuredQueryCount: configuredSearches.length,
  disabledByAcquiredTargetCount: configuredSearches.length - searches.length,
  rotationIndex: rotation.rotationIndex,
  selectedQueries: selectedSearches.map(({ name, query }) => ({ name, query })),
  skippedQueries: rotation.skipped.map(({ name, query }) => ({ name, query })),
  successfulQueries,
  failedQueries,
  failedRequests: errors.length,
  requestBudget,
  requestsUsed,
  pageRequestsAttempted,
  paginationPageRequests,
  retryAttempts,
  estimatedCreditsUsed: discoveryProvider.estimatedCreditsUsed,
  stopAfterSeen,
  uniqueListings: items.length,
  newCount: newItems.length,
  seenCount: seen.length,
  feedbackSuppressedCount: feedbackSuppressed.size,
  feedbackSuppressedReasons: Object.fromEntries([...feedbackSuppressed.values()].reduce((counts, reason) => counts.set(reason, (counts.get(reason) ?? 0) + 1), new Map())),
  pagination: states.map((state) => ({
    name: state.name,
    query: state.query,
    catalogIds: state.catalogIds,
    maxPages: state.maxPages,
    paginationPriority: state.paginationPriority,
    pagesFetched: state.pagesFetched,
    lastItemCount: state.lastItemCount,
    lastSeenCount: state.lastSeenCount
  })),
  errors
};

const latestPayload = { meta, items };
const newPayload = { meta, items: newItems };

await fs.mkdir(DATA_DIR, { recursive: true });
await Promise.all([
  atomicWriteJson(LATEST_PATH, latestPayload),
  atomicWriteJson(NEW_PATH, newPayload),
  atomicWriteJson(SEEN_PATH, seen),
  atomicWriteText(REPORT_PATH, buildMarkdown({ meta, items, newItems }))
]);
await discoveryProvider.close?.();

console.log(
  `Done: ${items.length} unique actionable listings; ${newItems.length} new; ${requestsUsed}/${requestBudget} provider requests used.`
);
console.log('Direct-browser discovery completed without third-party marketplace-provider requests.');
if (errors.length > 0) console.log(`${errors.length} search request(s) failed; see data/latest.json for details.`);
