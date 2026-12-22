import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function isOlxPublishInvalidatingPath(pathname) {
  if (pathname.startsWith('data/reference/cex-lookup/')) return false;
  if (pathname === '.github/workflows/olx-search.yml') return true;
  if (pathname === 'package.json' || pathname === 'package-lock.json') return true;
  if (pathname.startsWith('config/')) return true;
  if (pathname.startsWith('data/reference/')) return true;
  if (pathname.startsWith('scripts/')) return !/^scripts\/test-/.test(pathname);
  return false;
}

const PRICECHARTING_PAL_RUNTIME_PATHS = new Set([
  '.github/workflows/pricecharting-pal-refresh.yml',
  'package.json',
  'package-lock.json',
  'scripts/atomic-write.mjs',
  'scripts/build-pricecharting-pal-catalog.mjs',
  'scripts/build-pricecharting-pal-search-index.mjs',
  'scripts/pricecharting.mjs',
  'scripts/pricecharting-pal-reconcile.mjs',
  'scripts/pricecharting-pal-supplement.mjs',
  'scripts/publish-basis-guard.mjs'
]);

export function isPricechartingPalPublishInvalidatingPath(pathname) {
  if (PRICECHARTING_PAL_RUNTIME_PATHS.has(pathname)) return true;
  if (pathname.startsWith('tools/pricecharting-pal-scraper/')) return true;
  if (pathname === 'data/reference/pricecharting-pal-catalog.json') return true;
  if (pathname === 'data/reference/pricecharting-pal-supplement.json') return true;
  return false;
}

const PRICECHARTING_TARGETED_RUNTIME_PATHS = new Set([
  '.github/workflows/pricecharting-targeted-refresh.yml',
  'package.json',
  'package-lock.json',
  'scripts/atomic-write.mjs',
  'scripts/pricecharting-local-catalog.mjs',
  'scripts/pricecharting-local-miss.mjs',
  'scripts/pricecharting-pal-supplement.mjs',
  'scripts/pricecharting-targeted-refresh.mjs',
  'scripts/pricecharting.mjs',
  'scripts/publish-basis-guard.mjs',
  'scripts/refresh-pricecharting-product.mjs'
]);

export function isPricechartingTargetedPublishInvalidatingPath(pathname) {
  if (PRICECHARTING_TARGETED_RUNTIME_PATHS.has(pathname)) return true;
  if (pathname === 'data/reference/pricecharting-pal-catalog.json') return true;
  if (pathname === 'data/reference/pricecharting-pal-supplement.json') return true;
  return false;
}

const CEX_SCOUT_RUNTIME_PATHS = new Set([
  '.github/workflows/cex-value-scout.yml',
  'package.json',
  'package-lock.json',
  'scripts/atomic-write.mjs',
  'scripts/catalog-observability.mjs',
  'scripts/cex-catalog-events.mjs',
  'scripts/cex-local-catalog.mjs',
  'scripts/cex-lookup-index.mjs',
  'scripts/cex-value-scout.mjs',
  'scripts/cex-value-scout-filter.mjs',
  'scripts/cex-value-scout-local.mjs',
  'scripts/cex-value-scout-pagination.mjs',
  'scripts/cex-variant-signals.mjs',
  'scripts/pricecharting-local-catalog.mjs',
  'scripts/pricecharting-local-miss.mjs',
  'scripts/pricecharting-local-miss-patterns.mjs',
  'scripts/pricecharting-local-miss-report-cache.mjs',
  'scripts/pricecharting-pal-supplement.mjs',
  'scripts/pricecharting.mjs',
  'scripts/prune-operational-state.mjs',
  'scripts/publish-basis-guard.mjs',
  'scripts/report-cex-catalog-events.mjs',
  'scripts/report-pricecharting-local-misses.mjs'
]);

export function isCexScoutPublishInvalidatingPath(pathname) {
  if (CEX_SCOUT_RUNTIME_PATHS.has(pathname)) return true;
  if (pathname === 'data/reference/cex-pt-catalog.json') return true;
  if (pathname === 'data/reference/pricecharting-pal-catalog.json') return true;
  if (pathname === 'data/reference/pricecharting-pal-supplement.json') return true;
  return false;
}

const VINTED_FRESH_RUNTIME_PATHS = new Set([
  '.github/workflows/vinted-search.yml',
  'package.json',
  'package-lock.json',
  'scripts/atomic-write.mjs',
  'scripts/feedback-integration.mjs',
  'scripts/feedback-state.mjs',
  'scripts/fresh-delta.mjs',
  'scripts/fresh-listings.mjs',
  'scripts/notification-state.mjs',
  'scripts/pricecharting-local-catalog.mjs',
  'scripts/pricecharting-pal-supplement.mjs',
  'scripts/pricecharting.mjs',
  'scripts/publish-basis-guard.mjs',
  'scripts/publish-fresh-delta.mjs',
  'scripts/publish-fresh-listings.mjs',
  'scripts/push-fresh-listings.sh',
  'scripts/search-vinted.mjs',
  'scripts/search-with-retry.mjs',
  'scripts/triage.mjs',
  'scripts/vinted-review-queue.mjs',
  'scripts/vinted-platform-evidence.mjs',
  'scripts/vinted-search-policy.mjs'
]);

export function isVintedFreshPublishInvalidatingPath(pathname) {
  if (VINTED_FRESH_RUNTIME_PATHS.has(pathname)) return true;
  // Target rules read by triage.mjs (#19).
  if (pathname.startsWith('scripts/targets/')) return true;
  if (pathname === 'config/searches.json' || pathname === 'config/feedback.json') return true;
  if (pathname === 'data/reference/pricecharting-pal-catalog.json') return true;
  if (pathname === 'data/reference/pricecharting-pal-supplement.json') return true;
  return false;
}

const VINTED_ENRICH_RUNTIME_PATHS = new Set([
  '.github/workflows/vinted-search.yml',
  'package.json',
  'package-lock.json',
  'scripts/atomic-write.mjs',
  'scripts/cex-local-cache-seed.mjs',
  'scripts/cex-local-catalog.mjs',
  'scripts/cex-marketplace-local.mjs',
  'scripts/cex-match.mjs',
  'scripts/cex-variant-signals.mjs',
  'scripts/completed-review.mjs',
  'scripts/listing-cut.mjs',
  'scripts/listing-text-signals.mjs',
  'scripts/feedback-integration.mjs',
  'scripts/feedback-state.mjs',
  'scripts/olx-listing-evidence.mjs',
  'scripts/pricecharting-local-catalog.mjs',
  'scripts/pricecharting-pal-supplement.mjs',
  'scripts/pricecharting.mjs',
  'scripts/prune-operational-state.mjs',
  'scripts/publish-basis-guard.mjs'
]);
const VINTED_ENRICH_RUNTIME_PREFIXES = [
  'scripts/bundle-',
  'scripts/component-',
  'scripts/deal-',
  'scripts/enrich-new',
  'scripts/enrich-cex',
  'scripts/marketplace-',
  'scripts/semantic-',
  // Target rules read by vinted-review-queue and vinted-platform-evidence (#19).
  'scripts/targets/',
  'scripts/valuation-',
  'scripts/vinted-'
];

export function isVintedEnrichPublishInvalidatingPath(pathname) {
  if (pathname.startsWith('data/reference/cex-lookup/')) return false;
  if (/^scripts\/test-/.test(pathname)) return false;
  if (VINTED_ENRICH_RUNTIME_PATHS.has(pathname)) return true;
  if (VINTED_ENRICH_RUNTIME_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  if (pathname.startsWith('config/')) return true;
  if (pathname.startsWith('data/reference/')) return true;
  return false;
}

const PUBLISH_PROFILES = Object.freeze({
  olx: Object.freeze({ label: 'OLX', invalidates: isOlxPublishInvalidatingPath }),
  'pricecharting-pal': Object.freeze({
    label: 'PriceCharting PAL',
    invalidates: isPricechartingPalPublishInvalidatingPath
  }),
  'pricecharting-targeted': Object.freeze({
    label: 'PriceCharting targeted refresh',
    invalidates: isPricechartingTargetedPublishInvalidatingPath
  }),
  'cex-scout': Object.freeze({
    label: 'CeX Value Scout',
    invalidates: isCexScoutPublishInvalidatingPath
  }),
  'vinted-fresh': Object.freeze({
    label: 'Vinted fresh',
    invalidates: isVintedFreshPublishInvalidatingPath
  }),
  'vinted-enrich': Object.freeze({
    label: 'Vinted enrichment',
    invalidates: isVintedEnrichPublishInvalidatingPath
  })
});

function publishProfile(profile) {
  const normalized = String(profile ?? '').trim().toLowerCase();
  const config = PUBLISH_PROFILES[normalized];
  if (!config) throw new Error(`Unknown publish basis profile: ${profile || '(missing)'}`);
  return { name: normalized, ...config };
}

export function getChangedPaths(baseSha, targetRef, { cwd = process.cwd() } = {}) {
  if (!baseSha) throw new Error('Missing publish basis SHA.');
  if (!targetRef) throw new Error('Missing publish target ref.');

  execFileSync('git', ['rev-parse', '--verify', `${baseSha}^{commit}`], {
    cwd,
    stdio: 'ignore'
  });
  execFileSync('git', ['rev-parse', '--verify', `${targetRef}^{commit}`], {
    cwd,
    stdio: 'ignore'
  });

  const output = execFileSync(
    'git',
    ['diff', '--name-only', '--find-renames', `${baseSha}..${targetRef}`],
    { cwd, encoding: 'utf8' }
  );

  return output.split('\n').map((line) => line.trim()).filter(Boolean);
}

export function inspectPublishBasis(profile, baseSha, targetRef = 'origin/main', options = {}) {
  const config = publishProfile(profile);
  const changedPaths = getChangedPaths(baseSha, targetRef, options);
  const invalidatingPaths = changedPaths.filter(config.invalidates);
  return {
    profile: config.name,
    label: config.label,
    baseSha,
    targetRef,
    changedPaths,
    invalidatingPaths,
    safeToPublish: invalidatingPaths.length === 0
  };
}

export function assertPublishBasisCurrent(profile, baseSha, targetRef = 'origin/main', options = {}) {
  const result = inspectPublishBasis(profile, baseSha, targetRef, options);
  if (result.invalidatingPaths.length > 0) {
    const details = result.invalidatingPaths.map((pathname) => `  - ${pathname}`).join('\n');
    throw new Error(
      `${result.label} outputs were generated from stale pipeline inputs. Refusing publication.\n` +
      `Basis: ${baseSha}\nTarget: ${targetRef}\nInvalidating changes:\n${details}`
    );
  }
  return result;
}

export function inspectOlxPublishBasis(baseSha, targetRef = 'origin/main', options = {}) {
  return inspectPublishBasis('olx', baseSha, targetRef, options);
}

export function assertOlxPublishBasisCurrent(baseSha, targetRef = 'origin/main', options = {}) {
  return assertPublishBasisCurrent('olx', baseSha, targetRef, options);
}

export function inspectPricechartingPalPublishBasis(baseSha, targetRef = 'origin/main', options = {}) {
  return inspectPublishBasis('pricecharting-pal', baseSha, targetRef, options);
}

export function assertPricechartingPalPublishBasisCurrent(baseSha, targetRef = 'origin/main', options = {}) {
  return assertPublishBasisCurrent('pricecharting-pal', baseSha, targetRef, options);
}

export function inspectPricechartingTargetedPublishBasis(baseSha, targetRef = 'origin/main', options = {}) {
  return inspectPublishBasis('pricecharting-targeted', baseSha, targetRef, options);
}

export function assertPricechartingTargetedPublishBasisCurrent(baseSha, targetRef = 'origin/main', options = {}) {
  return assertPublishBasisCurrent('pricecharting-targeted', baseSha, targetRef, options);
}

export function inspectCexScoutPublishBasis(baseSha, targetRef = 'origin/main', options = {}) {
  return inspectPublishBasis('cex-scout', baseSha, targetRef, options);
}

export function assertCexScoutPublishBasisCurrent(baseSha, targetRef = 'origin/main', options = {}) {
  return assertPublishBasisCurrent('cex-scout', baseSha, targetRef, options);
}

export function inspectVintedFreshPublishBasis(baseSha, targetRef = 'origin/main', options = {}) {
  return inspectPublishBasis('vinted-fresh', baseSha, targetRef, options);
}

export function assertVintedFreshPublishBasisCurrent(baseSha, targetRef = 'origin/main', options = {}) {
  return assertPublishBasisCurrent('vinted-fresh', baseSha, targetRef, options);
}

export function inspectVintedEnrichPublishBasis(baseSha, targetRef = 'origin/main', options = {}) {
  return inspectPublishBasis('vinted-enrich', baseSha, targetRef, options);
}

export function assertVintedEnrichPublishBasisCurrent(baseSha, targetRef = 'origin/main', options = {}) {
  return assertPublishBasisCurrent('vinted-enrich', baseSha, targetRef, options);
}

const invokedAsScript = process.argv[1]
  && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (invokedAsScript) {
  const profile = process.env.PUBLISH_BASIS_PROFILE || 'olx';
  const baseSha = process.argv[2] || process.env.PUBLISH_BASIS_SHA;
  const targetRef = process.argv[3] || process.env.PUBLISH_TARGET_REF || 'origin/main';
  try {
    const result = assertPublishBasisCurrent(profile, baseSha, targetRef);
    if (result.changedPaths.length === 0) {
      console.log(`${result.label} publish basis is current at ${targetRef}.`);
    } else {
      console.log(
        `${result.label} publish basis changed only in non-invalidating paths (${result.changedPaths.length}); publication may continue.`
      );
    }
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(42);
  }
}