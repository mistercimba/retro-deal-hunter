import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteJson } from './atomic-write.mjs';
import { detectMeaningfulPriceDrop } from './marketplace-price-drop.mjs';
import { buyerProfileNotificationDecision } from './buyer-profile-policy.mjs';

export const NOTIFICATION_STATE_VERSION = 1;
export const DEFAULT_NOTIFICATION_STATE_PATH = path.resolve('data/notification-state.json');
export const NOTIFICATION_STATE_MAX_ITEMS = 30_000;

const RECOMMENDATION_RANK = new Map([
  ['pass', 0],
  ['watch', 1],
  ['strong', 2],
  ['blast', 3]
]);

const finiteMoney = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  ? Number(Number(value).toFixed(2))
  : null;
const clean = (value) => String(value ?? '').trim();
const iso = (value, fallback = null) => Number.isFinite(Date.parse(value ?? '')) ? new Date(value).toISOString() : fallback;

export function notificationKey(source, listingId) {
  const normalizedSource = clean(source).toLowerCase();
  const normalizedId = clean(listingId);
  return normalizedSource && normalizedId ? `${normalizedSource}:${normalizedId}` : null;
}

function canonicalRecommendation(value) {
  const text = clean(value).toLowerCase();
  if (!text) return null;
  if (text.includes('granda blast') || text === 'blast') return 'blast';
  if (text.includes('strong')) return 'strong';
  if (text.includes('watch')) return 'watch';
  if (text.includes('pass')) return 'pass';
  return text;
}

function canonicalCondition(value) {
  const text = clean(value).toLowerCase();
  if (!text || text === 'unknown') return 'Unknown';
  if (text === 'cib' || text.includes('complete in box')) return 'CIB';
  if (text === 'new' || text.includes('sealed')) return 'New';
  if (text === 'loose') return 'Loose';
  return clean(value);
}

function canonicalIdentityStatus(value) {
  const text = clean(value).toLowerCase();
  return ['confirmed', 'unresolved', 'mismatch'].includes(text) ? text : 'unresolved';
}

function componentIdentity(component) {
  const title = clean(component?.title ?? component?.label ?? component?.query).toLowerCase();
  if (!title) return null;
  return {
    title,
    platform: clean(component?.platform).toLowerCase() || null,
    condition: canonicalCondition(component?.condition ?? component?.completeness ?? component?.mediaCondition),
    quantity: Math.max(1, Number(component?.quantity) || 1)
  };
}

function canonicalComponents(components) {
  return (Array.isArray(components) ? components : [])
    .map(componentIdentity)
    .filter(Boolean)
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

export function notificationSnapshot(input = {}) {
  const source = clean(input.source).toLowerCase();
  const listingId = clean(input.listingId ?? input.id);
  const key = notificationKey(source, listingId);
  if (!key) return null;
  const valuation = input.valuation ?? {};
  const dealScore = input.dealScore ?? {};
  const evidence = input.listingEvidence ?? input.evidence ?? {};
  const bundleParse = input.bundleParse ?? input.visualBundleParse ?? {};
  const components = input.components ?? bundleParse?.components ?? [];
  return {
    key,
    source,
    listingId,
    price: finiteMoney(input.price ?? input.askPrice ?? valuation.askPrice),
    condition: canonicalCondition(input.condition ?? valuation.inferredCondition),
    identifiedTitle: clean(input.identifiedTitle ?? evidence.visualTitle ?? input.title) || null,
    platform: clean(input.platform ?? evidence.visualPlatform ?? evidence.advertisedPlatform) || null,
    identityStatus: canonicalIdentityStatus(input.identityStatus ?? evidence.identityStatus),
    components: canonicalComponents(components),
    valuation: finiteMoney(input.conservativeReferenceEur ?? valuation.conservativeReferenceEur),
    recommendation: canonicalRecommendation(input.recommendation ?? dealScore.class),
    isBundle: Boolean(input.isBundle || components.length > 1)
  };
}

function componentsChanged(previous, current) {
  const before = previous?.components ?? [];
  const after = current?.components ?? [];
  if (!previous?.isBundle && !current?.isBundle) return false;
  if (!before.length && !after.length) return false;
  return JSON.stringify(before) !== JSON.stringify(after);
}

function recommendationUpgrade(previous, current) {
  const before = RECOMMENDATION_RANK.get(canonicalRecommendation(previous?.recommendation));
  const after = RECOMMENDATION_RANK.get(canonicalRecommendation(current?.recommendation));
  // A first deep valuation from no recommendation is enrichment, not a new alert.
  if (before === undefined || after === undefined) return false;
  return before >= 1 && after > before && after >= 2;
}

// The fresh feed records every new listing before it is valued and no longer alerts by itself, so
// the first valuation that says 🔥 is the first time the owner can hear about it (#44).
function firstDeal(previous, current) {
  if (RECOMMENDATION_RANK.has(canonicalRecommendation(previous?.recommendation))) return false;
  return ['strong', 'blast'].includes(canonicalRecommendation(current?.recommendation));
}

function meaningfulPriceDrop(previous, current, marketplaceEvent) {
  const previousPrice = finiteMoney(previous?.price);
  const currentPrice = finiteMoney(current?.price);
  if (previousPrice === null || currentPrice === null || currentPrice >= previousPrice) return false;
  if (marketplaceEvent?.type === 'PRICE_DROP') return true;
  return Boolean(detectMeaningfulPriceDrop({ previousPrice, currentPrice }));
}

export function materialNotificationDeltas(previous, current, { marketplaceEvent = null } = {}) {
  if (!previous) return ['new-listing'];
  const deltas = [];
  if (meaningfulPriceDrop(previous, current, marketplaceEvent)) deltas.push('price-drop');
  if (canonicalCondition(previous.condition) === 'Unknown' && ['CIB', 'New'].includes(canonicalCondition(current.condition))) {
    deltas.push('condition-resolved');
  }
  if (canonicalIdentityStatus(previous.identityStatus) !== 'confirmed'
      && canonicalIdentityStatus(current.identityStatus) === 'confirmed') {
    deltas.push('identity-corrected');
  }
  if (componentsChanged(previous, current)) deltas.push('bundle-components-changed');
  if (recommendationUpgrade(previous, current)) deltas.push('recommendation-upgrade');
  if (firstDeal(previous, current)) deltas.push('first-deal');
  return [...new Set(deltas)];
}

export function normalizeNotificationState(payload = {}) {
  const items = payload?.items && typeof payload.items === 'object' && !Array.isArray(payload.items) ? payload.items : {};
  return {
    version: NOTIFICATION_STATE_VERSION,
    updatedAt: iso(payload?.updatedAt),
    items: Object.fromEntries(Object.entries(items).flatMap(([key, value]) => {
      const snapshot = notificationSnapshot({ ...value?.snapshot, source: value?.snapshot?.source ?? key.split(':')[0], listingId: value?.snapshot?.listingId ?? key.split(':').slice(1).join(':') });
      if (!snapshot) return [];
      return [[key, {
        snapshot,
        firstObservedAt: iso(value?.firstObservedAt),
        lastObservedAt: iso(value?.lastObservedAt),
        notifiedAt: iso(value?.notifiedAt),
        lastNotification: value?.lastNotification ?? null,
        notificationCount: Math.max(0, Number(value?.notificationCount) || 0)
      }]];
    }))
  };
}

export function observeNotification(statePayload, input, {
  surface = 'unknown',
  reason = null,
  marketplaceEvent = null,
  now = new Date().toISOString()
} = {}) {
  const state = normalizeNotificationState(statePayload);
  const buyerProfile = buyerProfileNotificationDecision(input);
  if (!buyerProfile.allow) {
    return {
      state,
      decision: {
        shouldNotify: false,
        key: notificationKey(input?.source, input?.listingId ?? input?.id),
        deltas: [],
        surface: clean(surface) || 'unknown',
        reason: `buyer-profile:${buyerProfile.reason}`,
        notifiedAt: null,
        buyerProfile
      }
    };
  }
  const snapshot = notificationSnapshot(input);
  if (!snapshot) return { state, decision: { shouldNotify: false, key: null, deltas: [], reason: 'invalid-key' } };
  const nowIso = iso(now, new Date().toISOString());
  const previousRecord = state.items[snapshot.key] ?? null;
  const deltas = materialNotificationDeltas(previousRecord?.snapshot ?? null, snapshot, { marketplaceEvent });
  const shouldNotify = deltas.length > 0;
  const notificationReason = clean(reason) || deltas[0] || 'observation';
  const record = {
    snapshot,
    firstObservedAt: previousRecord?.firstObservedAt ?? nowIso,
    lastObservedAt: nowIso,
    notifiedAt: shouldNotify ? nowIso : previousRecord?.notifiedAt ?? null,
    lastNotification: shouldNotify ? {
      at: nowIso,
      surface: clean(surface) || 'unknown',
      reason: notificationReason,
      deltas,
      marketplaceEvent: marketplaceEvent?.type === 'PRICE_DROP' ? {
        type: 'PRICE_DROP',
        previousPrice: finiteMoney(marketplaceEvent.previousPrice),
        currentPrice: finiteMoney(marketplaceEvent.currentPrice),
        dropAmount: finiteMoney(marketplaceEvent.dropAmount),
        dropPercent: Number.isFinite(Number(marketplaceEvent.dropPercent)) ? Number(marketplaceEvent.dropPercent) : null
      } : null
    } : previousRecord?.lastNotification ?? null,
    notificationCount: (previousRecord?.notificationCount ?? 0) + Number(shouldNotify)
  };
  state.items[snapshot.key] = record;
  state.updatedAt = nowIso;
  return {
    state,
    decision: {
      shouldNotify,
      key: snapshot.key,
      deltas,
      surface: clean(surface) || 'unknown',
      reason: notificationReason,
      notifiedAt: record.notifiedAt,
      buyerProfile
    }
  };
}

export function pruneNotificationState(payload, maxItems = NOTIFICATION_STATE_MAX_ITEMS) {
  const state = normalizeNotificationState(payload);
  const entries = Object.entries(state.items)
    .sort(([, a], [, b]) => Date.parse(b.lastObservedAt ?? b.firstObservedAt ?? 0) - Date.parse(a.lastObservedAt ?? a.firstObservedAt ?? 0))
    .slice(0, Math.max(1, Math.floor(Number(maxItems) || NOTIFICATION_STATE_MAX_ITEMS)));
  return { ...state, items: Object.fromEntries(entries) };
}

export async function readNotificationState(file = DEFAULT_NOTIFICATION_STATE_PATH) {
  try {
    return normalizeNotificationState(JSON.parse(await fs.readFile(file, 'utf8')));
  } catch (error) {
    if (error?.code === 'ENOENT') return normalizeNotificationState({});
    throw error;
  }
}

export async function writeNotificationState(payload, file = DEFAULT_NOTIFICATION_STATE_PATH) {
  await atomicWriteJson(file, pruneNotificationState(payload));
}
