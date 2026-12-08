// Target registry contract (#19).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  OLX_DEAL_TYPE_RULES,
  OLX_QUALITY_REJECT_RULES,
  OLX_TEXT_TARGETS,
  TARGETS,
  VINTED_PLATFORM_CORRECTIONS,
  VINTED_PRE_DETAIL_REJECT_RULES,
  VINTED_REVIEW_BASE_RULES,
  VINTED_REPORT_SECTIONS,
  VINTED_TRIAGE_RULES
} from './targets/index.mjs';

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

// Ordered cascades (OLX and Vinted) must be unambiguous, and identity priorities must not be declared twice.
for (const [name, rules] of [
  ['OLX text target', OLX_TEXT_TARGETS],
  ['OLX deal type', OLX_DEAL_TYPE_RULES],
  ['OLX quality reject', OLX_QUALITY_REJECT_RULES],
  ['Vinted pre-detail reject', VINTED_PRE_DETAIL_REJECT_RULES],
  ['Vinted review base', VINTED_REVIEW_BASE_RULES],
  ['Vinted platform correction', VINTED_PLATFORM_CORRECTIONS]
]) {
  const orders = rules.map((rule) => rule.order);
  assert.equal(new Set(orders).size, orders.length, `${name} orders must be unique`);
  for (const rule of rules) assert.ok(Number.isFinite(rule.order), `${name} rule of ${rule.targetId} needs a numeric order`);
}
const textTargets = OLX_TEXT_TARGETS.map((rule) => rule.target);
assert.equal(new Set(textTargets).size, textTargets.length, 'each OLX text target is declared once');
const priorityKeys = TARGETS.flatMap((target) => (target.olxIdentityPriority ?? []).map(([key]) => key));
assert.equal(new Set(priorityKeys).size, priorityKeys.length, 'each OLX identity priority is declared once');
for (const key of priorityKeys) assert.ok(textTargets.includes(key), `OLX priority ${key} must be an identity the text cascade can produce`);

const weightLabels = TARGETS.flatMap((target) => (target.olxDetailGroupWeights ?? []).map(([label]) => label));
assert.equal(new Set(weightLabels).size, weightLabels.length, 'each OLX search group weight is declared once');
const freshLabels = TARGETS.flatMap((target) => (target.olxFreshSearchIdentities ?? []).map((rule) => rule.label));
assert.equal(new Set(freshLabels).size, freshLabels.length, 'each OLX Fresh search identity is declared once');

console.log(`Target registry: ${TARGETS.length} targets, ${VINTED_TRIAGE_RULES.length} Vinted triage rules, ${OLX_TEXT_TARGETS.length} OLX text targets.`);
