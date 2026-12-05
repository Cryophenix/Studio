import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PROJECT } from '../config.mjs';
import { sweepAside } from '../tools/atomic.mjs';
import { fileURLToPath } from 'node:url';
import { bakeLevels } from './levels.mjs';
import { compressTextures } from './compressed.mjs';
import { bakePlaceEffects } from './places.mjs';
import { flag, readCommand } from '../tools/cli.mjs';
import { defaultJobs, jobsFlag } from './pool.mjs';

export async function bakeAll(log = console.log, { force = false, jobs = defaultJobs() } = {}) {
  if (existsSync(PROJECT.baked)) sweepAside(PROJECT.baked);
  const levels = await bakeLevels(log, { force, jobs });
  const places = await bakePlaceEffects(log, { force, jobs });
  const textures = await compressTextures(log);
  return { failures: [...levels.failures, ...places.failures, ...(textures.failures ?? [])], remade: [...levels.remade, ...places.grown], said: [levels.said, places.said, textures.said].filter(Boolean).join('; ') };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { force = false, jobs = defaultJobs(), args } = readCommand({
    name: 'bake',
    usage: `usage: studio bake [<node path>...] [--force]
  every catalogue model's levels of detail and its textures compressed for the graphics card, into <out>/baked/;
  with node paths, then for each node and every place under it one GLB of its own props merged by material into <out>/nodes/<path>.glb,
  and the tree of those nodes, each naming its GLB, into <out>/nodes/<path>.tree.json`,
    flags: [flag('--force', 'remakes every model, changed or not'), jobsFlag()],
  });
  const { failures, remade, said } = await bakeAll(console.log, { force, jobs });
  for (const failure of failures) console.error(failure);
  process.send?.({ remade, said });
  if (args.length) {
    const { bakeNodes } = await import('./nodes.mjs');
    for (const path of args) {
      try {
        await bakeNodes(path);
      } catch (error) {
        failures.push(`bake ${path}: ${error.message}`);
        console.error(`bake ${path}: ${error.message}`);
      }
    }
  }
  if (failures.length) process.exit(1);
}
