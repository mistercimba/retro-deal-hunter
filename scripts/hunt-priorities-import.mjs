import { normalizeHuntPrioritiesSnapshot } from './hunt-priorities.mjs';

export const HUNT_PRIORITY_HEADERS = Object.freeze([
  'Console', 'Source Priority', 'ID / Target', 'Game / Target', 'Reason / Type',
  'Target Condition / Missing', 'Old Ceiling €', 'Status / Action', 'Plan Notes',
  'Market Loose €', 'Market CIB €', 'Max Pay €', 'Deal Target €', 'Priority',
  'Basis', 'Confidence', 'Source 1', 'Source 2', 'Audit Date', 'Audit Notes'
]);

const text = (value) => String(value ?? '').trim();
const fold = (value) => text(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const slug = (value) => fold(value).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function fail(message) {
  throw new Error(`hunt priorities import: ${message}`);
}

function nullableNumber(value, label) {
  const raw = text(value);
  if (!raw) return null;
  const normalized = raw.replace(',', '.');
  const number = Number(normalized);
  if (!Number.isFinite(number) || number < 0) fail(`${label} must be a non-negative number or blank`);
  return Number(number.toFixed(2));
}

export function parseCsv(input) {
  const textInput = String(input ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < textInput.length; i += 1) {
    const ch = textInput[i];
    if (quoted) {
      if (ch === '"' && textInput[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (quoted) fail('unterminated quoted CSV field');
  if (cell.length || row.length) {
    row.push(cell.replace(/\r$/, ''));
    rows.push(row);
  }
  return rows.filter((entry) => entry.some((value) => text(value)));
}

function rowsToObjects(rows) {
  if (!rows.length) fail('CSV is empty');
  const headers = rows[0].map(text);
  const missing = HUNT_PRIORITY_HEADERS.filter((header) => !headers.includes(header));
  if (missing.length) fail(`missing required headers: ${missing.join(', ')}`);
  const index = new Map(headers.map((header, position) => [header, position]));
  return rows.slice(1).filter((row) => row.some((value) => text(value))).map((row) => Object.fromEntries(
    HUNT_PRIORITY_HEADERS.map((header) => [header, row[index.get(header)] ?? ''])
  ));
}

function stateAndPriority(value) {
  const priority = text(value).toUpperCase();
  if (['P1', 'P2', 'P3', 'P4'].includes(priority)) return { state: 'active', priority };
  if (priority === 'HOLD') return { state: 'hold', priority: null };
  if (priority === 'VERIFY') return { state: 'verify', priority: null };
  if (priority === 'EXCLUDED') return { state: 'excluded', priority: null };
  fail(`unsupported Priority value ${priority || '<empty>'}`);
}

export function expandOneOfTitle(value) {
  const title = text(value);
  const parenthesized = title.match(/^(.*?)\s*\(([^()]+?)\s+ou\s+([^()]+?)\)\s*$/i);
  if (parenthesized) {
    const prefix = text(parenthesized[1]);
    return [`${prefix} ${text(parenthesized[2])}`.trim(), `${prefix} ${text(parenthesized[3])}`.trim()];
  }
  const pieces = title.split(/\s+ou\s+/i);
  if (pieces.length !== 2) return [title];
  const left = text(pieces[0]);
  const right = text(pieces[1]);
  const leftTokens = left.split(/\s+/).filter(Boolean);
  const rightTokens = right.split(/\s+/).filter(Boolean);
  const prefix = leftTokens.length > rightTokens.length ? leftTokens.slice(0, leftTokens.length - rightTokens.length) : [];
  return [left, [...prefix, ...rightTokens].join(' ')];
}

function targetType(row, state) {
  if (state === 'verify') return 'verification';
  const reason = fold(row['Reason / Type']);
  const intent = fold(`${row['Reason / Type']} ${row['Target Condition / Missing']} ${row['Status / Action']} ${row.Basis}`);
  if (reason.includes('acessor') || reason.includes('accessor')) return 'accessory';
  if (intent.includes('upgrade') || intent.includes('vs owned')) return 'upgrade';
  if (['caixa', 'capa', 'tray', 'insert'].some((token) => reason.includes(token))) return 'box';
  if (reason.includes('manual')) return 'manual';
  if (reason.includes('promo') || reason.includes('demo')) return 'promo';
  if (['substituicao', 'substituir', 'copia completa'].some((token) => reason.includes(token)) || reason === 'disco') return 'replacement';
  return 'game';
}

function conditionLabel(row) {
  const basis = fold(row.Basis);
  if (['box + manual', 'box+manual', 'caixa + manual'].some((token) => basis.includes(token))) return 'Box+Manual';
  if (basis.includes('manual') && !basis.startsWith('pal cib')) return 'Manual';
  if (['case/tray', 'box-only', 'front insert', 'case/cib completion'].some((token) => basis.includes(token))) return 'Box';
  if (basis.includes('accessory') || basis.includes('acessor') || basis.includes('nus-007')) return 'Accessory';
  if (basis.includes('cib preferred') || basis.startsWith('pal cib') || basis.includes('black label cib') || basis.includes('standard cib')) return 'CIB';
  if (basis.includes('loose') || basis.includes('disc-only')) return 'Loose';
  if (basis.includes('cib')) return 'CIB';
  return 'Other';
}

function rolloutPhase(row, type, state) {
  const confidence = fold(row.Confidence);
  if (state !== 'active') return 'C';
  if (['game', 'replacement'].includes(type) && !confidence.includes('verify') && !confidence.includes('low')) return 'A';
  if (['upgrade', 'manual', 'box', 'accessory'].includes(type) && !confidence.includes('verify') && !confidence.includes('low')) return 'B';
  return 'C';
}

function aliasesFor(row, sourceTitle, concreteTitle, state) {
  if (concreteTitle !== sourceTitle) return [];
  if (state === 'verify') return [];
  const notes = fold(row['Audit Notes']);
  if (notes.includes('do not substitute') || notes.includes('nao substituir')) return [];
  const aliases = [];
  if (sourceTitle.includes('/')) aliases.push(...sourceTitle.split('/').map(text).filter(Boolean));
  const parenthesized = sourceTitle.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (parenthesized && !/\s+ou\s+/i.test(parenthesized[2])) aliases.push(text(parenthesized[1]));
  return [...new Set(aliases.filter((alias) => alias && alias !== concreteTitle))];
}

function regionFor(row) {
  const evidence = fold(`${row['Target Condition / Missing']} ${row.Basis} ${row['Audit Notes']}`);
  if (evidence.includes('no pal') || evidence.includes('sem edicao europeia')) return null;
  return /\bpal\b/.test(evidence) ? 'PAL' : null;
}

function auditDateToIso(date) {
  const raw = text(date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) fail(`invalid Audit Date ${raw || '<empty>'}`);
  return `${raw}T00:00:00.000Z`;
}

export function buildHuntPrioritiesSnapshotFromCsv(csvText, options = {}) {
  const rows = rowsToObjects(parseCsv(csvText));
  const targets = [];
  const auditDates = [];
  for (const row of rows) {
    const platform = text(row.Console);
    const sourceTitle = text(row['Game / Target']);
    if (!platform || !sourceTitle) fail('Console and Game / Target are required for every row');
    const { state, priority } = stateAndPriority(row.Priority);
    const type = targetType(row, state);
    const alternatives = expandOneOfTitle(sourceTitle);
    const fulfillmentGroup = alternatives.length > 1 ? `${slug(platform)}:${slug(sourceTitle)}:one-of` : null;
    const auditDate = text(row['Audit Date']);
    auditDates.push(auditDate);

    for (const title of alternatives) {
      const phase = rolloutPhase(row, type, state);
      const condition = {
        label: conditionLabel(row),
        maxPayEur: nullableNumber(row['Max Pay €'], `${platform} ${sourceTitle} Max Pay €`),
        dealTargetEur: nullableNumber(row['Deal Target €'], `${platform} ${sourceTitle} Deal Target €`),
        basis: text(row.Basis) || null,
        confidence: text(row.Confidence) || null
      };
      targets.push({
        id: `${slug(platform)}:${slug(title)}`,
        sourceItemId: text(row['ID / Target']).toUpperCase() === 'NOVO' ? null : text(row['ID / Target']) || null,
        platform,
        title,
        aliases: aliasesFor(row, sourceTitle, title, state),
        targetType: type,
        priority,
        state,
        region: regionFor(row),
        conditions: [condition],
        fulfillment: fulfillmentGroup ? { groupId: fulfillmentGroup, rule: 'any' } : null,
        rolloutPhase: phase,
        matchingMode: phase === 'A' && state === 'active' ? 'automatic' : 'manual',
        sourcePlan: `${platform} PLAN`,
        confidence: text(row.Confidence) || null,
        auditDate: auditDate || null,
        notes: text(row['Audit Notes']) || null
      });
    }
  }
  const latestAuditDate = [...auditDates].sort().at(-1);
  const snapshot = {
    version: 1,
    generatedAt: options.generatedAt ?? auditDateToIso(latestAuditDate),
    source: options.source ?? 'Mario Retro Collection OS / HUNT PRIORITIES',
    sourceSheet: options.sourceSheet ?? 'HUNT PRIORITIES',
    sourceRowCount: rows.length,
    mode: 'shadow',
    targets
  };
  return normalizeHuntPrioritiesSnapshot(snapshot);
}
