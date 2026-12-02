import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { VALUATION_REPORT_POLICY_VERSION } from './valuation-report-policy.mjs';

const file = new URL('../data/reference/retro-hub-policy.json', import.meta.url);
const policy = { schemaVersion: 1, source: 'scripts/valuation-report-policy.mjs', valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION };
const content = JSON.stringify(policy, null, 2) + '\n';
if (process.argv.includes('--check')) {
  if (await readFile(file, 'utf8') !== content) throw new Error('Retro Hub derived policy is stale. Run node scripts/build-hunter-ui-policy.mjs');
  console.log('PASS Retro Hub derived policy matches the canonical valuation code');
} else {
  await writeFile(file, content);
  console.log('Generated ' + fileURLToPath(file));
}
