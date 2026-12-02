import assert from 'node:assert/strict';
import { buildDiscordShadowPayload, MAX_PAYLOADS } from './render-discord-shadow-payload.mjs';

const fixture = {
  schemaVersion: 1, readOnly: true, sendEnabled: false,
  acknowledgement: { outcome: 'not-attempted-shadow', http2xxAt: null },
  intents: [{
    source: 'olx', listingKeyHash: '0123456789abcdef',
    finalClassification: '🔥 Strong Deal', intentKey: 'a'.repeat(64),
  }],
};
assert.deepEqual(buildDiscordShadowPayload(fixture), [{
  content: 'Shadow alert | OLX | 🔥 Strong Deal | ref 0123456789abcdef',
}]);
assert.deepEqual(buildDiscordShadowPayload({ ...fixture, intents: [] }), []);
for (const invalid of [
  { ...fixture, sendEnabled: true }, { ...fixture, readOnly: false },
  { ...fixture, acknowledgement: { outcome: 'http-2xx' } },
  { ...fixture, intents: [{ ...fixture.intents[0], title: 'seller title' }] },
  { ...fixture, intents: [{ ...fixture.intents[0], source: 'other' }] },
  { ...fixture, intents: [{ ...fixture.intents[0], listingKeyHash: 'raw-listing-id' }] },
  { ...fixture, intents: Array.from({ length: MAX_PAYLOADS + 1 }, () => fixture.intents[0]) },
]) assert.throws(() => buildDiscordShadowPayload(invalid), /Discord shadow payload rejected/);
console.log('Discord shadow payload allowlist tests passed.');
