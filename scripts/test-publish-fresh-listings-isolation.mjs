import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The PAL publish guard caught npm check dirtying the checkout's real ledger.
// Exercise the actual publisher suite from a disposable cwd, never production data.
const suite = fileURLToPath(new URL('./test-publish-fresh-listings.mjs', import.meta.url));
const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'fresh-publisher-isolation-'));
const ledger = path.join(workspace, 'data', 'notification-state.json');
try {
  await fs.mkdir(path.dirname(ledger), { recursive: true });
  const sentinel = '{"version":1,"items":{},"sentinel":"preserve bytes"}\n';
  await fs.writeFile(ledger, sentinel);
  const runSuite = () => {
    const child = spawnSync(process.execPath, [suite], {
      cwd: workspace,
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env }
    });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stdout + child.stderr);
  };

  runSuite();
  assert.equal(await fs.readFile(ledger, 'utf8'), sentinel,
    'publisher tests must preserve an existing default notification ledger byte-for-byte');

  await fs.unlink(ledger);
  runSuite();
  await assert.rejects(fs.access(ledger), { code: 'ENOENT' },
    'publisher tests must not create a missing default notification ledger');
} finally {
  await fs.rm(workspace, { recursive: true, force: true });
}
console.log('Fresh publisher suite preserves existing and absent checkout notification ledgers.');
