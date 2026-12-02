const SCRAPPA_SEARCH_URL = 'https://scrappa.co/api/search-light';
const DEFAULT_MAX_AGE_DAYS = 7;

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function canonicalOlxDetail(link) {
  try {
    const url = new URL(String(link ?? ''));
    if (!['olx.pt', 'www.olx.pt'].includes(url.hostname)) return null;
    const match = url.pathname.match(/\/d\/anuncio\/[^?#]+?-(ID[A-Za-z0-9]+)\.html/i);
    if (!match) return null;
    return { id: match[1], url: `https://www.olx.pt${url.pathname}` };
  } catch {
    return null;
  }
}

function isOlxPublicPage(link) {
  try {
    const url = new URL(String(link ?? ''));
    return ['olx.pt', 'www.olx.pt', 'm.olx.pt'].includes(url.hostname);
  } catch {
    return false;
  }
}

function parseEuroNumber(value) {
  const normalized = String(value ?? '')
    .replace(/\s/g, '')
    .replace(/\.(?=\d{3}(?:\D|$))/g, '')
    .replace(',', '.');
  const number = Number(normalized);
  return Number.isFinite(number) && number > 0 ? number : null;
}

export function parseSerpListingPrice(snippet = '') {
  const text = String(snippet).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const leading = text.match(/^(?:há\s+\d+\s+(?:minutos?|horas?|dias?)|\d{2}\/\d{2}\/\d{4})\s*(?:\.\.\.)?\s*([0-9][0-9., ]*)\s*€\s*:/i);
  if (leading) return parseEuroNumber(leading[1]);

  const structured = text.match(/\.\s*([0-9][0-9., ]*)\s*€\.\s*Estado\s*:/i);
  if (structured) return parseEuroNumber(structured[1]);
  return null;
}

export function serpListingTimeSignal(snippet = '', now = new Date()) {
  const text = String(snippet).replace(/\u00a0/g, ' ').trim();
  const observed = new Date(now);
  if (!Number.isFinite(observed.getTime())) return null;

  const relative = text.match(/^há\s+(\d+)\s+(minutos?|horas?|dias?)/i);
  if (relative) {
    const amount = Number(relative[1]);
    const unitRaw = relative[2].toLowerCase();
    const unit = unitRaw.startsWith('minuto') ? 'minutes' : unitRaw.startsWith('hora') ? 'hours' : 'days';
    const ageMinutes = unit === 'minutes' ? amount : unit === 'hours' ? amount * 60 : amount * 24 * 60;
    const precisionMinutes = unit === 'minutes' ? 1 : unit === 'hours' ? 60 : 24 * 60;
    return {
      kind: 'relative',
      unit,
      amount,
      ageMinutes,
      precisionMinutes,
      estimatedPublishedAt: new Date(observed.getTime() - ageMinutes * 60_000).toISOString(),
      publishedDate: null
    };
  }

  const absolute = text.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (!absolute) return null;
  const publishedDay = Date.UTC(Number(absolute[3]), Number(absolute[2]) - 1, Number(absolute[1]));
  const observedDay = Date.UTC(observed.getUTCFullYear(), observed.getUTCMonth(), observed.getUTCDate());
  const ageDays = Math.max(0, (observedDay - publishedDay) / 86_400_000);
  return {
    kind: 'date',
    unit: 'days',
    amount: ageDays,
    ageMinutes: ageDays * 24 * 60,
    precisionMinutes: 24 * 60,
    estimatedPublishedAt: null,
    publishedDate: `${absolute[3]}-${absolute[2]}-${absolute[1]}`
  };
}

export function serpListingAgeDays(snippet = '', now = new Date()) {
  const signal = serpListingTimeSignal(snippet, now);
  return signal ? signal.ageMinutes / (24 * 60) : null;
}

export function serpPayloadToSyntheticOlxHtml(payload, {
  now = new Date(),
  maxAgeDays = DEFAULT_MAX_AGE_DAYS,
  onListing,
  onAggregateResult,
  queryFamily = null,
  queryKey = null
} = {}) {
  const organic = Array.isArray(payload?.organic_results) ? payload.organic_results : [];
  const cards = [];
  const seen = new Set();
  const observedAt = new Date(now);

  for (const item of organic) {
    const detail = canonicalOlxDetail(item?.link);
    if (!detail) {
      if (typeof onAggregateResult === 'function' && isOlxPublicPage(item?.link)) {
        onAggregateResult({
          aggregationUrl: item?.link ?? null,
          resultTitle: String(item?.title ?? '').trim() || null,
          snippet: String(item?.snippet ?? ''),
          observedAt: observedAt.toISOString(),
          queryFamily,
          queryKey
        });
      }
      continue;
    }
    if (seen.has(detail.id)) continue;

    const title = String(item?.title ?? '').replace(/\s*[•|]\s*OLX\.pt\s*$/i, '').trim();
    const snippet = String(item?.snippet ?? '');
    const providerTime = serpListingTimeSignal(snippet, observedAt);
    const ageDays = providerTime ? providerTime.ageMinutes / (24 * 60) : null;
    if (ageDays == null || ageDays > maxAgeDays) continue;
    const price = parseSerpListingPrice(snippet);
    if (!title || price == null) continue;

    seen.add(detail.id);
    if (typeof onListing === 'function') {
      onListing({
        listingId: detail.id,
        url: detail.url,
        title,
        price,
        observedAt: observedAt.toISOString(),
        queryFamily,
        queryKey,
        providerTime
      });
    }
    cards.push(`<article data-cy="l-card"><a href="${escapeHtml(detail.url)}"><h2 data-testid="ad-title">${escapeHtml(title)}</h2><p data-testid="ad-price">${price} €</p></a></article>`);
  }

  return `<html><body>${cards.join('')}</body></html>`;
}

export function createOlxFreshSerpFetchClient(serpConfig, {
  fetchClient = fetch,
  apiKey = process.env.SCRAPPA_API_KEY,
  now = () => new Date(),
  onListing,
  onAggregateResult
} = {}) {
  if (!apiKey) throw new Error('Missing SCRAPPA_API_KEY for OLX SERP recovery');
  const searches = Array.isArray(serpConfig?.searches) ? serpConfig.searches : [];
  const byQuery = new Map(searches.map((search) => [String(search?.query ?? ''), search]));
  const maxAgeDays = Math.max(1, Number(serpConfig?.maxAgeDays) || DEFAULT_MAX_AGE_DAYS);

  return async function fetchOlxSerpFromSyntheticSearch(generatedUrl) {
    const query = new URL(generatedUrl).searchParams.get('q') ?? '';
    const search = byQuery.get(query);
    if (!search?.serpQuery) {
      throw new Error(`Missing OLX SERP query for synthetic query: ${query || '<empty>'}`);
    }

    const url = new URL(SCRAPPA_SEARCH_URL);
    url.searchParams.set('query', search.serpQuery);
    url.searchParams.set('num', '20');
    url.searchParams.set('hl', 'pt');
    url.searchParams.set('gl', 'pt');
    url.searchParams.set('dateRestrict', `d${maxAgeDays}`);
    url.searchParams.set('sort', 'date');
    url.searchParams.set('filter', '0');

    const response = await fetchClient(url.toString(), {
      headers: {
        Accept: 'application/json',
        'X-API-KEY': apiKey
      }
    });
    const text = await response.text();
    let payload;
    try { payload = text ? JSON.parse(text) : {}; }
    catch { payload = {}; }

    if (!response.ok) {
      const error = new Error(`OLX SERP recovery HTTP ${response.status}: ${payload?.message ?? payload?.error ?? response.statusText ?? 'request failed'}`);
      error.status = Number(response.status);
      error.retryable = response.status === 429 || response.status >= 500;
      throw error;
    }

    const observedAt = now();
    return serpPayloadToSyntheticOlxHtml(payload, {
      now: observedAt,
      maxAgeDays,
      onListing,
      onAggregateResult: search.aggregateShadow ? onAggregateResult : undefined,
      queryFamily: search.label ?? null,
      queryKey: search.query ?? null
    });
  };
}
