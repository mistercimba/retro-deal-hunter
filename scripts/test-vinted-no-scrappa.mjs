import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const activePaths = [
  'scripts/search-vinted.mjs',
  'scripts/search-with-retry.mjs',
  'scripts/enrich-new.mjs',
  'scripts/vinted-discovery-provider.mjs',
  'scripts/vinted-detail-provider.mjs',
  'scripts/vinted-run-status.mjs',
  '.github/workflows/vinted-search.yml'
];
const forbidden = [
  /SCRAPPA_API_KEY/,
  /scrappa\.co\/api\/vinted/i,
  /createScrappaVinted/,
  /SCRAPPA_QUOTA_EXHAUSTED/,
  /provider\s*===?\s*['"]scrappa['"]/i
];
for (const path of activePaths) {
  const text = await fs.readFile(path, 'utf8');
  for (const pattern of forbidden) {
    assert.doesNotMatch(text, pattern, `${path} must not contain legacy Vinted Scrappa plumbing: ${pattern}`);
  }
}

for (const retiredPath of [
  'scripts/countries.mjs',
  'scripts/enrich-candidates.mjs',
  'scripts/vinted-search-client.mjs',
  'scripts/test-vinted-search-client.mjs',
  'scripts/assert-vinted-direct-shadow.mjs',
  '.github/workflows/vinted-direct-shadow.yml',
  'data/review.json',
  'data/review.md'
]) {
  await assert.rejects(fs.access(retiredPath), { code: 'ENOENT' }, `${retiredPath} should remain retired`);
}

const probe = await fs.readFile('.github/workflows/vinted-direct-probe.yml', 'utf8');
assert.match(probe, /workflow_dispatch:/, 'Vinted direct probe must remain manually dispatchable');
assert.doesNotMatch(probe, /pull_request:/, 'Vinted direct probe must not make live Vinted requests on ordinary PRs');

console.log('Vinted zero-Scrappa active-path regression passed.');
