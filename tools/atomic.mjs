import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const HELD = ['EPERM', 'EBUSY', 'EACCES'];
const TRIES = 40;
const PAUSE_MS = 50;
const ASIDE = '.aside';
const pause = new Int32Array(new SharedArrayBuffer(4));

export const temporaryName = (file) => `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
const asideName = (file) => `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}${ASIDE}`;

function persist(work) {
  for (let tried = 1; ; tried++) {
    try {
      return work();
    } catch (error) {
      if (tried >= TRIES || !HELD.includes(error.code)) throw error;
      Atomics.wait(pause, 0, 0, PAUSE_MS);
    }
  }
}

function forget(file) {
  try {
    rmSync(file, { force: true });
  } catch {}
}

export function replaceWith(temporary, file) {
  try {
    renameSync(temporary, file);
    return;
  } catch (error) {
    if (!HELD.includes(error.code)) {
      forget(temporary);
      throw error;
    }
  }
  const aside = asideName(file);
  try {
    if (existsSync(file)) persist(() => renameSync(file, aside));
    persist(() => renameSync(temporary, file));
  } catch (error) {
    if (!existsSync(file) && existsSync(aside)) renameSync(aside, file);
    forget(temporary);
    throw error;
  }
  forget(aside);
}

export function sweepAside(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir).filter((each) => each.endsWith(ASIDE))) forget(join(dir, name));
}

function holds(file, data) {
  const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  try {
    return statSync(file).size === bytes.length && readFileSync(file).equals(bytes);
  } catch {
    return false;
  }
}

export function writeAtomic(file, data) {
  if (holds(file, data)) return;
  const temporary = temporaryName(file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(temporary, data);
  replaceWith(temporary, file);
}

export const writeJsonAtomic = (file, value) => writeAtomic(file, `${JSON.stringify(value, null, 2)}\n`);

export function readJsonFiles(dir, names) {
  const read = {}, unreadable = [];
  for (const name of names) {
    try {
      read[name.slice(0, -5)] = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    } catch (error) {
      unreadable.push({ file: name, error: error.message });
    }
  }
  return { read, unreadable };
}
