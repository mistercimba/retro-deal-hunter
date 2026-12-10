// Links from Discord into the private Collection app (#574, part 2). No imports: the alert
// workflows check out only a few files.
export const COLLECTION_URL = 'https://retro-collection-psi.vercel.app';
const LISTING_KEY = /^(vinted|olx|cex):[^\s]{1,512}$/;

/** Opens the listing in Ofertas with the «Reportar» reasons showing; null for a malformed key. */
export function reportUrl(source, id) {
  const key = `${source}:${String(id ?? '').trim()}`;
  return LISTING_KEY.test(key) ? `${COLLECTION_URL}/opportunities?reportar=${encodeURIComponent(key)}` : null;
}
