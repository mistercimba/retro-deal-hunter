import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { atomicWriteJson, atomicWriteText } from './atomic-write.mjs';
import { normalizeTitle } from './pricecharting.mjs';
import { validatePricechartingPalSupplement } from './pricecharting-pal-supplement.mjs';

const DEFAULT_MAIN_PATH = path.resolve('data/reference/pricecharting-pal-catalog.json');
const DEFAULT_SUPPLEMENT_PATH = path.resolve('data/reference/pricecharting-pal-supplement.json');
const DEFAULT_REPORT_JSON = path.resolve('data/pricecharting-pal-reconciliation.json');
const DEFAULT_REPORT_MD = path.resolve('data/pricecharting-pal-reconciliation.md');

const normalizeAliases = (values = []) => [...new Set((Array.isArray(values) ? values : [])
  .map((value) => String(value ?? '').trim())
  .filter(Boolean))];

const identityKey = (entry) => `${entry?.platform ?? ''}|${normalizeTitle(entry?.title ?? entry?.normalizedTitle ?? '')}`;
const cloneEntry = (entry) => ({
  ...entry,
  normalizedTitle: entry?.normalizedTitle || normalizeTitle(entry?.title),
  aliases: normalizeAliases(entry?.aliases)
});

function uniqueMap(entries, keyFn) {
  const map = new Map();
  for (const entry of entries) {
    const key = keyFn(entry);
    if (!key) continue;
    if (!map.has(key)) map.set(key, entry);
    else map.set(key, null);
  }
  return map;
}

function urlMap(entries = []) {
  return new Map(entries
    .filter((entry) => entry?.pricechartingUrl)
    .map((entry) => [String(entry.pricechartingUrl), entry]));
}

function occupiedTitleKeys(entries = []) {
  const occupied = new Map();
  for (const entry of entries) {
    const url = String(entry?.pricechartingUrl ?? '');
    const keys = [entry?.normalizedTitle ?? normalizeTitle(entry?.title), ...(entry?.aliases ?? []).map(normalizeTitle)]
      .filter(Boolean);
    for (const key of keys) {
      const compound = `${entry.platform}|${key}`;
      if (!occupied.has(compound)) occupied.set(compound, url);
      else if (occupied.get(compound) !== url) occupied.set(compound, null);
    }
  }
  return occupied;
}

function safeMergeSupplementIntoMain(mainEntry, supplementEntry, occupied) {
  const aliasesToAdd = normalizeAliases([
    ...(supplementEntry.aliases ?? []),
    ...(normalizeTitle(supplementEntry.title) !== normalizeTitle(mainEntry.title) ? [supplementEntry.title] : [])
  ]).filter((alias) => normalizeTitle(alias) !== normalizeTitle(mainEntry.title));

  for (const alias of aliasesToAdd) {
    const key = `${mainEntry.platform}|${normalizeTitle(alias)}`;
    const owner = occupied.get(key);
    if (owner === null || (owner && owner !== mainEntry.pricechartingUrl)) {
      throw new Error(`PriceCharting PAL reconciliation alias collision: ${mainEntry.platform} / ${alias}`);
    }
  }

  const beforeAliases = new Set(mainEntry.aliases ?? []);
  mainEntry.aliases = normalizeAliases([...(mainEntry.aliases ?? []), ...aliasesToAdd]);
  const addedAliases = mainEntry.aliases.filter((alias) => !beforeAliases.has(alias));

  const filledPrices = [];
  for (const field of ['loose', 'cib', 'new']) {
    if ((mainEntry[field] === null || mainEntry[field] === undefined) && supplementEntry[field] != null) {
      mainEntry[field] = supplementEntry[field];
      filledPrices.push(field);
    }
  }
  if (!mainEntry.pricechartingId && supplementEntry.pricechartingId) mainEntry.pricechartingId = supplementEntry.pricechartingId;
  if (!mainEntry.pricechartingSlug && supplementEntry.pricechartingSlug) mainEntry.pricechartingSlug = supplementEntry.pricechartingSlug;
  if (supplementEntry.fetchedAt) mainEntry.supplementReconciledFetchedAt = supplementEntry.fetchedAt;
  if (supplementEntry.provenance) mainEntry.supplementReconciledProvenance = supplementEntry.provenance;

  return { addedAliases, filledPrices };
}

export function reconcilePricechartingPalFullSnapshot({
  previousMainCatalog,
  currentMainCatalog,
  supplement,
  generatedAt = currentMainCatalog?.generatedAt ?? new Date().toISOString()
} = {}) {
  if (!Array.isArray(previousMainCatalog?.games)) throw new Error('Previous PriceCharting PAL main catalog must contain games');
  if (!Array.isArray(currentMainCatalog?.games)) throw new Error('Current PriceCharting PAL main catalog must contain games');
  const validSupplement = validatePricechartingPalSupplement(supplement);

  const previousGames = previousMainCatalog.games.map(cloneEntry);
  const currentGames = currentMainCatalog.games.map(cloneEntry);
  const previousByUrl = urlMap(previousGames);
  const currentByUrl = urlMap(currentGames);
  const currentByIdentity = uniqueMap(currentGames, identityKey);
  const occupied = occupiedTitleKeys(currentGames);

  const mainVanished = [];
  const mainIdentityChanges = [];
  for (const previous of previousGames) {
    if (!previous?.pricechartingUrl || currentByUrl.has(previous.pricechartingUrl)) continue;
    const sameIdentity = currentByIdentity.get(identityKey(previous));
    if (sameIdentity) {
      mainIdentityChanges.push({
        platform: previous.platform,
        title: previous.title,
        previousUrl: previous.pricechartingUrl,
        currentUrl: sameIdentity.pricechartingUrl,
        currentTitle: sameIdentity.title
      });
    } else {
      mainVanished.push({
        platform: previous.platform,
        title: previous.title,
        previousUrl: previous.pricechartingUrl
      });
    }
  }

  const remainingSupplement = [];
  const promotedSupplement = [];
  const unresolvedSupplement = [];
  const supplementIdentityConflicts = [];
  let addedAliasCount = 0;
  let filledPriceCount = 0;

  for (const supplementEntry of validSupplement.games) {
    const exact = currentByUrl.get(supplementEntry.pricechartingUrl) ?? null;
    if (exact) {
      if (exact.platform !== supplementEntry.platform) {
        throw new Error(`PriceCharting PAL reconciliation URL platform collision: ${supplementEntry.pricechartingUrl}`);
      }
      const merged = safeMergeSupplementIntoMain(exact, supplementEntry, occupied);
      addedAliasCount += merged.addedAliases.length;
      filledPriceCount += merged.filledPrices.length;
      promotedSupplement.push({
        platform: exact.platform,
        title: supplementEntry.title,
        mainTitle: exact.title,
        pricechartingUrl: exact.pricechartingUrl,
        addedAliases: merged.addedAliases,
        filledPrices: merged.filledPrices
      });
      continue;
    }

    const sameIdentity = currentByIdentity.get(identityKey(supplementEntry));
    if (sameIdentity) {
      supplementIdentityConflicts.push({
        platform: supplementEntry.platform,
        supplementTitle: supplementEntry.title,
        supplementUrl: supplementEntry.pricechartingUrl,
        currentTitle: sameIdentity.title,
        currentUrl: sameIdentity.pricechartingUrl
      });
    } else {
      unresolvedSupplement.push({
        platform: supplementEntry.platform,
        title: supplementEntry.title,
        pricechartingUrl: supplementEntry.pricechartingUrl
      });
    }
    remainingSupplement.push(supplementEntry);
  }

  const changedSupplement = promotedSupplement.length > 0;
  const reconciledSupplement = {
    ...validSupplement,
    generatedAt: changedSupplement ? generatedAt : validSupplement.generatedAt,
    games: remainingSupplement
  };
  const reconciledMainCatalog = {
    ...currentMainCatalog,
    games: currentGames,
    reconciliation: {
      generatedAt,
      supplementInputCount: validSupplement.games.length,
      supplementPromotedCount: promotedSupplement.length,
      supplementRemainingCount: remainingSupplement.length,
      addedAliasCount,
      filledPriceCount
    }
  };

  const report = {
    version: 1,
    generatedAt,
    source: 'pricecharting-pal-full-reconciliation',
    previousMainGeneratedAt: previousMainCatalog.generatedAt ?? null,
    currentMainGeneratedAt: currentMainCatalog.generatedAt ?? null,
    previousMainGameCount: previousGames.length,
    currentMainGameCount: currentGames.length,
    supplementInputCount: validSupplement.games.length,
    supplementPromotedCount: promotedSupplement.length,
    supplementRemainingCount: remainingSupplement.length,
    addedAliasCount,
    filledPriceCount,
    mainVanishedCount: mainVanished.length,
    mainIdentityChangeCount: mainIdentityChanges.length,
    supplementIdentityConflictCount: supplementIdentityConflicts.length,
    unresolvedSupplementCount: unresolvedSupplement.length,
    promotedSupplement,
    unresolvedSupplement,
    supplementIdentityConflicts,
    mainIdentityChanges,
    mainVanished
  };

  return {
    mainCatalog: reconciledMainCatalog,
    supplement: reconciledSupplement,
    report,
    supplementChanged: changedSupplement,
    mainChanged: promotedSupplement.length > 0
  };
}

export function reconciliationMarkdown(report) {
  const lines = [
    '# PriceCharting PAL full snapshot reconciliation', '',
    `Generated: ${report.generatedAt}`,
    `Main catalog: ${report.previousMainGameCount} → ${report.currentMainGameCount}`,
    `Supplement: ${report.supplementInputCount} input / ${report.supplementPromotedCount} promoted / ${report.supplementRemainingCount} retained`,
    `Aliases added: ${report.addedAliasCount}`,
    `Missing main prices filled from exact supplement URLs: ${report.filledPriceCount}`,
    `Main vanished: ${report.mainVanishedCount}`,
    `Main identity URL changes: ${report.mainIdentityChangeCount}`,
    `Supplement identity conflicts retained: ${report.supplementIdentityConflictCount}`,
    `Unresolved supplement retained: ${report.unresolvedSupplementCount}`, '',
    '> Reconciliation is conservative: only exact PriceCharting URLs are promoted out of the supplement. Same-title/different-URL entries are retained for manual/targeted follow-up.', ''
  ];

  const section = (title, rows, render) => {
    if (!rows.length) return;
    lines.push(`## ${title}`, '');
    for (const row of rows) lines.push(`- ${render(row)}`);
    lines.push('');
  };
  section('Promoted supplement entries', report.promotedSupplement,
    (row) => `${row.platform} — ${row.title} → ${row.mainTitle} — ${row.pricechartingUrl}`);
  section('Supplement identity conflicts retained', report.supplementIdentityConflicts,
    (row) => `${row.platform} — ${row.supplementTitle}: ${row.supplementUrl} ≠ ${row.currentUrl}`);
  section('Unresolved supplement entries retained', report.unresolvedSupplement,
    (row) => `${row.platform} — ${row.title} — ${row.pricechartingUrl}`);
  section('Main identity URL changes', report.mainIdentityChanges,
    (row) => `${row.platform} — ${row.title}: ${row.previousUrl} → ${row.currentUrl}`);
  section('Main products vanished', report.mainVanished,
    (row) => `${row.platform} — ${row.title} — ${row.previousUrl}`);
  return `${lines.join('\n')}\n`;
}

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

function optionValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

export async function reconcilePricechartingPalFiles({
  previousPath,
  currentPath = DEFAULT_MAIN_PATH,
  supplementPath = DEFAULT_SUPPLEMENT_PATH,
  reportJsonPath = DEFAULT_REPORT_JSON,
  reportMdPath = DEFAULT_REPORT_MD
} = {}) {
  if (!previousPath) throw new Error('Full reconciliation requires --previous <catalog-before-refresh.json>');
  const [previousMainCatalog, currentMainCatalog, supplement] = await Promise.all([
    readJson(path.resolve(previousPath)),
    readJson(path.resolve(currentPath)),
    readJson(path.resolve(supplementPath))
  ]);
  const result = reconcilePricechartingPalFullSnapshot({ previousMainCatalog, currentMainCatalog, supplement });
  await Promise.all([
    atomicWriteJson(path.resolve(currentPath), result.mainCatalog),
    atomicWriteJson(path.resolve(supplementPath), result.supplement),
    atomicWriteJson(path.resolve(reportJsonPath), result.report),
    atomicWriteText(path.resolve(reportMdPath), reconciliationMarkdown(result.report))
  ]);
  return result;
}

async function main() {
  const result = await reconcilePricechartingPalFiles({
    previousPath: optionValue('--previous'),
    currentPath: optionValue('--current') ?? DEFAULT_MAIN_PATH,
    supplementPath: optionValue('--supplement') ?? DEFAULT_SUPPLEMENT_PATH,
    reportJsonPath: optionValue('--report-json') ?? DEFAULT_REPORT_JSON,
    reportMdPath: optionValue('--report-md') ?? DEFAULT_REPORT_MD
  });
  console.log(
    `PriceCharting PAL reconciliation: ${result.report.supplementPromotedCount} supplement promoted, `
    + `${result.report.supplementRemainingCount} retained, ${result.report.mainVanishedCount} main vanished, `
    + `${result.report.mainIdentityChangeCount} main identity URL changes.`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
