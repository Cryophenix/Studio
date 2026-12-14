import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { hasSkeleton } from './counts.js';
import { modelFiles } from './pictures.mjs';

const MAGIC = 0x46546c67;
const HEAD = 20;

const read = new Map();

function kindOf(file) {
  const handle = openSync(file, 'r');
  try {
    const head = Buffer.alloc(HEAD);
    if (readSync(handle, head, 0, HEAD, 0) < HEAD || head.readUInt32LE(0) !== MAGIC) return null;
    const text = Buffer.alloc(head.readUInt32LE(12));
    if (readSync(handle, text, 0, text.length, HEAD) < text.length) return null;
    const json = JSON.parse(text.toString('utf8'));
    return [Number(hasSkeleton(json)), json.animations?.length ?? 0];
  } catch {
    return null;
  } finally {
    closeSync(handle);
  }
}

export function modelKinds(paths) {
  const kinds = {};
  for (const path of modelFiles(paths)) {
    const file = join(paths.root, path), { size, mtimeMs } = statSync(file), stamp = `${size}|${mtimeMs}`;
    if (read.get(file)?.stamp !== stamp) read.set(file, { stamp, kind: kindOf(file) });
    const { kind } = read.get(file);
    if (kind) kinds[path] = kind;
  }
  return kinds;
}
