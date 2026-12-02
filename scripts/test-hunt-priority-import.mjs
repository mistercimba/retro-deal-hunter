import assert from 'node:assert/strict';
import { buildHuntPrioritiesSnapshotFromCsv, expandOneOfTitle, HUNT_PRIORITY_HEADERS } from './hunt-priorities-import.mjs';

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
function csvRow(values) { return values.map(csvCell).join(','); }
function sourceRow(values) {
  const row = Object.fromEntries(HUNT_PRIORITY_HEADERS.map((header) => [header, '']));
  Object.assign(row, values);
  return HUNT_PRIORITY_HEADERS.map((header) => row[header]);
}

const rows = [
  HUNT_PRIORITY_HEADERS,
  sourceRow({ Console: 'N64', 'ID / Target': 'NOVO', 'Game / Target': 'Paper Mario', 'Reason / Type': 'JRPG Nintendo raro', 'Target Condition / Missing': 'PAL loose funcional', 'Max Pay €': '95', 'Deal Target €': '76', Priority: 'P1', Basis: 'PAL loose', Confidence: 'Medium', 'Audit Date': '2026-09-15' }),
  sourceRow({ Console: 'NDS', 'ID / Target': 'NOVO', 'Game / Target': 'Pokémon Black 2 ou White 2', 'Reason / Type': 'Grande lacuna', 'Target Condition / Missing': 'PAL original funcional', 'Max Pay €': '90', 'Deal Target €': '72', Priority: 'P1', Basis: 'PAL loose; CIB optional', Confidence: 'High', 'Audit Date': '2026-09-15' }),
  sourceRow({ Console: 'PS1', 'ID / Target': 'PS1-0073', 'Game / Target': 'Vanishing Point', 'Reason / Type': 'Disco', 'Target Condition / Missing': 'PAL original testado', Priority: 'HOLD', Basis: 'HOLD — decision reconciliation', Confidence: 'Hold', 'Audit Date': '2026-09-15' }),
  sourceRow({ Console: '3DS', 'ID / Target': 'NOVO', 'Game / Target': 'Fire Emblem Fates (Birthright ou Conquest)', 'Reason / Type': 'Expande a linha Fire Emblem', 'Target Condition / Missing': 'PAL físico original', 'Max Pay €': '24', 'Deal Target €': '19', Priority: 'P2', Basis: 'PAL CIB; choose Birthright or Conquest', Confidence: 'High', 'Audit Date': '2026-09-15' }),
  sourceRow({ Console: '3DS', 'ID / Target': 'NOVO', 'Game / Target': "Luigi's Mansion 2 / Dark Moon", 'Reason / Type': 'Clássico Nintendo', 'Target Condition / Missing': 'PAL físico original', 'Max Pay €': '10', 'Deal Target €': '8', Priority: 'P1', Basis: 'PAL CIB preferred', Confidence: 'High', 'Audit Date': '2026-09-15', 'Audit Notes': 'Common and cheap CIB.' }),
  sourceRow({ Console: '3DS', 'ID / Target': '3DS-0008', 'Game / Target': 'The Legend of Zelda: A Link Between Worlds', 'Reason / Type': 'Edição preferida', 'Target Condition / Missing': 'Original edition CIB', 'Max Pay €': '23', 'Deal Target €': '18', Priority: 'P4', Basis: 'Original edition CIB vs owned Nintendo Selects', Confidence: 'Medium', 'Audit Date': '2026-09-15' })
];
const csv = rows.map(csvRow).join('\n');
const snapshot = buildHuntPrioritiesSnapshotFromCsv(csv);
assert.equal(snapshot.sourceRowCount, 6);
assert.equal(snapshot.targets.length, 8);
assert.equal(snapshot.generatedAt, '2026-09-15T00:00:00.000Z');
assert.equal(snapshot.mode, 'shadow');
assert.deepEqual(expandOneOfTitle('Pokémon Black 2 ou White 2'), ['Pokémon Black 2', 'Pokémon White 2']);
assert.deepEqual(expandOneOfTitle('Fire Emblem Fates (Birthright ou Conquest)'), ['Fire Emblem Fates Birthright', 'Fire Emblem Fates Conquest']);
const paper = snapshot.targets.find((target) => target.id === 'n64:paper-mario');
assert.equal(paper.matchingMode, 'automatic');
assert.equal(paper.conditions[0].label, 'Loose');
const black = snapshot.targets.find((target) => target.id === 'nds:pokemon-black-2');
const white = snapshot.targets.find((target) => target.id === 'nds:pokemon-white-2');
assert.equal(black.fulfillment.groupId, white.fulfillment.groupId);
const hold = snapshot.targets.find((target) => target.id === 'ps1:vanishing-point');
assert.equal(hold.state, 'hold');
assert.equal(hold.priority, null);
assert.equal(hold.matchingMode, 'manual');
const luigi = snapshot.targets.find((target) => target.id === '3ds:luigi-s-mansion-2-dark-moon');
assert.deepEqual(luigi.aliases, ["Luigi's Mansion 2", 'Dark Moon']);
const editionUpgrade = snapshot.targets.find((target) => target.id === '3ds:the-legend-of-zelda-a-link-between-worlds');
assert.equal(editionUpgrade.targetType, 'upgrade');
assert.equal(editionUpgrade.rolloutPhase, 'B');
assert.equal(editionUpgrade.matchingMode, 'manual');

const broken = csv.replace(',P1,PAL loose,', ',P9,PAL loose,');
assert.throws(() => buildHuntPrioritiesSnapshotFromCsv(broken), /unsupported Priority value P9/);
console.log('hunt priority import tests passed');
