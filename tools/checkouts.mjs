import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const SUBMODULE = 'studio';

export function studioOf(root) {
  const paths = spawnSync('git', ['config', '-f', '.gitmodules', '--get-regexp', 'path'], { cwd: root, encoding: 'utf8' }).stdout ?? '';
  const submodule = paths.split('\n').some((line) => line.split(' ')[1] === SUBMODULE);
  return submodule ? { submodule, path: SUBMODULE, folder: join(root, SUBMODULE) } : { submodule, path: '', folder: root };
}
