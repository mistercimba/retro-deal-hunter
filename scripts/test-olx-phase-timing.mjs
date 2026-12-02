import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  classifyOlxHttpPhase,
  createPhaseSpanRecorder,
  formatOlxPhaseTiming,
  readOlxVisualTiming
} from './olx-phase-timing.mjs';

assert.equal(classifyOlxHttpPhase('https://www.olx.pt/ads/?q=gamecube&page=1'), 'search');
assert.equal(classifyOlxHttpPhase('https://www.olx.pt/d/anuncio/consola-ID123.html'), 'detail');
assert.equal(classifyOlxHttpPhase('https://api.olx.pt/d/anuncio/test-ID1.html'), 'detail');
assert.equal(classifyOlxHttpPhase('https://example.com/ads/?q=gamecube'), null);
assert.equal(classifyOlxHttpPhase('not a url'), null);

let clock = 1_000;
const recorder = createPhaseSpanRecorder({ now: () => clock });
const finishSearch1 = recorder.start('search');
clock = 1_120;
finishSearch1();
clock = 1_200;
const finishSearch2 = recorder.start('search');
clock = 1_350;
finishSearch2();
assert.deepEqual(recorder.snapshot('search'), {
  wallMs: 350,
  requestMs: 270,
  calls: 2,
  completed: 2,
  active: 0,
  maxConcurrent: 1
});

clock = 2_000;
const finishDetail1 = recorder.start('detail');
clock = 2_010;
const finishDetail2 = recorder.start('detail');
clock = 2_030;
finishDetail1();
clock = 2_050;
finishDetail2();
assert.deepEqual(recorder.snapshot('detail'), {
  wallMs: 50,
  requestMs: 70,
  calls: 2,
  completed: 2,
  active: 0,
  maxConcurrent: 2
});
finishDetail2();
assert.equal(recorder.snapshot('detail').completed, 2, 'finishing a timing token twice must be idempotent');

assert.equal(
  formatOlxPhaseTiming('detail', { wallMs: 50, calls: 2, maxConcurrent: 2 }),
  'OLX phase timing: phase=detail wallMs=50 calls=2 maxConcurrent=2'
);

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'olx-phase-timing-'));
const visualFile = path.join(dir, 'olx-candidates.json');
await fs.writeFile(visualFile, JSON.stringify({
  meta: {
    visualAnalysis: {
      elapsedMs: 12_345.6,
      attemptedListings: 8,
      completedThisRun: 7,
      deferredThisRun: 11
    }
  }
}));
assert.deepEqual(await readOlxVisualTiming(visualFile), {
  wallMs: 12_346,
  attempted: 8,
  completed: 7,
  deferred: 11
});

const missingTimingFile = path.join(dir, 'no-visual-timing.json');
await fs.writeFile(missingTimingFile, JSON.stringify({ meta: {} }));
assert.equal(await readOlxVisualTiming(missingTimingFile), null);

const workflow = await fs.readFile(path.join(process.cwd(), '.github', 'workflows', 'olx-search.yml'), 'utf8');
assert.match(workflow, /OLX_PHASE_TIMING:\s*'1'/, 'production workflow enables HTTP phase timing');
assert.match(workflow, /node scripts\/olx-phase-timing\.mjs visual data\/olx-candidates\.json/, 'workflow reports visual timing from generated metadata');
for (const phase of ['core', 'postprocess', 'cex', 'publish']) {
  assert.match(workflow, new RegExp(`OLX phase timing: phase=${phase} wallMs=`), `workflow reports ${phase} timing`);
}
assert.match(workflow, /OLX_DETAIL_LIMIT:\s*'90'/, 'instrumentation must not change the production detail budget');
assert.match(workflow, /OLX_SEARCH_DELAY_MS:\s*'700'/, 'instrumentation must not change the search pacing');
assert.match(workflow, /OLX_DETAIL_DELAY_MS:\s*'900'/, 'instrumentation must not change the detail pacing');
assert.doesNotMatch(workflow, /OLX_(?:SEARCH|DETAIL)_CONCURRENCY/, 'instrumentation PR must not introduce concurrency yet');

console.log('OLX phase timing tests passed.');
