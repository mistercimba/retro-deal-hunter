import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const path = '.github/workflows/pricecharting-targeted-refresh.yml';
const workflow = await fs.readFile(path, 'utf8');
const triggerBlock = workflow.slice(workflow.indexOf('on:'), workflow.indexOf('\npermissions:'));

assert.match(triggerBlock, /^  workflow_dispatch:\s*$/m, 'targeted refresh must remain manually dispatched');
assert.doesNotMatch(triggerBlock, /^  push:\s*$/m, 'targeted refresh must never run automatically on push');
assert.doesNotMatch(triggerBlock, /^  schedule:\s*$/m, 'targeted refresh must never be scheduled automatically');
assert.match(triggerBlock, /^      platform:\s*$/m);
assert.match(triggerBlock, /^      title:\s*$/m);
assert.match(triggerBlock, /^      max_requests:\s*$/m);
assert.match(triggerBlock, /^      force:\s*$/m);
for (const platform of ['PS1', 'PS2', 'NES', 'SNES', 'N64', 'GameCube', 'Wii', 'Wii U', 'Switch', 'Game Boy', 'GBC', 'GBA', 'DS', '3DS']) {
  assert.match(triggerBlock, new RegExp(`^          - ${platform.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'),
    `manual workflow must expose supported platform ${platform}`);
}
assert.match(workflow, /^permissions:\s*\n  contents: write$/m, 'workflow needs write access only to persist the supplement repair');
assert.match(workflow, /git reset --hard origin\/main/, 'manual repair must start from current main');
assert.match(workflow, /PRICECHARTING_TARGETED_PUBLISH_BASIS_SHA=\$\(git rev-parse HEAD\)/,
  'targeted refresh must record the generation basis immediately after syncing to main');
assert.ok(
  workflow.indexOf('PRICECHARTING_TARGETED_PUBLISH_BASIS_SHA=$(git rev-parse HEAD)')
    < workflow.indexOf('node scripts/refresh-pricecharting-product.mjs'),
  'generation basis must be captured before targeted network work begins'
);
assert.match(workflow, /node --check scripts\/publish-basis-guard\.mjs/,
  'targeted refresh preflight must syntax-check the stale-publication guard');
assert.match(workflow, /node scripts\/test-pricecharting-targeted-refresh\.mjs/, 'production workflow must self-test targeted refresh before network work');
assert.match(workflow, /node scripts\/refresh-pricecharting-product\.mjs/, 'workflow must use the bounded single-product CLI');
assert.match(workflow, /--max-requests=\$PC_MAX_REQUESTS/, 'workflow must pass the explicit bounded request budget');
assert.match(workflow, /git add data\/reference\/pricecharting-pal-supplement\.json/, 'workflow may persist only the PAL supplement');
assert.doesNotMatch(workflow, /git add data\/reference\/pricecharting-pal-catalog\.json/, 'targeted repair must never rewrite the validated main PAL snapshot');
assert.match(
  workflow,
  /git commit -m "Repair PriceCharting PAL supplement"[\s\S]*git fetch origin main[\s\S]*PUBLISH_BASIS_PROFILE=pricecharting-targeted node scripts\/publish-basis-guard\.mjs "\$PRICECHARTING_TARGETED_PUBLISH_BASIS_SHA" origin\/main[\s\S]*git rebase origin\/main[\s\S]*git push origin HEAD:main/,
  'targeted output must fetch current main, validate its generation basis, then rebase and push'
);
assert.doesNotMatch(workflow, /git pull --rebase origin main/,
  'targeted publication must not hide stale-input validation inside git pull');

await import('./test-pricecharting-targeted-publish-basis.mjs');

console.log('Manual PriceCharting targeted refresh workflow tests passed.');
