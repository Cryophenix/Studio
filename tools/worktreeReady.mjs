import { spawnSync } from 'node:child_process';
import { cpSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { PROJECT } from '../config.mjs';
import { flag, readCommand } from './cli.mjs';
import { studioOf } from './checkouts.mjs';
import { fillLfsPointers } from './files.mjs';

const WORKTREE_READY = {
  name: 'worktree-ready',
  usage: `usage: studio worktree-ready [ref] [--verify]
  brings any git worktree of the project up to a ref (default: the branch the main checkout is on): fast-forwards it, fills and installs its studio/
  when the Studio is a submodule, fills the files git left as LFS pointers (from the local LFS store, else the server; models stay pointers),
  installs the project's own packages with pnpm when it has a pnpm lockfile and no node_modules,
  when nothing is baked yet, copies the main checkout's baked files and bakes only what differs; with --verify it also runs verify
  (the main checkout is verified at every merge, so a builder runs verify once, at the end, when its work is baked).`,
  flags: [flag('--verify', 'runs verify once ready')],
  check: (options) => {
    if (options.args.length > 1) throw new Error('takes one ref');
    return options;
  },
};

const ROOT = PROJECT.root;
const MAIN = PROJECT.main;
const OTHER_LOCKS = ['package-lock.json', 'yarn.lock', 'bun.lockb', 'bun.lock'];
const MODELS_BAKED = 'models.json';
const began = Date.now();
const seconds = () => `${((Date.now() - began) / 1000).toFixed(1)} s`;

function run(command, args, cwd = ROOT) {
  const done = spawnSync(command, args, { cwd, encoding: 'utf8', env: { ...process.env, STUDIO_PROJECT: ROOT }, maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32' && command === 'pnpm' });
  return { ok: done.status === 0, out: (done.stdout ?? '').trim(), said: `${done.stdout ?? ''}${done.stderr ?? ''}`.trim() };
}

function must(name, command, args, cwd) {
  const done = run(command, args, cwd);
  if (!done.ok) {
    console.error(`worktree-ready: ${name} failed\n${done.said}`);
    process.exit(1);
  }
  return done.out;
}

const git = (name, args, cwd) => must(name, 'git', args, cwd);

const { args: [argument], verify: verifying = false } = readCommand(WORKTREE_READY);
if (!PROJECT.worktree) {
  console.error('worktree-ready: this is the main checkout; run it inside an agent worktree');
  process.exit(1);
}
const said = [];
const ref = argument ?? git('main branch', ['rev-parse', '--abbrev-ref', 'HEAD'], MAIN);
git(`fast-forward to ${ref}`, ['merge', '--ff-only', ref]);
const studio = studioOf(ROOT);
if (studio.submodule) {
  git('fill studio/', ['submodule', 'update', '--init', studio.path]);
  said.push(`studio/ at ${git('studio head', ['log', '--oneline', '-1'], studio.folder)}`);
  must('Studio install', 'pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], studio.folder);
  said.push('Studio packages installed from its lockfile');
}
const models = `${relative(ROOT, join(PROJECT.content, 'assets')).split(sep).join('/')}/`;
const { filled, left, lfs } = fillLfsPointers(ROOT, [models]);
if (filled) said.push(`filled ${filled} files git left as LFS pointers (models under ${models} stay pointers: the Studio reads them from the main checkout)`);
if (left.length) said.push(`${lfs ? 'still LFS pointers, their objects are neither in the local store nor on the server' : 'LFS pointers left as they are, git-lfs is not installed'}: ${left.join(', ')}`);
const otherLock = OTHER_LOCKS.find((file) => existsSync(join(ROOT, file)));
if (existsSync(join(ROOT, 'node_modules'))) said.push('project packages already installed');
else if (existsSync(join(ROOT, 'pnpm-lock.yaml'))) {
  must('project install', 'pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], ROOT);
  said.push('project packages installed from its pnpm lockfile');
} else if (otherLock) said.push(`project packages not installed: the project has ${otherLock}, not a pnpm lockfile, and the Studio installs with pnpm only; install them with the project's own tool`);
const mainBaked = join(MAIN, relative(ROOT, PROJECT.baked));
if (!existsSync(join(PROJECT.baked, MODELS_BAKED))) {
  const copying = Date.now();
  const copied = existsSync(join(mainBaked, MODELS_BAKED));
  if (copied) cpSync(mainBaked, PROJECT.baked, { recursive: true });
  const baking = Date.now();
  must('bake', process.execPath, [join(studio.folder, 'pipeline', 'bake', 'bake.mjs')]);
  const took = (from, to = Date.now()) => `${((to - from) / 1000).toFixed(1)} s`;
  said.push(copied
    ? `copied the main checkout's baked files (${took(copying, baking)}), then baked what this commit changes (${took(baking)})`
    : `baked into ${PROJECT.baked} (${took(baking)}): the main checkout has nothing baked to copy`);
}

const statusOf = () => git('status', ['status', '--porcelain']).split('\n').filter(Boolean);
if (!verifying) {
  console.log(said.join('\n'));
  console.log(`ready at ${git('head', ['log', '--oneline', '-1'])} (${seconds()}); not verified: run studio verify at the end if your work changes what is baked`);
  process.exit(0);
}
const before = new Set(statusOf());
const verify = run(process.execPath, [join(studio.folder, 'tools', 'verify.mjs')]);
const dirtied = statusOf().filter((line) => !before.has(line));
console.log([...said, ...verify.said.split('\n').map((line) => `  ${line}`)].join('\n'));
if (dirtied.length) console.log(`the bake changed tracked files, commit or restore them:
${dirtied.join('\n')}`);
console.log(`${verify.ok ? 'ready' : 'NOT READY'} at ${git('head', ['log', '--oneline', '-1'])} (${seconds()})`);
process.exit(verify.ok ? 0 : 1);
