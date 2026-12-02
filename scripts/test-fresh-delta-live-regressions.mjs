import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freshDeltaPathForSource } from './fresh-delta.mjs';
import {
  PREVIOUS_FRESH_FEED_MAX_BUFFER_BYTES,
  publishCurrentFreshDelta
} from './publish-fresh-delta.mjs';
import {
  isOlxPublishInvalidatingPath,
  isVintedFreshPublishInvalidatingPath
} from './publish-basis-guard.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.dirname(HERE);
const PUSH_SCRIPT = path.join(HERE, 'push-fresh-listings.sh');
const GENERATED_AT = '2026-09-16T19:22:21.000Z';
const SECOND_AT = '2026-09-16T19:30:00.000Z';
const OLD_AT = '2026-09-15T12:00:00.000Z';
const TWO_MIB = 2 * 1024 * 1024;

function item(source, id, lastSeenAt = GENERATED_AT, extra = {}) {
  return {
    key: `${source}:${id}`,
    source,
    listingId: String(id),
    title: `${source} item ${id}`,
    price: 10,
    currency: 'EUR',
    platform: source === 'vinted' ? 'PS2' : 'GameCube',
    url: `https://example.test/${source}/${id}`,
    firstSeenAt: lastSeenAt,
    lastSeenAt,
    ...extra
  };
}

function feed(items, observedThisRun, addedThisRun, generatedAt = GENERATED_AT) {
  return {
    version: 2,
    meta: {
      generatedAt,
      itemCount: items.length,
      observedThisRun,
      addedThisRun,
      retentionDays: 14,
      maxItems: 1500,
      sourceCounts: {
        olx: items.filter((entry) => entry.source === 'olx').length,
        vinted: items.filter((entry) => entry.source === 'vinted').length
      }
    },
    items
  };
}

function candidates(count, triagedAt = GENERATED_AT) {
  return {
    meta: { triagedAt, newCandidateCount: count },
    items: Array.from({ length: count }, (_, index) => ({ id: `candidate-${index}` }))
  };
}

async function writeJson(file, payload) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

async function initRepo(root) {
  await fs.mkdir(root, { recursive: true });
  git(root, ['init']);
  git(root, ['config', 'user.name', 'Fresh Regression Test']);
  git(root, ['config', 'user.email', 'fresh-regression@example.test']);
}

const provenance = {
  workflow: 'Fresh Live Regression Test',
  runId: '35139963487',
  runAttempt: '1',
  githubSha: '569537d0f0d52a13667bb55437ef6a6594343e28',
  publishBasisSha: '569537d0f0d52a13667bb55437ef6a6594343e28'
};

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fresh-live-regressions-'));
try {
  // Live ENOBUFS regression: the committed retained feed is deliberately well
  // above child_process's former ~1 MiB default buffer. Keep the test below the
  // explicit bounded production ceiling while leaving substantial headroom.
  const largeRepo = path.join(root, 'large-feed-repo');
  await initRepo(largeRepo);
  const padding = 'x'.repeat(1800);
  const previousItems = Array.from({ length: 1500 }, (_, index) =>
    item('vinted', `OLD-${index}`, OLD_AT, { title: `old-${index}-${padding}` })
  );
  const previousLargeFeed = feed(previousItems, 0, 0, OLD_AT);
  const previousSerialized = `${JSON.stringify(previousLargeFeed, null, 2)}\n`;
  const previousBytes = Buffer.byteLength(previousSerialized, 'utf8');
  assert.ok(previousBytes > TWO_MIB,
    `large retained-feed fixture must be clearly above the old 1 MiB buffer; got ${previousBytes} bytes`);
  assert.ok(previousBytes < PREVIOUS_FRESH_FEED_MAX_BUFFER_BYTES,
    'large retained-feed fixture must remain below the explicit bounded production buffer');

  const largeFeedPath = path.join(largeRepo, 'data', 'fresh-listings.json');
  const largeCandidatesPath = path.join(largeRepo, 'data', 'new-candidates.json');
  await writeJson(largeFeedPath, previousLargeFeed);
  git(largeRepo, ['add', 'data/fresh-listings.json']);
  git(largeRepo, ['commit', '-m', 'Seed previous retained Fresh feed']);

  const currentLargeFeed = feed([
    ...previousItems.slice(0, 1499),
    item('vinted', 'LIVE-NEW', GENERATED_AT, { title: `live-new-${padding}` })
  ], 1, 1, GENERATED_AT);
  await writeJson(largeFeedPath, currentLargeFeed);
  await writeJson(largeCandidatesPath, candidates(1));
  const retainedBeforePublish = await fs.readFile(largeFeedPath, 'utf8');
  const largeDelta = await publishCurrentFreshDelta({
    source: 'vinted',
    feedPath: largeFeedPath,
    vintedCandidatesPath: largeCandidatesPath,
    cwd: largeRepo,
    provenance
  });
  assert.equal(largeDelta.meta.itemCount, 1);
  assert.deepEqual(largeDelta.items.map((entry) => entry.listingId), ['LIVE-NEW']);
  assert.equal(await fs.readFile(largeFeedPath, 'utf8'), retainedBeforePublish,
    'delta generation must not alter the retained feed');

  // Valid zero-new stays successful and produces an explicit empty source delta.
  const zeroRoot = path.join(root, 'zero-new');
  const zeroPrevious = feed([item('vinted', 'EXISTING', OLD_AT)], 0, 0, OLD_AT);
  const zeroCurrent = feed(zeroPrevious.items, 0, 0, SECOND_AT);
  const zeroFeedPath = path.join(zeroRoot, 'data', 'fresh-listings.json');
  const zeroCandidatesPath = path.join(zeroRoot, 'data', 'new-candidates.json');
  await writeJson(zeroFeedPath, zeroCurrent);
  await writeJson(zeroCandidatesPath, candidates(0, SECOND_AT));
  const zeroRetainedBefore = await fs.readFile(zeroFeedPath, 'utf8');
  const zeroDelta = await publishCurrentFreshDelta({
    source: 'vinted',
    feedPath: zeroFeedPath,
    vintedCandidatesPath: zeroCandidatesPath,
    previousPayload: zeroPrevious,
    cwd: zeroRoot,
    provenance
  });
  assert.equal(zeroDelta.meta.itemCount, 0);
  assert.deepEqual(zeroDelta.meta.sourceCounts, { olx: 0, vinted: 0 });
  assert.deepEqual(zeroDelta.items, []);
  assert.equal(await fs.readFile(zeroFeedPath, 'utf8'), zeroRetainedBefore,
    'zero-new delta generation must not alter retained history');

  // Source ownership remains independent in both directions.
  const isolationRoot = path.join(root, 'source-isolation');
  const isolationBase = feed([], 0, 0, OLD_AT);
  const vintedFeed = feed([item('vinted', 'V1')], 1, 1, GENERATED_AT);
  const isolationFeedPath = path.join(isolationRoot, 'data', 'fresh-listings.json');
  const isolationCandidatesPath = path.join(isolationRoot, 'data', 'new-candidates.json');
  await writeJson(isolationFeedPath, vintedFeed);
  await writeJson(isolationCandidatesPath, candidates(1));
  await publishCurrentFreshDelta({
    source: 'vinted',
    feedPath: isolationFeedPath,
    vintedCandidatesPath: isolationCandidatesPath,
    previousPayload: isolationBase,
    cwd: isolationRoot,
    provenance
  });
  const vintedDeltaPath = freshDeltaPathForSource('vinted', { cwd: isolationRoot });
  const olxDeltaPath = freshDeltaPathForSource('olx', { cwd: isolationRoot });
  const vintedBytesBeforeOlx = await fs.readFile(vintedDeltaPath, 'utf8');

  const olxFeed = feed([...vintedFeed.items, item('olx', 'O1', SECOND_AT)], 1, 1, SECOND_AT);
  await writeJson(isolationFeedPath, olxFeed);
  await publishCurrentFreshDelta({
    source: 'olx',
    feedPath: isolationFeedPath,
    previousPayload: vintedFeed,
    cwd: isolationRoot,
    provenance
  });
  assert.equal(await fs.readFile(vintedDeltaPath, 'utf8'), vintedBytesBeforeOlx,
    'OLX publication must not modify the last valid Vinted delta');
  const olxBytesBeforeVinted = await fs.readFile(olxDeltaPath, 'utf8');

  const secondVintedFeed = feed([...olxFeed.items, item('vinted', 'V2', SECOND_AT)], 1, 1, SECOND_AT);
  await writeJson(isolationFeedPath, secondVintedFeed);
  await writeJson(isolationCandidatesPath, candidates(1, SECOND_AT));
  await publishCurrentFreshDelta({
    source: 'vinted',
    feedPath: isolationFeedPath,
    vintedCandidatesPath: isolationCandidatesPath,
    previousPayload: olxFeed,
    cwd: isolationRoot,
    provenance
  });
  assert.equal(await fs.readFile(olxDeltaPath, 'utf8'), olxBytesBeforeVinted,
    'Vinted publication must not modify the last valid OLX delta');

  // Publish-basis behavior remains unchanged by the live fix.
  assert.equal(isVintedFreshPublishInvalidatingPath('scripts/publish-fresh-delta.mjs'), true);
  assert.equal(isOlxPublishInvalidatingPath('scripts/publish-fresh-delta.mjs'), true);
  assert.equal(isVintedFreshPublishInvalidatingPath('data/fresh-delta-vinted.json'), false);
  assert.equal(isVintedFreshPublishInvalidatingPath('data/fresh-delta-olx.json'), false);
  assert.equal(isOlxPublishInvalidatingPath('data/fresh-delta-vinted.json'), false);
  assert.equal(isOlxPublishInvalidatingPath('data/fresh-delta-olx.json'), false);

  async function preparePushRepo(name, { withDelta = false } = {}) {
    const repo = path.join(root, name);
    await initRepo(repo);
    await fs.mkdir(path.join(repo, 'scripts'), { recursive: true });
    await fs.copyFile(PUSH_SCRIPT, path.join(repo, 'scripts', 'push-fresh-listings.sh'));
    await writeJson(path.join(repo, 'data', 'fresh-listings.json'), feed([], 0, 0, GENERATED_AT));
    if (withDelta) {
      await writeJson(path.join(repo, 'data', 'fresh-delta-vinted.json'), {
        version: 1,
        meta: { generatedAt: GENERATED_AT, itemCount: 0, sourceCounts: { olx: 0, vinted: 0 } },
        items: []
      });
    }
    git(repo, ['add', '.']);
    git(repo, ['commit', '-m', 'Seed Fresh push fixture']);

    const binDir = path.join(repo, 'test-bin');
    await fs.mkdir(binDir, { recursive: true });
    const fakeNode = path.join(binDir, 'node');
    await fs.writeFile(fakeNode, `#!/usr/bin/env bash\nif [ "\${1:-}" = "scripts/publish-fresh-delta.mjs" ] && [ "\${FAKE_NODE_MODE:-success}" = "fail" ]; then\n  echo "simulated Fresh delta publisher failure" >&2\n  exit 23\nfi\nexit 0\n`, 'utf8');
    await fs.chmod(fakeNode, 0o755);
    return { repo, binDir };
  }

  function runPush(repo, binDir, mode = 'success') {
    return spawnSync('bash', ['scripts/push-fresh-listings.sh', 'vinted'], {
      cwd: repo,
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_ACTIONS: 'true',
        FAKE_NODE_MODE: mode,
        PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ''}`
      }
    });
  }

  // A real publisher failure must be a hard failure, never "unchanged".
  const failedPush = await preparePushRepo('push-failure');
  const failedResult = runPush(failedPush.repo, failedPush.binDir, 'fail');
  const failedOutput = `${failedResult.stdout ?? ''}\n${failedResult.stderr ?? ''}`;
  assert.notEqual(failedResult.status, 0, 'delta-generation failure must make the push script fail');
  assert.match(failedOutput, /delta generation failed; refusing publication/i);
  assert.doesNotMatch(failedOutput, /outputs unchanged/i,
    'publisher failure must never be described as unchanged');
  assert.doesNotMatch(failedOutput, /published immediately/i,
    'publisher failure must never emit publication success');
  await assert.rejects(fs.access(path.join(failedPush.repo, 'data', 'fresh-delta-vinted.json')),
    'failed publisher must not be papered over by a fabricated delta');

  // Even a nominal publisher exit 0 is a failure if its required delta is absent.
  const missingDeltaPush = await preparePushRepo('push-missing-delta');
  const missingDeltaResult = runPush(missingDeltaPush.repo, missingDeltaPush.binDir, 'success');
  const missingDeltaOutput = `${missingDeltaResult.stdout ?? ''}\n${missingDeltaResult.stderr ?? ''}`;
  assert.notEqual(missingDeltaResult.status, 0, 'missing required source delta must fail publication');
  assert.match(missingDeltaOutput, /delta was not produced .* refusing publication/i);
  assert.doesNotMatch(missingDeltaOutput, /outputs unchanged/i);
  assert.doesNotMatch(missingDeltaOutput, /published immediately/i);

  // Genuine no-op remains a successful unchanged publication decision.
  const unchangedPush = await preparePushRepo('push-unchanged', { withDelta: true });
  const unchangedResult = runPush(unchangedPush.repo, unchangedPush.binDir, 'success');
  const unchangedOutput = `${unchangedResult.stdout ?? ''}\n${unchangedResult.stderr ?? ''}`;
  assert.equal(unchangedResult.status, 0, 'true nothing-changed case must remain successful');
  assert.match(unchangedOutput, /outputs unchanged/i);
  assert.doesNotMatch(unchangedOutput, /published immediately/i,
    'unchanged success must not pretend a push occurred');

  // Existing workflow reporting is already fail-closed once fresh_push returns
  // non-zero, so no workflow edit is required for this defect.
  const vintedWorkflow = await fs.readFile(path.join(REPO_ROOT, '.github', 'workflows', 'vinted-search.yml'), 'utf8');
  assert.match(
    vintedWorkflow,
    /steps\.fresh_push\.outcome \}\}" = success[\s\S]*OUTCOME=fresh-published/,
    'fresh-published reporting must remain gated on a successful Fresh push step'
  );

  console.log(
    `Fresh live failure regressions passed. Large previous retained feed: ${previousBytes} bytes; ` +
    `bounded git-show buffer: ${PREVIOUS_FRESH_FEED_MAX_BUFFER_BYTES} bytes.`
  );
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
