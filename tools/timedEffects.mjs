import { existsSync, globSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PerspectiveCamera, Scene } from 'three';
import { PROJECT } from '../config.mjs';
import { importAsVite } from './asVite.mjs';
import { entryProblems } from '../engine/timed/entry.js';
import { SEED, STEP, createHost } from '../engine/timed/host.js';
import { clipTime } from '../engine/timed/timeline.js';
import { bakeAnchors } from '../engine/timed/stage/anchors.js';
import { inputsOf } from '../engine/timed/stage/inputs.js';

const RANGE = 1.4;
const SECONDS = 2;
const STEPS_BETWEEN_FACTS = 12;
const BUDGET_FILE = 'budget.json';

export const timedIds = () => (PROJECT.timed && existsSync(PROJECT.timed) ? globSync('*.js', { cwd: PROJECT.timed }).map((file) => basename(file, '.js')).sort() : []);
export const budgetFile = () => join(PROJECT.timed, BUDGET_FILE);

export async function loadEntry(id) {
  importAsVite();
  return (await import(pathToFileURL(join(PROJECT.timed, `${id}.js`)).href)).default;
}

function played(host, effect, inputs, steps) {
  host.reset(SEED);
  inputs.follow(0);
  effect.start(inputs);
  const trail = [];
  for (let step = 1; step <= steps; step++) {
    inputs.follow(step * STEP);
    host.advance(STEP);
    if (step % STEPS_BETWEEN_FACTS === 0 || step === steps) trail.push(JSON.stringify({ ...host.facts(), cues: host.cues.length }));
  }
  return trail;
}

export function playTwice(id, entry) {
  const settings = entry.settings ?? {};
  const range = entry.stage?.range ?? RANGE;
  const steps = Math.round((entry.stage?.length ?? SECONDS) / STEP);
  const host = createHost({ scene: new Scene(), camera: new PerspectiveCamera() });
  try {
    const effect = host.add(id, entry);
    const inputs = inputsOf(bakeAnchors({ range, groundY: 0, clipTimeAt: (t) => clipTime(t, settings) }), range, 0);
    const first = played(host, effect, inputs, steps), again = played(host, effect, inputs, steps);
    const differs = first.findIndex((facts, n) => facts !== again[n]);
    const peak = Math.max(...first.map((facts) => JSON.parse(facts).particles));
    return { steps, peak, differsAt: differs < 0 ? null : Math.min(steps, (differs + 1) * STEPS_BETWEEN_FACTS) * STEP };
  } finally {
    host.dispose();
  }
}

export async function timedStep() {
  const ids = timedIds();
  if (!PROJECT.timed) return { ok: true, said: 'no timed effects named (timed.effects in studio.config.mjs)' };
  const problems = [];
  for (const id of ids) {
    try {
      const entry = await loadEntry(id);
      const found = entryProblems(entry);
      problems.push(...found.map((problem) => `${id}: ${problem}`));
      if (found.length) continue;
      const run = playTwice(id, entry);
      if (run.differsAt !== null) problems.push(`${id}: two runs from zero with the same seed differ from ${run.differsAt.toFixed(3)} s on: something in it is not driven by the host's time and random`);
    } catch (error) {
      problems.push(`${id}: ${String(error.message ?? error).split('\n')[0]}`);
    }
  }
  return {
    ok: !problems.length,
    said: problems.length ? `${problems.length} problems in the timed effects` : `${ids.length} timed effects played twice from zero without a picture, the same counts both times`,
    detail: problems.map((line) => `    ${line}`).join('\n'),
  };
}
