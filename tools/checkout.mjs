import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO = resolve(ROOT, '..');
export const DESIGN = join(REPO, 'design');
export const BAKED = join(ROOT, 'baked');
export const SHOTS = join(ROOT, 'shots');
const gitPath = (flag) => resolve(REPO, spawnSync('git', ['rev-parse', '--path-format=absolute', flag], { cwd: REPO, encoding: 'utf8' }).stdout.trim());
export const MAIN = dirname(gitPath('--git-common-dir'));
export const WORKTREE = gitPath('--git-dir') !== gitPath('--git-common-dir');
export const MAIN_DESIGN = join(MAIN, 'design');
export const SOURCES = join(MAIN_DESIGN, 'assets', 'source');
