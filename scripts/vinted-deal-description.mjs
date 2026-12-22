// Reads the seller's description before a Vinted listing becomes a 🔥 alert (#48).
// New Vinted listings are valued from the title alone, but the text that gives a reproduction
// away ("juegos fabricados actualmente") is in the description. Only would-be 🔥 are opened.
import { compareDeals } from './deal-score.mjs';

const ALERT_CLASSES = new Set(['🔥 Strong Deal', '🔥 GRANDA BLAST']);

/**
 * Fills `description` on the would-be 🔥 Vinted listings that have none, best deal first.
 * A page that cannot be read leaves the listing as it was: the alert then says that only the
 * title was read.
 */
export async function readDealDescriptions(listings, { budget = 0, createProvider } = {}) {
  const wanted = listings
    .filter((listing) => listing.source === 'vinted'
      && ALERT_CLASSES.has(listing.dealScore?.class)
      && !String(listing.description ?? '').trim())
    .sort(compareDeals);
  const meta = { wanted: wanted.length, attempted: 0, read: 0, failed: 0 };
  const read = [];
  if (!wanted.length || budget <= 0) return { read, meta };

  const provider = createProvider({ budget });
  try {
    for (const listing of wanted.slice(0, budget)) {
      meta.attempted += 1;
      try {
        const description = String((await provider.fetch({ url: listing.url }))?.description ?? '').trim();
        if (!description) { meta.failed += 1; continue; }
        listing.description = description;
        read.push(listing);
        meta.read += 1;
      } catch (error) {
        meta.failed += 1;
        console.warn(`Vinted description not read for ${listing.id}: ${error.message}`);
        // A block or an outage will not get better within the run; a removed listing is only itself.
        if (![404, 410].includes(Number(error?.status))) break;
      }
    }
  } finally {
    await provider.close?.();
  }
  return { read, meta };
}
