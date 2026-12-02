function scalar(value) {
  if (value === null || value === undefined || typeof value === 'object') return null;
  return String(value);
}

function label(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') return String(value);
  return scalar(value.title ?? value.name ?? value.label ?? value.value);
}

export function normalizeVintedDetail(raw, candidate, now = new Date()) {
  const seller = raw?.seller ?? raw?.user ?? {};
  const photos = Array.isArray(raw?.photos) ? raw.photos : [];
  return {
    id: String(candidate.id),
    enrichedAt: now.toISOString(),
    title: scalar(raw?.title) ?? candidate.title,
    description: scalar(raw?.description),
    price: scalar(raw?.price?.amount ?? raw?.price) ?? candidate.price,
    currency: scalar(raw?.price?.currency ?? raw?.currency) ?? candidate.currency,
    totalItemPrice: scalar(raw?.total_item_price),
    shippingPrice: scalar(raw?.shipping_price),
    serviceFee: scalar(raw?.service_fee),
    brand: label(raw?.brand) ?? candidate.brand,
    category: label(raw?.category),
    size: label(raw?.size) ?? candidate.size,
    condition: scalar(raw?.condition_title ?? raw?.condition) ?? candidate.condition,
    availability: scalar(raw?.availability ?? raw?.status),
    url: scalar(raw?.url) ?? candidate.url,
    imageUrl: scalar(raw?.image_url) ?? candidate.photoUrl,
    photoUrls: photos.map((photo) => scalar(photo?.url ?? photo)).filter(Boolean).slice(0, 12),
    seller: {
      id: scalar(seller?.id) ?? candidate.seller?.id ?? null,
      username: scalar(seller?.username ?? seller?.login) ?? candidate.seller?.username ?? null,
      feedbackCount: scalar(seller?.feedback_count ?? seller?.feedbackCount),
      reputation: scalar(seller?.feedback_reputation ?? seller?.rating)
    },
    favouriteCount: scalar(raw?.favourite_count ?? raw?.favorite_count),
    viewCount: scalar(raw?.view_count)
  };
}

const normalize = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function vintedPlatformCheck(candidate, detail) {
  const text = normalize([detail.title, detail.description, detail.category].filter(Boolean).join(' '));
  const category = candidate.triage?.category;
  if (category === 'holy-grail') {
    if (text.includes('gamecube') || text.includes('game cube')) return 'GameCube confirmed';
    if (/\bwii(?:\s*u)?\b/.test(text)) return 'REJECT: Wii/Wii U indicated';
    return 'GameCube not confirmed';
  }
  if (category === 'zelda-nes') return (/\bnes\b/.test(text) || text.includes('nintendo entertainment system')) ? 'NES confirmed' : 'NES not confirmed';
  if (category === 'zelda-gba') return (/\bgba\b/.test(text) || text.includes('game boy advance') || text.includes('gameboy advance')) ? 'GBA confirmed' : 'GBA not confirmed';
  if (category === 'zelda-gbc') return (/\bgbc\b/.test(text) || text.includes('game boy color') || text.includes('gameboy color')) ? 'GBC confirmed' : 'GBC not confirmed';
  if (category === 'zelda-gameboy') return (text.includes('game boy') || text.includes('gameboy')) ? 'Game Boy confirmed' : 'Game Boy not confirmed';
  if (candidate.triage?.platform) return `${candidate.triage.platform} explicit/inferred in search listing`;
  if (candidate.triage?.isBundle) return 'Bundle platform not confirmed';
  return candidate.triage?.confidence === 'high' ? 'GameCube explicit in search listing' : 'Platform not confirmed';
}
