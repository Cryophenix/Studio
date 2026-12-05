import { existsSync, globSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { isLfsPointer } from '../catalogue/files.mjs';
import { glbJsonOf, openGlb } from '../export/glb.mjs';
import { checkRig } from './check.js';

const SOURCES = [
  { folder: 'assets', pattern: '*.glb', rigged: (json) => Boolean(json.skins?.length || json.animations?.length) },
  { folder: 'kit', pattern: '**/*.glb', rigged: (json) => (json.nodes ?? []).some((node) => node.name === 'Hips') },
];

const posix = (path) => path.split(sep).join('/');

function fetchedCopy(paths, inContent) {
  return [join(paths.content, inContent), join(paths.mainContent, inContent)].find((file) => existsSync(file) && !isLfsPointer(file)) ?? null;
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
  return { results, unfetched };
}
