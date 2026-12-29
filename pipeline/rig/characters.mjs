import { spawnSync } from 'node:child_process';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import { isLfsPointer } from '../../engine/catalogue/files.mjs';
import { brokenIndices, glbJsonOf, openGlb } from '../export/glb.mjs';
import { checkRig } from './check.js';

const SOURCES = [
  { folder: 'assets', pattern: '*.glb', rigged: (json) => Boolean(json.skins?.length || json.animations?.length) },
  { folder: 'kit', pattern: '**/*.glb', rigged: (json) => !json.scenes?.some(({ extras }) => extras?.worn) && (json.nodes ?? []).some((node) => node.name === 'Hips' && node.children?.length) },
];

const posix = (path) => path.split(sep).join('/');

function fetchedCopy(paths, inContent) {
  return [join(paths.content, inContent), join(paths.mainContent, inContent)].find((file) => existsSync(file) && !isLfsPointer(file)) ?? null;
}

function trackedGlbs(root) {
  const run = spawnSync('git', ['ls-files', '-z', '--', '*.glb', '*.GLB'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`git ls-files failed in ${root}: ${run.stderr.trim()}`);
  return run.stdout.split('\0').filter(Boolean);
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
  const broken = [], guarded = { glbs: 0, pointers: 0, other: 0 };
  for (const shown of trackedGlbs(paths.root)) {
    if (checked.has(shown)) continue;
    const file = [join(paths.root, shown), join(paths.main, shown)].find((each) => existsSync(each) && !isLfsPointer(each));
    if (!file) {
      if (existsSync(join(paths.root, shown))) guarded.pointers++;
      continue;
    }
    const json = glbJsonOf(file);
    if (!json) {
      guarded.other++;
      broken.push(`${shown}: not a GLB (no GLB header and JSON chunk)`);
      continue;
    }
    guarded.glbs++;
    broken.push(...brokenIndices(json).map((fault) => `${shown}: ${fault}`));
  }
  return { results, unfetched, broken, guarded };
}
