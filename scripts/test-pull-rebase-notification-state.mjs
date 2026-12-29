import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Two Vinted runs racing (#70): the second publishes fresh listings while the first is still valuing.
const root = path.resolve(import.meta.dirname, '..');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'pull-rebase-ledger-'));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const ledger = (items) => `${JSON.stringify({ version: 1, updatedAt: '2026-12-29T13:20:00.000Z', items }, null, 2)}\n`;
const record = (at, notifiedAt = null) => ({
  snapshot: { price: 10 }, firstObservedAt: at, lastObservedAt: at, notifiedAt, lastNotification: null, notificationCount: notifiedAt ? 1 : 0
});

async function race({ secondWrites = {} } = {}) {
  const directory = await fs.mkdtemp(path.join(temporary, 'case-'));
  const [origin, first, second] = ['origin.git', 'first', 'second'].map((name) => path.join(directory, name));
  git(directory, 'init', '-q', '--bare', '-b', 'main', origin);
  git(directory, 'clone', '-q', origin, first);
  const configure = (cwd) => { git(cwd, 'config', 'user.name', 'test'); git(cwd, 'config', 'user.email', 'test@example.test'); };
  configure(first);
  await fs.cp(path.join(root, 'scripts'), path.join(first, 'scripts'), { recursive: true });
  await fs.mkdir(path.join(first, 'data'));
  const write = (cwd, name, contents) => fs.writeFile(path.join(cwd, name), contents);
  await write(first, 'data/notification-state.json', ledger({ 'vinted:0': record(new Date().toISOString()) }));
  await write(first, 'data/review.json', 'base\n');
  const commit = (cwd, message) => { git(cwd, 'add', '-A'); git(cwd, 'commit', '-q', '-m', message); };
  commit(first, 'base');
  git(first, 'push', '-q', 'origin', 'HEAD:main');
  const basis = git(first, 'rev-parse', 'HEAD');
  git(directory, 'clone', '-q', origin, second);
  configure(second);

  const now = new Date().toISOString();
  await write(second, 'data/notification-state.json', ledger({ 'vinted:0': record(now), 'vinted:2': record(now) }));
  for (const [name, contents] of Object.entries(secondWrites)) await write(second, name, contents);
  commit(second, 'Publish fresh vinted listings');
  git(second, 'push', '-q', 'origin', 'HEAD:main');

  await write(first, 'data/notification-state.json', ledger({ 'vinted:0': record(now), 'vinted:1': record(now, now) }));
  await write(first, 'data/review.json', 'valued\n');
  commit(first, 'Update Vinted search results');
  const result = spawnSync('bash', ['scripts/pull-rebase-notification-state.sh'], {
    cwd: first, encoding: 'utf8', env: { ...process.env, PUBLISH_BASIS_PROFILE: 'vinted-enrich', PUBLISH_BASIS_SHA: basis }
  });
  return { first, result };
}

try {
  const { first, result } = await race();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /merging both ledgers semantically/, 'the case reproduces the ledger conflict');
  const merged = JSON.parse(await fs.readFile(path.join(first, 'data/notification-state.json'), 'utf8'));
  assert.deepEqual(Object.keys(merged.items).sort(), ['vinted:0', 'vinted:1', 'vinted:2'], 'both runs are kept');
  assert.equal(merged.items['vinted:1'].notificationCount, 1);
  assert.equal(await fs.readFile(path.join(first, 'data/review.json'), 'utf8'), 'valued\n');
  assert.equal(git(first, 'status', '--porcelain'), '');
  git(first, 'push', '-q', 'origin', 'HEAD:main');

  const other = await race({ secondWrites: { 'data/review.json': 'other\n' } });
  assert.notEqual(other.result.status, 0, 'any other conflict still refuses to publish');
  const stale = await race({ secondWrites: { 'scripts/vinted-schedule-policy.mjs': '// changed\n' } });
  assert.notEqual(stale.result.status, 0, 'output from stale code still refuses to publish');
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}

console.log('Notification ledger rebase tests passed.');
