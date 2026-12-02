import fs from 'node:fs/promises';
import path from 'node:path';

import { atomicWriteJson, atomicWriteText } from './atomic-write.mjs';
import {
  DEFAULT_PRICECHARTING_LOCAL_CATALOG_URL,
  DEFAULT_PRICECHARTING_LOCAL_SUPPLEMENT_URL,
  PRICECHARTING_LOCAL_MATCHER_VERSION,
  getDefaultPricechartingLocalCatalogIndex
} from './pricecharting-local-catalog.mjs';
import {
  buildPricechartingLocalMissReportFingerprint,
  canReusePricechartingLocalMissReport
} from './pricecharting-local-miss-report-cache.mjs';
import {
  PRICECHARTING_LOCAL_LOOKUP_REASONS,
  classifyPricechartingLocalLookup
} from './pricecharting-local-miss.mjs';
import { classifyPricechartingLocalMissPattern } from './pricecharting-local-miss-patterns.mjs';
import {
  CEX_SCOUT_LOCAL_CLEANUP_VERSION,
  cexScoutLocalTitleCandidates,
  resolveCexScoutLocalPricecharting
} from './cex-value-scout-local.mjs';

const DATA = path.resolve('data');
const CEX_CATALOG_PATH = path.join(DATA, 'reference', 'cex-pt-catalog.json');
const OUT_JSON = path.join(DATA, 'pricecharting-local-miss-report.json');
const OUT_MD = path.join(DATA, 'pricecharting-local-miss-report.md');

const REASON_PRIORITY = {
  [PRICECHARTING_LOCAL_LOOKUP_REASONS.PRICE_DATA_MISSING]: 5,
  [PRICECHARTING_LOCAL_LOOKUP_REASONS.AMBIGUOUS_LOCAL_MATCH]: 4,
  [PRICECHARTING_LOCAL_LOOKUP_REASONS.LOCAL_MATCH_FAILED]: 3,
  [PRICECHARTING_LOCAL_LOOKUP_REASONS.NOT_IN_LOCAL_CATALOG]: 2,
  [PRICECHARTING_LOCAL_LOOKUP_REASONS.UNSUPPORTED_PLATFORM_OR_REGION]: 1
};

const finitePositive = (value) => value !== null && value !== undefined && value !== ''
  && Number.isFinite(Number(value)) && Number(value) > 0;

function localReferenceHasPrice(reference) {
  return Boolean(reference) && [reference.looseUsd, reference.cibUsd, reference.newUsd].some(finitePositive);
}

function diagnoseGame(game, catalogIndex) {
  const resolved = resolveCexScoutLocalPricecharting(game, catalogIndex);
  if (localReferenceHasPrice(resolved)) {
    return {
      status: 'matched',
      reason: PRICECHARTING_LOCAL_LOOKUP_REASONS.MATCHED,
      lookupTitle: resolved.lookupTitle,
      matchedTitle: resolved.title,
      suggestions: []
    };
  }

  const candidates = cexScoutLocalTitleCandidates(game.boxName);
  const diagnoses = (candidates.length ? candidates : [game.boxName])
    .map((title) => classifyPricechartingLocalLookup({ platform: game.platform, title }, catalogIndex));
  const best = diagnoses
    .filter((entry) => entry.status === 'miss')
    .sort((a, b) => (REASON_PRIORITY[b.reason] ?? 0) - (REASON_PRIORITY[a.reason] ?? 0))[0]
    ?? diagnoses[0];

  return {
    status: 'miss',
    reason: best?.reason ?? PRICECHARTING_LOCAL_LOOKUP_REASONS.NOT_IN_LOCAL_CATALOG,
    lookupTitle: best?.queryTitle ?? game.boxName,
    matchedTitle: best?.match?.title ?? null,
    suggestions: (best?.suggestions ?? []).slice(0, 3)
  };
}

function increment(object, key) {
  object[key] = Number(object[key] || 0) + 1;
}

function patternDiagnostics(diagnosis) {
  if (![PRICECHARTING_LOCAL_LOOKUP_REASONS.LOCAL_MATCH_FAILED,
    PRICECHARTING_LOCAL_LOOKUP_REASONS.NOT_IN_LOCAL_CATALOG].includes(diagnosis.reason)) {
    return null;
  }
  return classifyPricechartingLocalMissPattern({
    queryTitle: diagnosis.lookupTitle,
    suggestions: diagnosis.suggestions
  });
}

function markdown(payload) {
  const lines = [
    '# PriceCharting local PAL miss report', '',
    `Generated: ${payload.meta.generatedAt}`,
    `Matcher: ${payload.meta.matcherVersion}`,
    `CeX cleanup: ${payload.meta.cleanupVersion}`,
    `CeX catalog: ${payload.meta.cexCatalogGeneratedAt ?? '—'}`,
    `PriceCharting catalog: ${payload.meta.pricechartingCatalogGeneratedAt ?? '—'}`,
    `CeX games checked: ${payload.meta.totalGameCount}`,
    `Usable local matches: ${payload.meta.matchedCount}`,
    `Local misses: ${payload.meta.missCount}`, '',
    '## Miss reasons', '',
    '| Reason | Count |',
    '|---|---:|'
  ];

  for (const [reason, count] of Object.entries(payload.meta.reasonCounts).sort((a, b) => b[1] - a[1])) {
    lines.push(`| ${reason} | ${count} |`);
  }

  lines.push('', '## Identity miss patterns', '', '| Pattern | Count |', '|---|---:|');
  for (const [pattern, count] of Object.entries(payload.meta.patternCounts).sort((a, b) => b[1] - a[1])) {
    lines.push(`| ${pattern} | ${count} |`);
  }

  lines.push('', '## Best nearby score bands', '', '| Score band | Count |', '|---|---:|');
  for (const [band, count] of Object.entries(payload.meta.scoreBandCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    lines.push(`| ${band} | ${count} |`);
  }

  lines.push('', '## Misses by platform', '', '| Platform | Misses | Reasons | Top identity patterns |', '|---|---:|---|---|');
  for (const [platform, stats] of Object.entries(payload.meta.perPlatform).sort((a, b) => b[1].missCount - a[1].missCount)) {
    const reasons = Object.entries(stats.reasons).sort((a, b) => b[1] - a[1]).map(([reason, count]) => `${reason}: ${count}`).join('; ');
    const patterns = Object.entries(stats.patterns ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map(([pattern, count]) => `${pattern}: ${count}`).join('; ');
    lines.push(`| ${platform} | ${stats.missCount} | ${reasons || '—'} | ${patterns || '—'} |`);
  }

  lines.push('', '## Example misses', '');
  for (const [reason] of Object.entries(payload.meta.reasonCounts).sort((a, b) => b[1] - a[1])) {
    const examples = payload.misses.filter((item) => item.reason === reason).slice(0, 8);
    if (!examples.length) continue;
    lines.push(`### ${reason}`, '');
    for (const item of examples) {
      const suggestions = item.suggestions.length
        ? ` | nearby: ${item.suggestions.map((candidate) => `${candidate.title} (${candidate.score})`).join(', ')}`
        : '';
      const pattern = item.pattern ? ` | pattern: ${item.pattern}` : '';
      lines.push(`- ${item.platform} | ${item.boxName} | lookup: ${item.lookupTitle}${pattern}${suggestions}`);
    }
    lines.push('');
  }

  lines.push('## Examples by identity miss pattern', '');
  for (const [pattern] of Object.entries(payload.meta.patternCounts).sort((a, b) => b[1] - a[1])) {
    const examples = payload.misses.filter((item) => item.pattern === pattern).slice(0, 6);
    if (!examples.length) continue;
    lines.push(`### ${pattern}`, '');
    for (const item of examples) {
      const best = item.bestSuggestionTitle
        ? ` → ${item.bestSuggestionTitle} (${item.bestSuggestionScore ?? '—'})`
        : '';
      lines.push(`- ${item.platform} | ${item.lookupTitle}${best}`);
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}

async function readTextIfExists(file) {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return '';
    throw error;
  }
}

async function readExistingReport() {
  try {
    return JSON.parse(await fs.readFile(OUT_JSON, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}

const cexCatalog = JSON.parse(await fs.readFile(CEX_CATALOG_PATH, 'utf8'));
const games = Array.isArray(cexCatalog?.games) ? cexCatalog.games : [];
const [pricechartingCatalogText, pricechartingSupplementText, existingReport] = await Promise.all([
  readTextIfExists(DEFAULT_PRICECHARTING_LOCAL_CATALOG_URL),
  readTextIfExists(DEFAULT_PRICECHARTING_LOCAL_SUPPLEMENT_URL),
  readExistingReport()
]);
const inputFingerprint = buildPricechartingLocalMissReportFingerprint({
  games,
  pricechartingCatalogText,
  pricechartingSupplementText,
  matcherVersion: PRICECHARTING_LOCAL_MATCHER_VERSION,
  cleanupVersion: CEX_SCOUT_LOCAL_CLEANUP_VERSION
});

if (canReusePricechartingLocalMissReport(existingReport, inputFingerprint)) {
  console.log(
    `PriceCharting local miss report inputs unchanged; reusing ${existingReport.meta.matchedCount}/${existingReport.meta.totalGameCount} coverage from ${existingReport.meta.generatedAt}.`
  );
  process.exit(0);
}

const catalogIndex = getDefaultPricechartingLocalCatalogIndex();
const misses = [];
const reasonCounts = {};
const patternCounts = {};
const scoreBandCounts = {};
const perPlatform = {};
let matchedCount = 0;

for (const game of games) {
  const diagnosis = diagnoseGame(game, catalogIndex);
  if (diagnosis.status === 'matched') {
    matchedCount += 1;
    continue;
  }

  const pattern = patternDiagnostics(diagnosis);
  increment(reasonCounts, diagnosis.reason);
  if (pattern) {
    increment(patternCounts, pattern.pattern);
    increment(scoreBandCounts, pattern.bestSuggestionScoreBand);
  }
  if (!perPlatform[game.platform]) perPlatform[game.platform] = { missCount: 0, reasons: {}, patterns: {} };
  perPlatform[game.platform].missCount += 1;
  increment(perPlatform[game.platform].reasons, diagnosis.reason);
  if (pattern) increment(perPlatform[game.platform].patterns, pattern.pattern);
  misses.push({
    boxId: game.boxId,
    boxName: game.boxName,
    platform: game.platform,
    reason: diagnosis.reason,
    lookupTitle: diagnosis.lookupTitle,
    matchedTitle: diagnosis.matchedTitle,
    pattern: pattern?.pattern ?? null,
    bestSuggestionTitle: pattern?.bestSuggestionTitle ?? null,
    bestSuggestionScore: pattern?.bestSuggestionScore ?? null,
    bestSuggestionScoreBand: pattern?.bestSuggestionScoreBand ?? null,
    suggestions: diagnosis.suggestions
  });
}

misses.sort((a, b) => a.reason.localeCompare(b.reason)
  || String(a.pattern ?? '').localeCompare(String(b.pattern ?? ''))
  || a.platform.localeCompare(b.platform)
  || a.boxName.localeCompare(b.boxName));

const payload = {
  version: 2,
  meta: {
    generatedAt: new Date().toISOString(),
    matcherVersion: PRICECHARTING_LOCAL_MATCHER_VERSION,
    cleanupVersion: CEX_SCOUT_LOCAL_CLEANUP_VERSION,
    cexCatalogGeneratedAt: cexCatalog?.generatedAt ?? null,
    pricechartingCatalogGeneratedAt: catalogIndex.generatedAt ?? null,
    pricechartingCatalogSource: catalogIndex.source ?? null,
    inputFingerprint,
    totalGameCount: games.length,
    matchedCount,
    missCount: misses.length,
    reasonCounts,
    patternCounts,
    scoreBandCounts,
    perPlatform
  },
  misses
};

await Promise.all([
  atomicWriteJson(OUT_JSON, payload),
  atomicWriteText(OUT_MD, markdown(payload))
]);

console.log(`PriceCharting local miss report: ${matchedCount}/${games.length} usable matches; ${misses.length} misses; ${JSON.stringify(reasonCounts)}; patterns ${JSON.stringify(patternCounts)}.`);
