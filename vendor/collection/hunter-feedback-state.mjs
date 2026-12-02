export const FEEDBACK_STATE_VERSION = 1;
export const LISTING_FEEDBACK_STATUSES = Object.freeze([
  "acquired",
  "ignored",
  "rejected",
  "sold",
  "notInterested",
  "watch"
]);

const LISTING_STATUS_SET = new Set(LISTING_FEEDBACK_STATUSES);
const SUPPRESSING_STATUSES = new Set(["acquired", "ignored", "rejected", "sold", "notInterested"]);
const WANTED_TARGET_STATES = new Set(["active", "acquired"]);
export const LISTING_REVIEW_DECISIONS = Object.freeze(["BUY", "WATCH", "SKIP", "SOLD", "OTHER"]);
const LISTING_REVIEW_DECISION_SET = new Set(LISTING_REVIEW_DECISIONS);

function requireNonEmpty(value, label) {
  const normalized = String(value ?? "").trim();
  if (!normalized) throw new TypeError(`${label} must be a non-empty value`);
  return normalized;
}

export function normalizeSource(source) {
  return requireNonEmpty(source, "source").toLowerCase();
}

export function listingFeedbackKey(source, listingId) {
  return `${normalizeSource(source)}:${requireNonEmpty(listingId, "listingId")}`;
}

function normalizeSellerIdentifier(identifier) {
  return requireNonEmpty(identifier, "seller identifier").toLowerCase().replace(/\s+/g, " ");
}

export function sellerFeedbackKey(source, identifier) {
  return `${normalizeSource(source)}:${normalizeSellerIdentifier(identifier)}`;
}

function assertObject(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} must be an object`);
  }
}

function normalizeDurableTimestamp(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(`${label} must be a non-empty timestamp`);
  }
  const normalized = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-](\d{2}):(\d{2}))$/.exec(normalized);
  if (!match) {
    throw new TypeError(`${label} must include a calendar date, explicit time and timezone`);
  }

  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , zone, offsetHourText, offsetMinuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const offsetHour = zone === "Z" ? 0 : Number(offsetHourText);
  const offsetMinute = zone === "Z" ? 0 : Number(offsetMinuteText);
  if (
    month < 1 || month > 12 ||
    day < 1 || day > daysInMonth ||
    hour > 23 || minute > 59 || second > 59 ||
    offsetHour > 23 || offsetMinute > 59
  ) {
    throw new TypeError(`${label} must be a valid timestamp`);
  }

  const timestamp = Date.parse(normalized);
  if (!Number.isFinite(timestamp)) {
    throw new TypeError(`${label} must be a valid timestamp`);
  }
  return new Date(timestamp).toISOString();
}
export function normalizeFeedbackState(input) {
  assertObject(input, "feedback state");
  if (input.version !== FEEDBACK_STATE_VERSION) {
    throw new TypeError(`feedback state version must be ${FEEDBACK_STATE_VERSION}`);
  }

  const inputListings = input.listings ?? {};
  const inputSellers = input.sellers ?? {};
  const inputTargets = input.wantedTargets ?? [];
  const inputReviews = input.reviews ?? {};
  assertObject(inputListings, "listings");
  assertObject(inputSellers, "sellers");
  if (!Array.isArray(inputTargets)) throw new TypeError("wantedTargets must be an array");

  const listings = {};
  for (const [storedKey, record] of Object.entries(inputListings)) {
    assertObject(record, `listing ${storedKey}`);
    if (!LISTING_STATUS_SET.has(record.status)) {
      throw new TypeError(`listing ${storedKey} has invalid status: ${record.status}`);
    }
    const source = normalizeSource(record.source);
    const listingId = requireNonEmpty(record.listingId, `listing ${storedKey} listingId`);
    const key = listingFeedbackKey(source, listingId);
    if (storedKey !== key) throw new TypeError(`listing key ${storedKey} must be canonical ${key}`);
    listings[key] = { ...record, source, listingId };
  }

  const sellers = {};
  for (const [storedKey, record] of Object.entries(inputSellers)) {
    assertObject(record, `seller ${storedKey}`);
    if (record.status !== "ignoredSeller") {
      throw new TypeError(`seller ${storedKey} has invalid status: ${record.status}`);
    }
    const source = normalizeSource(record.source);
    const identifier = requireNonEmpty(record.identifier ?? record.name, `seller ${storedKey} identifier`);
    const key = sellerFeedbackKey(source, identifier);
    if (storedKey !== key) throw new TypeError(`seller key ${storedKey} must be canonical ${key}`);
    sellers[key] = { ...record, source, identifier };
  }

  const targetIds = new Set();
  const wantedTargets = inputTargets.map((record, index) => {
    assertObject(record, `wanted target ${index}`);
    const id = requireNonEmpty(record.id, `wanted target ${index} id`);
    const name = requireNonEmpty(record.name, `wanted target ${id} name`);
    const state = record.state ?? "active";
    if (!WANTED_TARGET_STATES.has(state)) throw new TypeError(`wanted target ${id} has invalid state: ${state}`);
    if (targetIds.has(id)) throw new TypeError(`duplicate wanted target id: ${id}`);
    targetIds.add(id);
    const searchNames = {};
    if (record.searchNames !== undefined) {
      assertObject(record.searchNames, `wanted target ${id} searchNames`);
      for (const [source, names] of Object.entries(record.searchNames)) {
        if (!Array.isArray(names)) throw new TypeError(`wanted target ${id} searchNames.${source} must be an array`);
        searchNames[normalizeSource(source)] = [...new Set(names.map((value) => requireNonEmpty(value, `wanted target ${id} search name`)))];
      }
    }
    return { ...record, id, name, state, ...(record.searchNames !== undefined ? { searchNames } : {}) };
  });

  const reviews = {};
  for (const [storedKey, record] of Object.entries(inputReviews)) {
    assertObject(record, `review ${storedKey}`);
    if (!LISTING_REVIEW_DECISION_SET.has(record.decision)) {
      throw new TypeError(`review ${storedKey} has invalid decision: ${record.decision}`);
    }
    const source = normalizeSource(record.source);
    const listingId = requireNonEmpty(record.listingId, `review ${storedKey} listingId`);
    const key = listingFeedbackKey(source, listingId);
    if (storedKey !== key) throw new TypeError(`review key ${storedKey} must be canonical ${key}`);
    const reviewedAt = normalizeDurableTimestamp(record.reviewedAt, `review ${storedKey} reviewedAt`);
    let lastPresented;
    if (record.lastPresented !== undefined) {
      assertObject(record.lastPresented, `review ${storedKey} lastPresented`);
      assertObject(record.lastPresented.baseline, `review ${storedKey} lastPresented.baseline`);
      lastPresented = {
        ...record.lastPresented,
        presentedAt: normalizeDurableTimestamp(
          record.lastPresented.presentedAt,
          `review ${storedKey} lastPresented.presentedAt`
        ),
        baseline: record.lastPresented.baseline
      };
    }
    reviews[key] = {
      ...record,
      source,
      listingId,
      decision: record.decision,
      reviewedAt,
      ...(lastPresented ? { lastPresented } : {})
    };
  }

  return { ...input, version: FEEDBACK_STATE_VERSION, listings, sellers, wantedTargets, reviews };
}

export function getListingFeedback(state, source, listingId) {
  return state?.listings?.[listingFeedbackKey(source, listingId)] ?? null;
}

export function getListingReview(state, source, listingId) {
  return state?.reviews?.[listingFeedbackKey(source, listingId)] ?? null;
}

export function upsertListingReview(state, review) {
  const normalized = normalizeFeedbackState(state);
  const key = listingFeedbackKey(review?.source, review?.listingId);
  return normalizeFeedbackState({
    ...normalized,
    reviews: { ...normalized.reviews, [key]: review }
  });
}
export function shouldSuppressListing(state, source, listingId) {
  return SUPPRESSING_STATUSES.has(getListingFeedback(state, source, listingId)?.status);
}

export function isIgnoredSeller(state, source, identifier) {
  return state?.sellers?.[sellerFeedbackKey(source, identifier)]?.status === "ignoredSeller";
}

export function getWantedTarget(state, idOrName) {
  const needle = requireNonEmpty(idOrName, "wanted target lookup").toLowerCase();
  return state?.wantedTargets?.find(target =>
    target.id.toLowerCase() === needle || target.name.toLowerCase() === needle
  ) ?? null;
}

export function isWantedTargetActive(state, idOrName) {
  return getWantedTarget(state, idOrName)?.state === "active";
}

export function isSearchDisabledByAcquiredTarget(state, source, searchName) {
  const normalizedSource = normalizeSource(source);
  const normalizedName = requireNonEmpty(searchName, "search name");
  return Boolean(state?.wantedTargets?.some((target) =>
    target.state === "acquired" && target.searchNames?.[normalizedSource]?.includes(normalizedName)
  ));
}
