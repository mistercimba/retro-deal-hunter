// Target registry contract (#19).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TARGETS, VINTED_REPORT_SECTIONS, VINTED_TRIAGE_RULES } from './targets/index.mjs';

const targetIds = TARGETS.map((target) => target.id);
assert.equal(new Set(targetIds).size, targetIds.length, 'target ids must be unique');

const ruleIds = VINTED_TRIAGE_RULES.map((rule) => rule.id);
assert.equal(new Set(ruleIds).size, ruleIds.length, 'Vinted triage rule ids must be unique');
const ruleOrders = VINTED_TRIAGE_RULES.map((rule) => rule.order);
assert.equal(new Set(ruleOrders).size, ruleOrders.length, 'Vinted triage rule orders must be unique so the cascade is unambiguous');
for (const rule of VINTED_TRIAGE_RULES) {
  assert.equal(typeof rule.apply, 'function', `${rule.id} must have apply()`);
  assert.ok(Number.isFinite(rule.order), `${rule.id} must have a numeric order`);
}
assert.deepEqual(ruleOrders, [...ruleOrders].sort((a, b) => a - b), 'rules are exposed in cascade order');

const sectionOrders = VINTED_REPORT_SECTIONS.map((section) => section.order);
assert.equal(new Set(sectionOrders).size, sectionOrders.length, 'report section orders must be unique');

// Every module in scripts/targets/ that defines a target must be registered.
const moduleFiles = fs.readdirSync(new URL('./targets/', import.meta.url)).filter((file) => file.endsWith('.mjs'));
for (const file of moduleFiles) {
  const text = fs.readFileSync(new URL(`./targets/${file}`, import.meta.url), 'utf8');
  const match = text.match(/export const \w+Target = \{\s*id: '([^']+)'/);
  if (match) assert.ok(targetIds.includes(match[1]), `${file} defines target ${match[1]} but it is not in TARGETS`);
}

console.log(`Target registry: ${TARGETS.length} targets, ${VINTED_TRIAGE_RULES.length} Vinted triage rules.`);
