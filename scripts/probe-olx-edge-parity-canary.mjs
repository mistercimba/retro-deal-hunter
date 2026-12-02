import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { probeOlxSource } from './probe-olx-source.mjs';
import { extractOlxDetail } from './search-olx.mjs';
import { fetchOlxWithPlaywrightEdge } from './olx-playwright-fetch.mjs';

export const MAX_SEARCH_REQUESTS = 3;
export const MAX_DETAIL_REQUESTS = 1;
export const MAX_NAVIGATIONS = 4;

function edgeCandidates(platform, env = process.env) {
  if (env.EDGE_PATH) return [env.EDGE_PATH];
  return platform === 'windows'
    ? ['/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/c/Program Files/Microsoft/Edge/Application/msedge.exe']
    : ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable', '/opt/microsoft/msedge/msedge'];
}
export function resolveEdgePath(platform, env = process.env, existsSync = () => true) {
  return edgeCandidates(platform, env).find((candidate) => existsSync(candidate)) || null;
}
function selectedSearches(config) {
  return (config.searches || []).slice(0, 3).map((search) => ({ label: search.label || search.name || '', query: search.query || '' }));
}
function diagnostics(error) {
  return { message: error?.message || String(error), code: error?.code ?? null, status: error?.status ?? null, retryable: error?.retryable ?? null, olxBrowserValidation: error?.olxBrowserValidation ?? null, olxBrowserDiagnostics: error?.olxBrowserDiagnostics ?? null };
}
export async function runParityWorkload({ config, platform, edgePath, edgeVersion = process.env.EDGE_VERSION || null, os = process.env.PARITY_OS || process.platform, headed = true, xvfb = process.env.PARITY_XVFB === '1', fetchImpl = (url, options) => fetchOlxWithPlaywrightEdge(url, { edgePath, signal: options?.signal }), probeImpl = probeOlxSource, now = () => Date.now() } = {}) {
  if (!edgePath) throw new Error('Microsoft Edge executable was not resolved');
  const started = now();
  const sampleConfig = { ...config, searches: (config.searches || []).slice(0, 3) };
  const htmlBytes = [];
  const fetchClient = async (url, options = {}) => { const html = await fetchImpl(url, options); htmlBytes.push(Buffer.byteLength(html)); return html; };
  const probe = await probeImpl({ config: sampleConfig, requestBudget: MAX_SEARCH_REQUESTS, delayMs: 0, fetchClient, sleepClient: async () => {} });
  const found = [...(probe.run.found?.values?.() || [])];
  let detail = { requests: 0, browserValidation: null, htmlBytes: null, parsed: { canonicalIdPresent: false, titlePresent: false, pricePresent: false, price: null, imageCount: 0 }, error: null };
  if (found[0]) {
    try {
      const html = await fetchImpl(found[0].url, {});
      const parsed = extractOlxDetail(html, found[0]);
      detail = { requests: 1, browserValidation: { passed: true }, htmlBytes: Buffer.byteLength(html), parsed: { canonicalIdPresent: Boolean(parsed?.id), titlePresent: Boolean(parsed?.title?.trim()), pricePresent: Number.isFinite(parsed?.price), price: parsed?.price ?? null, imageCount: Array.isArray(parsed?.images) ? parsed.images.length : 0 }, error: null };
    } catch (error) { detail = { ...detail, requests: 1, error: diagnostics(error) }; }
  }
  const result = {
    platform, os, edgeExecutable: edgePath, edgeVersion, headed, xvfb,
    selectedSearches: selectedSearches(sampleConfig),
    search: {
      requests: probe.run.requests, successful: probe.health.successfulRequests,
      errorCount: probe.health.errorCount ?? probe.run.queries.flatMap((query) => query.errors || []).length,
      errors: probe.run.queries.flatMap((query) => query.errors || []),
      canonicalListingsPerQuery: probe.run.queries.map((query) => Number.isFinite(query.uniqueIds) ? query.uniqueIds : 0),
      canonicalListings: found.length, htmlBytes
    },
    detail, elapsedMs: now() - started, totalNavigations: probe.run.requests + detail.requests,
    limits: { searchRequests: MAX_SEARCH_REQUESTS, detailRequests: MAX_DETAIL_REQUESTS, navigations: MAX_NAVIGATIONS }
  };
  if (result.search.requests > 3 || result.detail.requests > 1 || result.totalNavigations > 4) throw new Error('Parity navigation bound exceeded');
  return result;
}
export function compareParity(linux, windows) {
  const selectedMatch = JSON.stringify(linux.selectedSearches) === JSON.stringify(windows.selectedSearches);
  const structural = [linux, windows].every((r) => r.search.requests <= 3 && r.search.successful === r.search.requests && r.search.errorCount === 0 && r.detail.requests <= 1 && (!r.detail.requests || (r.detail.browserValidation?.passed && r.detail.parsed.canonicalIdPresent && r.detail.parsed.titlePresent && r.detail.parsed.pricePresent)) && r.totalNavigations <= 4);
  const noBlocks = JSON.stringify([linux, windows]).toLowerCase().match(/challenge|captcha|blocked|robot/) === null;
  const report = { verdict: structural && noBlocks && selectedMatch ? 'PASS' : 'FAIL', structural, selectedSearchesMatch: selectedMatch, noBlocks, differences: {
    edgeVersions: { linux: linux.edgeVersion, windows: windows.edgeVersion, equal: linux.edgeVersion === windows.edgeVersion },
    executables: { linux: linux.edgeExecutable, windows: windows.edgeExecutable },
    perQueryListingCounts: linux.search.canonicalListingsPerQuery.map((count, index) => ({ selected: linux.selectedSearches[index], linux: count, windows: windows.search.canonicalListingsPerQuery[index] ?? null, delta: count - (windows.search.canonicalListingsPerQuery[index] ?? 0) })),
    listingCountDelta: linux.search.canonicalListings - windows.search.canonicalListings,
    htmlByteDifferences: linux.search.htmlBytes.map((bytes, index) => ({ linux: bytes, windows: windows.search.htmlBytes[index] ?? null, delta: bytes - (windows.search.htmlBytes[index] ?? 0) })),
    elapsedTimeDeltaMs: linux.elapsedMs - windows.elapsedMs,
    totalNavigations: { linux: linux.totalNavigations, windows: windows.totalNavigations }
  }, platforms: [linux.platform, windows.platform] };
  console.log(JSON.stringify(report, null, 2));
  if (report.verdict !== 'PASS') process.exitCode = 1;
  return report;
}
async function main() {
  if (process.argv[2] === '--compare') { compareParity(JSON.parse(await fs.readFile(process.argv[3], 'utf8')), JSON.parse(await fs.readFile(process.argv[4], 'utf8'))); return; }
  const config = JSON.parse(await fs.readFile(path.resolve(process.argv[2] || 'config/olx-searches.json'), 'utf8'));
  const output = process.argv[3] || 'parity.json';
  const result = await runParityWorkload({ config, platform: process.env.PARITY_PLATFORM || process.platform, edgePath: resolveEdgePath(process.env.PARITY_PLATFORM || process.platform), edgeVersion: process.env.EDGE_VERSION });
  console.log(JSON.stringify(result, null, 2));
  await fs.writeFile(output, JSON.stringify(result, null, 2));
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch((error) => { console.error(error); process.exitCode = 1; });
