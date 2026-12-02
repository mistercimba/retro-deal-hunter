import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const roadmap = await readFile(path.join(root, 'docs/ROADMAP.md'), 'utf8');
const levelTwoSections = [...roadmap.matchAll(/^##\s+(.+?)\s*$/gm)];
const nextActionSections = levelTwoSections.filter(([, title]) => title.trim() === 'NEXT ACTION');

assert.equal(
  nextActionSections.length,
  1,
  'docs/ROADMAP.md must contain exactly one level-two NEXT ACTION section',
);

const start = nextActionSections[0].index + nextActionSections[0][0].length;
const sectionBoundaries = [...roadmap.matchAll(/^#{1,2}\s+(.+?)\s*$/gm)];
const nextSection = sectionBoundaries.find(section => section.index > nextActionSections[0].index);
const body = roadmap.slice(start, nextSection?.index ?? roadmap.length);
const actionTitles = [...body.matchAll(/^###\s+(.+?)\s*$/gm)];

assert.equal(
  actionTitles.length,
  1,
  'the NEXT ACTION section must contain exactly one level-three action title',
);
assert.ok(actionTitles[0][1].trim(), 'the NEXT ACTION title must not be empty');

console.log('PASS roadmap contract: exactly one NEXT ACTION section and action title');
