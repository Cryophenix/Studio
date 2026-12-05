import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importAsVite } from '../tools/asVite.mjs';
import { SCENES, scenesOnDisk } from './disk.mjs';
import { readProjectFile } from './places.mjs';
import { openScene, placesOf, readAsync } from './nodes.js';

const readScene = (file) => JSON.parse(readFileSync(join(SCENES, file), 'utf8'));
const noModels = async () => [];

async function quietly(run) {
  const { warn, error } = console, said = [];
  console.warn = () => {};
  console.error = (...words) => said.push(words.map(String).join(' '));
  try {
    return { result: await run(), said };
  } finally {
    Object.assign(console, { warn, error });
  }
}

export async function loadEveryPlace() {
  importAsVite();
  const began = performance.now();
  const { loadPlace } = await import('./loader.js');
  const started = performance.now(), problems = [], times = [];
  for (const [id, { entries }] of scenesOnDisk()) {
    for (const place of placesOf(entries)) {
      const at = performance.now();
      const { said } = await quietly(async () => {
        try {
          await loadPlace(await readAsync(openScene(id), readScene), place.path, { read: readScene, readFile: readProjectFile, meshesOf: noModels });
        } catch (error) {
          problems.push(`${place.path}: the page's node loader throws: ${error.message}`);
        }
      });
      problems.push(...said.map((line) => `${place.path}: the page's node loader says: ${line}`));
      times.push(performance.now() - at);
    }
  }
  const [firstMs = 0, ...others] = times;
  return { problems, places: times.length, importMs: started - began, firstMs, othersMs: others.length ? others.reduce((sum, ms) => sum + ms, 0) / others.length : 0 };
}
