const WANTED_PRODUCT_TITLE = /^wanted:\s*(?:dead|weapons of fate)\b/i;

const WANTED_MARKERS = [
  { id: 'pt-exchange', kind: 'exchange', language: 'pt', pattern: /\b(?:troco|trocaria|aceito\s+troca(?:s)?)\s+(?:isto\s+|o\s+jogo\s+|os\s+jogos\s+)?(?:por|contra)\b/i },
  { id: 'pt-wanted', kind: 'wanted', language: 'pt', pattern: /\b(?:procuro|procura-se|compro)\b/i },
  { id: 'en-exchange', kind: 'exchange', language: 'en', pattern: /\b(?:would\s+trade(?:\s+it)?\s+for|trade(?:\s+it)?\s+for|swap(?:\s+it)?\s+for)\b/i },
  { id: 'en-wanted-heading', kind: 'wanted', language: 'en', pattern: /^(?:\[\s*wanted\s*\]|wanted\s*:)\s*/i },
  { id: 'en-wanted', kind: 'wanted', language: 'en', pattern: /\b(?:looking\s+for|looking\s+to\s+buy|want\s+to\s+buy)\b/i },
  { id: 'fr-exchange', kind: 'exchange', language: 'fr', pattern: /(?:[ée]change(?:r)?\s+contre)\b/i },
  { id: 'fr-wanted', kind: 'wanted', language: 'fr', pattern: /\b(?:je\s+cherche|recherche)\b/i },
  { id: 'it-wanted', kind: 'wanted', language: 'it', pattern: /\bcerco\b/i },
  { id: 'es-exchange', kind: 'exchange', language: 'es', pattern: /\b(?:cambio\s+por|intercambio\s+por)\b/i },
  { id: 'es-wanted', kind: 'wanted', language: 'es', pattern: /\bbusco\b/i }
];

function clean(value) {
  return String(value ?? '')
    .replace(/^[\s,;:|/\-–—]+|[\s,;:|/\-–—]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function segments(value) {
  return String(value ?? '')
    .split(/(?:\r?\n|[•;])/)
    .map((segment) => segment.trim())
    .filter(Boolean);
}

function markerIsNegated(segment, marker, match) {
  const before = segment.slice(Math.max(0, match.index - 16), match.index).toLowerCase();
  const after = segment.slice(match.index + match[0].length, match.index + match[0].length + 12).toLowerCase();
  if (/(?:\bnot|\bno|\bn[aã]o|\bne)\s+$/.test(before)) return true;
  if (marker.language === 'fr' && /^\s*pas\b/.test(after)) return true;
  return false;
}

function firstMarker(segment) {
  let result = null;
  for (const marker of WANTED_MARKERS) {
    if (marker.id === 'en-wanted-heading' && WANTED_PRODUCT_TITLE.test(segment)) continue;
    const match = marker.pattern.exec(segment);
    if (!match || markerIsNegated(segment, marker, match)) continue;
    if (!result || match.index < result.index) {
      result = { ...marker, index: match.index, length: match[0].length, marker: match[0].trim() };
    }
  }
  return result;
}

function parseField(value, field) {
  const offeredSegments = [];
  const wantedSegments = [];
  const signals = [];

  for (const segment of segments(value)) {
    const marker = firstMarker(segment);
    if (!marker) {
      offeredSegments.push(segment);
      continue;
    }

    const before = clean(segment.slice(0, marker.index));
    const after = clean(segment.slice(marker.index + marker.length));
    if (before) offeredSegments.push(before);
    if (after) wantedSegments.push(after);
    signals.push({
      field,
      kind: marker.kind,
      language: marker.language,
      marker: marker.marker,
      wantedText: after || null
    });
  }

  return {
    offered: clean(offeredSegments.join(' ')),
    wanted: clean(wantedSegments.join(' ')),
    offeredSegments,
    wantedSegments,
    signals
  };
}

/**
 * Separate what a marketplace listing offers from items the seller says they want
 * in a trade/buy request. This is intentionally conservative: product-title words
 * such as "Most Wanted" are not treated as intent, known "Wanted:" game titles
 * stay offered, and negated trade/search statements remain ordinary listing text.
 */
export function parseListingSemantics(input = {}) {
  const title = parseField(input.title, 'title');
  const description = parseField(input.description, 'description');
  const wantedText = clean([title.wanted, description.wanted].filter(Boolean).join(' '));
  const offeredText = clean([title.offered, description.offered].filter(Boolean).join(' '));
  const signals = [...title.signals, ...description.signals];
  const titleStartsWantedOnly = title.signals.length > 0 && !title.offered;
  const intent = signals.length === 0
    ? 'offered'
    : (titleStartsWantedOnly || !offeredText ? 'wanted-only' : 'trade-with-wanted-target');

  return {
    version: 2,
    intent,
    offeredTitle: title.offered,
    offeredDescription: description.offered,
    offeredTitleSegments: [...title.offeredSegments],
    offeredDescriptionSegments: [...description.offeredSegments],
    offeredText,
    wantedText,
    wantedSegments: [...title.wantedSegments, ...description.wantedSegments],
    hasWantedContext: signals.length > 0,
    signals
  };
}

export function offeredListingText(input = {}) {
  return parseListingSemantics(input).offeredText;
}
