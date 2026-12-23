import { fork, spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { allJobs, defaultJobs, jobsFlag } from '../pipeline/bake/pool.mjs';
import { PROJECT, STUDIO, configProblems, projectFolders } from '../config.mjs';
import { changedSince, touches } from './changed.mjs';
import { flag, readCommand } from './cli.mjs';

const posix = (path) => path.split(sep).join('/');
import { brokenImports } from './imports.mjs';
import { checkScenes } from '../engine/scene/disk.mjs';
import { loadEveryPlace } from '../engine/scene/pageload.mjs';
import { checkCharacters } from '../pipeline/rig/characters.mjs';
import { shaderPatchStep } from './shaderPatches.mjs';
import { threadPool } from './threads.mjs';
import { vfxStep } from './vfxProject.mjs';

const VERIFY = {
  name: 'verify',
  usage: 'usage: studio verify [flags]\n  runs the project\'s own preparation (prepare in studio.config.mjs) and stops there if it fails, then checks the project config, the Claude copies, the imports of the Studio and of the project\'s pages, the scenes and their cameras, the shader patches, every character against the Studio skeleton, bakes, then runs the project\'s own checks (verify in studio.config.mjs); last line verify: ok or what failed',
  flags: [
    flag('--force', 'bakes every model, changed or not'),
    jobsFlag(),
    flag('--changed <git ref>', 'runs only the checks whose inputs changed since that commit (committed, staged, unstaged and new files); a project check or preparation written as a plain command runs on any change, one written { run, inputs } only when its inputs changed'),
  ],
  check: (options) => {
    if (options.args.length) throw new Error(`takes no ${options.args.join(' ')}`);
    return options;
  },
};

const TAIL_LINES = 12;
const BAKE = join(STUDIO, 'pipeline', 'bake', 'bake.mjs');
const SYNCED = join('.claude', 'hooks', 'fill-studio.mjs');
const { force = false, jobs = null, changed: since } = readCommand(VERIFY);
const failures = [];
const changesNow = () => {
  if (since === undefined) return null;
  try {
    return changedSince(PROJECT.root, since, { studio: STUDIO, out: PROJECT.out });
  } catch (error) {
    console.error(`verify: --changed ${since}: ${error.message}`);
    process.exit(1);
  }
};
let changes = changesNow();
const contentOf = (folder) => posix(relative(PROJECT.root, join(PROJECT.content, folder)));
const studioPart = (folder) => posix(relative(PROJECT.root, join(STUDIO, folder)));
const projectParts = (folders) => folders.filter(Boolean).map((folder) => `${posix(relative(PROJECT.root, folder))}/`);
const placesModule = PROJECT.places ? [posix(relative(PROJECT.root, PROJECT.places))] : [];
const INPUTS = {
  config: ['studio.config.mjs', studioPart('config.mjs'), studioPart('engine/render/'), studioPart('engine/scene/fx/'), contentOf('slots.json'), contentOf('geometry.json'), ...projectParts([PROJECT.effects, PROJECT.features, PROJECT.profiles])],
  shaders: [studioPart('engine/scene/'), studioPart('engine/render/'), studioPart('engine/models/'), studioPart('tools/shaderPatches.mjs'), contentOf('scenes/'), contentOf('materials/'), ...projectParts([PROJECT.effects]), ...placesModule],
  claude: ['.claude/', studioPart('claude/')],
  vfx: [studioPart('engine/vfx/'), studioPart('tools/vfxProject.mjs'), 'studio.config.mjs', ...projectParts([PROJECT.vfx])],
  imports: [/\.(m?js|html)$/],
  scenes: [contentOf('scenes/'), contentOf('views/'), contentOf('catalogue/'), studioPart('engine/scene/'), ...placesModule],
  loader: [contentOf('scenes/'), contentOf('slots.json'), contentOf('materials/'), studioPart('engine/scene/'), studioPart('engine/models/'), studioPart('engine/render/'), studioPart('engine/catalogue/'), ...projectParts([PROJECT.effects]), ...placesModule, ...(PROJECT.props ? [posix(relative(PROJECT.root, PROJECT.props))] : [])],
  rig: [/\.glb$/i, contentOf('assets/'), contentOf('kit/'), studioPart('pipeline/rig/'), studioPart('pipeline/export/'), 'studio.config.mjs', ...projectParts([PROJECT.benchFolder])],
  bake: [...['assets/', 'catalogue/', 'regions/', 'composed/', 'materials/', 'compressed/', 'pictures/', 'plants/', 'kit/', 'scenes/', 'lod.json', 'geometry.json', 'words.json'].map(contentOf), studioPart('pipeline/bake/'), studioPart('pipeline/world/'), studioPart('engine/world/format.js'), studioPart('pipeline/export/'), studioPart('made/'), studioPart('engine/models/regionWords.js'), studioPart('engine/scene/fx/'), ...projectParts([PROJECT.makers, PROJECT.effects]), ...placesModule],
};
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
const tail = (text) => text.trim().split('\n').slice(-TAIL_LINES).map((line) => `    ${line}`).join('\n');
const plain = (text) => (text ?? '').replace(/\x1b\[[0-9;]*m/g, '').trim();
const lastLine = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean).at(-1);

async function timed(run) {
  const began = Date.now(), result = await run();
  return { ...result, took: Date.now() - began };
}

const started = (name, run, inputs = INPUTS[name]) => ({ name, running: changes && !touches(changes, inputs) ? null : timed(run) });

async function told({ name, running }) {
  if (!running) {
    console.log(`skip  ${name.padEnd(9)} ${'-'.padStart(7)}  nothing it reads changed since ${since}`);
    return;
  }
  const { ok, said, detail, warnings, took } = await running;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name.padEnd(9)} ${seconds(took).padStart(7)}  ${said}`);
  if (warnings) console.log(warnings);
  if (!ok) {
    if (detail) console.log(detail);
    failures.push(name);
  }
}

const step = (name, run, inputs) => told(started(name, run, inputs));

async function config() {
  const problems = await configProblems(PROJECT.root);
  return { ok: !problems.length, said: problems.length ? `${problems.length} problems` : `${relative(process.cwd(), PROJECT.root) || '.'}: every key known, every folder there`, detail: problems.map((line) => `    ${line}`).join('\n') };
}

function finished(run) {
  const out = plain(run.stdout), said = plain(run.stderr);
  return { ok: run.status === 0, said: lastLine(out) ?? lastLine(said) ?? '', detail: tail(`${out}\n${said}`) };
}

function claude() {
  return finished(spawnSync(process.execPath, [join(STUDIO, 'tools', 'claudeSync.mjs'), '--check'], { cwd: PROJECT.root, env: { ...process.env, STUDIO_PROJECT: PROJECT.root }, encoding: 'utf8' }));
}

function imports() {
  const mounted = Object.entries(PROJECT.config.pages).filter(([, page]) => page.mounted).map(([name]) => PROJECT.pageFolders[name]);
  const broken = [STUDIO, ...projectFolders().filter((folder) => !mounted.includes(folder))].flatMap((folder) => brokenImports(folder, PROJECT.out).map((line) => `${relative(PROJECT.root, folder) || '.'}/${line}`));
  return { ok: !broken.length, said: broken.length ? `${broken.length} broken` : 'every import resolves', detail: broken.map((line) => `    ${line}`).join('\n') };
}

async function scenes() {
  const { problems, warnings, counts } = checkScenes(), pool = threadPool(1), own = await pool.run(new URL('../engine/scene/places.mjs', import.meta.url), 'checkPlaceGeometry').finally(pool.close);
  problems.push(...own.problems);
  warnings.push(...own.warnings);
  const nodes = counts.reduce((sum, count) => sum + count.nodes, 0), cameras = counts.reduce((sum, count) => sum + count.cameras, 0);
  return { ok: !problems.length, said: problems.length ? `${problems.length} problems (studio scene check)` : `${counts.length} scenes, ${nodes} nodes, ${cameras} cameras${warnings.length ? `, ${warnings.length} warnings (studio scene check)` : ''}`, detail: problems.map((line) => `    ${line}`).join('\n') };
}

async function loader() {
  const { problems, places, importMs, loadMs } = await loadEveryPlace();
  const cost = `code ${Math.round(importMs)} ms, places ${Math.round(loadMs)} ms`;
  return { ok: !problems.length, said: problems.length ? `${problems.length} problems in the page's node loader` : `${places} places loaded through the page's node loader, ${cost}`, detail: problems.map((line) => `    ${line}`).join('\n') };
}

const FORBID_SHOWN = 20;

function forbid() {
  const patterns = PROJECT.config.forbid;
  if (!patterns.length) return { ok: true, said: 'no forbidden text named (forbid in studio.config.mjs)' };
  const run = spawnSync('git', ['grep', '-n', '-I', '--untracked', '-E', ...patterns.flatMap((pattern) => ['-e', pattern])], { cwd: PROJECT.root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status === 1) return { ok: true, said: `none of ${patterns.length} forbidden patterns in the files git tracks or would add` };
  if (run.status !== 0) return { ok: false, said: 'git grep failed', detail: tail(plain(run.stderr)) };
  const found = plain(run.stdout).split('\n').filter(Boolean);
  return { ok: false, said: `${found.length} lines hold forbidden text (forbid in studio.config.mjs)`, detail: found.slice(0, FORBID_SHOWN).map((line) => `    ${line}`).join('\n') };
}

function rig() {
  const { results, unfetched, broken, guarded } = checkCharacters(PROJECT);
  const failed = results.filter((result) => result.faults.length);
  const warned = results.flatMap(({ file, warnings = [] }) => warnings.map((warning) => `    ${file}: warning: ${warning}`));
  const ms = results.reduce((sum, result) => sum + result.ms, 0);
  const fetched = unfetched.length ? `, ${unfetched.length} not fetched here` : '';
  const characters = failed.length ? `${failed.length} of ${results.length} characters off the Studio skeleton (studio rig check)` : `${results.length} characters on the Studio skeleton, ${Math.round(ms / Math.max(1, results.length))} ms each${fetched}`;
  const pointers = guarded.pointers ? `, ${guarded.pointers} LFS pointers skipped (not GLBs until fetched)` : '';
  const others = `indices of ${guarded.glbs} other tracked GLBs${pointers}`;
  return {
    ok: !failed.length && !broken.length,
    said: `${broken.length ? `${characters}; ${others}: ${broken.length} faults` : `${characters}; ${others} sound`}${warned.length ? `; ${warned.length} clips keyed mostly between samples` : ''}`,
    warnings: warned.join('\n'),
    detail: [...failed.flatMap(({ file, faults }) => faults.map((fault) => `    ${file}: ${fault}`)), ...broken.map((fault) => `    ${fault}`)].join('\n'),
  };
}

const bakeRun = () => new Promise((done) => {
  const waits = goingOn.some(Boolean), child = fork(BAKE, ['--jobs', String(jobs ?? (waits ? defaultJobs() : allJobs())),...(waits ? ['--beside'] : []), ...(force ? ['--force'] : [])], { cwd: PROJECT.root, env: { ...process.env, STUDIO_PROJECT: PROJECT.root }, silent: true });
  let result = null, errors = '';
  child.stdout.resume();
  child.stderr.on('data', (text) => { errors += text; });
  child.on('message', (message) => {
    if (message.waiting) console.log(message.waiting);
    else result = message;
  });
  if (waits) Promise.all(goingOn.map((one) => one?.running)).then(() => child.connected && child.send('prepared'));
  child.on('close', (code, signal) => done(result ?? { failures: [`the bake stopped (${signal ?? `exit ${code}`})`, ...plain(errors).split('\n').slice(-TAIL_LINES)], remade: [], said: '' }));
});

async function bake() {
  const { failures: failed, remade, said } = await bakeRun();
  return { ok: !failed.length, said: [remade?.length ? `remade ${remade.length} models` : 'no model changed', said, failed.length && `${failed.length} failed`].filter(Boolean).join('; '), detail: failed.map((failure) => `    ${failure}`).join('\n') };
}

const projectCheck = (command, ready = null, begin = null) => () => new Promise((done) => {
  const child = spawn(command, { cwd: PROJECT.root, shell: true }), said = ['', ''];
  [child.stdout, child.stderr].forEach((stream, k) => stream.setEncoding('utf8').on('data', (text) => {
    said[k] += text;
    if (ready && said[0].split('\n').includes(ready)) begin();
  }));
  child.on('error', (error) => done(finished({ status: 1, stdout: said[0], stderr: `${said[1]}${error.message}` })));
  child.on('close', (status) => done(finished({ status, stdout: said[0], stderr: said[1] })));
});

const projectStep = (one) => {
  const { run, inputs = [/./], ready } = typeof one === 'string' ? { run: one } : one, { promise: begun, resolve: begin } = Promise.withResolvers();
  return { ...started(run, projectCheck(run, ready, begin), inputs), begun };
};

async function prepared(one) {
  const isOver = one.running ? await Promise.race([one.begun.then(() => false), one.running.then(() => true)]) : true;
  if (isOver) await told(one);
  return isOver ? null : one;
}

function finish() {
  console.log(failures.length ? `verify: FAILED ${failures.join(', ')} (${seconds(Date.now() - began)})` : `verify: ok (${seconds(Date.now() - began)})`);
  process.exit(failures.length ? 1 : 0);
}

const began = Date.now();
if (changes) console.log(`changed since ${since}: ${changes.length ? `${changes.length} files` : 'nothing'}`);
const goingOn = [];
for (const one of PROJECT.config.prepare) goingOn.push(await prepared(projectStep(one)));
if (failures.length) finish();
if (PROJECT.config.prepare.length) changes = changesNow();
const baking = started('bake', bake), beside = new Map(PROJECT.config.verify.filter((one) => one.beside).map((one) => [one, projectStep(one)]));
await step('config', config);
await step('forbid', forbid, [/./]);
if (PROJECT.root !== STUDIO && existsSync(join(PROJECT.root, SYNCED))) await step('claude', claude);
await step('imports', imports);
await step('scenes', scenes);
if (!failures.includes('scenes')) await step('loader', loader);
await step('shaders', shaderPatchStep);
if (PROJECT.vfx) await step('vfx', vfxStep);
await step('rig', rig);
await told(baking);
for (const one of PROJECT.config.verify) await told(beside.get(one) ?? projectStep(one));
for (const one of goingOn.filter(Boolean)) await told(one);
finish();
