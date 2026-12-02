const STRUCTURED_JAPAN = new Set([
  'jp', 'jpn', 'jap', 'japan', 'japanese', 'japao', 'japones',
  'ntsc-j', 'ntsc j', 'ntscj'
]);

const STRUCTURED_US = new Set([
  'us', 'usa', 'united states', 'american', 'americano',
  'ntsc-u', 'ntsc u', 'ntscu', 'ntsc-u/c', 'ntsc u/c', 'ntscuc'
]);

function normalize(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function structuredRegionValues(item) {
  return [
    item?.region,
    item?.visualRegion,
    item?.structuredCard?.region,
    item?.listingEvidence?.region,
    item?.listingEvidence?.visualRegion
  ].map(normalize).filter(Boolean);
}

const JAPAN_TEXT = /\bntsc[\s-]?j\b|\bjpn\b|\b(?:versao|version|edicao|edition|regiao|region|import(?:ado|ada|ados|adas|ed)?|jogos?|games?)\b[^.!?]{0,32}\b(?:japao|japan|japanese|japones(?:a|as|es)?)\b|\b(?:japao|japan|japanese|japones(?:a|as|es)?)\b[^.!?]{0,32}\b(?:versao|version|edicao|edition|regiao|region|import(?:ado|ada|ados|adas|ed)?|jogos?|games?)\b/;
const US_TEXT = /\bntsc[\s-]?u(?:\s*\/\s*c)?\b|\b(?:versao|version|edicao|edition|regiao|region|import(?:ado|ada|ados|adas|ed)?)\b[^.!?]{0,32}\b(?:us|usa|american(?:o|a|os|as)?|norte[\s-]?american(?:o|a|os|as)?)\b|\b(?:us|usa|american(?:o|a|os|as)?|norte[\s-]?american(?:o|a|os|as)?)\b[^.!?]{0,32}\b(?:versao|version|edicao|edition|regiao|region|import(?:ado|ada|ados|adas|ed)?)\b/;

export function unsupportedOlxRegionEvidence(item) {
  for (const value of structuredRegionValues(item)) {
    if (STRUCTURED_JAPAN.has(value)) return { region: 'Japanese', source: 'structured-region', value };
    if (STRUCTURED_US.has(value)) return { region: 'US', source: 'structured-region', value };
  }

  const title = normalize(item?.title);
  if (JAPAN_TEXT.test(title)) return { region: 'Japanese', source: 'title', value: item?.title ?? null };
  if (US_TEXT.test(title)) return { region: 'US', source: 'title', value: item?.title ?? null };

  const description = normalize(item?.description);
  if (JAPAN_TEXT.test(description)) return { region: 'Japanese', source: 'description', value: item?.description ?? null };
  if (US_TEXT.test(description)) return { region: 'US', source: 'description', value: item?.description ?? null };

  return null;
}

export function olxRegionPreferenceRejectReason(item) {
  const evidence = unsupportedOlxRegionEvidence(item);
  if (!evidence) return null;
  return `Non-PAL ${evidence.region} region is outside the default PAL/European hunting profile`;
}
