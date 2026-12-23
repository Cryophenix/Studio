import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PROJECT, STUDIO } from '../config.mjs';
import { ensureService, freePort } from './browser.mjs';
import { fileName } from './files.mjs';
import { writeJsonAtomic } from './atomic.mjs';
import { switchAddress } from './look.mjs';
import { LIVE } from './sheets.mjs';
import { shoot } from './shoot.mjs';
import { signalsOf } from './signals.mjs';
import { liveViews } from './views.mjs';

const SIZE = [1280, 720];
const ALL_LOADED = "window.studioArrival?.['all loaded']";
const ASK_EVERY_MS = 25;
const SERVER_MOST_MS = 120000;
const PAGE_MOST_MS = 400000;
const FACTS = 'arrival.json';

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function devServer(port, path) {
  const began = Date.now();
  const child = spawn(process.execPath, [join(STUDIO, 'vite.mjs'), '--port', String(port), '--no-open'], { cwd: PROJECT.root, env: { ...process.env, STUDIO_PROJECT: PROJECT.root }, stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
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
    const [width, height] = options.size ?? SIZE;
    for (const view of liveViews(options.views, { scene: options.scene, isolate: options.isolate })) {
      for (const profile of options.profiles) {
        const address = switchAddress({ ...options, profile: profile === 'plain' ? undefined : profile });
        const sheet = fileName(`${name}-${profile}`, 'arrivals');
        const reply = await shoot({
          kind: 'page', root: PROJECT.root, origin: server.origin, path: LIVE, fragment: [view.hash, address.hash].filter(Boolean).join('&'),
          query: [`node=${view.node}`, address.query, 'stats=1'].filter(Boolean).join('&'),
          views: [{ name: view.name, query: '' }], size: { width, height, dpr: 1 }, ready: signalsOf(ALL_LOADED), failed: null, hide: '', hooks: {}, frameHook: null, clock: null, tolerant: false, keep: false, fresh: true,
          steps: [{ action: 'eval', expression: 'window.studioArrival', save: FACTS }], out, sheet, alone: true,
          browser: { gpu: options.gpu ?? Boolean(PROJECT.config.shots.gpu), headed: Boolean(options.headed), unpaced: false }, timeoutMs: options.timeoutMs ?? PAGE_MOST_MS,
        });
        if (reply.errors.length) throw new Error(reply.errors.join(' | '));
        const marks = JSON.parse(readFileSync(join(out, FACTS), 'utf8'));
        run.views.push({ name: view.name, profile, gpu: reply.gpu?.renderer ?? null, marks });
        log(`${view.name}  ${profile}  ${width}x${height}  ${reply.gpu?.renderer ?? ''}`);
        log(table([['from the navigation', 'time', 'fetched', 'files', 'programs', 'graphics', 'heap', 'longest script since the last', 'slowest frame'], ...Object.entries(marks).map(([mark, facts]) => [mark, ...cells(facts)])]));
      }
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
