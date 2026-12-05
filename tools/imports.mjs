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

const OPENS = { '{': '}', '[': ']', '(': ')' };
const CLOSES = new Set(Object.values(OPENS));

function topLevel(text, at, stops) {
  const parts = [];
  let depth = 0, start = at, i = at;
  for (; i < text.length; i++) {
    const char = text[i];
    if (char === '"' || char === "'" || char === '`') {
      for (i++; i < text.length && text[i] !== char; i++) if (text[i] === '\\') i++;
    } else if (char in OPENS) depth++;
    else if (CLOSES.has(char)) {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && char === ',') {
      parts.push(text.slice(start, i));
      start = i + 1;
    } else if (depth === 0 && stops(text, i)) break;
  }
  parts.push(text.slice(start, i));
  return parts;
}

const statementEnds = (text, i) => {
  if (text[i] === ';') return true;
  if (text[i] !== '\n') return false;
  const before = text.slice(0, i).trimEnd().at(-1), after = text.slice(i).trimStart()[0];
  return before !== ',' && before !== '=' && after !== ',';
};

const beforeDefault = (part) => topLevel(part, 0, (text, i) => text[i] === '=' && text[i + 1] !== '=' && text[i + 1] !== '>')[0].trim();

function boundNames(pattern) {
  const kind = pattern[0];
  if (kind !== '{' && kind !== '[') return /^[A-Za-z_$][\w$]*$/.test(pattern) ? [pattern] : [];
  return topLevel(pattern, 1, () => false).flatMap((element) => {
    let bound = beforeDefault(element).replace(/^\.\.\./, '').trim();
    if (kind === '{') bound = bound.replace(/^[^:{[]*:\s*/, '');
    return bound ? boundNames(bound) : [];
  });
}

const declaredNames = (source, at) => topLevel(source, at, statementEnds).flatMap((declarator) => boundNames(beforeDefault(declarator)));

function exportsOf(file, known) {
  if (known.has(file)) return known.get(file);
  const source = readFileSync(file, 'utf8'), names = new Set();
  for (const [, name] of source.matchAll(/export\s+(?:async\s+)?(?:function\s*\*?|class)\s*([A-Za-z_$][\w$]*)/g)) names.add(name);
  for (const match of source.matchAll(/export\s+(?:const|let|var)\s+/g)) for (const name of declaredNames(source, match.index + match[0].length)) names.add(name);
  for (const [, list] of source.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of list.split(',')) if (part.trim()) names.add(part.trim().split(/\s+as\s+/).pop());
  for (const [, name] of source.matchAll(/export\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s*from/g)) names.add(name);
  if (/export\s*\*\s*from/.test(source)) names.add('*');
  if (/export\s+default\b/.test(source)) names.add('default');
  known.set(file, names);
  return names;
}

export function brokenImports(root, out) {
  const known = new Map(), broken = [];
  for (const file of gitFiles(root, out).filter((name) => /\.(m?js|html)$/.test(name))) {
    for (const match of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      const spec = match[3] ?? match[4] ?? match[5] ?? match[6], [path, query] = spec.split('?'), target = resolve(dirname(file), path), from = relative(root, file);
      if (!existsSync(target)) {
        broken.push(`${from}: no ${spec}`);
        continue;
      }
      if (query !== undefined || !/\.m?js$/.test(target)) continue;
      const names = exportsOf(target, known);
      const wanted = [...(match[2] ?? '').split(',').map((part) => part.trim().split(/\s+as\s+/)[0]).filter(Boolean), ...(match[1] ? ['default'] : [])];
      for (const name of wanted) if (!names.has(name) && !names.has('*')) broken.push(`${from}: ${spec} has no ${name}`);
    }
  }
  return broken;
}
