import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, rmSync, statSync, truncateSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic } from '../../tools/atomic.mjs';

const WASTE = { share: 0.5, least: 8 * 1024 * 1024 };

const jsonAt = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

export function openStore(folder, name) {
  mkdirSync(folder, { recursive: true });
  const listing = join(folder, `${name}.kept.json`), kept = jsonAt(listing), packOf = (n) => `${name}.${n}.pack`;
  const isWhole = kept && existsSync(join(folder, packOf(kept.number))) && statSync(join(folder, packOf(kept.number))).size >= kept.end;
  let { number, end, entries } = isWhole ? kept : { number: (kept?.number ?? 0) + 1, end: 0, entries: {} };
  const used = new Set();
  let handle = null, changed = !isWhole;

  const append = (bytes) => {
    if (handle === null) {
      const file = join(folder, packOf(number));
      if (existsSync(file)) truncateSync(file, end);
      handle = openSync(file, existsSync(file) ? 'r+' : 'w');
    }
    writeSync(handle, bytes, 0, bytes.byteLength, end);
    const range = [end, bytes.byteLength];
    end += bytes.byteLength;
    return range;
  };

  const compacted = () => {
    const from = openSync(join(folder, packOf(number)), 'r'), old = entries;
    if (handle !== null) closeSync(handle);
    handle = null;
    number++;
    end = 0;
    entries = {};
    for (const [key, entry] of Object.entries(old)) {
      entries[key] = { ...entry, ranges: entry.ranges.map(([at, length]) => {
        const bytes = new Uint8Array(length);
        readSync(from, bytes, 0, length, at);
        return append(bytes);
      }) };
    }
    closeSync(from);
  };

  return {
    get pack() { return packOf(number); },
    get(key, stamp) {
      const entry = entries[key];
      if (entry?.stamp !== stamp) return null;
      used.add(key);
      return entry;
    },
    at: (key) => entries[key],
    read(key, k) {
      const [at, length] = entries[key].ranges[k], bytes = new Uint8Array(length), from = openSync(join(folder, packOf(number)), 'r');
      readSync(from, bytes, 0, length, at);
      closeSync(from);
      return bytes;
    },
    put(key, stamp, blobs, facts) {
      used.add(key);
      changed = true;
      entries[key] = { stamp, ranges: blobs.map(append), facts };
      return entries[key];
    },
    close({ forget = true } = {}) {
      if (forget) for (const key of Object.keys(entries)) if (!used.has(key)) {
        delete entries[key];
        changed = true;
      }
      const live = Object.values(entries).reduce((sum, { ranges }) => sum + ranges.reduce((all, [, length]) => all + length, 0), 0);
      if (end - live > Math.max(WASTE.least, live * WASTE.share)) compacted();
      if (handle !== null) closeSync(handle);
      handle = null;
      if (!changed) return;
      writeAtomic(listing, JSON.stringify({ number, end, entries }));
      for (const file of readdirSync(folder)) if (file.startsWith(`${name}.`) && file.endsWith('.pack') && file !== packOf(number)) rmSync(join(folder, file));
    },
  };
}
