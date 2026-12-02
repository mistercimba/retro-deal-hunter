import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { atomicWriteJson, readConsistentGeneration, writeGeneration } from './atomic-write.mjs';
import {
  detectMeaningfulPriceDrop,
  mergeReviewItems,
  numericMarketplacePrice,
  priceDropLabel
} from './marketplace-price-drop.mjs';
import { normalizeFeedbackState } from './feedback-state.mjs';
import { partitionByFeedback } from './feedback-integration.mjs';
import { observeNotification, readNotificationState } from './notification-state.mjs';

const DEFAULT_MIN_DROP_EUR = 5;
const DEFAULT_MIN_DROP_PERCENT = 20;
const VINTED_STATE_LIMIT = 20_000;

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

function thresholds(options = {}) {
  return {
    minDropAmount: Math.max(Number(options.minDropAmount ?? process.env.PRICE_DROP_MIN_EUR ?? DEFAULT_MIN_DROP_EUR) || 0, 0),
    minDropPercent: Math.max(Number(options.minDropPercent ?? process.env.PRICE_DROP_MIN_PERCENT ?? DEFAULT_MIN_DROP_PERCENT) || 0, 0)
  };
}

function itemKey(item) {
  const key = item?.id ?? item?.url;
  return key == null ? null : String(key);
}

function sameCurrency(previousCurrency, currentCurrency) {
  if (!previousCurrency || !currentCurrency) return true;
  return String(previousCurrency).toUpperCase() === String(currentCurrency).toUpperCase();
}

function pruneVintedState(items, limit = VINTED_STATE_LIMIT) {
  const entries = Object.entries(items ?? {});
  if (entries.length <= limit) return Object.fromEntries(entries);
  entries.sort((a, b) => Date.parse(b[1]?.lastSeenAt ?? 0) - Date.parse(a[1]?.lastSeenAt ?? 0));
  return Object.fromEntries(entries.slice(0, limit));
}

function vintedSnapshotState(payload) {
  const seenAt = payload?.meta?.generatedAt ?? null;
  const state = {};
  for (const item of Array.isArray(payload?.items) ? payload.items : []) {
    const key = itemKey(item);
    if (!key) continue;
    state[key] = {
      firstSeenAt: seenAt,
      lastSeenAt: seenAt,
      lastPrice: numericMarketplacePrice(item.price),
      currency: item.currency ?? null,
      url: item.url ?? null
    };
  }
  return state;
}

async function applyPriceDropNotifications(drops, {
  marketplace,
  notificationStatePath,
  generatedAt
}) {
  let state = await readNotificationState(notificationStatePath);
  const annotated = [];
  for (const item of drops) {
    const observed = observeNotification(state, {
      ...item,
      source: marketplace,
      listingId: item?.id,
      price: item?.marketplaceEvent?.currentPrice ?? item?.effectivePrice ?? item?.price,
      condition: item?.condition ?? item?.valuation?.inferredCondition,
      components: item?.bundleParse?.components ?? item?.visualBundleParse?.components ?? [],
      identityStatus: item?.listingEvidence?.identityStatus,
      identifiedTitle: item?.listingEvidence?.visualTitle ?? item?.title
    }, {
      surface: `${marketplace}-price-drop`,
      reason: 'price-drop',
      marketplaceEvent: item?.marketplaceEvent ?? null,
      now: generatedAt
    });
    state = observed.state;
    annotated.push({ ...item, notification: observed.decision });
  }
  return {
    state,
    annotated,
    notifiable: annotated.filter((item) => item.notification?.shouldNotify)
  };
}

function buildReport(marketplace, generatedAt, drops, config) {
  const title = marketplace === 'Vinted' ? 'Vinted price drops' : 'OLX price drops';
  const lines = [
    `# ${title}`,
    '',
    `Generated: ${generatedAt}`,
    `Threshold: at least ${config.minDropAmount.toFixed(2)} EUR and ${config.minDropPercent.toFixed(1)}%`,
    `Price drops detected: ${drops.length}`,
    `Globally notifiable: ${drops.filter((item) => item.notification?.shouldNotify).length}`,
    '',
    '| Title | Price drop | Notify | Link |',
    '|---|---:|---|---|'
  ];

  if (drops.length === 0) lines.push('| — | No meaningful price drops | — | — |');
  else {
    for (const item of drops) {
      const titleText = String(item.title ?? '(untitled)').replaceAll('|', '\\|').replaceAll('\n', ' ');
      const label = priceDropLabel(item.marketplaceEvent, item.currency || 'EUR').replaceAll('|', '\\|');
      const notify = item.notification?.shouldNotify ? `YES: ${(item.notification.deltas ?? []).join(', ')}` : 'duplicate/no material delta';
      lines.push(`| ${titleText} | ${label} | ${notify} | [Open listing](${item.url}) |`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

function buildOlxReview(generatedAt, items) {
  const rows = items.map((item) => {
    const escape = (value = '') => String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
    const value = item.effectivePrice ?? item.price;
    const price = value == null
      ? '—'
      : `${Number(value).toFixed(2).replace('.', ',')} ${item.currency || 'EUR'}${item.priceNote ? ` (${item.priceNote})` : ''}`;
    return `| ${escape(item.dealType)} | ${escape(item.platform)} | ${escape(item.title || '(sem título)')} | ${escape(price)} | ${escape(item.location || '—')} | ${escape(item.verdict)} | [Abrir anúncio](${item.url}) |`;
  }).join('\n');

  return `# New OLX retro candidates\n\nGenerated: ${generatedAt}\nCandidates: ${items.length}\n\n> New/re-evaluated deal-hunter leads after quality filtering. Explicit unsupported-platform titles and non-game/accessory noise are removed; Magic means a real bulk/collection, not tiny lots or accessories.\n\n| Tipo | Plataforma | Título | Preço interpretado | Localização | Triage | Link direto |\n|---|---|---|---:|---|---|---|\n${rows || '| — | — | Sem candidatos | — | — | — | — |'}\n`;
}

export async function resurfaceVintedPriceDrops(options = {}) {
  const dataDir = options.dataDir ?? path.resolve('data');
  const previousLatestPath = options.previousLatestPath ?? process.env.VINTED_PREVIOUS_LATEST_PATH ?? '/tmp/vinted-latest-before.json';
  const config = thresholds(options);
  const latestPath = path.join(dataDir, 'latest.json');
  const newPath = path.join(dataDir, 'new.json');
  const statePath = path.join(dataDir, 'vinted-listing-state.json');
  const notificationStatePath = options.notificationStatePath ?? path.join(dataDir, 'notification-state.json');
  const reportJsonPath = path.join(dataDir, 'vinted-price-drops.json');
  const reportMdPath = path.join(dataDir, 'vinted-price-drops.md');
  const feedbackPath = options.feedbackPath ?? path.resolve('config/feedback.json');
  const feedback = normalizeFeedbackState(await readJson(feedbackPath, { version: 1, listings: {}, sellers: {}, wantedTargets: [] }));

  const latest = await readJson(latestPath, { meta: {}, items: [] });
  const newest = await readJson(newPath, { meta: latest.meta ?? {}, items: [] });
  const state = await readJson(statePath, { version: 1, items: {} });
  const previousLatest = await readJson(previousLatestPath, { meta: {}, items: [] });
  const snapshotState = vintedSnapshotState(previousLatest);
  state.items ||= {};
  state.items = { ...snapshotState, ...state.items };

  const generatedAt = latest.meta?.generatedAt ?? new Date().toISOString();
  const drops = [];
  const annotatedItems = [];

  for (const item of Array.isArray(latest.items) ? latest.items : []) {
    const key = itemKey(item);
    if (!key) {
      annotatedItems.push(item);
      continue;
    }

    const previous = state.items[key];
    const currentPrice = numericMarketplacePrice(item.price);
    let annotated = item;

    if (previous && sameCurrency(previous.currency, item.currency)) {
      const event = detectMeaningfulPriceDrop({
        previousPrice: previous.lastPrice,
        currentPrice,
        ...config
      });
      if (event) {
        annotated = { ...item, marketplaceEvent: { ...event, detectedAt: generatedAt } };
        drops.push(annotated);
      }
    }

    annotatedItems.push(annotated);
    state.items[key] = {
      firstSeenAt: previous?.firstSeenAt ?? generatedAt,
      lastSeenAt: generatedAt,
      lastPrice: currentPrice ?? previous?.lastPrice ?? null,
      currency: item.currency ?? previous?.currency ?? null,
      url: item.url ?? previous?.url ?? null
    };
  }

  state.items = pruneVintedState(state.items);
  const notificationRun = await applyPriceDropNotifications(drops, {
    marketplace: 'vinted', notificationStatePath, generatedAt
  });
  const reviewItems = partitionByFeedback(
    mergeReviewItems(Array.isArray(newest.items) ? newest.items : [], notificationRun.notifiable, itemKey), feedback, 'vinted'
  ).allowed;
  const metaExtras = {
    priceDropCount: drops.length,
    notifiablePriceDropCount: notificationRun.notifiable.length,
    reviewCount: reviewItems.length,
    priceDropThreshold: config
  };
  const latestOutput = { ...latest, meta: { ...(latest.meta ?? {}), ...metaExtras }, items: annotatedItems };
  const newOutput = { ...newest, meta: { ...(newest.meta ?? {}), ...metaExtras }, items: reviewItems };
  const reportPayload = { version: 2, meta: { generatedAt, marketplace: 'Vinted', ...metaExtras }, items: notificationRun.annotated };

  await fs.mkdir(dataDir, { recursive: true });
  await writeGeneration({
    manifestPath: path.join(dataDir, 'resurface-vinted-generation.json'),
    json: [
      { path: latestPath, payload: latestOutput },
      { path: newPath, payload: newOutput },
      { path: statePath, payload: { version: 1, generatedAt, items: state.items } },
      { path: notificationStatePath, payload: notificationRun.state },
      { path: reportJsonPath, payload: reportPayload }
    ],
    text: [{ path: reportMdPath, contents: buildReport('Vinted', generatedAt, notificationRun.annotated, config) }]
  });

  console.log(`Vinted price drops: ${drops.length} detected; ${notificationRun.notifiable.length} globally notifiable; ${reviewItems.length} total review items.`);
  return { drops: notificationRun.annotated, notifiableDrops: notificationRun.notifiable, reviewItems, state: state.items, notificationState: notificationRun.state };
}

function olxEligible(item) {
  return item?.platform && item.platform !== 'Unconfirmed' && (!Array.isArray(item.rejectReasons) || item.rejectReasons.length === 0);
}

export async function resurfaceOlxPriceDrops(options = {}) {
  const dataDir = options.dataDir ?? path.resolve('data');
  const previousSeenPath = options.previousSeenPath ?? process.env.OLX_PREVIOUS_SEEN_PATH ?? '/tmp/olx-seen-before.json';
  const config = thresholds(options);
  const candidatesPath = path.join(dataDir, 'olx-candidates.json');
  const newPath = path.join(dataDir, 'olx-new-review.json');
  const newMdPath = path.join(dataDir, 'olx-new-review.md');
  const notificationStatePath = options.notificationStatePath ?? path.join(dataDir, 'notification-state.json');
  const reportJsonPath = path.join(dataDir, 'olx-price-drops.json');
  const reportMdPath = path.join(dataDir, 'olx-price-drops.md');
  const feedbackPath = options.feedbackPath ?? path.resolve('config/feedback.json');
  const feedback = normalizeFeedbackState(await readJson(feedbackPath, { version: 1, listings: {}, sellers: {}, wantedTargets: [] }));

  const sourceManifestPath = options.sourceManifestPath ?? path.join(dataDir, 'refine-olx-generation.json');
  const { payloads: { candidates, review: newest } } = await readConsistentGeneration(sourceManifestPath, {
    candidates: candidatesPath,
    review: newPath
  });
  const previousSeen = await readJson(previousSeenPath, { ids: {} });
  const generatedAt = candidates.meta?.generatedAt ?? new Date().toISOString();
  const drops = [];

  const annotatedItems = (Array.isArray(candidates.items) ? candidates.items : []).map((item) => {
    const key = itemKey(item);
    const previous = key ? previousSeen.ids?.[key] : null;
    if (!previous || !olxEligible(item)) return item;

    const event = detectMeaningfulPriceDrop({
      previousPrice: previous.lastEffectivePrice ?? previous.lastPrice,
      currentPrice: item.effectivePrice ?? item.price,
      ...config
    });
    if (!event) return item;

    const annotated = { ...item, marketplaceEvent: { ...event, detectedAt: generatedAt } };
    drops.push(annotated);
    return annotated;
  });

  const notificationRun = await applyPriceDropNotifications(drops, {
    marketplace: 'olx', notificationStatePath, generatedAt
  });
  const reviewItems = partitionByFeedback(
    mergeReviewItems(Array.isArray(newest.items) ? newest.items : [], notificationRun.notifiable, itemKey), feedback, 'olx'
  ).allowed;
  const metaExtras = {
    priceDropCount: drops.length,
    notifiablePriceDropCount: notificationRun.notifiable.length,
    reviewCount: reviewItems.length,
    priceDropThreshold: config
  };
  const candidateOutput = { ...candidates, meta: { ...(candidates.meta ?? {}), ...metaExtras }, items: annotatedItems };
  const newOutput = { ...newest, meta: { ...(newest.meta ?? {}), ...metaExtras, candidates: reviewItems.length, newCandidates: reviewItems.length }, items: reviewItems };
  const reportPayload = { version: 2, meta: { generatedAt, marketplace: 'OLX', ...metaExtras }, items: notificationRun.annotated };

  const resurfaceManifest = await writeGeneration({
    manifestPath: path.join(dataDir, 'resurface-olx-generation.json'),
    json: [
      { path: candidatesPath, payload: candidateOutput },
      { path: newPath, payload: newOutput },
      { path: notificationStatePath, payload: notificationRun.state },
      { path: reportJsonPath, payload: reportPayload }
    ],
    text: [
      { path: newMdPath, contents: buildOlxReview(generatedAt, reviewItems) },
      { path: reportMdPath, contents: buildReport('OLX', generatedAt, notificationRun.annotated, config) }
    ]
  });
  await atomicWriteJson(path.join(dataDir, 'olx-review-generation.json'), resurfaceManifest);

  console.log(`OLX price drops: ${drops.length} detected; ${notificationRun.notifiable.length} globally notifiable; ${reviewItems.length} total review items.`);
  return { drops: notificationRun.annotated, notifiableDrops: notificationRun.notifiable, reviewItems, notificationState: notificationRun.state };
}

async function main() {
  const mode = String(process.argv[2] ?? '').toLowerCase();
  if (mode === 'vinted') await resurfaceVintedPriceDrops({ previousLatestPath: process.argv[3] });
  else if (mode === 'olx') await resurfaceOlxPriceDrops({ previousSeenPath: process.argv[3] });
  else throw new Error('Usage: node scripts/resurface-price-drops.mjs <vinted|olx> [previous-marketplace-snapshot.json]');
}

const entry = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : null;
if (entry === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
