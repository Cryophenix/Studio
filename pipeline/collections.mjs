import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { writeJsonAtomic } from '../tools/atomic.mjs';
import { KINDS, changed, collectionProblems } from '../engine/shared/collectionRules.js';

const fileOf = (paths, kind) => join(paths.content, 'collections', `${kind}.json`);

function readKind(paths, kind) {
  const file = fileOf(paths, kind);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

export const readCollections = (paths) => Object.fromEntries(KINDS.map((kind) => [kind, readKind(paths, kind)]));

function writeKind(paths, kind, collections) {
  const file = fileOf(paths, kind), ids = Object.keys(collections).sort();
  if (!ids.length) return rmSync(file, { force: true });
  mkdirSync(join(paths.content, 'collections'), { recursive: true });
  writeJsonAtomic(file, Object.fromEntries(ids.map((id) => [id, collections[id]])));
}

export function changeCollection(paths, { kind, id, drop = false, ...change }) {
  if (!KINDS.includes(kind)) throw new Error(`no kind "${kind}": ${KINDS.join(', ')}`);
  const collections = readKind(paths, kind);
  if (drop) {
    if (!collections[id]) throw new Error(`no ${kind} collection "${id}"`);
    delete collections[id];
  } else {
    const next = changed(collections[id], change);
    const problems = collectionProblems(kind, id, next);
    if (problems.length) throw new Error(problems.join('; '));
    collections[id] = next;
  }
  writeKind(paths, kind, collections);
  return readCollections(paths);
}

export function collectionsProblems(paths) {
  const problems = [];
  for (const kind of KINDS) {
    let collections;
    try {
      collections = readKind(paths, kind);
    } catch (error) {
      problems.push(`collections/${kind}.json: ${error.message}`);
      continue;
    }
    for (const [id, collection] of Object.entries(collections)) problems.push(...collectionProblems(kind, id, collection).map((problem) => `collections/${kind}.json, ${id}: ${problem}`));
  }
  return problems;
}
