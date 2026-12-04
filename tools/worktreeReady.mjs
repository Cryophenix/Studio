import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MAIN, REPO, ROOT, WORKTREE } from './checkout.mjs';
import { readCommand } from './cli.mjs';

const WORKTREE_READY = {
  name: 'worktree-ready',
  usage: `usage: pnpm worktree-ready [ref] [--verify]
  brings an agent worktree up to a ref (default: the branch the main checkout is on); with --verify it also runs verify
  (the main checkout is verified at every merge, so a builder runs verify once, at the end, when its work is baked).
  The worktree gets no node_modules of its own: it finds the main checkout's hoisted packages by walking up the folders,
  so it must live under the main checkout (.claude/worktrees/).`,
  check: (options) => {
    if (options.args.filter((arg) => arg !== '--verify').length > 1) throw new Error('takes one ref');
    return options;
  },
};

const began = Date.now();
const seconds = () => `${((Date.now() - began) / 1000).toFixed(1)} s`;

function git(args, cwd = REPO) {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { ok: run.status === 0, out: (run.stdout ?? '').trim(), said: `${run.stdout ?? ''}${run.stderr ?? ''}`.trim() };
}

function must(name, args, cwd) {
  const run = git(args, cwd);
  if (!run.ok) {
    console.error(`worktree-ready: ${name} failed\n${run.said}`);
    process.exit(1);
  }
  return run.out;
}

function packagesFound() {
  if (!REPO.startsWith(MAIN) || !existsSync(join(MAIN, 'node_modules', 'three'))) {
    console.error(`worktree-ready: no packages above ${REPO}: run ppnpm install in the main checkout ${MAIN}, and keep worktrees under it`);
    process.exit(1);
  }
  return `packages from ${join(MAIN, 'node_modules')}`;
}

const args = readCommand(WORKTREE_READY).args, verifying = args.includes('--verify'), [argument] = args.filter((arg) => arg !== '--verify');
if (!WORKTREE) {
  console.error('worktree-ready: this is the main checkout; run it inside an agent worktree');
  process.exit(1);
}

const said = [packagesFound()];
const ref = argument ?? must('main branch', ['rev-parse', '--abbrev-ref', 'HEAD'], MAIN);
must(`fast-forward to ${ref}`, ['merge', '--ff-only', ref]);

const statusOf = () => must('status', ['status', '--porcelain']).split('\n').filter(Boolean);
if (!verifying) {
  console.log(said.join('\n'));
  console.log(`ready at ${must('head', ['log', '--oneline', '-1'])} (${seconds()}); not verified: run pnpm verify at the end if your work changes what is baked`);
  process.exit(0);
}
const before = new Set(statusOf());
const verify = spawnSync(process.execPath, [join(ROOT, 'tools', 'verify.mjs')], { cwd: ROOT, encoding: 'utf8' });
const dirtied = statusOf().filter((line) => !before.has(line));
console.log([...said, ...`${verify.stdout}${verify.stderr}`.trim().split('\n').map((line) => `  ${line}`)].join('\n'));
if (dirtied.length) console.log(`the bake changed tracked files, commit or restore them:
${dirtied.join('\n')}`);
console.log(`${verify.status === 0 ? 'ready' : 'NOT READY'} at ${must('head', ['log', '--oneline', '-1'])} (${seconds()})`);
process.exit(verify.status === 0 ? 0 : 1);
