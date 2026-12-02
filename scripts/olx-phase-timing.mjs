import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const OLX_PHASE_TIMING_PREFIX = 'OLX phase timing:';

export function classifyOlxHttpPhase(value) {
  try {
    const url = new URL(String(value));
    if (!/(^|\.)olx\.pt$/i.test(url.hostname)) return null;
    if (/^\/ads\/?$/i.test(url.pathname)) return 'search';
    if (/^\/d\/anuncio\//i.test(url.pathname)) return 'detail';
    return null;
  } catch {
    return null;
  }
}

export function createPhaseSpanRecorder({ now = () => Date.now() } = {}) {
  const phases = new Map();

  function stateFor(name) {
    const key = String(name || '').trim();
    if (!key) throw new TypeError('Phase name is required');
    let state = phases.get(key);
    if (!state) {
      state = {
        firstStartedAt: null,
        lastEndedAt: null,
        calls: 0,
        completed: 0,
        active: 0,
        maxConcurrent: 0,
        requestMs: 0
      };
      phases.set(key, state);
    }
    return state;
  }

  return {
    start(name) {
      const state = stateFor(name);
      const startedAt = Number(now());
      if (!Number.isFinite(startedAt)) throw new TypeError('Timing clock must return a finite number');
      state.firstStartedAt = state.firstStartedAt == null ? startedAt : Math.min(state.firstStartedAt, startedAt);
      state.calls += 1;
      state.active += 1;
      state.maxConcurrent = Math.max(state.maxConcurrent, state.active);
      let finished = false;

      return () => {
        if (finished) return;
        finished = true;
        const endedAt = Number(now());
        if (!Number.isFinite(endedAt)) throw new TypeError('Timing clock must return a finite number');
        state.lastEndedAt = state.lastEndedAt == null ? endedAt : Math.max(state.lastEndedAt, endedAt);
        state.completed += 1;
        state.active = Math.max(0, state.active - 1);
        state.requestMs += Math.max(0, endedAt - startedAt);
      };
    },

    snapshot(name) {
      const state = phases.get(String(name || '').trim());
      if (!state) return null;
      return {
        wallMs: state.firstStartedAt != null && state.lastEndedAt != null
          ? Math.max(0, state.lastEndedAt - state.firstStartedAt)
          : 0,
        requestMs: state.requestMs,
        calls: state.calls,
        completed: state.completed,
        active: state.active,
        maxConcurrent: state.maxConcurrent
      };
    }
  };
}

export function formatOlxPhaseTiming(phase, fields = {}) {
  const entries = Object.entries(fields)
    .filter(([, value]) => value != null && value !== '')
    .map(([key, value]) => `${key}=${value}`);
  return `${OLX_PHASE_TIMING_PREFIX} phase=${phase}${entries.length ? ` ${entries.join(' ')}` : ''}`;
}

export async function readOlxVisualTiming(file = path.join(process.cwd(), 'data', 'olx-candidates.json')) {
  const payload = JSON.parse(await fs.readFile(file, 'utf8'));
  const wallMs = Number(payload?.meta?.visualAnalysis?.elapsedMs);
  if (!Number.isFinite(wallMs) || wallMs < 0) return null;
  return {
    wallMs: Math.round(wallMs),
    attempted: Number(payload?.meta?.visualAnalysis?.attemptedListings) || 0,
    completed: Number(payload?.meta?.visualAnalysis?.completedThisRun) || 0,
    deferred: Number(payload?.meta?.visualAnalysis?.deferredThisRun) || 0
  };
}

async function main() {
  const [command, file] = process.argv.slice(2);
  if (command !== 'visual') {
    throw new Error('Usage: node scripts/olx-phase-timing.mjs visual [olx-candidates.json]');
  }
  try {
    const timing = await readOlxVisualTiming(file || undefined);
    if (!timing) {
      console.log(formatOlxPhaseTiming('visual', { status: 'unavailable' }));
      return;
    }
    console.log(formatOlxPhaseTiming('visual', timing));
  } catch (error) {
    console.warn(formatOlxPhaseTiming('visual', { status: 'unavailable', reason: error?.code || 'read-error' }));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
