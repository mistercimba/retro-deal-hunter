import fs from 'node:fs/promises';
import { existsSync as defaultExistsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { probeOlxSource } from './probe-olx-source.mjs';
import { extractOlxDetail } from './search-olx.mjs';
import { fetchOlxWithPlaywrightEdge } from './olx-playwright-fetch.mjs';

export const MAX_SEARCH_REQUESTS = 3;
export const MAX_DETAIL_REQUESTS = 1;
export const MAX_NAVIGATIONS = MAX_SEARCH_REQUESTS + MAX_DETAIL_REQUESTS;

export function resolveLinuxEdgePath(env = process.env, existsSync = defaultExistsSync) {
  return [env.EDGE_PATH, '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable', '/opt/microsoft/msedge/msedge']
    .filter(Boolean).find((candidate) => existsSync(candidate)) || null;
}

export function summarizeDetail(detail) {
  return {
    canonicalIdPresent: Boolean(detail?.id),
    titlePresent: Boolean(detail?.title?.trim()),
    price: detail?.price ?? null,
    imageCount: Array.isArray(detail?.images) ? detail.images.length : 0
  };
}

function errorDiagnostics(error) {
  return {
    error: error?.message || String(error),
    code: error?.code ?? null,
    status: error?.status ?? null,
    retryable: error?.retryable ?? null,
    olxBrowserValidation: error?.olxBrowserValidation ?? null,
    olxBrowserDiagnostics: error?.olxBrowserDiagnostics ?? null
  };
}

export async function runLinuxEdgeCanary({
  config,
  edgePath,
  fetchImpl = (url, options) => fetchOlxWithPlaywrightEdge(url, { edgePath, signal: options?.signal }),
  probeImpl = probeOlxSource,
  now = () => Date.now()
} = {}) {
  if (!edgePath) throw new Error('Microsoft Edge executable was not resolved');
  const started = now();
  const searchHtmlBytes = [];
  const searchFetch = async (url, options = {}) => {
    const html = await fetchImpl(url, options);
    searchHtmlBytes.push(Buffer.byteLength(html));
    return html;
  };
  const probe = await probeImpl({
    config,
    requestBudget: MAX_SEARCH_REQUESTS,
    delayMs: 0,
    fetchClient: searchFetch,
    sleepClient: async () => {}
  });
  const found = [...(probe.run.found?.values?.() || [])];
  let detail = null;
  let detailResult = { requests: 0, browserValidation: null, htmlBytes: null, parsed: summarizeDetail(null), error: null };
  if (found[0]) {
    try {
      const html = await fetchImpl(found[0].url, {});
      detailResult = {
        requests: 1,
        browserValidation: { passed: true },
        htmlBytes: Buffer.byteLength(html),
        parsed: summarizeDetail(extractOlxDetail(html, found[0])),
        error: null
      };
      detail = true;
    } catch (error) {
      detailResult = { ...detailResult, requests: 1, error: errorDiagnostics(error) };
    }
  }
  return {
    limits: { searchRequests: MAX_SEARCH_REQUESTS, detailRequests: MAX_DETAIL_REQUESTS, navigations: MAX_NAVIGATIONS },
    search: {
      requests: probe.run.requests,
      successful: probe.health.successfulRequests,
      errors: probe.run.queries.flatMap((query) => query.errors || []),
      canonicalListings: found.length,
      htmlBytes: searchHtmlBytes
    },
    detail: { ...detailResult, parsed: detail ? detailResult.parsed : summarizeDetail(null) },
    elapsedMs: now() - started
  };
}

async function main() {
  const config = JSON.parse(await fs.readFile(path.resolve(process.argv[2] || 'config/olx-searches.json'), 'utf8'));
  const edgePath = process.env.EDGE_PATH || resolveLinuxEdgePath();
  const result = await runLinuxEdgeCanary({ config, edgePath });
  console.log(JSON.stringify({
    os: process.platform,
    edgeExecutable: edgePath,
    headed: true,
    xvfb: process.env.OLX_CANARY_XVFB === '1',
    ...result
  }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
