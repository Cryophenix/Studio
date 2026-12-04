import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const SKIPPED = ['node_modules', '.git', '.studio', 'baked', 'shots', 'pictures'];
const IMPORT = /import\s*(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\})?\s*(?:\*\s+as\s+\w+\s*)?from\s*['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)|src=["'](\.{1,2}\/[^"']+)["']|import\s*['"](\.{1,2}\/[^'"]+)['"]/g;

const walk = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? (SKIPPED.includes(entry.name) ? [] : walk(join(folder, entry.name))) : [join(folder, entry.name)]));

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

export function brokenImports(root) {
  const known = new Map(), broken = [];
  for (const file of walk(root).filter((name) => /\.(m?js|html)$/.test(name))) {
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
