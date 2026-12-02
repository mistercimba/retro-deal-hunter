import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_TIMEOUT_MS = 30_000;
const MIN_HTML_BYTES = 10_000;
const DEFAULT_IDLE_CLOSE_MS = 5_000;
const STRONG_VISIBLE_BLOCK_MARKERS = [
  'human verification',
  'verify you are human',
  'captcha'
];
const GENERIC_VISIBLE_BLOCK_MARKERS = [
  'access denied',
  'forbidden',
  'request blocked',
  'temporarily unavailable'
];

const shared = {
  browser: null,
  context: null,
  initPromise: null,
  idleTimer: null,
  activePages: 0
};

export function findMicrosoftEdgePath(
  env = process.env,
  existsSync = fs.existsSync,
  platform = process.platform
) {
  if (env.OLX_EDGE_PATH) return env.OLX_EDGE_PATH;

  const candidates = [];
  if (platform === 'win32') {
    if (env['PROGRAMFILES(X86)']) {
      candidates.push(path.join(env['PROGRAMFILES(X86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
    if (env.PROGRAMFILES) {
      candidates.push(path.join(env.PROGRAMFILES, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
    if (env.LOCALAPPDATA) {
      candidates.push(path.join(env.LOCALAPPDATA, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
  } else {
    candidates.push(
      '/usr/bin/microsoft-edge',
      '/usr/bin/microsoft-edge-stable',
      '/opt/microsoft/msedge/msedge'
    );
  }
  return candidates.find((candidate) => existsSync(candidate)) || null;
}

export function validateOlxHeadfulHtml(html = '', { title = '', visibleText = '' } = {}) {
  const bytes = Buffer.byteLength(html);
  const lower = html.toLowerCase();
  const normalizedTitle = String(title || '').toLowerCase();
  const normalizedVisibleText = String(visibleText || '').toLowerCase();
  const visiblePageText = `${normalizedTitle}\n${normalizedVisibleText}`;
  const looksLikeOlx = /olx/.test(lower);
  const normalOlxTitle = /\bolx(?:\.pt)?\b/.test(normalizedTitle);

  const matchedBlockMarkers = [
    ...STRONG_VISIBLE_BLOCK_MARKERS.filter((marker) => visiblePageText.includes(marker)),
    ...GENERIC_VISIBLE_BLOCK_MARKERS.filter((marker) =>
      normalizedTitle.includes(marker) || (!normalOlxTitle && normalizedVisibleText.includes(marker)))
  ];
  const uniqueBlockMarkers = [...new Set(matchedBlockMarkers)];
  const obviousBlock = uniqueBlockMarkers.length > 0;

  return {
    ok: bytes >= MIN_HTML_BYTES && looksLikeOlx && !obviousBlock,
    bytes,
    substantialHtml: bytes >= MIN_HTML_BYTES,
    looksLikeOlx,
    obviousBlock,
    matchedBlockMarkers: uniqueBlockMarkers
  };
}

function cancelIdleClose() {
  if (!shared.idleTimer) return;
  clearTimeout(shared.idleTimer);
  shared.idleTimer = null;
}

export async function closeSharedOlxPlaywrightSession() {
  cancelIdleClose();
  const context = shared.context;
  const browser = shared.browser;
  shared.context = null;
  shared.browser = null;
  if (context) await context.close().catch(() => {});
  if (browser) await browser.close().catch(() => {});
}

function scheduleIdleClose() {
  cancelIdleClose();
  if (shared.activePages !== 0 || !shared.browser) return;
  const idleCloseMs = Math.max(1, Number(process.env.OLX_BROWSER_IDLE_CLOSE_MS || DEFAULT_IDLE_CLOSE_MS));
  shared.idleTimer = setTimeout(() => {
    shared.idleTimer = null;
    closeSharedOlxPlaywrightSession().catch(() => {});
  }, idleCloseMs);
}

async function ensureSharedSession({ edgePath, playwrightImport }) {
  if (shared.browser?.isConnected?.() && shared.context) {
    return { browser: shared.browser, context: shared.context };
  }
  if (shared.initPromise) return shared.initPromise;

  shared.initPromise = (async () => {
    const { chromium } = await playwrightImport();
    const browser = await chromium.launch({ executablePath: edgePath, headless: false });
    const context = await browser.newContext();
    browser.on('disconnected', () => {
      if (shared.browser === browser) {
        shared.browser = null;
        shared.context = null;
      }
    });
    shared.browser = browser;
    shared.context = context;
    return { browser, context };
  })().finally(() => {
    shared.initPromise = null;
  });

  return shared.initPromise;
}

async function collectPageSignals(page) {
  const safe = async (fn, fallback = '') => {
    try {
      return await fn();
    } catch {
      return fallback;
    }
  };
  return {
    title: await safe(() => page.title()),
    visibleText: await safe(() => page.locator('body').innerText())
  };
}

async function collectPageDiagnostics(page, response, validation, pageSignals) {
  const safe = async (fn, fallback = null) => {
    try {
      return await fn();
    } catch {
      return fallback;
    }
  };
  return {
    status: response?.status() ?? null,
    finalUrl: page?.url?.() ?? null,
    title: pageSignals?.title || await safe(() => page.title()),
    visibleTextChars: String(pageSignals?.visibleText || '').length,
    readyState: await safe(() => page.evaluate(() => document.readyState)),
    contentType: response ? await safe(() => response.headerValue('content-type')) : null,
    hasNextData: await safe(async () => (await page.locator('#__NEXT_DATA__').count()) > 0, false),
    canonicalDetailLinks: await safe(() => page.locator('a[href*="/d/anuncio/"]').count(), 0),
    ...validation
  };
}

export async function fetchOlxWithPlaywrightEdge(url, {
  signal,
  timeoutMs = Number(process.env.OLX_BROWSER_TIMEOUT_MS || DEFAULT_TIMEOUT_MS),
  edgePath = findMicrosoftEdgePath(),
  playwrightImport = () => import('playwright-core'),
  settleMs = Number(process.env.OLX_BROWSER_SETTLE_MS || 1500)
} = {}) {
  const parsed = new URL(url);
  if (!['olx.pt', 'www.olx.pt'].includes(parsed.hostname)) {
    const error = new Error(`Refusing browser fetch for non-OLX host: ${parsed.hostname}`);
    error.retryable = false;
    throw error;
  }
  if (!edgePath) {
    const error = new Error('Microsoft Edge was not found in the configured path or standard platform locations.');
    error.code = 'OLX_EDGE_NOT_FOUND';
    error.retryable = false;
    throw error;
  }
  if (signal?.aborted) throw signal.reason ?? new Error('aborted');

  cancelIdleClose();
  shared.activePages += 1;
  let page;
  const abortHandler = () => page?.close().catch(() => {});
  signal?.addEventListener('abort', abortHandler, { once: true });

  try {
    const { context } = await ensureSharedSession({ edgePath, playwrightImport });
    if (signal?.aborted) throw signal.reason ?? new Error('aborted');
    page = await context.newPage();
    const response = await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: Math.max(1, Number(timeoutMs) || DEFAULT_TIMEOUT_MS)
    });
    if (settleMs > 0) await page.waitForTimeout(settleMs);

    const html = await page.content();
    const pageSignals = await collectPageSignals(page);
    const validation = validateOlxHeadfulHtml(html, pageSignals);
    const status = response?.status() ?? null;
    if (!response || status >= 400 || !validation.ok) {
      const error = new Error(`OLX headful browser response failed validation for ${url}`);
      error.status = status ?? (validation.obviousBlock ? 403 : 502);
      error.retryable = error.status >= 500 || error.status === 408 || error.status === 425 || error.status === 429;
      error.olxBrowserValidation = validation;
      error.olxBrowserDiagnostics = await collectPageDiagnostics(page, response, validation, pageSignals);
      throw error;
    }
    return html;
  } finally {
    signal?.removeEventListener('abort', abortHandler);
    if (page) await page.close().catch(() => {});
    shared.activePages = Math.max(0, shared.activePages - 1);
    scheduleIdleClose();
  }
}

export async function olxPlaywrightEdgeFetchResponse(url, options = {}) {
  const html = await fetchOlxWithPlaywrightEdge(url, options);
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    url,
    text: async () => html
  };
}
