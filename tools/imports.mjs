import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const SKIPPED = ['node_modules', '.claude'];
const IMPORT = /import\s*(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\})?\s*(?:\*\s+as\s+\w+\s*)?from\s*['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)|src=["'](\.{1,2}\/[^"']+)["']|import\s*['"](\.{1,2}\/[^'"]+)['"]/g;

function gitFiles(folder, out) {
  const run = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: folder, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`${folder} is not in a git checkout: the import check reads git's list of files (${run.stderr.trim()})`);
  const inOut = (file) => file === out || file.startsWith(`${out}${sep}`);
  return [...new Set(run.stdout.split('\0').filter(Boolean))]
    .filter((path) => !path.split('/').some((part) => SKIPPED.includes(part)))
    .map((path) => join(folder, path))
    .filter((file) => !inOut(file) && existsSync(file));
}

function exportsOf(file, known) {
  if (known.has(file)) return known.get(file);
  const source = readFileSync(file, 'utf8'), names = new Set();
  for (const [, name] of source.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z0-9_$]+)/g)) names.add(name);
  for (const [, list] of source.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of list.split(',')) names.add(part.trim().split(/\s+as\s+/).pop());
  if (/export\s+\*\s+from/.test(source)) names.add('*');
  if (/export\s+default/.test(source)) names.add('default');
  known.set(file, names);
  return names;
}

export function brokenImports(root, out) {
  const known = new Map(), broken = [];
  for (const file of gitFiles(root, out).filter((name) => /\.(m?js|html)$/.test(name))) {
    for (const match of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      const spec = match[3] ?? match[4] ?? match[5] ?? match[6], target = resolve(dirname(file), spec), from = relative(root, file);
      if (!existsSync(target)) {
        broken.push(`${from}: no ${spec}`);
        continue;
      }
      if (!/\.m?js$/.test(target)) continue;
      const names = exportsOf(target, known);
      const wanted = [...(match[2] ?? '').split(',').map((part) => part.trim().split(/\s+as\s+/)[0]).filter(Boolean), ...(match[1] ? ['default'] : [])];
      for (const name of wanted) if (!names.has(name) && !names.has('*')) broken.push(`${from}: ${spec} has no ${name}`);
    }
  }
  return broken;
}
