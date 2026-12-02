import assert from 'node:assert/strict';
import { bundleBudgetPriorityBonus } from './bundle-priority-signals.mjs';
import { selectVintedVisualRows } from './vinted-visual-evidence.mjs';
import { olxVisualEvidencePriority } from './olx-visual-budget-policy.mjs';

assert.equal(bundleBudgetPriorityBonus({ bundleUnitPrice: 5, boxedUnitPrice: 12, identifiedValueDensity: 0.2 }), 290);
assert.equal(bundleBudgetPriorityBonus({ bundleUnitPrice: 10, boxedUnitPrice: 20, identifiedValueDensity: 0.1 }), 165);
assert.equal(bundleBudgetPriorityBonus({ bundleUnitPrice: 30, boxedUnitPrice: 40, identifiedValueDensity: 0.03 }), 0);

const description = ['Game A', 'Game B', 'Game C', 'Game D'].join('\n');
const vintedRow = (id, price) => ({
  candidate: {
    id,
    title: 'Lote de 4 jogos PS2',
    price,
    photoUrl: `https://images.test/${id}.jpg`,
    triage: { isBundle: true, score: 100, warnings: [] }
  },
  detail: {
    id,
    title: 'Lote de 4 jogos PS2',
    description,
    price,
    imageUrl: `https://images.test/${id}.jpg`
  }
});
const vintedSelection = selectVintedVisualRows([
  vintedRow('expensive', 100),
  vintedRow('dense', 20)
], { version: 2, items: {} }, 1);
assert.equal(vintedSelection.selected.length, 1);
assert.equal(vintedSelection.selected[0].id, 'dense', 'same-budget Vinted visual slot prefers the cheaper denser lot');

const evidence = {
  visualEvidenceStatus: 'not-configured',
  textEvidence: { bundle: true, materialFromPhotos: false, exclusionSignal: false, perItemPrice: null },
  images: ['https://images.test/a.jpg', 'https://images.test/b.jpg']
};
const olxEntry = { searchMatches: [{ label: 'Bundle' }] };
const olxDetail = (price) => ({
  title: 'Lote de 4 jogos PS2', description, price, listingEvidence: evidence
});
const cheapOlxPriority = olxVisualEvidencePriority(olxEntry, olxDetail(20));
const expensiveOlxPriority = olxVisualEvidencePriority(olxEntry, olxDetail(100));
assert.ok(cheapOlxPriority > expensiveOlxPriority, 'OLX visual priority uses cheap bundle density without adding requests');

console.log('Bundle priority signal tests passed.');
