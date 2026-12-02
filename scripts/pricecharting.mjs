const PLATFORM_CONFIG = {
  PS1: { slugs: ['pal-playstation'], cartridge: false },
  PS2: { slugs: ['pal-playstation-2'], cartridge: false },
  NES: { slugs: ['pal-nes'], cartridge: true },
  SNES: { slugs: ['pal-super-nintendo'], cartridge: true },
  N64: { slugs: ['pal-nintendo-64'], cartridge: true },
  GameCube: { slugs: ['pal-gamecube'], cartridge: false },
  Wii: { slugs: ['pal-wii'], cartridge: false },
  'Wii U': { slugs: ['pal-wii-u'], cartridge: false },
  Switch: { slugs: ['pal-nintendo-switch'], cartridge: false },
  'Game Boy': { slugs: ['pal-gameboy'], cartridge: true },
  GBC: { slugs: ['pal-gameboy-color'], cartridge: true },
  GBA: { slugs: ['pal-gameboy-advance'], cartridge: true },
  DS: { slugs: ['pal-nintendo-ds'], cartridge: false },
  '3DS': { slugs: ['pal-nintendo-3ds'], cartridge: false }
};

const STOPWORDS = new Set([
  'a', 'an', 'and', 'the', 'of', 'official', 'game', 'edition', 'edicao', 'para', 'de', 'da', 'do', 'dos', 'das',
  'pal', 'playstation', 'ps1', 'ps2', 'nintendo', 'super', 'gameboy', 'boy', 'wii', 'switch', 'ds', '3ds',
  'sem', 'camara', 'camera', 'with', 'com', 'caixa', 'box', 'original'
]);

export function platformConfig(platform) {
  return PLATFORM_CONFIG[platform] ?? null;
}

export function decodeHtml(value) {
  return String(value ?? '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

export function stripHtml(value) {
  return decodeHtml(String(value ?? '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeTitle(value) {
  return decodeHtml(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`]/g, "'")
    .toLowerCase()
    .replace(/eye\s*toy/g, 'eyetoy')
    .replace(/player'?s\s+choice/g, 'players choice')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleTokens(value) {
  return normalizeTitle(value)
    .split(' ')
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

export function titleScore(a, b) {
  const left = new Set(titleTokens(a));
  const right = new Set(titleTokens(b));
  if (!left.size || !right.size) return 0;

  let intersection = 0;
  for (const token of left) if (right.has(token)) intersection += 1;
  if (!intersection) return 0;

  const precision = intersection / right.size;
  const recall = intersection / left.size;
  return (2 * precision * recall) / (precision + recall);
}

export function editionFlags(value) {
  const text = normalizeTitle(value);
  return {
    collector: /\bcollector/.test(text),
    limited: /\blimited\b/.test(text),
    steel: /\bsteel(?:book| box)?\b/.test(text),
    platinum: /\bplatinum\b/.test(text),
    playersChoice: /\bplayers choice\b/.test(text),
    classics: /\b(?:classic|classics)\b/.test(text),
    essentials: /\bessentials\b/.test(text),
    selects: /\b(?:nintendo )?selects\b/.test(text),
    greatestHits: /\bgreatest hits\b/.test(text),
    dayOne: /\bday one\b/.test(text)
  };
}

export function editionCompatible(expected, actual) {
  const wanted = editionFlags(expected);
  const got = editionFlags(actual);
  const wantedKeys = Object.keys(wanted).filter((key) => wanted[key]);

  if (wantedKeys.some((key) => !got[key])) return false;
  if (!wantedKeys.length && Object.values(got).some(Boolean)) return false;
  return true;
}

export function slugifyTitle(value) {
  return normalizeTitle(value)
    .replace(/\b(?:pal|ps1|ps2)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s/g, '-');
}

function priceFromBlock(html, id) {
  const blockMatch = String(html).match(new RegExp(
    `<(?:td|div)[^>]*\\bid=["']${id}["'][^>]*>([\\s\\S]*?)<\\/(?:td|div)>`,
    'i'
  ));
  if (!blockMatch) return { price: null, volume: null };

  const block = blockMatch[1];
  const priceNode = block.match(/<(?:span|p)[^>]*class=["'][^"']*\bprice\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|p)>/i);
  const priceText = stripHtml(priceNode?.[1] ?? '');
  const money = priceText.match(/(?:US)?\$\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i);
  const price = money ? Number(money[1].replace(/,/g, '')) : null;

  const plain = stripHtml(block).toLowerCase();
  const volumeMatch = plain.match(/(\d+(?:\.\d+)?)\s+sales?\s+per\s+(day|week|month|year)/i);
  let volume = null;
  if (volumeMatch) {
    const multiplier = { day: 365, week: 52, month: 12, year: 1 }[volumeMatch[2].toLowerCase()] ?? 1;
    volume = Number(volumeMatch[1]) * multiplier;
  } else if (/\brare\b/.test(plain)) {
    volume = 0.5;
  }

  return {
    price: Number.isFinite(price) ? price : null,
    volume: Number.isFinite(volume) ? volume : null
  };
}

export function parseProductPage(html, url, platform, expectedTitle) {
  const heading = String(html).match(/<h1[^>]*\bid=["']product_name["'][^>]*>([\s\S]*?)<\/h1>/i);
  const pageTitle = stripHtml(heading?.[1] ?? '');
  const config = platformConfig(platform);
  if (!config || !pageTitle) return null;

  let pathname = '';
  try { pathname = new URL(url).pathname.toLowerCase(); } catch {}
  if (!config.slugs.some((slug) => pathname.includes(`/game/${slug}/`))) return null;

  const score = titleScore(expectedTitle, pageTitle);
  if (score < 0.58 || !editionCompatible(expectedTitle, pageTitle)) return null;

  const loose = priceFromBlock(html, 'used_price');
  const cib = priceFromBlock(html, 'complete_price');
  const newPrice = priceFromBlock(html, 'new_price');
  if (loose.price === null && cib.price === null) return null;

  return {
    title: pageTitle,
    url,
    matchConfidence: score >= 0.78 ? 'high' : 'medium',
    titleScore: Number(score.toFixed(3)),
    looseUsd: loose.price,
    cibUsd: cib.price,
    newUsd: newPrice.price,
    looseVolumeAnnual: loose.volume,
    cibVolumeAnnual: cib.volume
  };
}

export function parseSearchLinks(html, platform, expectedTitle) {
  const config = platformConfig(platform);
  if (!config) return [];

  const out = [];
  const regex = /<a\b[^>]*href=["']([^"']*\/game\/([^"'#?]+)\/[^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of String(html).matchAll(regex)) {
    const href = decodeHtml(match[1]);
    const consoleSlug = match[2].toLowerCase();
    if (!config.slugs.includes(consoleSlug)) continue;

    const title = stripHtml(match[3]);
    if (!title) continue;

    const score = titleScore(expectedTitle, title);
    if (score < 0.52 || !editionCompatible(expectedTitle, title)) continue;

    out.push({
      title,
      url: new URL(href, 'https://www.pricecharting.com').href,
      score
    });
  }

  return out.sort((a, b) => b.score - a.score);
}

export function referenceFor(platform, pricecharting, fxRate, cexPrice) {
  const config = platformConfig(platform);
  if (!config || !Number.isFinite(fxRate) || !Number.isFinite(cexPrice)) return null;

  const looseEur = Number.isFinite(pricecharting?.looseUsd) ? pricecharting.looseUsd * fxRate : null;
  const cibEur = Number.isFinite(pricecharting?.cibUsd) ? pricecharting.cibUsd * fxRate : null;
  const referenceEur = config.cartridge ? looseEur : (cibEur ?? looseEur);
  const referenceCondition = config.cartridge ? 'Loose' : 'CIB';
  if (!Number.isFinite(referenceEur) || referenceEur <= 0) return null;

  const gapEur = referenceEur - cexPrice;
  const discountPct = (1 - (cexPrice / referenceEur)) * 100;
  const looseGapEur = Number.isFinite(looseEur) ? looseEur - cexPrice : null;
  const looseDiscountPct = Number.isFinite(looseEur) && looseEur > 0
    ? (1 - (cexPrice / looseEur)) * 100
    : null;
  const volumeAnnual = config.cartridge
    ? pricecharting.looseVolumeAnnual
    : pricecharting.cibVolumeAnnual;

  let verdict = 'PASS';
  if (config.cartridge) {
    if (discountPct >= 40 && gapEur >= 15) verdict = 'BUY';
    else if (discountPct >= 25 && gapEur >= 8) verdict = 'WATCH';
  } else {
    if (Number.isFinite(looseDiscountPct) && Number.isFinite(looseGapEur)
        && looseDiscountPct >= 25 && looseGapEur >= 8) {
      verdict = 'BUY';
    } else if (discountPct >= 25 && gapEur >= 8) {
      verdict = 'WATCH';
    }
  }

  if (verdict === 'BUY' && Number.isFinite(volumeAnnual) && volumeAnnual < 2) verdict = 'WATCH';

  return {
    looseEur: looseEur === null ? null : Number(looseEur.toFixed(2)),
    cibEur: cibEur === null ? null : Number(cibEur.toFixed(2)),
    referenceEur: Number(referenceEur.toFixed(2)),
    referenceCondition,
    gapEur: Number(gapEur.toFixed(2)),
    discountPct: Number(discountPct.toFixed(1)),
    looseGapEur: looseGapEur === null ? null : Number(looseGapEur.toFixed(2)),
    looseDiscountPct: looseDiscountPct === null ? null : Number(looseDiscountPct.toFixed(1)),
    volumeAnnual: volumeAnnual === null ? null : Number(volumeAnnual.toFixed(1)),
    verdict
  };
}
