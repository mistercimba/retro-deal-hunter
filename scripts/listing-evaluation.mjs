// Per-listing evaluation for the Discord alerts (#30). Deterministic, no AI, no network:
// it reads only the listing text and the valuation the Hunter already stored in
// data/cex-review.json (CeX sell/cash prices, PriceCharting PAL, bundle parse).
//
// Verdicts, in plain words for the owner:
//   good        — "bom negócio": at or below what CeX pays in cash, or ≤ 75% of PriceCharting PAL;
//   fair        — "preço justo": up to 90% of CeX's shelf price, or ≤ 110% of PriceCharting PAL;
//   expensive   — "caro": above that;
//   check       — "confirmar": the listing is something else (manual, box, case, Japanese
//                 release) or mixes an accessory with games, so the price is not compared;
//   unrated     — "sem avaliação ainda": no reference value yet. Never a guessed verdict.

const fold = (text) => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = (text) => fold(text).replace(/[^a-z0-9+]+/g, ' ').trim();

const JAPANESE = /\b(?:jap|japan|japanese|japonais|japonaise|japones|japonesa|japanisch|giapponese|jpn|jp|ntsc\s?j)\b/;
const MANUAL = /\b(?:handleiding|anleitung|notice|manual|manuale|manuel|booklet|livret|instructions?)\b/;
const BOX = /\b(?:caixa|caixas|box|boite|boites|boitier|boitiers|caja|cajas|scatola|doos|hoes)\b/;
const GAME = /\b(?:jogo|jogos|jeu|jeux|game|games|spel|spiel|juego|juegos|gioco|giochi|cartucho|cartridge|cartouche|disco|disc|cd|completo|completa|complete|complet|cib|pack|lote|lot)\b/;
const ONLY = /\b(?:so|apenas|seulement|uniquement|solo|nur|only|alleen)\b/;
const WITHOUT_GAME = /\b(?:sem|sans|without|sin|ohne|zonder)\s+(?:o\s+|le\s+|el\s+)?(?:jogo|jeu|game|juego|spiel|spel|cartucho|cartouche|disco)\b/;
const ACCESSORY = /\b(?:funda|fundas|expositora|expositor|display|estojo|bolsa|sacoche|housse|etui|etuis|capa|capas|custodia|cover|protector|protetor|stand|suporte|support|poster|posters|quadro|quadros|tela|frame|caneca|mug|t shirt|tshirt|camisola|peluche|amiibo|figura|figurine)\b/;
const SEALED = /\b(?:selado|selada|sealed|neuf sous blister|sous blister|precintado|precintada|blister|novo selado|nuevo precintado|nuovo sigillato|sigillato|ovp)\b/;
const COMPLETE = /\b(?:completo|completa|complete|complet|cib|boxed|com caixa e manual|caixa e manual|boite et notice|avec boite et notice|con caja y manual|caja y manual|scatola e manuale)\b/;
const LOOSE = /\b(?:loose|sem caixa|so cartucho|so o cartucho|apenas cartucho|apenas o cartucho|cartucho solto|so o jogo|apenas o jogo|cartouche seule|sans boite|solo cartucho|solo el juego|nur modul|nur spiel|alleen cassette|solo cartuccia)\b/;

/** What is really for sale, read from the title (and the description when given). */
export function listingContents(title, description = '') {
  const t = words(title);
  const all = `${t} ${words(description)}`;
  if (JAPANESE.test(t)) return 'japanese';
  const namesGame = GAME.test(t);
  if (MANUAL.test(t) && !namesGame && !BOX.test(t)) return 'manual';
  if ((ONLY.test(t) && (BOX.test(t) || MANUAL.test(t)) && !GAME.test(t.replace(ONLY, ''))) || WITHOUT_GAME.test(t)) return BOX.test(t) ? 'box' : 'manual';
  if (ACCESSORY.test(t)) return 'with-accessory';
  if (SEALED.test(t)) return 'sealed';
  if (COMPLETE.test(all)) return 'complete';
  if (LOOSE.test(all)) return 'loose';
  return 'unknown';
}

const CONTENTS_LABEL = Object.freeze({
  sealed: 'Novo, selado',
  complete: 'Completo (caixa + manual)',
  loose: 'Só o jogo',
  unknown: 'Estado por confirmar',
  manual: 'Parece ser só o manual, não o jogo',
  box: 'Parece ser só a caixa, não o jogo',
  'with-accessory': 'Inclui acessório (bolsa/estojo): confirmar o que vem',
  japanese: 'Versão japonesa: não comparada com preços PAL',
});

const finite = (value) => (value === null || value === undefined || value === '' ? null : (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null));
const round = (value) => Math.round(value * 100) / 100;
const cexTitle = (name) => String(name ?? '').replace(/,\s*(?:sem|com)\s+caixa\b.*$/i, '').replace(/,?\s*\+.*$/, '').replace(/^(.*), The\b/, 'The $1').trim();

/** References already stored for this listing: PriceCharting PAL for the right condition, and CeX shelf/cash. */
export function listingReferences(review, contents) {
  const pc = review?.valuation?.pricecharting ?? {};
  const pcValue = contents === 'sealed' ? finite(pc.newEur) ?? finite(pc.cibEur) ?? finite(pc.selectedReferenceEur)
    : contents === 'complete' ? finite(pc.cibEur) ?? finite(pc.selectedReferenceEur)
    : contents === 'loose' ? finite(pc.looseEur) ?? finite(pc.selectedReferenceEur)
      : finite(pc.selectedReferenceEur);
  const cex = review?.valuation?.cex ?? {};
  return {
    pricechartingEur: pcValue,
    cexSellEur: finite(cex.identitySellTotal ?? cex.sellTotal ?? review?.cexSellTotal),
    cexCashEur: finite(cex.identityCashTotal ?? cex.cashTotal ?? review?.cexCashTotal),
  };
}

/** For a lot: how many games, the price per game and the most valuable recognised games (CeX shelf price). */
export function lotSummary(review, price) {
  const units = finite(review?.bundleParse?.signals?.totalUnits ?? review?.bundleParse?.parsedComponentCount);
  if (!units || units < 2) return null;
  const recognised = (review?.lookups ?? [])
    .filter((lookup) => lookup?.match && finite(lookup.match.sellPrice) && lookup.confidence !== 'low')
    .map((lookup) => ({ title: cexTitle(lookup.match.boxName), valueEur: finite(lookup.match.sellPrice) }))
    .sort((a, b) => b.valueEur - a.valueEur)
    .slice(0, 3);
  return { units, perGameEur: finite(price) ? round(Number(price) / units) : null, recognised };
}

/**
 * The evaluation shown under an alert.
 * @param listing {title, description?, price}
 * @param review  the listing's entry in data/cex-review.json, or null when it was never valued
 */
export function evaluateListing(listing, review = null) {
  const price = finite(listing?.price);
  const contents = listingContents(listing?.title, listing?.description ?? review?.description ?? '');
  const refs = listingReferences(review, contents);
  const lot = review?.isBundle || listing?.isBundle ? lotSummary(review, price) : null;
  const base = { contents, contentsLabel: CONTENTS_LABEL[contents], price, ...refs, lot, deltaPct: null, referenceEur: null, referenceLabel: null };

  if (['manual', 'box', 'japanese', 'with-accessory'].includes(contents)) return { ...base, verdict: 'check' };
  if (!price) return { ...base, verdict: 'unrated' };

  const { pricechartingEur: pc, cexSellEur: sell, cexCashEur: cash } = refs;
  if (!pc && !sell) return { ...base, verdict: 'unrated' };
  const referenceEur = pc ?? sell;
  const referenceLabel = pc ? (contents === 'sealed' ? 'PriceCharting PAL novo' : contents === 'complete' ? 'PriceCharting PAL completo' : contents === 'loose' ? 'PriceCharting PAL solto' : 'PriceCharting PAL') : 'preço de venda CeX';
  const deltaPct = Math.round((price / referenceEur - 1) * 100);

  const good = (cash && price <= cash) || (pc && price <= pc * 0.75);
  const fair = (pc && price <= pc * 1.1) || (!pc && sell && price <= sell * 0.9);
  return { ...base, referenceEur, referenceLabel, deltaPct, verdict: good ? 'good' : fair ? 'fair' : 'expensive' };
}

const euro = (value) => `${Number(value).toLocaleString('pt-PT', { minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 })} €`;

/** One explanation line in Portuguese, e.g. "Só o jogo · vale ~35 € (PriceCharting PAL solto) · −57%". */
export function evaluationLine(evaluation) {
  const parts = [];
  if (evaluation.lot) {
    const { units, perGameEur, recognised } = evaluation.lot;
    parts.push(`${units} jogos${perGameEur ? ` · ${euro(perGameEur)} por jogo` : ''}`);
    if (recognised.length) parts.push(`reconhecidos: ${recognised.map((game) => `${game.title} (~${euro(game.valueEur)})`).join(', ')}`);
  } else if (!(evaluation.verdict === 'unrated' && evaluation.contents === 'unknown')) {
    parts.push(evaluation.contentsLabel);
  }
  if (evaluation.verdict === 'check') {
    if (evaluation.lot) parts.push(evaluation.contentsLabel);
    parts.push('preço não comparado');
  } else if (evaluation.verdict === 'unrated') {
    parts.push('sem avaliação ainda');
  } else {
    parts.push(`vale ~${euro(evaluation.referenceEur)} (${evaluation.referenceLabel})`);
    if (evaluation.cexCashEur) parts.push(`CeX paga ${euro(evaluation.cexCashEur)} em dinheiro`);
    parts.push(`${evaluation.deltaPct > 0 ? '+' : evaluation.deltaPct < 0 ? '−' : '±'}${Math.abs(evaluation.deltaPct)}%`);
  }
  return parts.join(' · ');
}

export const VERDICT_HEADINGS = Object.freeze({
  good: '✅ Bons negócios',
  fair: '🟡 Preço justo',
  expensive: '🔴 Caro',
  check: '⚠️ Confirmar o que é',
  unrated: '⚪ Sem avaliação ainda',
});
