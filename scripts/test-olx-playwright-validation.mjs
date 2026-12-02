import assert from 'node:assert/strict';
import { validateOlxHeadfulHtml } from './olx-playwright-fetch.mjs';

const substantialOlxHtml = (extra = '') => `<html><head><title>OLX.pt</title></head><body>${'olx '.repeat(3000)}${extra}</body></html>`;

{
  const result = validateOlxHeadfulHtml(
    substantialOlxHtml('<script>window.__APP__={permission:"forbidden"};</script>'),
    {
      title: 'Lote PS1 Original | Spyro, GTA + Outros Jogos Rio Tinto • OLX.pt',
      visibleText: 'Lote PS1 Original Spyro GTA Outros Jogos Rio Tinto'
    }
  );
  assert.equal(result.ok, true, 'A generic forbidden token inside normal application HTML must not reject a valid OLX listing.');
  assert.equal(result.obviousBlock, false);
  assert.deepEqual(result.matchedBlockMarkers, []);
}

{
  const result = validateOlxHeadfulHtml(
    substantialOlxHtml(),
    {
      title: 'Human Verification',
      visibleText: 'Human Verification. Please verify you are human before continuing.'
    }
  );
  assert.equal(result.ok, false, 'A visible Human Verification page must fail closed even when the HTML is substantial.');
  assert.equal(result.obviousBlock, true);
  assert.ok(result.matchedBlockMarkers.includes('human verification'));
}

{
  const result = validateOlxHeadfulHtml(
    substantialOlxHtml(),
    {
      title: 'Access Denied',
      visibleText: 'Access denied'
    }
  );
  assert.equal(result.ok, false, 'An explicit visible access-denied page must fail closed.');
  assert.equal(result.obviousBlock, true);
  assert.ok(result.matchedBlockMarkers.includes('access denied'));
}

{
  const result = validateOlxHeadfulHtml(
    substantialOlxHtml(),
    {
      title: 'Jogo raro • OLX.pt',
      visibleText: 'O vendedor escreveu a palavra forbidden na descrição do anúncio.'
    }
  );
  assert.equal(result.ok, true, 'Generic access words inside visible listing content must not override a normal OLX listing title.');
  assert.equal(result.obviousBlock, false);
}

console.log('OLX hosted Edge validation regression tests passed');
