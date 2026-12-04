import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT } from '../config.mjs';

const LFS_POINTER = 'version https://git-lfs.github.com/spec/v1';
const GLB = 0x46546c67;
const MAIN = PROJECT.main;
const LFS_OBJECTS = join(MAIN, '.git', 'lfs', 'objects');

export const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
export const fileName = (words, fallback) => words.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || fallback;

function isPointer(file) {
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

export function checkoutFile(inside, root = PROJECT.root) {
  const own = join(root, inside), fromMain = join(MAIN, inside);
  const found = [own, fromMain].find(wholeFile) ?? storedObject(own) ?? storedObject(fromMain);
  if (!found) throw new Error(`${inside} is neither in ${root} nor in the main checkout ${MAIN} (an LFS pointer whose object git has not fetched does not count)`);
  return found;
}

export function readGlb(file) {
  const bytes = readFileSync(file);
  if (bytes.subarray(0, LFS_POINTER.length).toString('latin1') === LFS_POINTER) throw new Error(`${file} is only an LFS pointer here: the model itself is in the main checkout`);
  if (bytes.readUInt32LE(0) !== GLB) throw new Error(`${file} is not a GLB file`);
  const jsonLength = bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
  const binAt = 20 + jsonLength;
  const bin = binAt < bytes.length ? bytes.subarray(binAt + 8, binAt + 8 + bytes.readUInt32LE(binAt)) : Buffer.alloc(0);
  return { gltf, bin };
}
