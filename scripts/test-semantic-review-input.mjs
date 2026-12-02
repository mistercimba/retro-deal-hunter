import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  sanitizeOlxReviewPayload,
  sanitizeVintedReviewPayload
} from './semantic-review-input.mjs';

const olx = sanitizeOlxReviewPayload({
  meta: { generatedAt: '2026-08-23T00:00:00Z' },
  items: [
    {
      id: 'sell-and-trade',
      title: 'Lote jogos PS2',
      description: 'Gran Turismo 4\nTekken 5\nTroco por Mario Kart Double Dash GameCube'
    },
    {
      id: 'wanted-only-pt',
      title: 'Compro jogos GameCube',
      description: 'Procuro Zelda e Mario Kart.'
    },
    {
      id: 'wanted-only-en',
      title: 'Wanted: Silent Hill 2',
      description: 'Paying cash.'
    },
    {
      id: 'wanted-only-it',
      title: 'Cerco Rule of Rose',
      description: 'Pago bene.'
    },
    {
      id: 'most-wanted',
      title: 'Need for Speed: Most Wanted PS2',
      description: 'Completo.'
    },
    {
      id: 'unit-priced-catalogue',
      title: 'Jogos nintendo switch',
      description: 'Owlboy - 25 euros; Nexomon - 15 euros.',
      skipAutomatedValuation: true,
      valuationSkipReason: 'Generic multi-game catalogue with unit pricing'
    },
    {
      id: 'unflagged-sold-catalogue',
      title: 'jogos nintendo switch',
      description: 'Vendos jogos switch com caixa. Overcooked vendido. Super Smash Bros vendido. Bomberman vendido.',
      dealType: 'Single'
    },
    {
      id: 'specific-switch-game',
      title: 'Jogos Nintendo Switch 30 Sports Games in 1',
      description: 'Jogo individual com caixa.',
      dealType: 'Single'
    },
    {
      id: 'real-bundle',
      title: 'Lote 5 jogos GameCube',
      description: 'Vendo o lote completo, tudo junto.',
      dealType: 'Bundle'
    },
    {
      id: 'generic-real-bundle',
      title: 'Jogos Nintendo DS',
      description: 'Lote completo. Vendo tudo por 20€.',
      dealType: 'Bundle'
    }
  ]
});
assert.equal(olx.meta.semanticSanitizedCount, 1);
assert.equal(olx.meta.semanticFilteredCount, 3);
assert.equal(olx.meta.valuationFilteredCount, 2);
assert.equal(olx.payload.items.length, 5);
assert.doesNotMatch(olx.payload.items[0].description, /Mario Kart/i);
assert.equal(olx.payload.items[1].title, 'Need for Speed: Most Wanted PS2');
assert.equal(olx.payload.items.some((item) => /Silent Hill|Rule of Rose/i.test(item.title)), false,
  'Wanted-only English/Italian listings must not reach CeX/PriceCharting review input.');
assert.equal(olx.payload.items.some((item) => item.id === 'unit-priced-catalogue'), false,
  'Unit-priced multi-game catalogues must remain outside the temporary CeX/PriceCharting input.');
assert.equal(olx.payload.items.some((item) => item.id === 'unflagged-sold-catalogue'), false,
  'Generic sold-item catalogues must not become synthetic single-game valuations.');
assert.equal(olx.payload.items.some((item) => item.id === 'specific-switch-game'), true,
  'A specific game whose title begins with Jogos must remain eligible.');
assert.equal(olx.payload.items.some((item) => item.id === 'real-bundle'), true,
  'Explicit whole-lot listings must remain eligible for bundle valuation.');
assert.equal(olx.payload.items.some((item) => item.id === 'generic-real-bundle'), true,
  'A generic title with explicit whole-lot language must remain eligible for bundle valuation.');

const vinted = sanitizeVintedReviewPayload({
  items: [
    {
      candidate: { id: 'v1', title: 'Zelda GameCube' },
      detail: {
        title: 'Zelda GameCube - trade for Mario Kart Double Dash',
        description: 'Complete with manual.'
      }
    },
    {
      candidate: { id: 'v2', title: 'Wanted: Dead PS5' },
      detail: { title: 'Wanted: Dead PS5', description: 'Sealed.' }
    },
    {
      candidate: { id: 'v3', title: 'Wanted: Silent Hill 2' },
      detail: { title: 'Wanted: Silent Hill 2', description: 'Looking to buy.' }
    },
    {
      candidate: { id: 'v4', title: 'Cerco Rule of Rose' },
      detail: { title: 'Cerco Rule of Rose', description: 'Pago bene.' }
    }
  ]
});
assert.equal(vinted.meta.semanticSanitizedCount, 1);
assert.equal(vinted.meta.semanticFilteredCount, 2);
assert.equal(vinted.meta.valuationFilteredCount, 0);
assert.equal(vinted.payload.items.length, 2);
assert.equal(vinted.payload.items[0].detail.title, 'Zelda GameCube');
assert.equal(vinted.payload.items[1].detail.title, 'Wanted: Dead PS5');

const semanticEntrypoint = await fs.readFile(new URL('./enrich-cex-semantic.mjs', import.meta.url), 'utf8');
assert.match(
  semanticEntrypoint,
  /path:\s*process\.env\.VINTED_REVIEW_PATH\s*\|\|\s*path\.join\(DATA_DIR,\s*'new-review\.json'\)/,
  'semantic CeX entrypoint must read the Vinted review file selected by VINTED_REVIEW_PATH when supplied'
);
assert.match(
  semanticEntrypoint,
  /path:\s*process\.env\.OLX_REVIEW_PATH\s*\|\|\s*path\.join\(DATA_DIR,\s*'olx-new-review\.json'\)/,
  'semantic CeX entrypoint must read the OLX review file selected by OLX_REVIEW_PATH when supplied'
);
assert.match(semanticEntrypoint, /process\.env\.VINTED_REVIEW_MANIFEST_PATH/,
  'Vinted review path and manifest overrides must remain paired');
assert.match(semanticEntrypoint, /process\.env\.OLX_REVIEW_MANIFEST_PATH/,
  'OLX review path and manifest overrides must remain paired');

console.log('semantic review input and env-routing tests passed');
