import { existsSync, globSync, readFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import { isLfsPointer } from '../catalogue/files.mjs';
import { brokenIndices, glbJsonOf, openGlb } from '../export/glb.mjs';
import { checkRig } from './check.js';

const SOURCES = [
  { folder: 'assets', pattern: '*.glb', rigged: (json) => Boolean(json.skins?.length || json.animations?.length) },
  { folder: 'kit', pattern: '**/*.glb', rigged: (json) => (json.nodes ?? []).some((node) => node.name === 'Hips') },
];

const ALL_MODELS = ['assets', 'kit'];
const posix = (path) => path.split(sep).join('/');

function fetchedCopy(paths, inContent) {
  return [join(paths.content, inContent), join(paths.mainContent, inContent)].find((file) => existsSync(file) && !isLfsPointer(file)) ?? null;
}

const BENCH_KEYS = ['entry', 'springed'];

function benchResults(paths, checked) {
  const results = [];
  for (const key of BENCH_KEYS) {
    const id = paths.config.bench[key];
    if (!id || !paths.benchFolder) continue;
    const began = performance.now();
    const entryFile = join(paths.benchFolder, 'entries', `${id}.json`);
    if (!existsSync(entryFile)) {
      results.push({ file: posix(relative(paths.root, entryFile)), faults: [`bench.${key} names ${id}, and the bench folder has no such entry`], facts: {}, ms: 0 });
      continue;
    }
    const { rigged } = JSON.parse(readFileSync(entryFile, 'utf8'));
    if (!rigged) continue;
    const file = join(paths.benchFolder, 'rigged', `${basename(rigged, '.glb')}.glb`), shown = posix(relative(paths.root, file));
    if (checked.has(shown)) continue;
    checked.add(shown);
    try {
      results.push({ file: shown, ...checkRig(openGlb(file)), ms: performance.now() - began });
    } catch (error) {
      results.push({ file: shown, faults: [error.message], facts: {}, ms: performance.now() - began });
    }
  }
  return results;
}

export function checkCharacters(paths) {
  const results = [], unfetched = [];
  for (const { folder, pattern, rigged } of SOURCES) {
    const names = new Set([paths.content, paths.mainContent].flatMap((content) => (existsSync(join(content, folder)) ? globSync(pattern, { cwd: join(content, folder) }) : [])).map(posix));
    for (const name of [...names].sort()) {
      const inContent = `${folder}/${name}`, file = fetchedCopy(paths, inContent);
      if (!file) {
        unfetched.push(inContent);
        continue;
      }
      const began = performance.now(), shown = posix(relative(paths.root, file));
      try {
        const json = glbJsonOf(file);
        if (json && !rigged(json)) continue;
        results.push({ file: shown, ...checkRig(openGlb(file)), ms: performance.now() - began });
      } catch (error) {
        results.push({ file: shown, faults: [error.message], facts: {}, ms: performance.now() - began });
      }
    }
  }
  results.push(...benchResults(paths, new Set(results.map((result) => result.file))));
  const checked = new Set(results.map((result) => result.file));
  const broken = [];
  for (const folder of ALL_MODELS) {
    const names = new Set([paths.content, paths.mainContent].flatMap((content) => (existsSync(join(content, folder)) ? globSync('**/*.glb', { cwd: join(content, folder) }) : [])).map(posix));
    for (const name of names) {
      const file = fetchedCopy(paths, `${folder}/${name}`);
      if (!file) continue;
      const shown = posix(relative(paths.root, file));
      if (checked.has(shown)) continue;
      const json = glbJsonOf(file);
      if (json) broken.push(...brokenIndices(json).map((fault) => `${shown}: ${fault}`));
    }
  }
  return { results, unfetched, broken };
}
