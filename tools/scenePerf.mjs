import { readFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PROJECT } from '../config.mjs';
import { writeJsonAtomic } from './atomic.mjs';
import { drawnInSoftware } from './chrome.mjs';
import { readJson } from './files.mjs';
import { flatMeasures, frameStats, overBudget } from './frameStats.mjs';
import { FULL_TIER, LIVE } from './sheets.mjs';
import { shoot } from './shoot.mjs';
import { signalsOf } from '../engine/shared/signals.mjs';
import { liveViews } from './views.mjs';

const SIZE = [1280, 720];
const SECONDS = 3;
const EVERY = 5;
const PAGE_MOST_MS = 400000;
const READY = 'window.drawnFrames';
const SLOWEST_SHOWN = 5;
const EASED = 1.01;

export function askScene({ node, hash, name, out, steps, ready = READY, query = '', origin }, options) {
  const [width, height] = options.size ?? SIZE;
  return shoot({
    kind: 'page', root: PROJECT.root, ...(origin && { origin }), path: LIVE, fragment: hash, query: [`node=${node}`, `tier=${options.tier ?? FULL_TIER}`, query].filter(Boolean).join('&'),
    views: [{ name, query: '' }], size: { width, height, dpr: options.dpr ?? 1 }, ready: signalsOf(ready), failed: null, hide: '', hooks: {}, frameHook: null, clock: null, tolerant: false, keep: false, fresh: true,
    steps, out, sheet: name, alone: true,
    browser: { gpu: options.gpu ?? Boolean(PROJECT.config.shots.gpu), headed: Boolean(options.headed), unpaced: false }, timeoutMs: options.timeoutMs ?? PAGE_MOST_MS,
  }).then((reply) => {
    if (reply.errors.length) throw new Error(reply.errors.join(' | '));
    return reply;
  });
}

const saved = (out, file) => JSON.parse(readFileSync(join(out, file), 'utf8'));
const evaluated = (expression, save) => ({ action: 'eval', expression, save, said: `evaluate ${expression}` });
const ms = (value) => (value < 10 ? value.toFixed(1) : String(Math.round(value)));
const thousands = (n) => `${(n / 1000).toFixed(0)} k`;
const counts = ({ draws, triangles, ease }) => `${draws} draws, ${thousands(triangles)} triangles${ease > EASED ? `, ${ease.toFixed(1)} times coarser to stay in the tier's triangles` : ''}`;
const times = (list) => {
  const { frames, mean, p95, worst } = frameStats(list);
  return { frames, mean, p95, worst };
};

function pageLine({ tier, size, programs, heapMB, graphicsMB, graphicsPeakMB, fetchedMB, requests, largest }) {
  return `${tier} at ${size.join('x')}: ${programs} programs, heap ${Math.round(heapMB)} MB, graphics ${graphicsMB} MB (peak ${graphicsPeakMB}), ${fetchedMB.toFixed(1)} MB of packs in ${requests} requests\n  largest: ${largest.join(', ')}`;
}

function drawnBy(gpu, log) {
  if (gpu) log(`drawn by ${gpu.renderer}${drawnInSoftware(gpu.renderer) ? ' (SOFTWARE: whole frame times mean nothing, script times and counts hold)' : ''}`);
}

function overLimits(measures, options, log) {
  if (!options.budget) return;
  let over = 0;
  for (const [name, values] of measures) {
    const found = overBudget(flatMeasures(values), readJson(options.budget), name);
    over += found.over;
    log(`budget ${name}: ${found.over ? `${found.over} OVER` : 'within'}`);
    for (const line of found.lines) log(`  ${line.beyond ? 'OVER' : 'ok  '}  ${line.name} ${ms(line.value)} (at most ${ms(line.most)})`);
    if (found.missing.length) log(`  warning: not measured here: ${found.missing.join(', ')}`);
  }
  if (over) process.exitCode = 1;
}

function keep(name, run, log) {
  const file = join(PROJECT.shots, `perf-${name}.json`);
  writeJsonAtomic(file, { when: new Date().toISOString(), command: process.argv.slice(2).join(' '), ...run });
  log(relative(process.cwd(), file));
  return run;
}

const nodesOf = (views) => [...new Set(views.map(({ node }) => node))].map((node) => ({ node, views: views.filter((view) => view.node === node) }));

export async function sceneTour(options, name, log) {
  const out = join(PROJECT.shots, `perf-${name}-tour`), run = { tours: [] };
  try {
    for (const { node, views: [first] } of nodesOf(liveViews(options.views, { scene: options.scene, isolate: options.isolate }))) {
      const { gpu } = await askScene({ node, hash: first.hash, name: `perf-${name}-tour`, out, steps: [evaluated(`window.studioWorld.toured(${options.every ?? EVERY})`, 'tour.json')] }, options);
      const { spots, longest, page } = saved(out, 'tour.json'), most = (key) => spots.reduce((top, spot) => (spot[key] > top[key] ? spot : top)), late = spots.filter(({ isWhole }) => !isWhole);
      run.tours.push({ node, spots, longest, page });
      drawnBy(gpu, log);
      log(`${node}: ${spots.length} spots\n  ${pageLine(page)}`);
      for (const [key, said] of [['draws', 'most draws'], ['triangles', 'most triangles'], ['heapMB', 'most heap'], ['graphicsMB', 'most graphics memory']]) log(`  ${said}: ${Math.round(most(key)[key])}${key.endsWith('MB') ? ' MB' : ''} at ${most(key).path} #${most(key).hash}`);
      log(`  longest script ${Math.round(longest.ms)} ms${longest.invoker ? ` (${longest.invoker})` : ''}`);
      log(`  not all loaded within the wait: ${late.length}${late.length ? ` (${late.slice(0, SLOWEST_SHOWN).map(({ path }) => path).join(', ')})` : ''}`);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
  overLimits(run.tours.map(({ node, spots, longest, page }) => [node, { draws: Math.max(...spots.map(({ draws }) => draws)), triangles: Math.max(...spots.map(({ triangles }) => triangles)), heapMB: Math.max(...spots.map(({ heapMB }) => heapMB)), graphicsMB: page.graphicsPeakMB, programs: page.programs, script: longest.ms }]), options, log);
  return keep(`${name}-tour`, run, log);
}

export async function scenePerf(options, name, log) {
  const out = join(PROJECT.shots, `perf-${name}-facts`), run = { views: [] }, seconds = options.seconds ?? SECONDS;
  try {
    for (const { node, views } of nodesOf(liveViews(options.views, { scene: options.scene, isolate: options.isolate }))) {
      const { gpu } = await askScene({ node, hash: views[0].hash, name: `perf-${name}`, out, steps: views.map(({ hash }, k) => evaluated(`window.studioWorld.measured(${JSON.stringify(hash)}, ${seconds})`, `${k}.json`)) }, options);
      drawnBy(gpu, log);
      views.forEach((view, k) => {
        const facts = saved(out, `${k}.json`), timed = ({ script, whole, ...drawn }) => ({ script: times(script), frame: times(whole), ...drawn }), still = timed(facts.still), turning = timed(facts.turning);
        run.views.push({ name: view.name, hash: view.hash, node, ...facts, still, turning });
        log(`${view.name}  #${view.hash}\n  ${counts(facts)}`);
        for (const [said, { script, frame, draws, triangles }] of [['still', still], ['turning', turning]]) log(`  ${said.padEnd(8)}${frame.frames} frames: script ${ms(script.mean)} ms (p95 ${ms(script.p95)}, worst ${ms(script.worst)}), until drawn ${ms(frame.mean)} ms (p95 ${ms(frame.p95)}, worst ${ms(frame.worst)}); at most ${draws} draws, ${thousands(triangles)} triangles`);
      });
      log(`  ${pageLine(run.views.at(-1).page)}`);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
  overLimits(run.views.map(({ name: view, draws, triangles, still, turning, page }) => [view, { draws, triangles, still, turning, programs: page.programs, heapMB: page.heapMB, graphicsMB: page.graphicsPeakMB }]), options, log);
  return keep(name, run, log);
}
