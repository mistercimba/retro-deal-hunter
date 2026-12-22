import assert from 'node:assert/strict';
import {
  isTerminalDetailStatus,
  mergeReviewQueue,
  pendingReviewCandidates,
  preDetailRejectReason,
  reviewPriority,
  selectForDetails
} from './vinted-review-queue.mjs';

const candidate = (id, title, platform, category, extras = {}) => ({
  id,
  title,
  price: extras.price ?? '20',
  triage: {
    platform,
    category,
    score: extras.score ?? 70,
    isBundle: Boolean(extras.isBundle),
    isConsoleLead: Boolean(extras.isConsoleLead)
  }
});

const carried = candidate('1', 'Dino Crisis (PS1)', 'PS1', 'ps1');
const refreshed = { ...carried, price: '15' };
const merged = mergeReviewQueue([carried], [candidate('2', 'Burnout GameCube', 'GameCube', 'gamecube')], [refreshed]);
assert.equal(merged.length, 2);
assert.equal(merged.find((item) => item.id === '1')?.price, '15');

assert.match(
  preDetailRejectReason(candidate('noise', 'Lote 3 figuras Pokémon (imitação)', null, 'bundle', { isBundle: true })) ?? '',
  /non-game/i
);
assert.match(
  preDetailRejectReason(candidate('ps4', 'Minecraft Playstation 4', null, null)) ?? '',
  /unsupported/i
);
assert.equal(preDetailRejectReason(carried), null);

assert.equal(preDetailRejectReason(candidate('mixed-3ds', '3ds +chargeur+3jeux', '3DS', 'bundle', { isBundle: true })), null);
assert.equal(preDetailRejectReason(candidate('mixed-gba', 'Game Boy Advance SP Zelda + 2 jeux + chargeur', 'GBA SP', 'zelda-gba', { isBundle: true })), null);
assert.equal(preDetailRejectReason(candidate('accessory-first-3ds', 'Chargeur 3DS + 3 jeux', '3DS', 'bundle', { isBundle: true })), null);
assert.equal(preDetailRejectReason(candidate('accessory-first-gamecube', 'Cable GameCube + 4 games', 'GameCube', 'bundle', { isBundle: true })), null);
assert.equal(preDetailRejectReason(candidate('accessory-plus-console', 'Chargeur + Nintendo 3DS', '3DS', 'bundle', { isBundle: true })), null);
assert.equal(preDetailRejectReason(candidate('accessory-plus-named-game', 'Chargeur Switch + Mario Kart 8 Deluxe', 'Switch', 'bundle', { isBundle: true })), null);
assert.equal(preDetailRejectReason(candidate('zapper', 'Zapper De Ondeugende Krekel', 'GameCube', 'gamecube')), null);
assert.equal(preDetailRejectReason(candidate('boxed-3ds', 'New Nintendo 3DS avec boîte originale + chargeur', '3DS', 'console-lead', { isConsoleLead: true })), null);
assert.match(preDetailRejectReason(candidate('charger-only', 'Chargeur Nintendo 3DS', null, 'bundle')) ?? '', /non-game/i);
assert.match(preDetailRejectReason(candidate('controllers-only', 'Lot 2 Manettes Rouge Nintendo 64', 'N64', 'bundle', { isBundle: true })) ?? '', /non-game/i);
assert.match(preDetailRejectReason(candidate('nunchuk-only', 'Lot 2 nunchuk wii Nintendo blanc pour manettes wii', 'Wii', 'bundle', { isBundle: true })) ?? '', /non-game/i);
assert.match(preDetailRejectReason(candidate('controller-colors-only', 'Lot 2 Manettes Noire et Grise Nintendo 64', 'N64', 'bundle', { isBundle: true })) ?? '', /non-game/i);
assert.match(preDetailRejectReason(candidate('controller-plus-accessory-only', 'Lot 2 manettes Wii blanche + 2 nunchuk Nintendo wii blanc', 'Wii', 'bundle', { isBundle: true })) ?? '', /non-game/i);
assert.equal(preDetailRejectReason(candidate('controllers-plus-game', 'Lot 2 manettes N64 + Mario Kart 64', 'N64', 'bundle', { isBundle: true })), null);
assert.match(preDetailRejectReason(candidate('accessories-console-ds', 'Lote accesorios consola Nintendo ds little.', 'DS', 'console-lead', { isConsoleLead: true })) ?? '', /non-game/i);
assert.match(preDetailRejectReason(candidate('accessories-console-wii', 'Lote accesorios consola Nintendo wii.', 'Wii', 'console-lead', { isConsoleLead: true })) ?? '', /non-game/i);
assert.match(preDetailRejectReason(candidate('support-console-wii', '2 soportes para consola Wii', 'Wii', 'console-lead', { isConsoleLead: true })) ?? '', /non-game/i);
assert.match(preDetailRejectReason(candidate('manual-only', 'Manual only Zelda Twilight Princess GameCube', 'GameCube', 'zelda-gamecube')) ?? '', /non-game/i);
assert.match(preDetailRejectReason(candidate('empty-original-box', 'Boîte originale vide Nintendo 3DS', '3DS', 'bundle')) ?? '', /non-game/i);

for (const status of [400, 404, 409, 410, 422, 451]) assert.equal(isTerminalDetailStatus(status), true, `Expected HTTP ${status} to be terminal`);
for (const status of [401, 402, 403, 405, 406, 408, 415, 423, 425, 429, 500, 503]) assert.equal(isTerminalDetailStatus(status), false, `Expected HTTP ${status} to be retained/retryable`);

const transientFailure = candidate('transient', 'Paper Mario GameCube', 'GameCube', 'gamecube');
const paymentFailure = candidate('payment', 'Zelda NES paid detail pending', 'NES', 'zelda-nes');
const validationFailure = candidate('invalid', 'Malformed Vinted listing', 'PS2', 'ps2');
const terminalFailure = candidate('gone', 'Zelda GameCube deleted listing', 'GameCube', 'zelda-gamecube');
const authFailure = candidate('auth', 'Resident Evil PS1', 'PS1', 'ps1');
const cachedCandidate = candidate('cached', 'Silent Hill PS1', 'PS1', 'ps1');
const pendingAfterFailures = pendingReviewCandidates(
  [transientFailure, paymentFailure, validationFailure, terminalFailure, authFailure, cachedCandidate],
  { cached: { title: 'Silent Hill PS1' } },
  [
    { id: 'transient', terminal: isTerminalDetailStatus(503), status: 503 },
    { id: 'payment', terminal: isTerminalDetailStatus(402), status: 402 },
    { id: 'invalid', terminal: isTerminalDetailStatus(422), status: 422 },
    { id: 'gone', terminal: isTerminalDetailStatus(404), status: 404 },
    { id: 'auth', terminal: isTerminalDetailStatus(401), status: 401 }
  ]
);
assert.deepEqual(pendingAfterFailures.map((item) => item.id), ['transient', 'payment', 'auth']);

const falseConsole = candidate('wiiu', 'Wii U Party', 'Wii U', 'wii-u', { price: '15' });
const sameGame = (id, title, extras) => candidate(id, title, 'GBA', 'gba', { price: '20', ...extras });
assert.equal(reviewPriority(sameGame('z', 'The Legend of Zelda Minish Cap GBA')), reviewPriority(sameGame('m', 'Metroid Fusion GBA')),
  'Zelda has no review preference (#42)');
assert.equal(reviewPriority(sameGame('l', 'Lote 5 jogos GBA', { isBundle: true })), reviewPriority(sameGame('m', 'Metroid Fusion GBA')),
  'lots have no review preference (#42)');

const pool = [
  falseConsole,
  candidate('pokemon', 'Lote 3 figuras Pokémon', null, 'bundle', { isBundle: true, score: 140, price: '4' }),
  candidate('dino', 'Dino Crisis (PS1)', 'PS1', 'ps1', { price: '25' }),
  candidate('burnout', 'Burnout GameCube', 'GameCube', 'gamecube', { price: '20' }),
  candidate('starwars', 'Star Wars GameCube', 'GameCube', 'gamecube', { price: '25' }),
  candidate('zelda', 'The Legend of Zelda Twilight Princess GameCube', 'GameCube', 'gamecube', { price: '85' }),
  candidate('ps2lot', 'Lote 12 juegos PS2', 'PS2', 'bundle', { isBundle: true, score: 140, price: '25' })
];

const selected = selectForDetails(pool, 4).map((item) => item.id);
assert.deepEqual(selected, ['burnout', 'starwars', 'zelda', 'ps2lot']);
assert.ok(!selected.includes('pokemon'));
assert.ok(!selected.includes('wiiu'));

const oneDetail = selectForDetails(pool, 1);
const afterOneDetail = pendingReviewCandidates(pool.filter((item) => item.id !== oneDetail[0].id));
assert.equal(afterOneDetail.length, pool.length - 1, 'Candidates deferred by the detail budget remain pending.');

console.log('Vinted persistent review queue regression tests passed.');
