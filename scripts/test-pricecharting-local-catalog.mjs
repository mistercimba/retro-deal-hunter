import assert from 'node:assert/strict';

import {
  PRICECHARTING_LOCAL_MATCHER_VERSION,
  buildPricechartingLocalCatalogIndex,
  loadPricechartingLocalCatalog,
  lookupPricechartingLocal,
  lookupPricechartingLocalDetailed
} from './pricecharting-local-catalog.mjs';

const catalog = loadPricechartingLocalCatalog();

assert.equal(PRICECHARTING_LOCAL_MATCHER_VERSION, 'pc-local-7');
assert.ok(catalog.gameCount >= 6, 'local catalog should contain at least the bootstrap regression products');
assert.ok(Number.isInteger(catalog.ambiguousLookupCount), 'local catalog should expose ambiguity diagnostics');

const suikoden = lookupPricechartingLocal({ platform: 'PS2', title: 'Suikoden V' }, catalog);
assert.equal(suikoden?.title, 'Suikoden V');
assert.equal(suikoden?.region, 'PAL');

const suikodenExact = lookupPricechartingLocalDetailed({ platform: 'PS2', title: 'Suikoden V' }, catalog);
assert.equal(suikodenExact?.confidence, 'high');
assert.equal(suikodenExact?.matchedBy, 'title');

const suikodenAlias = lookupPricechartingLocal({ platform: 'PS2', title: 'SUIKODEN 5!!!' }, catalog);
assert.equal(suikodenAlias?.title, 'Suikoden V', 'explicit aliases should resolve locally');
const suikodenAliasDetailed = lookupPricechartingLocalDetailed({ platform: 'PS2', title: 'SUIKODEN 5!!!' }, catalog);
assert.equal(suikodenAliasDetailed?.confidence, 'medium', 'alias matches should be distinguishable from canonical-title matches');
assert.equal(suikodenAliasDetailed?.matchedBy, 'alias');

const gamecubeRe4 = lookupPricechartingLocal(
  { platform: 'GameCube', title: 'Resident Evil 4' },
  catalog
);
const ps2Re4 = lookupPricechartingLocal(
  { platform: 'PS2', title: 'resident-evil 4' },
  catalog
);
assert.equal(gamecubeRe4?.platform, 'GameCube');
assert.equal(ps2Re4?.platform, 'PS2');
assert.notEqual(
  gamecubeRe4?.pricechartingUrl,
  ps2Re4?.pricechartingUrl,
  'same title on different platforms must not cross-match'
);

assert.equal(
  lookupPricechartingLocal({ platform: 'NES', title: 'Zelda' }, catalog)?.title,
  'Legend of Zelda'
);
assert.equal(
  lookupPricechartingLocal({ platform: 'PS1', title: 'DINO CRISIS' }, catalog)?.title,
  'Dino Crisis'
);
assert.equal(
  lookupPricechartingLocal({ platform: 'PS1', title: 'Silent Hill™' }, catalog)?.title,
  'Silent Hill'
);

// Production miss pattern: CeX writes the 3DS game with Arabic 3 while the
// PriceCharting PAL catalog uses Roman III. Multi-character Roman numerals may
// bridge this exact token identity, but different sequel numbers and ambiguous
// single-character Roman tokens remain distinct.
const romanCatalog = buildPricechartingLocalCatalogIndex({
  games: [{ platform: '3DS', title: 'Lego Star Wars III: The Clone Wars' }]
});
const romanEquivalent = lookupPricechartingLocalDetailed(
  { platform: '3DS', title: 'Lego Star Wars 3: The Clone Wars' },
  romanCatalog
);
assert.equal(romanEquivalent?.match?.title, 'Lego Star Wars III: The Clone Wars');
assert.equal(romanEquivalent?.confidence, 'medium');
assert.equal(romanEquivalent?.matchedBy, 'token-boundary-equivalent');
assert.equal(
  lookupPricechartingLocal({ platform: '3DS', title: 'Lego Star Wars 2: The Clone Wars' }, romanCatalog),
  null,
  'different sequel numbers must not collapse under Roman/Arabic equivalence'
);
const singleRomanCatalog = buildPricechartingLocalCatalogIndex({
  games: [{ platform: 'PS2', title: 'Project V' }]
});
assert.equal(
  lookupPricechartingLocal({ platform: 'PS2', title: 'Project 5' }, singleRomanCatalog),
  null,
  'single-character I/V/X tokens remain too ambiguous for generic numeric equivalence'
);

// Fresh pc-local-5 report: two independent misses differ only by written
// English "Two" versus Arabic 2. Keep this deliberately to the proven token
// "two"; do not infer one/three/etc. without their own measured fixtures.
const writtenTwoCatalog = buildPricechartingLocalCatalogIndex({
  games: [
    { platform: '3DS', title: 'Happy Feet Two', pricechartingUrl: 'pc://happy-feet-two' },
    { platform: 'Switch', title: 'Minecraft: Story Mode Season Two', pricechartingUrl: 'pc://minecraft-season-two' }
  ]
});
for (const [platform, query, expected] of [
  ['3DS', 'Happy Feet 2', 'Happy Feet Two'],
  ['Switch', 'Minecraft Story Mode - Season 2', 'Minecraft: Story Mode Season Two']
]) {
  const result = lookupPricechartingLocalDetailed({ platform, title: query }, writtenTwoCatalog);
  assert.equal(result?.match?.title, expected, `expected written Two / numeric 2 equivalence for ${query}`);
  assert.equal(result?.confidence, 'medium');
  assert.equal(result?.matchedBy, 'token-boundary-equivalent');
}
assert.equal(
  lookupPricechartingLocal({ platform: '3DS', title: 'Happy Feet 3' }, writtenTwoCatalog),
  null,
  'written Two must not match a different sequel number'
);
assert.equal(
  lookupPricechartingLocal({ platform: 'DS', title: 'Happy Feet 2' }, writtenTwoCatalog),
  null,
  'written Two equivalence must not cross platform buckets'
);
const writtenTwoEditionCatalog = buildPricechartingLocalCatalogIndex({
  games: [{ platform: '3DS', title: 'Happy Feet Two [Limited Edition]', pricechartingUrl: 'pc://happy-feet-two-limited' }]
});
assert.equal(
  lookupPricechartingLocal({ platform: '3DS', title: 'Happy Feet 2' }, writtenTwoEditionCatalog),
  null,
  'written Two equivalence must not collapse a base game into an edition variant'
);
const ambiguousWrittenTwoCatalog = buildPricechartingLocalCatalogIndex({
  games: [
    { platform: '3DS', title: 'Alpha Two', pricechartingUrl: 'pc://alpha-two' },
    { platform: '3DS', title: 'Alpha II', pricechartingUrl: 'pc://alpha-roman-two' }
  ]
});
assert.equal(
  lookupPricechartingLocal({ platform: '3DS', title: 'Alpha 2' }, ambiguousWrittenTwoCatalog),
  null,
  'numeric equivalence must fail closed when written and Roman forms identify distinct catalog entries'
);
const unprovenWrittenNumberCatalog = buildPricechartingLocalCatalogIndex({
  games: [{ platform: '3DS', title: 'Alpha Three', pricechartingUrl: 'pc://alpha-three' }]
});
assert.equal(
  lookupPricechartingLocal({ platform: '3DS', title: 'Alpha 3' }, unprovenWrittenNumberCatalog),
  null,
  'pc-local-7 must not generalize written-number equivalence beyond the proven Two token'
);

// Fresh pc-local-6 report: CeX Game Boy Blue and Red keep the word "Version"
// while the PAL catalog uses the shorter Pokemon Blue / Pokemon Red identities.
// Keep the alias to these two measured titles; Yellow has additional Special
// Pikachu Edition wording and must remain a miss until audited separately.
const pokemonVersionCatalog = buildPricechartingLocalCatalogIndex({
  games: [
    { platform: 'Game Boy', title: 'Pokemon Blue', pricechartingUrl: 'pc://pokemon-blue' },
    { platform: 'Game Boy', title: 'Pokemon Red', pricechartingUrl: 'pc://pokemon-red' },
    { platform: 'Game Boy', title: 'Pokemon Yellow', pricechartingUrl: 'pc://pokemon-yellow' }
  ]
});
for (const [query, expected] of [
  ['Pokemon: Blue Version', 'Pokemon Blue'],
  ['Pokemon: Red Version', 'Pokemon Red']
]) {
  const result = lookupPricechartingLocalDetailed({ platform: 'Game Boy', title: query }, pokemonVersionCatalog);
  assert.equal(result?.match?.title, expected, `expected measured Pokemon Version alias for ${query}`);
  assert.equal(result?.confidence, 'medium');
  assert.equal(result?.matchedBy, 'token-boundary-equivalent');
}
assert.equal(
  lookupPricechartingLocal(
    { platform: 'Game Boy', title: 'Pokemon: Yellow Version: Special Pikachu Edition' },
    pokemonVersionCatalog
  ),
  null,
  'Yellow has extra edition wording and must not be inferred from the Blue/Red rule'
);
assert.equal(
  lookupPricechartingLocal({ platform: 'GBC', title: 'Pokemon: Blue Version' }, pokemonVersionCatalog),
  null,
  'Pokemon Version aliases must never cross platform buckets'
);
const unrelatedVersionCatalog = buildPricechartingLocalCatalogIndex({
  games: [{ platform: 'Game Boy', title: 'Project', pricechartingUrl: 'pc://project' }]
});
assert.equal(
  lookupPricechartingLocal({ platform: 'Game Boy', title: 'Project Version' }, unrelatedVersionCatalog),
  null,
  'Version must not become a generic removable title token'
);
const ambiguousPokemonVersionCatalog = buildPricechartingLocalCatalogIndex({
  games: [
    { platform: 'Game Boy', title: 'Pokemon Blue', pricechartingUrl: 'pc://pokemon-blue-a' },
    { platform: 'Game Boy', title: 'Pokemon: Blue', pricechartingUrl: 'pc://pokemon-blue-b' }
  ]
});
assert.equal(
  lookupPricechartingLocal({ platform: 'Game Boy', title: 'Pokemon: Blue Version' }, ambiguousPokemonVersionCatalog),
  null,
  'measured Pokemon Version aliases must fail closed when the target identity is ambiguous'
);

// Fresh pc-local-3 report: CeX has at least two DS titles whose only identity
// difference is a redundant terminal platform suffix: Arkanoid DS -> Arkanoid
// and Bomberman DS -> Bomberman. Only remove a final "DS" while already inside
// the DS platform bucket; do not make DS a generic local-signature stopword.
const dsSuffixCatalog = buildPricechartingLocalCatalogIndex({
  games: [
    { platform: 'DS', title: 'Arkanoid', pricechartingUrl: 'pc://arkanoid-ds' },
    { platform: 'DS', title: 'Bomberman', pricechartingUrl: 'pc://bomberman-ds' }
  ]
});
for (const [query, expected] of [
  ['Arkanoid DS', 'Arkanoid'],
  ['Bomberman DS', 'Bomberman']
]) {
  const result = lookupPricechartingLocalDetailed({ platform: 'DS', title: query }, dsSuffixCatalog);
  assert.equal(result?.match?.title, expected, `expected redundant DS suffix alias for ${query}`);
  assert.equal(result?.confidence, 'medium');
  assert.equal(result?.matchedBy, 'token-equivalent');
}
assert.equal(
  lookupPricechartingLocal({ platform: '3DS', title: 'Arkanoid DS' }, dsSuffixCatalog),
  null,
  'DS suffix equivalence must never cross platform buckets'
);
const internalDsCatalog = buildPricechartingLocalCatalogIndex({
  games: [{ platform: 'DS', title: 'Best of Board Games Deluxe' }]
});
assert.equal(
  lookupPricechartingLocal({ platform: 'DS', title: 'Best of Board Games DS Deluxe' }, internalDsCatalog),
  null,
  'DS is only redundant when it is the final title token'
);
const dsSequelCatalog = buildPricechartingLocalCatalogIndex({
  games: [{ platform: 'DS', title: 'SimCity DS 2' }]
});
assert.equal(
  lookupPricechartingLocal({ platform: 'DS', title: 'SimCity DS' }, dsSequelCatalog),
  null,
  'removing a terminal DS suffix must not collapse a query into a numbered sequel'
);
const ambiguousDsSuffixCatalog = buildPricechartingLocalCatalogIndex({
  games: [
    { platform: 'DS', title: 'Arkanoid', pricechartingUrl: 'pc://arkanoid-a' },
    { platform: 'DS', title: 'Arkanoid!', pricechartingUrl: 'pc://arkanoid-b' }
  ]
});
assert.equal(
  lookupPricechartingLocal({ platform: 'DS', title: 'Arkanoid DS' }, ambiguousDsSuffixCatalog),
  null,
  'terminal DS suffix equivalence must fail closed when the base identity is ambiguous'
);

// Fresh pc-local-4 report: CeX prefixes Olaf's Quest with "Disney Frozen" on
// both DS and 3DS, while the PAL catalog uses "Frozen Olaf's Quest". Keep this
// literal to the Frozen franchise; do not turn "Disney" into a generic stopword.
const frozenCatalog = buildPricechartingLocalCatalogIndex({
  games: [
    { platform: 'DS', title: "Frozen Olaf's Quest", pricechartingUrl: 'pc://frozen-ds' },
    { platform: '3DS', title: "Frozen Olaf's Quest", pricechartingUrl: 'pc://frozen-3ds' }
  ]
});
for (const platform of ['DS', '3DS']) {
  const result = lookupPricechartingLocalDetailed(
    { platform, title: "Disney Frozen: Olaf's Quest" },
    frozenCatalog
  );
  assert.equal(result?.match?.title, "Frozen Olaf's Quest", `expected Disney Frozen alias on ${platform}`);
  assert.equal(result?.confidence, 'medium');
  assert.equal(result?.matchedBy, 'token-boundary-equivalent');
}
const unrelatedDisneyCatalog = buildPricechartingLocalCatalogIndex({
  games: [{ platform: '3DS', title: 'Magical World', pricechartingUrl: 'pc://magical-world' }]
});
assert.equal(
  lookupPricechartingLocal({ platform: '3DS', title: 'Disney Magical World' }, unrelatedDisneyCatalog),
  null,
  'Disney must not become a generic removable publisher prefix'
);
const frozenTwoPackCatalog = buildPricechartingLocalCatalogIndex({
  games: [{ platform: '3DS', title: 'Disney Frozen + Big Hero 6 2-Pack', pricechartingUrl: 'pc://frozen-big-hero' }]
});
assert.equal(
  lookupPricechartingLocal({ platform: '3DS', title: "Disney Frozen: Olaf's Quest" }, frozenTwoPackCatalog),
  null,
  'the Frozen prefix alias must retain all product-specific tokens and not collapse into the 2-pack'
);
const ambiguousFrozenCatalog = buildPricechartingLocalCatalogIndex({
  games: [
    { platform: '3DS', title: "Frozen Olaf's Quest", pricechartingUrl: 'pc://frozen-a' },
    { platform: '3DS', title: "Frozen: Olaf's Quest", pricechartingUrl: 'pc://frozen-b' }
  ]
});
assert.equal(
  lookupPricechartingLocal({ platform: '3DS', title: "Disney Frozen: Olaf's Quest" }, ambiguousFrozenCatalog),
  null,
  'Disney Frozen alias must fail closed when multiple compatible catalog identities share the same signature'
);
const editionFrozenCatalog = buildPricechartingLocalCatalogIndex({
  games: [{ platform: '3DS', title: "Frozen Olaf's Quest [Limited Edition]", pricechartingUrl: 'pc://frozen-limited' }]
});
assert.equal(
  lookupPricechartingLocal({ platform: '3DS', title: "Disney Frozen: Olaf's Quest" }, editionFrozenCatalog),
  null,
  'Disney Frozen alias must not collapse a base game into a special edition'
);

// Fresh pc-local-2 report: four 3DS misses differ only because CeX prefixes
// the games with "Legend of Zelda" while the PAL catalog uses "Zelda". Keep
// this franchise alias literal; platform, edition and uniqueness still fail closed.
const zeldaCatalog = buildPricechartingLocalCatalogIndex({
  games: [
    { platform: '3DS', title: "Zelda Majora's Mask 3D", pricechartingUrl: 'pc://zelda-majora' },
    { platform: '3DS', title: 'Zelda Ocarina of Time 3D', pricechartingUrl: 'pc://zelda-ocarina' },
    { platform: '3DS', title: 'Zelda A Link Between Worlds', pricechartingUrl: 'pc://zelda-link-between-worlds' },
    { platform: '3DS', title: 'Zelda Tri Force Heroes', pricechartingUrl: 'pc://zelda-tri-force' }
  ]
});
for (const [query, expected] of [
  ["Legend of Zelda Majora's Mask 3D", "Zelda Majora's Mask 3D"],
  ['Legend Of Zelda Ocarina Of Time 3D', 'Zelda Ocarina of Time 3D'],
  ['Legend of Zelda: A Link Between Worlds', 'Zelda A Link Between Worlds'],
  ['Legend of Zelda: Tri Force Heroes', 'Zelda Tri Force Heroes']
]) {
  const result = lookupPricechartingLocalDetailed({ platform: '3DS', title: query }, zeldaCatalog);
  assert.equal(result?.match?.title, expected, `expected safe Zelda prefix alias for ${query}`);
  assert.equal(result?.confidence, 'medium');
  assert.equal(result?.matchedBy, 'token-boundary-equivalent');
}
assert.equal(
  lookupPricechartingLocal({ platform: 'DS', title: 'Legend of Zelda: Tri Force Heroes' }, zeldaCatalog),
  null,
  'Zelda prefix alias must never cross platforms'
);
const unrelatedLegendCatalog = buildPricechartingLocalCatalogIndex({
  games: [{ platform: '3DS', title: 'Skyward Sword' }]
});
assert.equal(
  lookupPricechartingLocal({ platform: '3DS', title: 'Legend of Skyward Sword' }, unrelatedLegendCatalog),
  null,
  'the matcher must not strip generic Legend of prefixes outside the exact Zelda franchise alias'
);
const ambiguousZeldaCatalog = buildPricechartingLocalCatalogIndex({
  games: [
    { platform: '3DS', title: 'Zelda Ocarina of Time 3D', pricechartingUrl: 'pc://ocarina-a' },
    { platform: '3DS', title: 'Zelda: Ocarina of Time 3D', pricechartingUrl: 'pc://ocarina-b' }
  ]
});
assert.equal(
  lookupPricechartingLocal({ platform: '3DS', title: 'Legend of Zelda: Ocarina of Time 3D' }, ambiguousZeldaCatalog),
  null,
  'Zelda prefix alias must fail closed when multiple compatible catalog identities share the same signature'
);
const editionZeldaCatalog = buildPricechartingLocalCatalogIndex({
  games: [{ platform: '3DS', title: "Zelda Majora's Mask 3D [Special Edition]", pricechartingUrl: 'pc://majora-special' }]
});
assert.equal(
  lookupPricechartingLocal({ platform: '3DS', title: "Legend of Zelda Majora's Mask 3D" }, editionZeldaCatalog),
  null,
  'Zelda prefix alias must not collapse a base game into a special edition'
);

assert.equal(
  lookupPricechartingLocal({ platform: 'PS2', title: 'Definitely Not A Real Game' }, catalog),
  null,
  'unknown games should not match'
);
assert.equal(
  lookupPricechartingLocalDetailed({ platform: 'PS2', title: 'Definitely Not A Real Game' }, catalog),
  null,
  'detailed lookup should also fail closed for unknown games'
);
assert.equal(
  lookupPricechartingLocal({ platform: 'PSP', title: 'Dino Crisis' }, catalog),
  null,
  'unsupported platforms must not cross-match'
);

const ambiguous = buildPricechartingLocalCatalogIndex({
  games: [
    { platform: 'PS2', title: 'Alpha', aliases: ['Shared Alias'] },
    { platform: 'PS2', title: 'Beta', aliases: ['Shared Alias'] }
  ]
});
assert.equal(
  lookupPricechartingLocal({ platform: 'PS2', title: 'Shared Alias' }, ambiguous),
  null,
  'ambiguous aliases must fail closed instead of guessing'
);
assert.equal(
  lookupPricechartingLocalDetailed({ platform: 'PS2', title: 'Shared Alias' }, ambiguous),
  null,
  'ambiguous detailed lookups must also fail closed'
);

assert.throws(
  () => buildPricechartingLocalCatalogIndex({
    games: [{ platform: 'PSP', title: 'Unsupported Fixture' }]
  }),
  /Invalid local PriceCharting catalog platform/,
  'catalog construction should reject unsupported platforms'
);

console.log('pricecharting local catalog tests passed');
