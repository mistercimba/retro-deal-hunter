function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function numericMarketplacePrice(value) {
  if (value === null || value === undefined || value === '') return null;
  const normalized = typeof value === 'string' ? value.trim().replace(',', '.') : value;
  const number = Number(normalized);
  return Number.isFinite(number) && number > 0 ? number : null;
}

export function detectMeaningfulPriceDrop({
  previousPrice,
  currentPrice,
  minDropAmount = 5,
  minDropPercent = 20
}) {
  const previous = numericMarketplacePrice(previousPrice);
  const current = numericMarketplacePrice(currentPrice);
  const minimumAmount = Math.max(Number(minDropAmount) || 0, 0);
  const minimumPercent = Math.max(Number(minDropPercent) || 0, 0);

  if (previous === null || current === null || current >= previous) return null;

  const dropAmount = previous - current;
  const dropPercent = (dropAmount / previous) * 100;
  if (dropAmount + Number.EPSILON < minimumAmount || dropPercent + Number.EPSILON < minimumPercent) return null;

  return {
    type: 'PRICE_DROP',
    previousPrice: round(previous),
    currentPrice: round(current),
    dropAmount: round(dropAmount),
    dropPercent: round(dropPercent, 1)
  };
}

export function mergeReviewItems(existingItems, resurfacedItems, keyFn = (item) => item?.id ?? item?.url) {
  const merged = new Map();
  for (const item of existingItems ?? []) {
    const key = keyFn(item);
    if (key != null) merged.set(String(key), item);
  }
  for (const item of resurfacedItems ?? []) {
    const key = keyFn(item);
    if (key == null) continue;
    const previous = merged.get(String(key));
    merged.set(String(key), previous ? { ...previous, ...item } : item);
  }
  return [...merged.values()];
}

export function priceDropLabel(event, currency = 'EUR') {
  if (event?.type !== 'PRICE_DROP') return '';
  const code = currency || 'EUR';
  return `${event.previousPrice.toFixed(2)} ${code} → ${event.currentPrice.toFixed(2)} ${code} (-${event.dropPercent.toFixed(1)}%)`;
}
