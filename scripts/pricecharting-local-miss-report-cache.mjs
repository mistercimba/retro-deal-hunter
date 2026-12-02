import { createHash } from 'node:crypto';

function text(value) {
  return value == null ? '' : String(value);
}

export function cexCatalogIdentityRows(games = []) {
  return (Array.isArray(games) ? games : [])
    .map((game) => [
      text(game?.boxId).trim(),
      text(game?.platform).trim(),
      text(game?.boxName).trim()
    ])
    .sort((a, b) => a[0].localeCompare(b[0])
      || a[1].localeCompare(b[1])
      || a[2].localeCompare(b[2]));
}

export function buildPricechartingLocalMissReportFingerprint({
  games = [],
  pricechartingCatalogText = '',
  pricechartingSupplementText = '',
  matcherVersion = '',
  cleanupVersion = ''
} = {}) {
  const hash = createHash('sha256');
  hash.update('\0matcher\0');
  hash.update(text(matcherVersion));
  hash.update('\0cex-cleanup\0');
  hash.update(text(cleanupVersion));
  hash.update('\0cex-identities\0');
  hash.update(JSON.stringify(cexCatalogIdentityRows(games)));
  hash.update('\0pricecharting-main\0');
  hash.update(text(pricechartingCatalogText));
  hash.update('\0pricecharting-supplement\0');
  hash.update(text(pricechartingSupplementText));
  return hash.digest('hex');
}

export function canReusePricechartingLocalMissReport(report, inputFingerprint) {
  return Boolean(
    report
    && Number(report.version) >= 2
    && typeof inputFingerprint === 'string'
    && inputFingerprint.length > 0
    && report?.meta?.inputFingerprint === inputFingerprint
  );
}
