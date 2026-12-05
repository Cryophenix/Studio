import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importAsVite } from '../../tools/asVite.mjs';
import { SCENES, sceneIds } from './disk.mjs';
import { dataOnDisk, geometryOnDisk } from './places.mjs';
import { openScene, readAsync } from './nodes.js';

const readScene = (file) => JSON.parse(readFileSync(join(SCENES, file), 'utf8'));
const noModels = async () => [];

async function quietly(run) {
  const { warn, error } = console, said = [];
  console.warn = () => {};
  console.error = (...words) => said.push(words.map(String).join(' '));
  try {
    await run();
    return said;
  } finally {
    Object.assign(console, { warn, error });
  }
}

export async function loadEveryPlace() {
  importAsVite();
  const began = performance.now();
  const { loadPlace } = await import('./loader.js');
  const started = performance.now(), problems = [];
  let places = 0;
  for (const id of sceneIds()) {
    const said = await quietly(async () => {
      try {
        const loaded = await loadPlace(await readAsync(openScene(id), readScene), id, { read: readScene, geometryOf: geometryOnDisk, dataOf: dataOnDisk, meshesOf: noModels });
        places += loaded.isolation.places.length;
      } catch (error) {
        problems.push(`${id}: the page's node loader throws: ${error.message}`);
      }
    });
    problems.push(...said.map((line) => `${id}: the page's node loader says: ${line}`));
  }
  return { problems, places, importMs: started - began, loadMs: performance.now() - started };
}
