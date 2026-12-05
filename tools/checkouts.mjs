import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SUBMODULE = 'studio';
const STUDIO_MARK = join('bin', 'studio.mjs');

export function studioOf(root) {
  const paths = spawnSync('git', ['config', '-f', '.gitmodules', '--get-regexp', 'path'], { cwd: root, encoding: 'utf8' }).stdout ?? '';
  const submodule = paths.split('\n').some((line) => line.split(' ')[1] === SUBMODULE);
  return submodule ? { submodule, path: SUBMODULE, folder: join(root, SUBMODULE) } : { submodule, path: '', folder: root };
}

export function parseWorktrees(porcelain) {
  return porcelain.split(/\n\n+/).map((block) => block.trim()).filter(Boolean).map((block) => {
    const fields = Object.fromEntries(block.split('\n').map((line) => {
      const [key, ...rest] = line.split(' ');
      return [key, rest.join(' ') || true];
    }));
    return { path: fields.worktree, head: fields.HEAD ?? null, branch: typeof fields.branch === 'string' ? fields.branch.replace(/^refs\/heads\//, '') : null, bare: Boolean(fields.bare), prunable: Boolean(fields.prunable) };
  });
}

export function worktreesOf(root) {
  const run = spawnSync('git', ['worktree', 'list', '--porcelain'], { cwd: root, encoding: 'utf8' });
  if (run.status !== 0) return [];
  const real = (path) => (existsSync(path) ? realpathSync(path) : resolve(path));
  return parseWorktrees(run.stdout).filter((tree) => !tree.bare && !tree.prunable && existsSync(tree.path)).map((tree) => ({ ...tree, path: real(tree.path) }));
}

export function studioCodeOf(checkout, fallback) {
  for (const folder of [checkout, join(checkout, SUBMODULE)]) if (existsSync(join(folder, STUDIO_MARK)) && existsSync(join(folder, 'tools', 'pageServer.mjs'))) return folder;
  return fallback;
}
