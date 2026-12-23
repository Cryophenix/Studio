import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const IMPORTED = /\b(?:from|import)\s*['"]([^'"\n]+)['"]|\bURL\('(\.[^'\n]+\.wasm)'/g;
const ABSENT = 'absent';

export const contentPrint = (file) => (existsSync(file) ? createHash('sha1').update(readFileSync(file)).digest('hex') : ABSENT);

const printOf = (parts) => parts.reduce((hash, part) => hash.update(part).update('\0'), createHash('sha1')).digest('hex');

export const filesPrint = (files) => printOf(files.map((file) => `${relative(ROOT, file).replaceAll('\\', '/')} ${contentPrint(file)}`));

export function statPrint(file, kept) {
  if (!existsSync(file)) return { print: ABSENT };
  const { size, mtimeMs } = statSync(file), time = Math.round(mtimeMs);
  return kept?.size === size && kept.time === time ? kept : { size, time, print: contentPrint(file) };
}

const codePrints = new Map();
export const codePrint = (file) => {
  if (!codePrints.has(file)) codePrints.set(file, filesPrint(codeFiles(file)));
  return codePrints.get(file);
};

export function packageFile(specifier) {
  const name = specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
  for (let dir = ROOT; ; dir = dirname(dir)) {
    const file = join(dir, 'node_modules', name, 'package.json');
    if (existsSync(file)) return file;
    if (dirname(dir) === dir) return null;
  }
}

export function codeFiles(...entries) {
  const seen = new Set(), waiting = entries.map((entry) => resolve(entry));
  while (waiting.length) {
    const file = waiting.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.m?js$/.test(file) || !existsSync(file)) continue;
    for (const [, module, binary] of readFileSync(file, 'utf8').matchAll(IMPORTED)) {
      const specifier = module ?? binary;
      if (specifier.startsWith('.')) waiting.push(resolve(dirname(file), specifier));
      else if (!specifier.startsWith('node:')) seen.add(packageFile(specifier) ?? specifier);
    }
  }
  return [...seen].sort();
}
