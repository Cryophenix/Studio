#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readCommand } from './cli.mjs';

readCommand({
  name: 'update',
  usage: 'usage: node studio/bin/studio.mjs update\n  moves studio/ to the newest pushed Studio main, installs its packages, syncs the Claude copies when the project has them, runs verify; commits the new pointer when verify passes, puts the old one back when it fails',
});

const ROOT = process.env.STUDIO_PROJECT ?? process.cwd();
const STUDIO = join(ROOT, 'studio');
const CLAUDE_COPIES = ['.claude/agents', '.claude/skills', '.claude/hooks/fill-studio.mjs'];
const WINDOWS = process.platform === 'win32';

function run(command, args, cwd, { quiet = false } = {}) {
  const done = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: quiet ? 'pipe' : 'inherit', shell: WINDOWS && command === 'pnpm' });
  if (done.error) throw done.error;
  return { ok: done.status === 0, out: (done.stdout ?? '').trim(), err: (done.stderr ?? '').trim() };
}

function git(args, cwd) {
  const done = run('git', args, cwd, { quiet: true });
  if (!done.ok) throw new Error(`git ${args.join(' ')}: ${done.err}`);
  return done.out;
}

const studioCli = (args) => run(process.execPath, [join(STUDIO, 'bin', 'studio.mjs'), ...args], ROOT).ok;

function moveTo(commit) {
  git(['checkout', '--quiet', '--detach', commit], STUDIO);
  return run('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], STUDIO).ok;
}

function main() {
  if (!existsSync(join(STUDIO, '.git'))) throw new Error(`${ROOT} holds no studio/ submodule: update runs in a project`);
  if (git(['status', '--porcelain'], STUDIO)) throw new Error('studio/ has uncommitted changes: commit them on a branch named after the fix or drop them first');
  const copies = CLAUDE_COPIES.filter((path) => existsSync(join(ROOT, path)));
  const synced = existsSync(join(ROOT, '.claude', 'hooks', 'fill-studio.mjs'));
  if (copies.length && git(['status', '--porcelain', '--', ...copies], ROOT)) throw new Error(`uncommitted changes in ${copies.join(', ')}: commit them first`);
  const before = git(['rev-parse', 'HEAD'], STUDIO);
  git(['fetch', '--quiet', 'origin', 'main'], STUDIO);
  const after = git(['rev-parse', 'FETCH_HEAD'], STUDIO);
  if (after === before) {
    console.log(`update: studio/ is already at the newest Studio main (${before.slice(0, 7)})`);
    return 0;
  }
  const subject = git(['log', '-1', '--format=%s', after], STUDIO);
  console.log(`update: studio/ ${before.slice(0, 7)} -> ${after.slice(0, 7)} ${subject}`);
  const failed = !moveTo(after) ? 'pnpm install' : synced && !studioCli(['claude', 'sync']) ? 'claude sync' : !studioCli(['verify']) ? 'verify' : null;
  if (failed) {
    const tracked = copies.length ? git(['ls-files', '--', ...copies], ROOT).split('\n').filter(Boolean) : [];
    if (tracked.length) git(['checkout', 'HEAD', '--', ...tracked], ROOT);
    if (synced) git(['clean', '--quiet', '-f', '--', ...CLAUDE_COPIES], ROOT);
    const restored = moveTo(before) ? '' : ` (its pnpm install failed: run pnpm --dir studio install)`;
    console.log(`update: ${failed} failed on Studio ${after.slice(0, 7)}; studio/ is back at ${before.slice(0, 7)}${restored}, nothing committed`);
    return 1;
  }
  const paths = ['studio', ...CLAUDE_COPIES.filter((path) => existsSync(join(ROOT, path)))];
  git(['add', '--', ...paths], ROOT);
  git(['commit', '--quiet', '-m', `Studio: update to ${after.slice(0, 7)} (${subject})`, '--', ...paths], ROOT);
  console.log(`update: committed studio/ at ${after.slice(0, 7)}${synced ? ' with the synced Claude copies' : ''}`);
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(`update: ${error.message}`);
  process.exitCode = 1;
}
