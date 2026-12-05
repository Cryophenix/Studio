import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT } from '../config.mjs';

const LFS_POINTER = 'version https://git-lfs.github.com/spec/v1';
const LFS_BATCH = 100;
const MAIN = PROJECT.main;
const LFS_OBJECTS = join(MAIN, '.git', 'lfs', 'objects');

export const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
export const fileName = (words, fallback) => words.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || fallback;

export function isPointer(file) {
  const head = Buffer.alloc(LFS_POINTER.length);
  const fd = openSync(file, 'r');
  try {
    readSync(fd, head, 0, head.length, 0);
  } finally {
    closeSync(fd);
  }
  return head.toString('latin1') === LFS_POINTER;
}

export const wholeFile = (file) => existsSync(file) && !isPointer(file);

export function storedObject(pointer) {
  if (!existsSync(pointer) || !isPointer(pointer)) return null;
  const oid = /^oid sha256:([0-9a-f]{64})$/m.exec(readFileSync(pointer, 'latin1'))?.[1];
  const stored = oid && join(LFS_OBJECTS, oid.slice(0, 2), oid.slice(2, 4), oid);
  return stored && existsSync(stored) ? stored : null;
}

function lfsPointers(root, kept) {
  const listed = spawnSync('git', ['ls-files', '-z', '--', ':(attr:filter=lfs)'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return (listed.stdout ?? '').split('\0').filter((file) => file && !kept.some((folder) => file.startsWith(folder)) && existsSync(join(root, file)) && isPointer(join(root, file)));
}

export function fillLfsPointers(root, kept = []) {
  const pointers = lfsPointers(root, kept);
  if (!pointers.length) return { filled: 0, left: [], lfs: true };
  const lfs = (args) => spawnSync('git', ['lfs', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (lfs(['version']).status !== 0) return { filled: 0, left: pointers, lfs: false };
  for (let at = 0; at < pointers.length; at += LFS_BATCH) lfs(['checkout', '--', ...pointers.slice(at, at + LFS_BATCH)]);
  const unfetched = lfsPointers(root, kept);
  for (let at = 0; at < unfetched.length; at += LFS_BATCH) lfs(['pull', '--include', unfetched.slice(at, at + LFS_BATCH).join(',')]);
  const left = lfsPointers(root, kept);
  return { filled: pointers.length - left.length, left, lfs: true };
}

export function checkoutFile(inside, root = PROJECT.root) {
  const own = join(root, inside), fromMain = join(MAIN, inside);
  const found = [own, fromMain].find(wholeFile) ?? storedObject(own) ?? storedObject(fromMain);
  if (!found) throw new Error(`${inside} is neither in ${root} nor in the main checkout ${MAIN} (an LFS pointer whose object git has not fetched does not count)`);
  return found;
}
