import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PROJECT, STUDIO } from '../config.mjs';
import { ensureService, freePort } from './browser.mjs';
import { writeJsonAtomic } from './atomic.mjs';
import { askScene } from './scenePerf.mjs';
import { FULL_TIER, LIVE } from './sheets.mjs';
import { liveViews } from './views.mjs';

const ALL_LOADED = "window.studioArrival?.['all loaded']";
const ASK_EVERY_MS = 25;
const SERVER_MOST_MS = 120000;
const FACTS = 'arrival.json';

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function devServer(port, path) {
  const began = Date.now();
  const child = spawn(process.execPath, [join(STUDIO, 'vite.mjs'), '--port', String(port), '--no-open', '--no-bake'], { cwd: PROJECT.root, env: { ...process.env, STUDIO_PROJECT: PROJECT.root }, stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
  let left = false;
  child.on('exit', () => { left = true; });
  const origin = `http://127.0.0.1:${port}/`;
  while (!left && Date.now() - began < SERVER_MOST_MS) {
    const page = await fetch(origin + path).then((reply) => (reply.ok ? reply.text() : null), () => null);
    if (page) return { origin, answeredMs: Date.now() - began, stop: () => new Promise((done) => { if (left) return done(); child.on('exit', done); child.kill(); }) };
    await pause(ASK_EVERY_MS);
  }
  child.kill();
  throw new Error(`the dev server did not answer on ${origin}`);
}

const cells = ({ ms, MB, files, programs, graphicsMB, heapMB, longest, slowestFrameMs }) => [`${(ms / 1000).toFixed(1)} s`, `${MB} MB`, String(files), String(programs), `${graphicsMB} MB`, `${Math.round(heapMB)} MB`, longest ? `${Math.round(longest.ms)} ms at ${(longest.at / 1000).toFixed(1)} s` : '-', `${slowestFrameMs} ms`];

function table(rows) {
  const widths = rows[0].map((_, c) => Math.max(...rows.map((row) => row[c].length)));
  return rows.map((row) => `  ${row.map((cell, c) => (c ? cell.padStart(widths[c]) : cell.padEnd(widths[c]))).join('  ')}`).join('\n');
}

export async function arrivals(options, name, log = console.log) {
  await ensureService();
  const port = await freePort();
  await (await devServer(port, LIVE)).stop();
  const server = await devServer(port, LIVE);
  log(`dev server started a second time: its first page after ${(server.answeredMs / 1000).toFixed(1)} s`);
  const run = { when: new Date().toISOString(), serverMs: server.answeredMs, views: [] };
  const out = join(PROJECT.shots, `arrivals-${name}`);
  try {
    for (const view of liveViews(options.views, { scene: options.scene, isolate: options.isolate })) {
      const reply = await askScene({
        node: view.node, hash: view.hash, name: `arrivals-${name}`, out, origin: server.origin, query: 'stats=1', ready: ALL_LOADED,
        steps: [{ action: 'eval', expression: 'window.studioArrival', save: FACTS }],
      }, options);
      const marks = JSON.parse(readFileSync(join(out, FACTS), 'utf8')), tier = options.tier ?? FULL_TIER;
      run.views.push({ name: view.name, tier, gpu: reply.gpu?.renderer ?? null, marks });
      log(`${view.name}  tier ${tier}  ${reply.gpu?.renderer ?? ''}`);
      log(table([['from the navigation', 'time', 'fetched', 'files', 'programs', 'graphics', 'heap', 'longest script since the last', 'slowest frame'], ...Object.entries(marks).map(([mark, facts]) => [mark, ...cells(facts)])]));
    }
  } finally {
    await server.stop();
    rmSync(out, { recursive: true, force: true });
  }
  const file = join(PROJECT.shots, `arrivals-${name}.json`);
  writeJsonAtomic(file, run);
  log(relative(process.cwd(), file));
  return run;
}
