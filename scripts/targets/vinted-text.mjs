// Shared text helpers for target rules (#19). Pure functions, no target knowledge.

export function normalize(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasAny(text, terms) {
  return terms.some((term) => text.includes(term));
}

export function numericPrice(item) {
  const value = Number(item.price);
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
}
