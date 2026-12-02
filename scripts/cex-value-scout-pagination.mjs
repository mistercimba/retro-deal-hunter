import {
  isAllowedCexGameCategory,
  platformForCexGameCategory
} from './cex-value-scout-filter.mjs';

const DEFAULT_LIMITS = Object.freeze({
  maxPartitionDepth: 8,
  maxPartitions: 128,
  maxRequests: 512
});

const finiteNonNegativeInteger = (value) => {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : null;
};

const finiteNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const identityForHit = (hit = {}) => {
  const boxId = String(hit?.boxId ?? '').trim();
  if (boxId) return `box:${boxId}`;
  const objectId = String(hit?.objectID ?? '').trim();
  return objectId ? `object:${objectId}` : null;
};

const partitionBoundsKey = (partition = {}) => `${partition.lowerExclusive ?? '-inf'}..${partition.upperInclusive ?? '+inf'}`;

function pivotCandidates(hits = [], attribute) {
  const values = [...new Set(hits
    .map((hit) => finiteNumber(hit?.[attribute]))
    .filter((value) => value !== null))]
    .sort((a, b) => a - b);
  if (!values.length) return [];
  const middle = Math.floor((values.length - 1) / 2);
  const ordered = [];
  for (let offset = 0; offset < values.length; offset += 1) {
    const left = middle - offset;
    const right = middle + offset;
    if (left >= 0 && !ordered.includes(values[left])) ordered.push(values[left]);
    if (right < values.length && !ordered.includes(values[right])) ordered.push(values[right]);
  }
  return ordered;
}

export function allowedCexGameCategories(categoryNames = []) {
  return [...new Set((Array.isArray(categoryNames) ? categoryNames : [])
    .map((category) => String(category ?? '').trim())
    .filter((category) => category && isAllowedCexGameCategory(category)))];
}

export async function fetchAllCexCategoryPages({
  categoryFriendlyName,
  hitsPerPage,
  queryPage,
  partitionAttribute = 'sellPrice',
  maxPartitionDepth = DEFAULT_LIMITS.maxPartitionDepth,
  maxPartitions = DEFAULT_LIMITS.maxPartitions,
  maxRequests = DEFAULT_LIMITS.maxRequests
}) {
  const platform = platformForCexGameCategory(categoryFriendlyName);
  if (!platform) {
    return {
      categoryFriendlyName,
      platform: null,
      skipped: true,
      hits: [],
      nbHits: null,
      rootNbHits: null,
      fetchedHits: 0,
      uniqueHits: 0,
      duplicateHits: 0,
      pagesFetched: 0,
      totalRequests: 0,
      partitionRequests: 0,
      partitionCount: 0,
      maxPartitionDepth: 0,
      partitionStrategy: null,
      complete: false,
      incompleteReason: 'category-not-allowlisted',
      error: null
    };
  }

  const pageSize = finiteNonNegativeInteger(hitsPerPage);
  if (!pageSize || typeof queryPage !== 'function') {
    throw new Error('CeX pagination requires a positive hitsPerPage and queryPage function.');
  }

  const limits = {
    maxPartitionDepth: Math.max(0, finiteNonNegativeInteger(maxPartitionDepth) ?? DEFAULT_LIMITS.maxPartitionDepth),
    maxPartitions: Math.max(1, finiteNonNegativeInteger(maxPartitions) ?? DEFAULT_LIMITS.maxPartitions),
    maxRequests: Math.max(1, finiteNonNegativeInteger(maxRequests) ?? DEFAULT_LIMITS.maxRequests)
  };

  let totalRequests = 0;
  let partitionRequests = 0;
  let partitioned = false;
  let partitionCount = 0;
  let observedMaxDepth = 0;
  let firstPageHits = 0;
  let rootNbHits = null;
  let incompleteReason = null;
  let error = null;
  const leafHits = [];
  const seenPartitionBounds = new Set();
  let observedNbHitsMin = null;
  let observedNbHitsMax = null;

  const noteCount = (value) => {
    const count = finiteNonNegativeInteger(value);
    if (count === null) return null;
    observedNbHitsMin = observedNbHitsMin === null ? count : Math.min(observedNbHitsMin, count);
    observedNbHitsMax = observedNbHitsMax === null ? count : Math.max(observedNbHitsMax, count);
    return count;
  };

  const guardedQuery = async (page, partition, depth) => {
    if (totalRequests >= limits.maxRequests) {
      const guardError = new Error(`CeX partition request guard exceeded (${limits.maxRequests}).`);
      guardError.code = 'max-requests-exceeded';
      throw guardError;
    }
    totalRequests += 1;
    if (partition) partitionRequests += 1;
    observedMaxDepth = Math.max(observedMaxDepth, depth);
    return queryPage(page, partition);
  };

  const fetchRemainingPages = async ({ firstResponse, partition, depth, expectedCount }) => {
    const hits = Array.isArray(firstResponse?.hits) ? [...firstResponse.hits] : [];
    const nbPages = finiteNonNegativeInteger(firstResponse?.nbPages);
    const accessiblePages = nbPages ?? Math.ceil(expectedCount / pageSize);

    for (let page = 1; page < accessiblePages; page += 1) {
      const response = await guardedQuery(page, partition, depth);
      const responseCount = noteCount(response?.nbHits);
      if (responseCount !== null && responseCount !== expectedCount) {
        const driftError = new Error(`CeX index changed during scan: expected nbHits=${expectedCount}, observed nbHits=${responseCount}.`);
        driftError.code = 'index-mutated-during-scan';
        throw driftError;
      }
      hits.push(...(Array.isArray(response?.hits) ? response.hits : []));
    }

    if (expectedCount > accessiblePages * pageSize) {
      return { needsPartitioning: true, probeHits: hits };
    }

    if (hits.length < expectedCount) {
      const shortError = new Error(`Incomplete CeX partition: fetchedHits=${hits.length}, nbHits=${expectedCount}.`);
      shortError.code = 'pagination-underflow';
      throw shortError;
    }
    return { needsPartitioning: false, hits };
  };

  const scanPartition = async ({ partition = null, depth = 0, firstResponse = null, expectedCount = null }) => {
    if (depth > limits.maxPartitionDepth) {
      const depthError = new Error(`CeX partition depth guard exceeded (${limits.maxPartitionDepth}).`);
      depthError.code = 'max-depth-exceeded';
      throw depthError;
    }

    const response = firstResponse ?? await guardedQuery(0, partition, depth);
    const count = expectedCount ?? noteCount(response?.nbHits);
    if (count === null) {
      const countError = new Error('CeX response omitted a usable nbHits count; completeness cannot be proven.');
      countError.code = 'missing-nb-hits';
      throw countError;
    }
    if (firstResponse && noteCount(response?.nbHits) !== null && finiteNonNegativeInteger(response?.nbHits) !== count) {
      const driftError = new Error(`CeX index changed during scan: expected nbHits=${count}, observed nbHits=${response?.nbHits}.`);
      driftError.code = 'index-mutated-during-scan';
      throw driftError;
    }

    if (depth === 0 && partition === null) {
      rootNbHits = count;
      firstPageHits = Array.isArray(response?.hits) ? response.hits.length : 0;
    }

    const paged = await fetchRemainingPages({ firstResponse: response, partition, depth, expectedCount: count });
    if (!paged.needsPartitioning) {
      if (partition) partitionCount += 1;
      if (partitionCount > limits.maxPartitions) {
        const partitionError = new Error(`CeX partition count guard exceeded (${limits.maxPartitions}).`);
        partitionError.code = 'max-partitions-exceeded';
        throw partitionError;
      }
      leafHits.push(...paged.hits);
      return;
    }

    partitioned = true;
    if (depth >= limits.maxPartitionDepth) {
      const depthError = new Error(`CeX partition depth guard exceeded (${limits.maxPartitionDepth}).`);
      depthError.code = 'max-depth-exceeded';
      throw depthError;
    }

    const candidates = pivotCandidates(paged.probeHits, partitionAttribute);
    if (!candidates.length) {
      const attributeError = new Error(`CeX partition attribute ${partitionAttribute} is unavailable in probe hits.`);
      attributeError.code = 'partition-attribute-unavailable';
      throw attributeError;
    }

    let split = null;
    for (const pivot of candidates) {
      const left = {
        attribute: partitionAttribute,
        lowerExclusive: partition?.lowerExclusive ?? null,
        upperInclusive: pivot
      };
      const right = {
        attribute: partitionAttribute,
        lowerExclusive: pivot,
        upperInclusive: partition?.upperInclusive ?? null
      };
      const leftKey = partitionBoundsKey(left);
      const rightKey = partitionBoundsKey(right);
      if (leftKey === rightKey || seenPartitionBounds.has(leftKey) || seenPartitionBounds.has(rightKey)) continue;

      let leftResponse;
      let rightResponse;
      try {
        leftResponse = await guardedQuery(0, left, depth + 1);
        rightResponse = await guardedQuery(0, right, depth + 1);
      } catch (cause) {
        if (cause?.code) throw cause;
        const queryError = new Error(`CeX partition query failed: ${cause?.message ?? String(cause)}`);
        queryError.code = 'partition-query-failed';
        throw queryError;
      }
      const leftCount = noteCount(leftResponse?.nbHits);
      const rightCount = noteCount(rightResponse?.nbHits);
      if (leftCount === null || rightCount === null) continue;
      if (leftCount + rightCount !== count) {
        const driftError = new Error(`CeX partition counts no longer reconcile: parent=${count}, children=${leftCount + rightCount}.`);
        driftError.code = 'index-mutated-during-scan';
        throw driftError;
      }
      if (leftCount <= 0 || rightCount <= 0 || leftCount >= count || rightCount >= count) continue;
      split = { left, right, leftResponse, rightResponse, leftCount, rightCount };
      seenPartitionBounds.add(leftKey);
      seenPartitionBounds.add(rightKey);
      break;
    }

    if (!split) {
      const progressError = new Error(`CeX partitioning on ${partitionAttribute} could not reduce nbHits=${count}.`);
      progressError.code = 'partition-zero-progress';
      throw progressError;
    }

    await scanPartition({ partition: split.left, depth: depth + 1, firstResponse: split.leftResponse, expectedCount: split.leftCount });
    await scanPartition({ partition: split.right, depth: depth + 1, firstResponse: split.rightResponse, expectedCount: split.rightCount });
  };

  try {
    await scanPartition({});
  } catch (cause) {
    incompleteReason = cause?.code ?? 'query-failed';
    error = { page: null, message: cause?.message ?? String(cause) };
  }

  const identities = new Map();
  let missingIdentityCount = 0;
  for (const hit of leafHits) {
    const identity = identityForHit(hit);
    if (!identity) {
      missingIdentityCount += 1;
      continue;
    }
    if (!identities.has(identity)) identities.set(identity, hit);
  }
  const uniqueHits = identities.size;
  const fetchedHits = leafHits.length;
  const duplicateHits = Math.max(0, fetchedHits - uniqueHits);
  if (!incompleteReason && missingIdentityCount > 0) {
    incompleteReason = 'stable-identity-missing';
    error = { page: null, message: `${missingIdentityCount} CeX hit(s) lacked boxId/objectID; completeness cannot be proven.` };
  }
  if (!incompleteReason && rootNbHits !== null && uniqueHits !== rootNbHits) {
    incompleteReason = 'unique-hit-count-mismatch';
    error = { page: null, message: `Incomplete CeX category refresh: uniqueHits=${uniqueHits}, nbHits=${rootNbHits}.` };
  }

  const complete = incompleteReason === null && rootNbHits !== null && uniqueHits === rootNbHits;
  return {
    categoryFriendlyName,
    platform,
    skipped: false,
    hits: [...identities.values()],
    nbHits: rootNbHits,
    rootNbHits,
    fetchedHits,
    uniqueHits,
    duplicateHits,
    firstPageHits,
    pagesFetched: totalRequests,
    totalRequests,
    partitionRequests,
    partitionCount,
    maxPartitionDepth: observedMaxDepth,
    partitionStrategy: partitioned ? `numeric-range:${partitionAttribute}` : 'normal-pagination',
    observedNbHitsMin,
    observedNbHitsMax,
    complete,
    incompleteReason,
    error
  };
}

export function isCompleteCexCatalogRefresh(categoryStats = [], errors = []) {
  return Array.isArray(categoryStats)
    && categoryStats.length > 0
    && categoryStats.every((category) => category?.complete === true)
    && Array.isArray(errors)
    && errors.length === 0;
}
