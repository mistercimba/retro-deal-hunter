import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_SETTLE_MS = 1_500;
const STRONG_BLOCK_MARKERS = [
  'verify you are human',
  'human verification',
  'captcha',
  'access denied',
  'request blocked'
];

function scalar(value) {
  if (value === null || value === undefined || typeof value === 'object') return null;
  const text = String(value).trim();
  return text || null;
}

function parseEuro(value) {
  if (!value) return null;
  const compact = String(value).replace(/\s/g, '');
  const normalized = compact.includes(',')
    ? compact.replace(/\./g, '').replace(',', '.')
    : compact;
  const number = Number(normalized);
  return Number.isFinite(number) ? number.toFixed(2) : null;
}

export function findMicrosoftEdgePath(env = process.env, existsSync = fs.existsSync) {
  const candidates = [
    path.join(env['PROGRAMFILES(X86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(env.PROGRAMFILES || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe')
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) || null;
}

export function buildVintedCatalogUrl({ query, page = 1, catalogIds = [], order = 'newest_first' } = {}) {
  const url = new URL('https://www.vinted.pt/catalog');
  const searchText = String(query ?? '').trim();
  if (searchText) url.searchParams.set('search_text', searchText);
  url.searchParams.set('order', String(order || 'newest_first'));
  if (Number(page) > 1) url.searchParams.set('page', String(Math.floor(Number(page))));
  for (const id of Array.isArray(catalogIds) ? catalogIds : []) {
    const value = String(id ?? '').trim();
    if (value) url.searchParams.append('catalog[]', value);
  }
  return url.toString();
}

export function parseVintedAccessibleLabel(input = '') {
  const original = String(input ?? '').replace(/\s+/g, ' ').trim();
  if (!original) return null;
  const text = original.replace(/^(?:image|imagem)\s*:\s*/i, '').trim();

  const marker = /,\s*(?:marca|brand|estado|condition|tamanho|size)\s*:/i.exec(text);
  const firstPrice = /(?:^|,\s*)([0-9]+(?:[.,][0-9]{1,2})?)\s*€/i.exec(text);
  const titleEndCandidates = [marker?.index, firstPrice?.index].filter((value) => Number.isInteger(value));
  const titleEnd = titleEndCandidates.length > 0 ? Math.min(...titleEndCandidates) : text.length;
  const title = text.slice(0, titleEnd).trim().replace(/,$/, '').trim();

  const capture = (namePattern, nextPattern) => {
    const regex = new RegExp(`(?:${namePattern})\\s*:\\s*(.+?)(?=,\\s*(?:${nextPattern})\\s*:|,\\s*[0-9]+(?:[.,][0-9]{1,2})?\\s*€|$)`, 'i');
    return scalar(regex.exec(text)?.[1]);
  };

  const brand = capture('marca|brand', 'estado|condition|tamanho|size');
  const condition = capture('estado|condition', 'tamanho|size|marca|brand');
  const size = capture('tamanho|size', 'estado|condition|marca|brand');
  const price = parseEuro(firstPrice?.[1]);

  if (!title || !price) return null;
  return { title, brand, condition, size, price, currency: 'EUR' };
}

export function normalizeVintedDirectCard(card = {}) {
  let parsedUrl;
  try {
    parsedUrl = new URL(String(card.href ?? ''));
  } catch {
    return null;
  }
  if (!['vinted.pt', 'www.vinted.pt'].includes(parsedUrl.hostname)) return null;
  const match = parsedUrl.pathname.match(/^\/items\/(\d+)(?:-|\/|$)/i);
  if (!match) return null;

  const label = parseVintedAccessibleLabel(card.alt ?? card.ariaLabel ?? '');
  if (!label) return null;

  return {
    id: match[1],
    url: `${parsedUrl.origin}${parsedUrl.pathname}`,
    title: label.title,
    price: { amount: label.price, currency: label.currency },
    brand_title: label.brand,
    size_title: label.size,
    condition_title: label.condition,
    photo: { url: scalar(card.photoUrl) }
  };
}

export function validateVintedPublicPage({ html = '', title = '', visibleText = '', itemLinkCount = 0 } = {}) {
  const lowerVisible = `${title}\n${visibleText}`.toLowerCase();
  const blockedBy = STRONG_BLOCK_MARKERS.filter((marker) => lowerVisible.includes(marker));
  const bytes = Buffer.byteLength(String(html));
  return {
    ok: blockedBy.length === 0 && Number(itemLinkCount) > 0 && bytes >= 5_000,
    bytes,
    itemLinkCount: Number(itemLinkCount) || 0,
    blockedBy
  };
}

async function extractCards(page) {
  return page.locator('a[href*="/items/"]').evaluateAll((anchors) => {
    const rows = [];
    const seen = new Set();
    for (const anchor of anchors) {
      const href = anchor.href || anchor.getAttribute('href') || '';
      if (!href || seen.has(href)) continue;
      seen.add(href);

      let node = anchor;
      let image = anchor.querySelector('img[alt]');
      let ariaLabel = anchor.getAttribute('aria-label') || '';
      let photoUrl = image?.currentSrc || image?.src || '';

      for (let depth = 0; depth < 5 && (!image || !ariaLabel); depth += 1) {
        node = node.parentElement;
        if (!node) break;
        image ||= node.querySelector?.('img[alt]') || null;
        ariaLabel ||= node.getAttribute?.('aria-label') || '';
        photoUrl ||= image?.currentSrc || image?.src || '';
      }

      rows.push({ href, alt: image?.alt || '', ariaLabel, photoUrl });
    }
    return rows;
  });
}

export async function openVintedDirectSession({
  edgePath = findMicrosoftEdgePath(),
  playwrightImport = () => import('playwright-core')
} = {}) {
  if (!edgePath) throw new Error('Microsoft Edge was not found in the standard Program Files locations.');
  const { chromium } = await playwrightImport();
  const browser = await chromium.launch({ executablePath: edgePath, headless: false });
  const context = await browser.newContext({ locale: 'pt-PT' });
  return {
    browser,
    context,
    async close() {
      await context.close().catch(() => {});
      await browser.close().catch(() => {});
    }
  };
}

export async function fetchVintedCatalogDirect({
  session,
  query,
  page = 1,
  catalogIds = [],
  order = 'newest_first',
  timeoutMs = DEFAULT_TIMEOUT_MS,
  settleMs = DEFAULT_SETTLE_MS
} = {}) {
  if (!session?.context) throw new Error('A Vinted direct browser session is required.');
  const url = buildVintedCatalogUrl({ query, page, catalogIds, order });
  const pageHandle = await session.context.newPage();
  try {
    const response = await pageHandle.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: Math.max(1, Number(timeoutMs) || DEFAULT_TIMEOUT_MS)
    });
    if (settleMs > 0) await pageHandle.waitForTimeout(settleMs);

    const [html, title, visibleText, cards] = await Promise.all([
      pageHandle.content(),
      pageHandle.title().catch(() => ''),
      pageHandle.locator('body').innerText().catch(() => ''),
      extractCards(pageHandle)
    ]);
    const status = response?.status() ?? null;
    const validation = validateVintedPublicPage({ html, title, visibleText, itemLinkCount: cards.length });
    if (!response || status >= 400 || !validation.ok) {
      const error = new Error(`Vinted public catalog failed browser validation for ${url}`);
      error.status = status ?? (validation.blockedBy.length > 0 ? 403 : 502);
      error.retryable = error.status >= 500 || [408, 425, 429].includes(error.status);
      error.vintedBrowserValidation = validation;
      throw error;
    }

    const items = cards.map(normalizeVintedDirectCard).filter(Boolean);
    if (items.length === 0) {
      const error = new Error(`Vinted public catalog exposed ${cards.length} item link(s), but no parseable listing cards.`);
      error.status = 502;
      error.retryable = false;
      error.vintedBrowserValidation = validation;
      throw error;
    }

    return { source: 'vinted-public-browser', url, status, items, validation };
  } finally {
    await pageHandle.close().catch(() => {});
  }
}

export async function fetchVintedItemDirect({ session, url, timeoutMs = DEFAULT_TIMEOUT_MS, settleMs = DEFAULT_SETTLE_MS } = {}) {
  if (!session?.context) throw new Error('A Vinted direct browser session is required.');
  const parsed = new URL(String(url));
  if (!['vinted.pt', 'www.vinted.pt'].includes(parsed.hostname) || !/^\/items\/\d+/i.test(parsed.pathname)) {
    throw new Error(`Refusing Vinted detail browser fetch for non-public item URL: ${url}`);
  }

  const pageHandle = await session.context.newPage();
  try {
    const response = await pageHandle.goto(parsed.toString(), {
      waitUntil: 'domcontentloaded',
      timeout: Math.max(1, Number(timeoutMs) || DEFAULT_TIMEOUT_MS)
    });
    if (settleMs > 0) await pageHandle.waitForTimeout(settleMs);
    const status = response?.status() ?? null;
    if (!response || status >= 400) {
      const error = new Error(`Vinted public item returned HTTP ${status ?? 'unknown'}`);
      error.status = status;
      error.retryable = status >= 500 || [408, 425, 429].includes(status);
      throw error;
    }

    const raw = await pageHandle.evaluate(() => {
      const meta = (property) => document.querySelector(`meta[property="${property}"]`)?.getAttribute('content') || null;
      const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || location.href;
      const imageUrls = [...document.querySelectorAll('img[src]')]
        .map((img) => img.currentSrc || img.src)
        .filter((src) => /vinted\.(?:net|com)|images\d*\.vinted/i.test(src));
      return {
        title: document.querySelector('h1')?.textContent?.trim() || meta('og:title'),
        description: meta('og:description'),
        url: canonical,
        image_url: meta('og:image'),
        photos: [...new Set(imageUrls)].slice(0, 12).map((photoUrl) => ({ url: photoUrl }))
      };
    });

    if (!raw?.title) throw new Error('Vinted public item page did not expose a usable title.');
    return { source: 'vinted-public-browser', status, item: raw };
  } finally {
    await pageHandle.close().catch(() => {});
  }
}
