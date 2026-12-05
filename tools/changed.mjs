import { spawnSync } from 'node:child_process';
import { relative, sep } from 'node:path';

const posix = (path) => path.split(sep).join('/');

function lines(cwd, ...args) {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`git ${args.join(' ')}: ${(run.stderr || run.stdout).trim()}`);
  return run.stdout.split('\n').map((line) => line.trim()).filter(Boolean);
}

const filesSince = (cwd, ref) => [...lines(cwd, 'diff', '--name-only', '--relative', ref), ...lines(cwd, 'ls-files', '--others', '--exclude-standard')];

export function changedSince(root, ref, { studio, out }) {
  lines(root, 'rev-parse', '--verify', `${ref}^{commit}`);
  const studioAt = posix(relative(root, studio));
  const outAt = `${posix(relative(root, out))}/`;
  const changed = new Set(filesSince(root, ref));
  if (studioAt && !studioAt.startsWith('..') && changed.has(studioAt)) {
    changed.delete(studioAt);
    const pinned = lines(root, 'ls-tree', ref, studioAt)[0]?.split(/\s+/)[2];
    const inside = pinned ? filesSince(studio, pinned) : lines(studio, 'ls-files');
    for (const file of inside) changed.add(`${studioAt}/${file}`);
  }
  return [...changed].filter((file) => !file.startsWith(outAt)).sort();
}

export const touches = (changes, inputs) => changes.some((file) => inputs.some((input) => (input instanceof RegExp ? input.test(file) : input.endsWith('/') ? file.startsWith(input) : file === input || file.startsWith(`${input}/`))));
