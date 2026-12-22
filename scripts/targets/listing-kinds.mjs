// What a listing IS (a lot, a console), not what is wanted. The Zelda, lot and cheap-console
// search targets were retired (#42), but generic searches still find lots and consoles, and
// pricing one of them as a single game would create a false bargain.

// OLX lot signal on lowercase listing text (title + description).
export function hasOlxBundleSignal(text) {
  return /\b(lote|lot|pack|bundle|cole[cç][aã]o|conjunto|v[aá]rios jogos|varios jogos|jogos inclu[ií]dos|games included|desocupar|\d+\s*(?:jogos|jeux|games))\b/i.test(text);
}

export const listingKindsTarget = {
  id: 'listing-kinds',
  olxDealTypeRules: [
    { order: 10, apply: (ctx) => (hasOlxBundleSignal(ctx.text) ? 'Bundle' : null) },
    // Kept under its historical name: the valuation stages treat 'Console lead' as hardware.
    { order: 20, apply: (ctx) => (ctx.consoleTitle ? 'Console lead' : null) }
  ]
};
