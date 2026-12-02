import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const workflow = await fs.readFile(new URL('../.github/workflows/vinted-search.yml', import.meta.url), 'utf8');

assert.match(
  workflow,
  /handoff_archive="\$RUNNER_TEMP\/vinted-discovery-state\.tgz"/,
  'Git Bash must create the handoff archive in the runner-native temp directory'
);
assert.match(
  workflow,
  /path: \$\{\{ runner\.temp \}\}\/vinted-discovery-state\.tgz/,
  'upload-artifact must resolve the same runner-native temp archive'
);
assert.match(
  workflow,
  /path: \$\{\{ runner\.temp \}\}\/vinted-discovery-artifact/,
  'download-artifact must restore into runner-native temp storage'
);
assert.match(
  workflow,
  /tar --force-local -xzf "\$RUNNER_TEMP\/vinted-discovery-artifact\/vinted-discovery-state\.tgz" -C \./,
  'Git Bash must restore from the same runner-native download directory'
);

const activeLines = workflow
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'));
assert.equal(
  activeLines.some((line) => /^path:\s*\/tmp\/vinted-discovery/.test(line)),
  false,
  'Node artifact actions must never use Git Bash /tmp paths on Windows'
);
assert.equal(
  activeLines.some((line) => /^tar -xzf \/tmp\/vinted-discovery/.test(line)),
  false,
  'cross-job restore must never depend on Git Bash /tmp semantics'
);

assert.match(
  workflow,
  /tar --force-local -C "\$handoff_dir" -czf "\$handoff_archive" data/,
  'GNU tar must treat the Windows drive-letter archive path as local when creating the handoff'
);
assert.match(
  workflow,
  /tar --force-local -xzf "\$RUNNER_TEMP\/vinted-discovery-artifact\/vinted-discovery-state\.tgz" -C \./,
  'GNU tar must treat the Windows drive-letter archive path as local when restoring the handoff'
);

console.log('Vinted Windows artifact handoff regression tests passed');
