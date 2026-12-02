import assert from 'node:assert/strict';
import fs from 'node:fs';

const mustExist = [
  'scripts/enrich-cex.mjs',
  'scripts/enrich-cex-semantic.mjs',
  'scripts/cex-value-scout.mjs',
  'scripts/apply-cex-marketplace-reality.mjs'
];

const mustNotExist = [
  'scripts/enrich-cex-v2.mjs',
  'scripts/enrich-cex-v3.mjs',
  'scripts/cex-value-scout-v2.mjs'
];

for (const file of mustExist) {
  assert.equal(fs.existsSync(file), true, `Canonical script must exist: ${file}`);
}
for (const file of mustNotExist) {
  assert.equal(fs.existsSync(file), false, `Obsolete versioned script must stay removed: ${file}`);
}

const checkedFiles = [
  'package.json',
  '.github/workflows/vinted-search.yml',
  '.github/workflows/olx-search.yml',
  '.github/workflows/cex-value-scout.yml',
  'scripts/enrich-cex-semantic.mjs'
];

const forbiddenRefs = [
  'enrich-cex-v2.mjs',
  'enrich-cex-v3.mjs',
  'cex-value-scout-v2.mjs'
];

for (const file of checkedFiles) {
  const text = fs.readFileSync(file, 'utf8');
  for (const ref of forbiddenRefs) {
    assert.equal(text.includes(ref), false, `${file} must not reference obsolete ${ref}`);
  }
}

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
assert.match(pkg.scripts['enrich:cex'], /enrich-cex-semantic\.mjs$/);
assert.match(
  pkg.scripts['scout:cex'],
  /cex-value-scout\.mjs\s*&&\s*node scripts\/cex-lookup-index\.mjs\s*&&\s*node scripts\/apply-cex-marketplace-reality\.mjs$/,
  'CeX scout must keep the canonical value scout, regenerate the lightweight lookup, and finish with the marketplace reality pass.'
);

console.log('Canonical script path regressions passed.');