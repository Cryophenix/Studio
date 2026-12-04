import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT } from '../config.mjs';
import { readCommand } from './cli.mjs';
import { studioOf } from './checkouts.mjs';

const WORKTREE_READY = {
  name: 'worktree-ready',
  usage: `usage: studio worktree-ready [ref] [--verify]
  brings an agent worktree up to a ref (default: the branch the main checkout is on): fast-forwards it, fills and installs its studio/
  when the Studio is a submodule, bakes when nothing is baked yet; with --verify it also runs verify
  (the main checkout is verified at every merge, so a builder runs verify once, at the end, when its work is baked).
  The project's own packages come from the main checkout's node_modules, found by walking up the folders,
  so the worktree must live under the main checkout (.claude/worktrees/).`,
  check: (options) => {
    if (options.args.filter((arg) => arg !== '--verify').length > 1) throw new Error('takes one ref');
    return options;
  },
};

const ROOT = PROJECT.root;
const MAIN = PROJECT.main;
const began = Date.now();
const seconds = () => `${((Date.now() - began) / 1000).toFixed(1)} s`;

function run(command, args, cwd = ROOT) {
  const done = spawnSync(command, args, { cwd, encoding: 'utf8', env: { ...process.env, STUDIO_PROJECT: ROOT }, maxBuffer: 64 * 1024 * 1024 });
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

const args = readCommand(WORKTREE_READY).args, verifying = args.includes('--verify'), [argument] = args.filter((arg) => arg !== '--verify');
if (!PROJECT.worktree) {
  console.error('worktree-ready: this is the main checkout; run it inside an agent worktree');
  process.exit(1);
}
if (!ROOT.startsWith(MAIN)) {
  console.error(`worktree-ready: ${ROOT} is not under the main checkout ${MAIN}: keep worktrees under it so they find its packages`);
  process.exit(1);
}

const said = [];
const ref = argument ?? git('main branch', ['rev-parse', '--abbrev-ref', 'HEAD'], MAIN);
git(`fast-forward to ${ref}`, ['merge', '--ff-only', ref]);
const studio = studioOf(ROOT);
if (studio.submodule) {
  git('fill studio/', ['submodule', 'update', '--init', studio.path]);
  said.push(`studio/ at ${git('studio head', ['log', '--oneline', '-1'], studio.folder)}`);
  if (!existsSync(join(studio.folder, 'node_modules'))) {
    must('Studio install', 'pnpm', ['--dir', studio.folder, 'install', '--frozen-lockfile']);
    said.push('Studio packages installed');
  }
}
if (!existsSync(join(PROJECT.baked, 'models.json'))) {
  must('bake', process.execPath, [join(studio.folder, 'bake', 'bake.mjs')]);
  said.push(`baked into ${PROJECT.baked}`);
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
