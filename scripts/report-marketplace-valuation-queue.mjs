#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { compactHistoricalSnapshot, HISTORICAL_SNAPSHOT_TOMBSTONE_VERSION } from './marketplace-valuation-queue-core.mjs';

export const VOLATILE_FIELDS = new Set(['updatedAt', 'completedAt', 'generatedAt', 'lastSeenAt', 'lastAttemptAt', 'lastRetryAt']);

const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const bytes = value => Buffer.byteLength(JSON.stringify(value));
const q = (values, p) => { if (!values.length) return null; const sorted = [...values].sort((a,b)=>a-b); const i=(sorted.length-1)*p; const lo=Math.floor(i), hi=Math.ceil(i); return lo===hi?sorted[lo]:sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo); };
const iso = value => Number.isFinite(Date.parse(value ?? '')) ? new Date(value).toISOString() : null;
const ageMs = (value, now) => { const t=Date.parse(value ?? ''); return Number.isFinite(t) ? Math.max(0, now-t) : null; };
const sourceOf = record => {
  const source = record?.source ?? record?.listing?.source;
  return source === 'olx' ? 'olx' : source === 'vinted' ? 'vinted' : 'unknown/legacy';
};
const stateOf = record => String(record?.state ?? record?.retry?.state ?? record?.status ?? 'unknown');
const idOf = (record, key) => String(record?.key ?? record?.listingId ?? record?.id ?? key ?? 'unknown');
const sortKeys = value => Array.isArray(value) ? value.map(sortKeys) : isObject(value) ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,sortKeys(value[k])])) : value;
export const canonical = (value, ignoreVolatile = false) => {
  if (Array.isArray(value)) return value.map(v => canonical(v, ignoreVolatile));
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.keys(value).filter(k => !(ignoreVolatile && VOLATILE_FIELDS.has(k))).sort().map(k => [k, canonical(value[k], ignoreVolatile)]));
};
const stat = records => { const sizes=records.map(r=>bytes(r.value)).sort((a,b)=>a-b); return { count: records.length, bytes: sizes.reduce((a,b)=>a+b,0), median:q(sizes,.5), p90:q(sizes,.9), p95:q(sizes,.95), p99:q(sizes,.99), maximum:sizes.at(-1)??0 }; };
const ageStats = (records, now) => { const ages=records.map(r=>ageMs(r.timestamp,now)).filter(Number.isFinite).sort((a,b)=>a-b); return { count:ages.length, oldest:ages.length?new Date(now-ages.at(-1)).toISOString():null, newest:ages.length?new Date(now-ages[0]).toISOString():null, medianMs:q(ages,.5), p90Ms:q(ages,.9), p95Ms:q(ages,.95) }; };
const sectionRecords = (queue, section) => {
  if (section==='items' || section==='snapshots') return Object.entries(queue?.[section] ?? {}).map(([key,value])=>({key,value,timestamp: section==='snapshots' ? value?.finalizedAt : (value?.lastSeenAt ?? value?.firstQueuedAt)}));
  if (section==='snapshotHistory') return Object.entries(queue?.snapshotHistory ?? {}).flatMap(([key, value]) => (Array.isArray(value)?value:[]).map((entry,index)=>({key:`${key}#${index}`,entityKey:key,value:entry,timestamp:entry?.finalizedAt})));
  return [];
};
const componentPaths = ['listing', 'valuation', 'retry', 'bundleTargets', 'bundleParse', 'listingEvidence', 'dealTiming', 'observationFingerprint', 'observationVersion'];
const componentReport = records => Object.fromEntries(componentPaths.map(component => {
  const present = records.filter(r => r.value?.[component] !== undefined);
  const sizes = present.map(r => bytes(r.value[component])).sort((a,b)=>a-b);
  return [component, { records: present.length, bytes: sizes.reduce((a,b)=>a+b,0), averageBytes: sizes.length ? sizes.reduce((a,b)=>a+b,0)/sizes.length : 0, medianBytes: q(sizes,.5), percentageOfMeasuredRecords: records.length ? (sizes.reduce((a,b)=>a+b,0)/records.reduce((sum,r)=>sum+bytes(r.value),0))*100 : 0 }];
}));

const deepJsonEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function projectHistoryCompaction(queue, { sourceBytes = null } = {}) {
  const historyEntries = Object.values(queue?.snapshotHistory ?? {}).flatMap(entries => Array.isArray(entries) ? entries : []);
  const projectedHistory = Object.fromEntries(Object.entries(queue?.snapshotHistory ?? {}).map(([key, entries]) => [
    key,
    (Array.isArray(entries) ? entries : []).map(compactHistoricalSnapshot)
  ]));
  const projectedQueue = { ...queue, snapshotHistory: projectedHistory };
  const currentPretty = Buffer.byteLength(JSON.stringify(queue, null, 2) + '\n');
  const projectedPretty = Buffer.byteLength(JSON.stringify(projectedQueue, null, 2) + '\n');
  const currentCompact = Buffer.byteLength(JSON.stringify(queue));
  const projectedCompact = Buffer.byteLength(JSON.stringify(projectedQueue));
  const sizes = values => values.map(value => bytes(value)).sort((a,b) => a-b);
  const before = sizes(historyEntries);
  const after = sizes(Object.values(projectedHistory).flatMap(entries => entries));
  const saving = (a,b) => ({ bytes: a-b, percentage: a ? ((a-b)/a)*100 : 0 });
  const beforeBytes = before.reduce((a,b)=>a+b,0);
  const afterBytes = after.reduce((a,b)=>a+b,0);
  const currentWithoutHistory = { ...queue }; delete currentWithoutHistory.snapshotHistory;
  const projectedWithoutHistory = { ...projectedQueue }; delete projectedWithoutHistory.snapshotHistory;
  const valid = Object.keys(queue ?? {}).length === Object.keys(projectedQueue ?? {}).length
    && queue?.version === projectedQueue?.version
    && Object.keys(queue?.items ?? {}).length === Object.keys(projectedQueue?.items ?? {}).length
    && Object.keys(queue?.snapshots ?? {}).length === Object.keys(projectedQueue?.snapshots ?? {}).length
    && historyEntries.length === Object.values(projectedHistory).reduce((n, entries)=>n+entries.length,0)
    && deepJsonEqual(queue?.items ?? {}, projectedQueue?.items ?? {})
    && deepJsonEqual(queue?.snapshots ?? {}, projectedQueue?.snapshots ?? {})
    && deepJsonEqual(currentWithoutHistory, projectedWithoutHistory);
  if (!valid) throw new Error('History compaction projection invariant failed: only snapshotHistory may differ');
  return {
    currentSourceBytes: sourceBytes,
    currentPrettyBytes: currentPretty,
    projectedPrettyBytes: projectedPretty,
    projectedPrettySavingBytes: saving(currentPretty, projectedPretty).bytes,
    projectedPrettySavingPercentage: saving(currentPretty, projectedPretty).percentage,
    currentCompactBytes: currentCompact,
    projectedCompactBytes: projectedCompact,
    projectedCompactSavingBytes: saving(currentCompact, projectedCompact).bytes,
    projectedCompactSavingPercentage: saving(currentCompact, projectedCompact).percentage,
    snapshotHistoryEntryCount: historyEntries.length,
    snapshotHistoryBytesBefore: beforeBytes,
    snapshotHistoryBytesAfter: afterBytes,
    snapshotHistorySavingBytes: saving(beforeBytes, afterBytes).bytes,
    snapshotHistorySavingPercentage: saving(beforeBytes, afterBytes).percentage,
    averageHistoricalEntryBytesBefore: before.length ? beforeBytes/before.length : 0,
    averageHistoricalEntryBytesAfter: after.length ? afterBytes/after.length : 0,
    medianHistoricalEntryBytesBefore: q(before,.5),
    medianHistoricalEntryBytesAfter: q(after,.5),
    p90HistoricalEntryBytesBefore: q(before,.9),
    p90HistoricalEntryBytesAfter: q(after,.9),
    p95HistoricalEntryBytesBefore: q(before,.95),
    p95HistoricalEntryBytesAfter: q(after,.95),
    maximumHistoricalEntryBytesBefore: before.at(-1) ?? 0,
    maximumHistoricalEntryBytesAfter: after.at(-1) ?? 0,
    alreadyTombstoneV1: historyEntries.filter(entry => entry?.historicalSnapshotVersion === HISTORICAL_SNAPSHOT_TOMBSTONE_VERSION).length,
    legacyOrFullEntries: historyEntries.filter(entry => entry?.historicalSnapshotVersion !== HISTORICAL_SNAPSHOT_TOMBSTONE_VERSION).length,
    projectedPrettyMiB: projectedPretty / (1024*1024),
    projectedPrettyAboveGithub50MiB: projectedPretty > 50 * 1024 * 1024,
    invariants: {
      itemsUnchanged: deepJsonEqual(queue?.items ?? {}, projectedQueue?.items ?? {}),
      snapshotsUnchanged: deepJsonEqual(queue?.snapshots ?? {}, projectedQueue?.snapshots ?? {}),
      historyEntryCountUnchanged: historyEntries.length === Object.values(projectedHistory).reduce((n, entries)=>n+entries.length,0),
      topLevelVersionUnchanged: queue?.version === projectedQueue?.version,
      onlySnapshotHistoryDiffers: deepJsonEqual(currentWithoutHistory, projectedWithoutHistory)
    }
  };
}

export function analyzeQueue(queue, { now = new Date(), sourceBytes = null } = {}) {
  const nowMs = new Date(now).getTime();
  const sections = ['items','snapshots','snapshotHistory'];
  const sectionStats = Object.fromEntries(sections.map(section=>[section,stat(sectionRecords(queue,section))]));
  const all = sections.flatMap(section=>sectionRecords(queue,section));
  const sourceCounts = Object.fromEntries(['olx','vinted','unknown/legacy'].map(source=>[source,all.filter(r=>sourceOf(r.value)===source).length]));
  const lifecycle = {}; const retry = { retryable:0, cexBudgetDeferred:0, capacityDeferredBeforeFirstAttempt:0, capacityDeferralDistribution:{}, capacityDeferralMaximum:0, partialBundle:0 };
  const terminal = {};
  for (const r of all) { const state=stateOf(r.value); lifecycle[state]=(lifecycle[state]??0)+1; if (['cex-budget-deferral','transient-http-error','transient-exhausted','partial-bundle-coverage','pending'].includes(state)) retry.retryable++; if(state==='cex-budget-deferral')retry.cexBudgetDeferred++; if(state==='partial-bundle-coverage')retry.partialBundle++; const deferrals=Number(r.value?.capacityDeferralCountBeforeFirstAttempt)||0; if(deferrals>0){retry.capacityDeferredBeforeFirstAttempt++;retry.capacityDeferralDistribution[deferrals]=(retry.capacityDeferralDistribution[deferrals]??0)+1;retry.capacityDeferralMaximum=Math.max(retry.capacityDeferralMaximum,deferrals);} if(['fully-valued','deliberately-unknown','unsafe-or-unmatchable','suppressed-by-feedback','confirmed-unavailable'].includes(state))terminal[state]=(terminal[state]??0)+1; }
  const historyDepth = Object.entries(queue?.snapshotHistory ?? {}).map(([key, entries])=>({key,depth:Array.isArray(entries)?entries.length:0,source:sourceOf((Array.isArray(entries)?entries[0]:null))}));
  const depths=historyDepth.map(x=>x.depth); const historyBuckets={zero:depths.filter(x=>x===0).length,one:depths.filter(x=>x===1).length,twoToFive:depths.filter(x=>x>=2&&x<=5).length,overFive:depths.filter(x=>x>5).length,overTen:depths.filter(x=>x>10).length};
  const compact = JSON.stringify(queue); const pretty = `${JSON.stringify(queue,null,2)}\n`;
  const historyCompactionProjection = projectHistoryCompaction(queue,{sourceBytes});
  const largest = all.map(r=>({ id:idOf(r.value,r.key), source:sourceOf(r.value), section:r.entityKey?'snapshotHistory':(queue.items?.[r.key]?'items':'snapshots'), bytes:bytes(r.value) })).sort((a,b)=>b.bytes-a.bytes).slice(0,20);
  const ages = Object.fromEntries(sections.map(section=>[section,ageStats(sectionRecords(queue,section),nowMs)]));
  return { generatedAt:new Date(nowMs).toISOString(), sourceBytes, historyCompactionProjection, schemaVersion:queue?.version??null, topLevelKeys:Object.keys(queue??{}).sort(), sections:sectionStats, totalHistoryEntries:sectionStats.snapshotHistory.count, sourceCounts, lifecycle, retry, terminal, missingOrLegacyFields:{ missingKey:all.filter(r=>!r.value?.key&&!r.key).length, missingSource:all.filter(r=>!sourceOf(r.value)||sourceOf(r.value)==='unknown/legacy').length, missingTimestamp:all.filter(r=>!r.timestamp).length }, componentBytes:componentReport(all), componentBytesNote:'Component byte totals overlap when structures are nested; do not sum them as an additive total.', history:{ logicalEntities:historyDepth.length, depth:{ median:q(depths,.5),p90:q(depths,.9),p95:q(depths,.95),p99:q(depths,.99),maximum:Math.max(0,...depths) }, buckets:historyBuckets, deepBySource:Object.fromEntries(['olx','vinted','unknown/legacy'].map(s=>[s,historyDepth.filter(x=>x.source===s&&x.depth>5).length])) }, age:ages, largestRecords:largest, representation:{ prettyBytes:Buffer.byteLength(pretty), compactBytes:Buffer.byteLength(compact), estimatedSavingBytes:Buffer.byteLength(pretty)-Buffer.byteLength(compact), estimatedSavingPercent:Buffer.byteLength(pretty)?(1-Buffer.byteLength(compact)/Buffer.byteLength(pretty))*100:0 }, otherTopLevelBytes:Object.fromEntries(Object.entries(queue??{}).filter(([k])=>!sections.includes(k)).map(([k,v])=>[k,bytes(v)])) };
}

export function compareSnapshots(previous, current) {
  const flatten = queue => { const map=new Map(); for(const section of ['items','snapshots']) for(const [k,v] of Object.entries(queue?.[section]??{})) map.set(`${section}:${k}`,v); for(const [k,vs] of Object.entries(queue?.snapshotHistory??{})) (Array.isArray(vs)?vs:[]).forEach((v,i)=>map.set(`snapshotHistory:${k}:${i}`,v)); return map; };
  const a=flatten(previous), b=flatten(current), keys=new Set([...a.keys(),...b.keys()]); const result={unchanged:0,changed:0,changedIgnoringVolatile:0,added:0,removed:0,moved:0};
  for(const key of keys){const av=a.get(key),bv=b.get(key);if(av===undefined){result.added++;continue}if(bv===undefined){result.removed++;continue}const strict=JSON.stringify(canonical(av))===JSON.stringify(canonical(bv));const relaxed=JSON.stringify(canonical(av,true))===JSON.stringify(canonical(bv,true));if(strict)result.unchanged++;else if(relaxed)result.changedIgnoringVolatile++;else result.changed++;}
  for(const [k,v] of Object.entries(previous?.items??{})) if(current?.snapshots?.[k] && !current?.items?.[k]) result.moved++;
  return result;
}

export function readHistoricalVersions(inputPath, limit=5, { cwd = process.cwd(), maxBuffer = 192 * 1024 * 1024 } = {}) {
  const failures = [];
  let repoRoot;
  let relativeInput;
  try {
    repoRoot = execFileSync('git',['rev-parse','--show-toplevel'],{cwd,encoding:'utf8',maxBuffer:8*1024*1024}).trim();
    const absoluteInput = path.resolve(cwd, inputPath);
    relativeInput = path.relative(repoRoot, absoluteInput).split(path.sep).join('/');
    if (!relativeInput || relativeInput === '..' || relativeInput.startsWith('../') || path.isAbsolute(relativeInput)) {
      throw new Error(`Input path is outside the repository: ${absoluteInput}`);
    }
  } catch (error) {
    return { requested:limit, available:0, loaded:0, complete:false, failures:[{commit:null,reason:`repository-relative path resolution failed: ${error.message}`}], versions:[] };
  }
  let commits = [];
  try { commits = execFileSync('git',['log',`-${limit}`,'--format=%H','--',relativeInput],{cwd,encoding:'utf8',maxBuffer:8*1024*1024}).trim().split(/\s+/).filter(Boolean); }
  catch (error) { failures.push({commit:null,reason:`git log failed: ${error.message}`}); }
  const versions = [];
  for (const commit of commits) {
    try { versions.push({commit,queue:JSON.parse(execFileSync('git',['show',`${commit}:${relativeInput}`],{cwd,encoding:'utf8',maxBuffer}))}); }
    catch (error) { failures.push({commit,reason:error.message}); }
  }
  return { requested:limit, available:commits.length, loaded:versions.length, complete:versions.length >= 2 && versions.length === Math.min(limit, commits.length), failures, versions };
}
export function validateReportPaths(inputPath, jsonOutput, markdownOutput) {
  const input = path.resolve(inputPath); const json = path.resolve(jsonOutput); const markdown = path.resolve(markdownOutput);
  if (input === json || input === markdown) throw new Error('Report output path must not equal the input queue path');
  if (json === markdown) throw new Error('JSON and Markdown report paths must be different');
  return { input, json, markdown };
}
const markdown = report => `# Marketplace valuation queue audit\n\n- Source bytes: ${report.sourceBytes ?? 'unknown'}\n- Schema: ${report.schemaVersion ?? 'unknown'}\n- Sections: items ${report.sections.items.count}, snapshots ${report.sections.snapshots.count}, history entries ${report.totalHistoryEntries}\n- Sources: OLX ${report.sourceCounts.olx}, Vinted ${report.sourceCounts.vinted}, unknown/legacy ${report.sourceCounts['unknown/legacy']}\n- Compact JSON estimate: ${report.representation.compactBytes} bytes (${report.representation.estimatedSavingPercent.toFixed(2)}% below pretty JSON)\n\n## Deferrals\n\n- CeX-budget deferred: ${report.retry.cexBudgetDeferred}\n- Capacity deferred before first attempt: ${report.retry.capacityDeferredBeforeFirstAttempt}\n- Capacity deferral maximum: ${report.retry.capacityDeferralMaximum}\n\n## Component bytes\n\n${Object.entries(report.componentBytes).map(([k,v])=>`- ${k}: ${v.records} records, ${v.bytes} bytes (${v.percentageOfMeasuredRecords.toFixed(2)}%; overlapping)`).join('\n')}\n\n> Component measurements overlap when structures are nested and must not be summed.\n\n## Age\n\n${Object.entries(report.age).map(([k,v])=>`- ${k}: ${v.count} timestamped; oldest ${v.oldest ?? 'n/a'}; median ${v.medianMs ?? 'n/a'} ms; p95 ${v.p95Ms ?? 'n/a'} ms`).join('\n')}\n\n## Largest records\n\n${report.largestRecords.slice(0,5).map(r=>`- ${r.id} (${r.source}, ${r.section}): ${r.bytes} bytes`).join('\n') || '- none'}\n\n## Lifecycle\n\n${Object.entries(report.lifecycle).map(([k,v])=>`- ${k}: ${v}`).join('\n') || '- none'}\n\n## History\n\n- depth: median ${report.history.depth.median ?? 'n/a'}; p90 ${report.history.depth.p90 ?? 'n/a'}; p95 ${report.history.depth.p95 ?? 'n/a'}; maximum ${report.history.depth.maximum}\n- buckets: zero ${report.history.buckets.zero}; one ${report.history.buckets.one}; 2–5 ${report.history.buckets.twoToFive}; >5 ${report.history.buckets.overFive}; >10 ${report.history.buckets.overTen}\n- sampled versions: requested ${report.historicalSample.requested}; reachable ${report.historicalSample.available}; loaded ${report.historicalSample.loaded}; complete ${report.historicalSample.complete}\n- comparison: ${report.historicalComparison?.length ?? 0} comparisons\n${(report.historicalSample.failures??[]).map(f=>`- failure ${f.commit ?? 'unknown'}: ${f.reason}`).join('\n')}\n\n## Representation\n\n| Section | Records | Estimated bytes | Median | P90 | P95 | P99 | Maximum |\n|---|---:|---:|---:|---:|---:|---:|---:|\n${Object.entries(report.sections).map(([k,v])=>`| ${k} | ${v.count} | ${v.bytes} | ${v.median??'n/a'} | ${v.p90??'n/a'} | ${v.p95??'n/a'} | ${v.p99??'n/a'} | ${v.maximum} |`).join('\n')}\n`;

if (import.meta.url === `file://${process.argv[1]}`) {
  const args=process.argv.slice(2); const get=(name, fallback)=>{const i=args.indexOf(name);return i>=0?args[i+1]??fallback:fallback;}; const input=get('--input','data/marketplace-valuation-queue.json'); const jsonOut=get('--json','marketplace-valuation-queue-audit.json'); const mdOut=get('--markdown','marketplace-valuation-queue-audit.md'); const now=get('--now',new Date().toISOString());
  let paths; try { paths=validateReportPaths(input,jsonOut,mdOut); } catch(error) { console.error(error.message); process.exitCode=1; }
  let queue; try{queue=paths&&JSON.parse(fs.readFileSync(paths.input,'utf8'));}catch(error){console.error(`Unable to read valid queue JSON at ${input}: ${error.message}`);process.exitCode=1;}
  if(queue){const report=analyzeQueue(queue,{now,sourceBytes:fs.statSync(paths.input).size}); const historical=readHistoricalVersions(paths.input,Number(get('--history-commits','5'))); report.historicalSample={requested:historical.requested,available:historical.available,loaded:historical.loaded,complete:historical.complete,failures:historical.failures}; report.historicalComparison=historical.versions.length>1?historical.versions.slice(1).map((v,i)=>({from:v.commit,to:historical.versions[i]?.commit??'working',...compareSnapshots(v.queue,historical.versions[i]?.queue??queue)})):[]; fs.writeFileSync(paths.json,`${JSON.stringify(report,null,2)}\n`);fs.writeFileSync(paths.markdown,markdown(report)); console.log(markdown(report));}
}
