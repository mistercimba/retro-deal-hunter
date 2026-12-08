// Golden target test (#19): every frozen public listing goes through the target-aware
// stages (Vinted triage and review queue, OLX target identification, deal type, quality
// filter) and the result must stay exactly the same while target rules are refactored.
//
// When a change is MEANT to alter results (e.g. retiring the Magic target), refresh with:
//   UPDATE_TARGET_GOLDEN=1 node scripts/test-target-golden.mjs
// and review the diff of test/fixtures/target-golden-expected.json in the PR.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classify } from './triage.mjs';
import { preDetailRejectReason, reviewPriority } from './vinted-review-queue.mjs';
import { correctVintedCandidatePlatformFromTitle, correctVintedTriagePlatform, resolveVintedPlatformEvidence, vintedPlatformDef } from './vinted-platform-evidence.mjs';
import { inferFreshPlatform } from './fresh-listings.mjs';
import { dealScore, dealType, detailGroupWeight, inferPlatform, looksLikeConsoleTitle, productTargetPriority, queryIdentityEvidence, shouldReject } from './search-olx.mjs';
import { identifyOlxTarget, qualityRejectReason, refineOlxItem } from './olx-quality-filter.mjs';
import { inferOlxTargetFromText, verifiedStrategicDiscoveryEvidence } from './olx-discovery-evidence.mjs';
import { olxVisualEvidencePriority } from './olx-visual-budget-policy.mjs';
import { olxFreshCardEvidence } from './publish-fresh-listings.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LISTINGS = path.join(ROOT, 'test/fixtures/target-golden-listings.json');
const SYNTHETIC = path.join(ROOT, 'test/fixtures/target-golden-synthetic.json');
const EXPECTED = path.join(ROOT, 'test/fixtures/target-golden-expected.json');

function attempt(fn) {
  try {
    const value = fn();
    return value === undefined ? null : value;
  } catch (error) {
    return { error: String(error?.message ?? error) };
  }
}

function triageView(candidate) {
  if (!candidate) return null;
  const { triage } = candidate;
  return {
    category: triage.category ?? null,
    label: triage.label ?? null,
    platform: triage.platform ?? null,
    score: triage.score ?? null,
    isBundle: triage.isBundle ?? null,
    isConsoleLead: triage.isConsoleLead ?? null,
    confidence: triage.confidence ?? null,
    reasons: triage.reasons ?? [],
    warnings: triage.warnings ?? []
  };
}

// Forced corrections reach every category's relabel branch, Nintendo and non-Nintendo.
function forcedCorrection(triage, platform) {
  if (!triage) return null;
  const corrected = attempt(() => correctVintedTriagePlatform(structuredClone(triage), vintedPlatformDef(platform), { source: 'golden' }));
  return corrected && !corrected.error ? [corrected.category ?? null, corrected.label ?? null] : corrected;
}

function vintedResult(item, index) {
  const candidate = attempt(() => classify(item, index));
  const valid = candidate && !candidate.error ? candidate : null;
  const corrected = valid ? attempt(() => correctVintedCandidatePlatformFromTitle(structuredClone(valid))) : null;
  return {
    triage: candidate?.error ? candidate : triageView(valid),
    preDetailReject: valid ? attempt(() => preDetailRejectReason(valid)) : null,
    reviewPriority: valid ? attempt(() => reviewPriority(valid)) : null,
    correctedPlatform: corrected && !corrected.error ? corrected?.triage?.platform ?? null : corrected,
    corrected: corrected && !corrected.error && corrected.triage
      ? { category: corrected.triage.category ?? null, label: corrected.triage.label ?? null }
      : null,
    forcedCorrection: valid ? [forcedCorrection(valid.triage, 'GBA'), forcedCorrection(valid.triage, 'Mega Drive')] : null,
    platformEvidence: (() => {
      const evidence = attempt(() => resolveVintedPlatformEvidence(item.title));
      if (!evidence || evidence.error) return evidence;
      return {
        platform: evidence.def?.platform ?? null,
        ambiguous: evidence.ambiguous ?? null,
        matches: (evidence.matches ?? []).map((match) => [match.def?.platform ?? null, match.strength ?? null, match.text ?? null])
      };
    })(),
    freshPlatform: attempt(() => inferFreshPlatform(item.title, valid?.triage?.platform ?? null))
  };
}

function olxResult(item, index) {
  const platform = attempt(() => inferPlatform(item));
  const safePlatform = platform && typeof platform === 'object' ? null : platform;
  const type = attempt(() => dealType(item, safePlatform));
  const safeType = type && typeof type === 'object' ? null : type;
  const identity = attempt(() => identifyOlxTarget(item, inferOlxTargetFromText));
  const evidence = attempt(() => queryIdentityEvidence(item.searchMatches, item.title, identity?.identifiedTarget));
  const refined = attempt(() => refineOlxItem({ ...item, platform: safePlatform, dealType: safeType, dealScore: 100 }));
  const vintedStyle = { ...item, searchMatches: item.searchMatches.map((match) => match.label).filter(Boolean) };
  return {
    platform,
    dealType: type,
    reject: attempt(() => shouldReject(item, safePlatform)),
    dealScore: attempt(() => dealScore(item, safePlatform)),
    consoleTitle: attempt(() => looksLikeConsoleTitle(String(item.title || ''), safePlatform)),
    strategicDiscovery: attempt(() => verifiedStrategicDiscoveryEvidence(
      { ...item, searchMatches: item.searchMatches.map((match) => ({ ...match, priority: 150 })) },
      { tier: 2, score: 100 }
    )),
    identity,
    textTarget: attempt(() => inferOlxTargetFromText(`${item.title} ${item.description}`)),
    targetPriority: attempt(() => productTargetPriority({
      ...(identity && !identity.error ? identity : {}),
      dealType: safeType,
      title: item.title
    }, Array.isArray(evidence) ? evidence : [])),
    qualityReject: attempt(() => qualityRejectReason({ ...item, platform: safePlatform, dealType: safeType })),
    refined: refined && !refined.error
      ? { verdict: refined.verdict ?? null, dealType: refined.dealType ?? null, dealScore: refined.dealScore ?? null, rejectReasons: refined.rejectReasons ?? [] }
      : refined,
    freshPlatform: attempt(() => inferFreshPlatform(item.title, safePlatform)),
    detailWeights: item.searchMatches.map((match) => attempt(() => detailGroupWeight(match.label))),
    visualPriority: attempt(() => olxVisualEvidencePriority(item, { ...item, listingEvidence: { textEvidence: {}, images: [] } })),
    freshCard: attempt(() => olxFreshCardEvidence({ ...item, matches: item.searchMatches.map((match) => ({ ...match, priority: 100 })) })),
    vintedTriage: triageView((() => { const c = attempt(() => classify(vintedStyle, index)); return c && !c.error ? c : null; })())
  };
}

const listings = JSON.parse(await fs.readFile(LISTINGS, 'utf8'));
// Hand-written cases for rules the real sample never reaches; kept apart so a fixture rebuild keeps them.
const synthetic = JSON.parse(await fs.readFile(SYNTHETIC, 'utf8'));
listings.olx.push(...synthetic.olx);
listings.vinted.push(...(synthetic.vinted ?? []));
const actual = {
  vinted: Object.fromEntries(listings.vinted.map((item, index) => [item.id, vintedResult(item, index)])),
  olx: Object.fromEntries(listings.olx.map((item, index) => [item.id, olxResult(item, index)]))
};

// Coverage: every target the refactor touches must be exercised by the fixture.
const vintedCategories = new Set(Object.values(actual.vinted).map((r) => r.triage?.category).filter(Boolean));
const olxCategories = new Set(Object.values(actual.olx).map((r) => r.vintedTriage?.category).filter(Boolean));
const olxTargets = new Set(Object.values(actual.olx).map((r) => r.platform).filter((p) => typeof p === 'string'));
const olxDealTypes = new Set(Object.values(actual.olx).map((r) => r.dealType).filter((p) => typeof p === 'string'));
const allCategories = new Set([...vintedCategories, ...olxCategories]);
for (const category of ['bundle', 'console-lead', 'magic-bulk', 'zelda-nes']) {
  assert.ok(allCategories.has(category), `golden fixture must cover triage category ${category}`);
}
for (const target of ['Magic Bulk', 'Zelda NES', 'GameCube', 'Mega Drive']) {
  assert.ok(olxTargets.has(target), `golden fixture must cover OLX target ${target}`);
}
for (const type of ['Single', 'Bundle', 'Console lead', 'Magic bulk']) {
  assert.ok(olxDealTypes.has(type), `golden fixture must cover OLX deal type ${type}`);
}

const olxResults = Object.values(actual.olx);
for (const reason of [
  'False Zelda NES match: Zelda appears only in description/boilerplate',
  'False Magic match: search hit is not a Magic card lot',
  'False Magic match from unrelated description text',
  'Magic accessory, not a card collection',
  'Magic lot is too small/unclear to count as bulk collection'
]) {
  assert.ok(olxResults.some((r) => r.qualityReject === reason), `golden fixture must cover OLX quality reason: ${reason}`);
}
assert.ok(olxResults.some((r) => Array.isArray(r.reject) && r.reject.includes('Magic listing is not clearly bulk/collection')), 'golden fixture must cover the OLX Magic bulk reject');
for (const target of ['Magic Bulk', 'Zelda NES', 'GameCube']) {
  assert.ok(olxResults.some((r) => r.strategicDiscovery?.target === target), `golden fixture must cover OLX strategic discovery for ${target}`);
}

const vintedResults = Object.values(actual.vinted);
assert.ok(vintedResults.some((r) => r.preDetailReject === 'Title explicitly negates Zelda'), 'golden fixture must cover the Vinted Zelda negation reject');
for (const category of ['zelda-gba', 'bundle', 'console-lead', 'magic-bulk']) {
  assert.ok(vintedResults.some((r) => r.forcedCorrection?.[0]?.[0] === category), `golden fixture must cover the platform correction of ${category}`);
}

assert.ok(olxResults.some((r) => r.freshCard?.type === 'magic-title'), 'golden fixture must cover the OLX Fresh magic-title card');
assert.ok(olxResults.some((r) => r.freshCard?.reason === 'quality:False Magic match: search hit is not a Magic card lot'), 'golden fixture must cover the OLX Fresh Magic search identity');

// One listing per line keeps the file small and makes PR diffs show exactly which listing changed.
const serialized = '{\n' + ['vinted', 'olx'].map((source) => `${JSON.stringify(source)}: {\n`
  + Object.entries(actual[source]).map(([id, result]) => `${JSON.stringify(id)}: ${JSON.stringify(result)}`).join(',\n')
  + '\n}').join(',\n') + '\n}\n';
if (process.env.UPDATE_TARGET_GOLDEN === '1') {
  await fs.writeFile(EXPECTED, serialized);
  console.log(`Golden target results written: ${listings.vinted.length} Vinted + ${listings.olx.length} OLX listings.`);
  console.log('Triage categories:', [...allCategories].sort().join(', '));
  console.log('OLX targets:', [...olxTargets].sort().join(', '));
  process.exit(0);
}

const expected = JSON.parse(await fs.readFile(EXPECTED, 'utf8'));
const comparable = JSON.parse(serialized);
const diffs = [];
for (const source of ['vinted', 'olx']) {
  const ids = new Set([...Object.keys(expected[source] ?? {}), ...Object.keys(actual[source])]);
  for (const id of ids) {
    try {
      assert.deepStrictEqual(comparable[source][id], expected[source]?.[id]);
    } catch {
      diffs.push({ source, id, expected: expected[source]?.[id] ?? null, actual: comparable[source][id] ?? null });
    }
  }
}
if (diffs.length) {
  for (const diff of diffs.slice(0, 10)) console.error(JSON.stringify(diff, null, 1));
  assert.fail(`${diffs.length} listing(s) changed target results. If intended, refresh with UPDATE_TARGET_GOLDEN=1 and explain the diff in the PR.`);
}
console.log(`Golden target test: ${listings.vinted.length} Vinted + ${listings.olx.length} OLX listings unchanged.`);
