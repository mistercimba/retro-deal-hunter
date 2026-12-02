import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHuntPriorityMatcher } from './hunt-priority-matcher.mjs';
import { normalizeHuntPrioritiesSnapshot } from './hunt-priorities.mjs';
import {
  applyHuntTargetProjection,
  loadHuntTargetProjector,
  projectHuntTargetsFile
} from './hunt-target-projection.mjs';

const snapshot = normalizeHuntPrioritiesSnapshot(JSON.parse(await fs.readFile(new URL('../config/hunt-priorities.json', import.meta.url), 'utf8')));
assert.equal(snapshot.sourceRowCount, 189);
assert.equal(snapshot.targets.length, 192);
assert.equal(snapshot.targets.filter((target) => target.matchingMode === 'automatic').length, 147);

const match = createHuntPriorityMatcher(snapshot);
let results = match({ title: 'Paper Mario Nintendo 64 PAL', platform: 'Nintendo 64' });
assert.equal(results[0]?.targetId, 'n64:paper-mario');
assert.equal(results[0]?.priority, 'P1');
assert.equal(results[0]?.conditions[0]?.maxPayEur, 95);
assert.equal(results[0]?.conditions[0]?.dealTargetEur, 76);
assert.equal(results[0]?.matchConfidence, 'high');
assert(results[0]?.matchReasons.includes('region-from-title'));

assert.equal(match({ title: 'Paper Mario', platform: 'PS1', region: 'PAL' }).length, 0);
assert.equal(match({ title: 'Paper Mario', platform: 'N64', region: 'NTSC' }).length, 0);
assert.equal(match({ title: 'Paper Mario Nintendo 64 NTSC-J', platform: 'N64' }).length, 0);
assert.equal(match({ title: 'Cabo AV Nintendo 64', platform: 'N64', queryName: 'Paper Mario' }).length, 0);
// Observed marketplace negatives: title overlap must never override incompatible platform evidence.
assert.equal(match({ title: 'Lot de jeux Game Cube - Paper Mario - Metroid - Metal Gear - FZero - Luigi', platform: 'GameCube' }).length, 0);
assert.equal(match({ title: 'Jeu : F-Zero: Maximum Velocity (JAP) Nintendo Gameboy Advance GBA - SP / Nintendo Japan ntsc-j', platform: 'GBA' }).length, 0);

// Real post-#326 natural fixture: decimal 1 explicitly identifies the first title.
const realDinoCrisisOneFixture = Object.freeze({
  id: 'vinted:10018231634',
  key: 'vinted:10018231634',
  source: 'vinted',
  listingId: '10018231634',
  title: 'Dino crisis 1 ps1 sony playstation 1',
  platform: 'PS1'
});

results = match(realDinoCrisisOneFixture);
assert(results.some((result) => result.targetId === 'ps1:dino-crisis'));

// Real #288 production false negative: a one-token game title may carry only the already-confirmed platform alias.
results = match({ title: 'Tombi Ps1', platform: 'PS1' });
const tombi = results.find((result) => result.targetId === 'ps1:tombi');
assert(tombi);
assert.equal(tombi.priority, 'P3');
assert.equal(tombi.state, 'active');
assert.equal(tombi.rolloutPhase, 'A');
assert.equal(tombi.matchingMode, 'automatic');
assert(tombi.matchReasons.includes('exact-title-after-platform-alias'));
assert.equal(tombi.conditions[0]?.label, 'CIB');
assert.equal(tombi.conditions[0]?.maxPayEur, 145);
assert.equal(tombi.conditions[0]?.dealTargetEur, 115);

// Generic positives cover multi-token, overlapping, adjacent, and repeated aliases of the same confirmed platform.
assert(match({ title: 'Grandia Sony PlayStation', platform: 'PlayStation 1', region: 'PAL' })
  .some((result) => result.targetId === 'ps1:grandia'));
assert(match({ title: 'Grandia Sony PlayStation 1', platform: 'PlayStation 1', region: 'PAL' })
  .some((result) => result.targetId === 'ps1:grandia'));
assert(match({ title: 'Grandia PlayStation 1', platform: 'PlayStation 1', region: 'PAL' })
  .some((result) => result.targetId === 'ps1:grandia'));
assert(match({ title: 'Tombi PS1 PS1', platform: 'PS1', region: 'PAL' })
  .some((result) => result.targetId === 'ps1:tombi'));

// Platform aliases are the only removable metadata in this path: identity-changing/item-nature tokens must remain blockers.
assert.equal(match({ title: 'Tombi 2 PS1', platform: 'PS1', region: 'PAL' })
  .some((result) => result.targetId === 'ps1:tombi'), false);
assert.equal(match({ title: 'Tombi manual PS1', platform: 'PS1', region: 'PAL' })
  .some((result) => result.targetId === 'ps1:tombi'), false);
assert.equal(match({ title: 'Tombi box PS1', platform: 'PS1', region: 'PAL' })
  .some((result) => result.targetId === 'ps1:tombi'), false);
assert.equal(match({ title: 'Tombi Switch', platform: 'Switch', region: 'PAL' })
  .some((result) => result.targetId === 'ps1:tombi'), false);
assert.equal(match({ title: 'Tombi PS1', platform: 'N64', region: 'PAL' })
  .some((result) => result.targetId === 'ps1:tombi'), false);
assert.equal(match({ title: 'Tombi PS1', platform: 'PS1', region: 'NTSC' })
  .some((result) => result.targetId === 'ps1:tombi'), false);
assert.equal(match({ title: 'Tombi PS1 NTSC-J', platform: 'PS1' })
  .some((result) => result.targetId === 'ps1:tombi'), false);

// Collision-safety contract: only exact aliases of the already-confirmed platform are removable.
// The production snapshot has no suitable one-token automatic NDS fixture, so use an isolated synthetic target without changing production data.
const collisionMatch = createHuntPriorityMatcher({
  version: 1,
  generatedAt: '2026-09-17T00:00:00.000Z',
  source: 'matcher collision-safety fixture',
  sourceRowCount: 1,
  mode: 'shadow',
  targets: [{
    id: 'nds:adventure',
    platform: 'NDS',
    title: 'Adventure',
    priority: 'P1',
    rolloutPhase: 'A',
    targetType: 'game',
    state: 'active',
    matchingMode: 'automatic',
    region: 'PAL',
    conditions: []
  }]
});
assert(collisionMatch({ title: 'Adventure Nintendo DS', platform: 'NDS', region: 'PAL' })
  .some((result) => result.targetId === 'nds:adventure'));
assert.equal(collisionMatch({ title: 'Adventure Nintendo', platform: 'NDS', region: 'PAL' })
  .some((result) => result.targetId === 'nds:adventure'), false);
assert.equal(collisionMatch({ title: 'Adventure DS Lite', platform: 'NDS', region: 'PAL' })
  .some((result) => result.targetId === 'nds:adventure'), false);

// Decimal 1 is an explicit first-entry designator for an unnumbered base title.
assert(match({ title: 'Dino Crisis 1 PS1', platform: 'PS1' })
  .some((result) => result.targetId === 'ps1:dino-crisis'));
assert(match({ title: 'Crash Bandicoot 1 PS1', platform: 'PS1' })
  .some((result) => result.targetId === 'ps1:crash-bandicoot'));

// Adversarial identity-boundary matrix from real Fresh evidence plus metadata-year counterexamples.
assert.equal(match({ title: 'Crash Bandicoot 2 PS1', platform: 'PS1' })
  .some((result) => result.targetId === 'ps1:crash-bandicoot'), false);
assert.equal(match({ title: 'Dino Crisis II PS1', platform: 'PS1' })
  .some((result) => result.targetId === 'ps1:dino-crisis'), false);
assert(match({ title: 'Crash Bandicoot 1996 PS1', platform: 'PS1', region: 'PAL' })
  .some((result) => result.targetId === 'ps1:crash-bandicoot'));
assert(match({ title: 'Dino Crisis 1999 PS1', platform: 'PS1', region: 'PAL' })
  .some((result) => result.targetId === 'ps1:dino-crisis'));

assert.equal(match({ title: 'Crash Bandicoot 2 Ps1 Completo PAL PlayStation 1 - Testato', platform: 'PS1' })
  .some((result) => result.targetId === 'ps1:crash-bandicoot'), false);
assert.equal(match({ title: 'Dino Crisis 2 ps1 sony playstation 1', platform: 'PS1' })
  .some((result) => result.targetId === 'ps1:dino-crisis'), false);

results = match({ title: 'The Legend of Zelda 2 II The Adventure Link Gold Nintendo NES', platform: 'NES' });
assert.equal(results.some((result) => result.targetId === 'nes:the-legend-of-zelda'), false);
assert(results.some((result) => result.targetId === 'nes:zelda-ii-the-adventure-of-link'));

assert(match({ title: 'Crash Bandicoot PS1', platform: 'PS1', region: 'PAL' })
  .some((result) => result.targetId === 'ps1:crash-bandicoot'));
assert(match({ title: 'Dino Crisis Sony PlayStation 1', platform: 'PS1', region: 'PAL' })
  .some((result) => result.targetId === 'ps1:dino-crisis'));
assert(match({ title: 'Final Fantasy VIII PS1 PAL', platform: 'PS1' })
  .some((result) => result.targetId === 'ps1:final-fantasy-viii'));

// #325 real fixture and observed language variants: Japanese-region descriptors must reject PAL targets.
const realJapaneseRegionFixture = Object.freeze({
  id: 'vinted:10018088762',
  key: 'vinted:10018088762',
  source: 'vinted',
  listingId: '10018088762',
  title: 'Ps1 final fantasy VIII Playstation psx japones',
  platform: 'PS1'
});
assert.equal(match(realJapaneseRegionFixture)
  .some((result) => result.targetId === 'ps1:final-fantasy-viii'), false);
for (const descriptor of ['japones', 'japonês', 'japoneses', 'japon/Japón', 'japonaise', 'giapponese']) {
  assert.equal(match({ title: `Final Fantasy VIII PS1 ${descriptor}`, platform: 'PS1' })
    .some((result) => result.targetId === 'ps1:final-fantasy-viii'), false);
}
assert.equal(match({ title: 'Final Fantasy VIII PS1', platform: 'PS1', region: 'japones' })
  .some((result) => result.targetId === 'ps1:final-fantasy-viii'), false);
const ambiguousJapanese = match({ title: 'Final Fantasy VIII PS1 PAL japones', platform: 'PS1' })
  .find((result) => result.targetId === 'ps1:final-fantasy-viii');
assert(ambiguousJapanese);
assert(ambiguousJapanese.matchReasons.includes('region-ambiguous'));
const structuredPalTitleJapanese = match({
  title: 'Final Fantasy VIII PS1 japones',
  platform: 'PS1',
  region: 'PAL'
}).find((result) => result.targetId === 'ps1:final-fantasy-viii');
assert(structuredPalTitleJapanese);
assert(structuredPalTitleJapanese.matchReasons.includes('region-ambiguous'));
assert.equal(structuredPalTitleJapanese.matchReasons.includes('region-compatible'), false);
const structuredJapaneseTitlePal = match({
  title: 'Final Fantasy VIII PS1 PAL',
  platform: 'PS1',
  region: 'japones'
}).find((result) => result.targetId === 'ps1:final-fantasy-viii');
assert(structuredJapaneseTitlePal);
assert(structuredJapaneseTitlePal.matchReasons.includes('region-ambiguous'));
assert.equal(match({ title: 'Final Fantasy VIII PS1 Made in Japan', platform: 'PS1' })
  .some((result) => result.targetId === 'ps1:final-fantasy-viii'), true);

// Identity-aware title parsing prevents regional words inside a matched game identity from becoming region evidence.
const regionCollisionMatch = createHuntPriorityMatcher({
  version: 1,
  generatedAt: '2026-09-17T00:00:00.000Z',
  source: 'matcher region-safety fixture',
  sourceRowCount: 2,
  mode: 'shadow',
  targets: [
    {
      id: 'nds:my-japanese-coach',
      platform: 'NDS',
      title: 'My Japanese Coach',
      priority: 'P1',
      rolloutPhase: 'A',
      targetType: 'game',
      state: 'active',
      matchingMode: 'automatic',
      region: 'PAL',
      conditions: []
    },
    {
      id: 'nds:learn-japanese',
      platform: 'NDS',
      title: 'Learn Japanese',
      priority: 'P1',
      rolloutPhase: 'A',
      targetType: 'game',
      state: 'active',
      matchingMode: 'automatic',
      region: 'PAL',
      conditions: []
    }
  ]
});
assert(regionCollisionMatch({ title: 'My Japanese Coach Nintendo DS', platform: 'NDS' })
  .some((result) => result.targetId === 'nds:my-japanese-coach'));
assert.equal(regionCollisionMatch({ title: 'My Japanese Coach Nintendo DS Version Japanese', platform: 'NDS' })
  .some((result) => result.targetId === 'nds:my-japanese-coach'), false);
assert(regionCollisionMatch({ title: 'Learn Japanese Nintendo DS', platform: 'NDS' })
  .some((result) => result.targetId === 'nds:learn-japanese'));
assert(regionCollisionMatch({ title: 'Learn Japanese Nintendo DS Made in Japan', platform: 'NDS' })
  .some((result) => result.targetId === 'nds:learn-japanese'));

// A target already ending in an identity sequence token must not swallow another immediate sequence continuation.
assert.equal(match({ title: 'Final Fantasy VIII 2 PS1 PAL', platform: 'PS1' })
  .some((result) => result.targetId === 'ps1:final-fantasy-viii'), false);

// #323 single-token confirmed-platform-alias behavior remains unchanged.
assert(match({ title: 'Tombi Ps1', platform: 'PS1' })
  .some((result) => result.targetId === 'ps1:tombi'));

results = match({ title: 'Lote N64 Paper Mario + F-Zero X', platform: 'N64', region: 'PAL' });
assert(results.some((result) => result.targetId === 'n64:paper-mario'));
assert(results.some((result) => result.targetId === 'n64:f-zero-x'));

results = match({ title: 'Pokemon Black 2 + White 2 lote', platform: 'Nintendo DS', region: 'PAL' });
assert(results.some((result) => result.targetId === 'nds:pokemon-black-2'));
assert(results.some((result) => result.targetId === 'nds:pokemon-white-2'));
const bw = results.filter((result) => ['nds:pokemon-black-2', 'nds:pokemon-white-2'].includes(result.targetId));
assert.equal(new Set(bw.map((result) => result.fulfillment?.groupId)).size, 1);

assert.equal(match({ title: 'Final Fantasy VI', platform: 'PS1', region: 'PAL' }).some((result) => result.targetId === 'ps1:final-fantasy-viii'), false);
assert(match({ title: "Luigi's Mansion 2", platform: '3DS', region: 'PAL' }).some((result) => result.targetId === '3ds:luigi-s-mansion-2-dark-moon'));

// Target-level numeric identity guard: an unnumbered alias must not leak the decimal-1 exception.
assert.equal(match({ title: "Yoshi's Island 1 SNES", platform: 'SNES' })
  .some((result) => result.targetId === 'snes:yoshi-s-island-super-mario-world-2'), false);
assert.equal(match({ title: 'Dark Moon 1 3DS', platform: '3DS' })
  .some((result) => result.targetId === '3ds:luigi-s-mansion-2-dark-moon'), false);
assert.equal(match({ title: 'Contra', platform: 'NES', region: 'PAL' }).some((result) => result.targetId === 'nes:probotector-contra'), false);
assert.equal(match({ title: 'The Legend of Zelda: A Link Between Worlds', platform: '3DS' }).length, 0);

assert.equal(match({ title: 'Vanishing Point', platform: 'PS1', region: 'PAL' }).length, 0);
const matchManual = createHuntPriorityMatcher(snapshot, { includeManual: true });
assert(matchManual({ title: 'Vanishing Point', platform: 'PS1', region: 'PAL' }).some((result) => result.state === 'hold'));
assert(matchManual({ title: 'The Legend of Zelda: A Link Between Worlds', platform: '3DS' }).some((result) => result.targetId === '3ds:the-legend-of-zelda-a-link-between-worlds'));
assert.equal(match({ title: 'Harry Potter e a Pedra Filosofal PT', platform: 'PS1', region: 'PAL' }).length, 0);

const projector = {
  status: 'ok',
  mode: 'shadow',
  snapshotGeneratedAt: snapshot.generatedAt,
  source: snapshot.source,
  match
};
const realDinoProjection = applyHuntTargetProjection({
  meta: { generatedAt: '2026-09-18T07:24:41.959Z' },
  items: [realDinoCrisisOneFixture]
}, projector);
assert.equal(realDinoProjection.items[0].huntTarget.primary.targetId, 'ps1:dino-crisis');
const realJapaneseRegionProjection = applyHuntTargetProjection({
  meta: { generatedAt: '2026-09-18T07:24:41.959Z' },
  items: [realJapaneseRegionFixture]
}, projector);
assert.equal('huntTarget' in realJapaneseRegionProjection.items[0], false);

const projected = applyHuntTargetProjection({
  meta: { generatedAt: '2026-09-15T18:00:00.000Z' },
  items: [
    { id: 'paper', title: 'Paper Mario N64 PAL', platform: 'N64', dealScore: { class: '🔥 Strong Deal' } },
    { id: 'bundle', title: 'Lote N64 Paper Mario + F-Zero X', platform: 'N64' },
    { id: 'other', title: 'Random Racing Game', platform: 'N64' }
  ]
}, projector);
assert.equal(projected.meta.huntPriorities.status, 'ok');
assert.equal(projected.meta.huntPriorities.mode, 'shadow');
assert.equal(projected.meta.huntPriorities.matchedItemCount, 2);
assert.equal(projected.meta.huntPriorities.matchedTargetCount, 3);
assert.equal(projected.items[0].huntTarget.primary.targetId, 'n64:paper-mario');
assert.equal(projected.items[0].huntTarget.primary.conditions[0].maxPayEur, 95);
assert.equal(projected.items[0].dealScore.class, '🔥 Strong Deal');
assert.equal(projected.items[1].huntTarget.matches.length, 2);
assert.equal('huntTarget' in projected.items[2], false);

const disabledProjection = applyHuntTargetProjection({
  meta: {},
  items: [{ id: 'stale', title: 'Paper Mario', platform: 'N64', huntTarget: { stale: true } }]
}, { status: 'disabled', reason: 'snapshot-unavailable', error: 'broken snapshot' });
assert.equal(disabledProjection.meta.huntPriorities.status, 'disabled');
assert.equal(disabledProjection.meta.huntPriorities.reason, 'snapshot-unavailable');
assert.equal('huntTarget' in disabledProjection.items[0], false);

const matcherFailureProjection = applyHuntTargetProjection({
  meta: {},
  items: [{ id: 'stale', title: 'Paper Mario', platform: 'N64', huntTarget: { stale: true } }]
}, { status: 'ok', match: () => { throw new Error('injected matcher failure'); } });
assert.equal(matcherFailureProjection.meta.huntPriorities.status, 'disabled');
assert.equal(matcherFailureProjection.meta.huntPriorities.reason, 'projection-error');
assert.equal('huntTarget' in matcherFailureProjection.items[0], false);

const missingProjector = await loadHuntTargetProjector({ configFile: path.join(os.tmpdir(), 'missing-hunt-priorities.json') });
assert.equal(missingProjector.status, 'disabled');
assert.equal(missingProjector.reason, 'snapshot-unavailable');

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hunt-target-projection-'));
const outputFile = path.join(tempDir, 'output.json');
await fs.writeFile(outputFile, JSON.stringify({ meta: {}, items: [{ title: 'Paper Mario', platform: 'N64' }] }));
await projectHuntTargetsFile(outputFile, { projector });
const projectedFile = JSON.parse(await fs.readFile(outputFile, 'utf8'));
assert.equal(projectedFile.items[0].huntTarget.primary.targetId, 'n64:paper-mario');
await fs.rm(tempDir, { recursive: true, force: true });

console.log('hunt priority matcher and projection tests passed');
