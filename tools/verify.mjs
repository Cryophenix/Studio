import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { bakeAll } from '../bake/bake.mjs';
import { PROJECT, STUDIO, configProblems, projectFolders } from '../config.mjs';
import { flag, readCommand } from './cli.mjs';
import { brokenImports } from './imports.mjs';
import { checkScenes } from '../scene/disk.mjs';

const VERIFY = {
  name: 'verify',
  usage: 'usage: studio verify [flags]\n  checks the project config, the Claude copies, the imports of the Studio and of the project\'s pages, the scenes and their cameras, bakes, then runs the project\'s own checks (verify in studio.config.mjs); last line verify: ok or what failed',
  flags: [flag('--force', 'bakes every model, changed or not')],
  check: (options) => {
    if (options.args.length) throw new Error(`takes no ${options.args.join(' ')}`);
    return options;
  },
};

const TAIL_LINES = 12;
const SYNCED = join('.claude', 'hooks', 'fill-studio.mjs');
const { force = false } = readCommand(VERIFY);
const failures = [];
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
const tail = (text) => text.trim().split('\n').slice(-TAIL_LINES).map((line) => `    ${line}`).join('\n');
const plain = (text) => (text ?? '').replace(/\x1b\[[0-9;]*m/g, '').trim();
const lastLine = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean).at(-1);

async function step(name, run) {
  const began = Date.now();
  const { ok, said, detail } = await run();
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name.padEnd(9)} ${seconds(Date.now() - began).padStart(7)}  ${said}`);
  if (!ok) {
    if (detail) console.log(detail);
    failures.push(name);
  }
}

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
  const broken = [STUDIO, ...projectFolders()].flatMap((folder) => brokenImports(folder, PROJECT.out).map((line) => `${relative(PROJECT.root, folder) || '.'}/${line}`));
  return { ok: !broken.length, said: broken.length ? `${broken.length} broken` : 'every import resolves', detail: broken.map((line) => `    ${line}`).join('\n') };
}

function scenes() {
  const { problems, warnings, counts } = checkScenes();
  const nodes = counts.reduce((sum, count) => sum + count.nodes, 0), cameras = counts.reduce((sum, count) => sum + count.cameras, 0);
  return { ok: !problems.length, said: problems.length ? `${problems.length} problems (studio scene check)` : `${counts.length} scenes, ${nodes} nodes, ${cameras} cameras${warnings.length ? `, ${warnings.length} warnings (studio scene check)` : ''}`, detail: problems.map((line) => `    ${line}`).join('\n') };
}

async function bake() {
  const { failures: failed, remade, said } = await bakeAll(() => {}, { force });
  return { ok: !failed.length, said: [remade?.length ? `remade ${remade.length} models` : 'no model changed', said, failed.length && `${failed.length} failed`].filter(Boolean).join('; '), detail: failed.map((failure) => `    ${failure}`).join('\n') };
}

const projectCheck = (command) => () => finished(spawnSync(command, { cwd: PROJECT.root, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));

const began = Date.now();
await step('config', config);
if (PROJECT.root !== STUDIO && existsSync(join(PROJECT.root, SYNCED))) await step('claude', claude);
await step('imports', imports);
await step('scenes', scenes);
await step('bake', bake);
for (const command of PROJECT.config.verify) await step(command, projectCheck(command));
console.log(failures.length ? `verify: FAILED ${failures.join(', ')} (${seconds(Date.now() - began)})` : `verify: ok (${seconds(Date.now() - began)})`);
process.exit(failures.length ? 1 : 0);
