import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PROJECT } from '../../config.mjs';
import { sweepAside } from '../../tools/atomic.mjs';
import { underBakeLock } from '../../tools/bakeLock.mjs';
import { fileURLToPath } from 'node:url';
import { bakeLevels } from './levels.mjs';
import { compressTextures } from './compressed.mjs';
import { bakeFigures } from './figures.mjs';
import { bakePlaceEffects } from './places.mjs';
import { packWorlds } from '../world/world.mjs';
import { flag, readCommand } from '../../tools/cli.mjs';
import { defaultJobs, jobsFlag } from './pool.mjs';

export async function bakeAll(log = console.log, { force = false, jobs = defaultJobs() } = {}) {
  if (existsSync(PROJECT.baked)) sweepAside(PROJECT.baked);
  const levels = await bakeLevels(log, { force, jobs });
  const places = await bakePlaceEffects(log, { force, jobs });
  const textures = await compressTextures(log, { threads: jobs, tidy: !levels.failures.length });
  const figures = await bakeFigures(log, { force, jobs });
  const packs = levels.failures.length || places.failures.length ? { failures: [], remade: [] } : await packWorlds(PROJECT.config.packed, { threads: jobs, log });
  return { failures: [...levels.failures, ...places.failures, ...(textures.failures ?? []), ...figures.failures, ...packs.failures], remade: [...levels.remade, ...places.grown, ...figures.remade, ...packs.remade], said: [levels.said, places.said, textures.said, figures.said, packs.said].filter(Boolean).join('; ') };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { force = false, jobs = defaultJobs(), args } = readCommand({
    name: 'bake',
    usage: `usage: studio bake [<node path>...] [--force]
  every catalogue model's levels of detail, a light version of every fighter part, the place geometry effects and the textures compressed for the graphics card, into <out>/baked/;
  with node paths, only the levels of the models placed under those nodes, then for each node and every place under it one GLB of its own props merged by material into <out>/nodes/<path>.glb,
  and the tree of those nodes, each naming its GLB, into <out>/nodes/<path>.tree.json`,
    flags: [flag('--force', 'remakes every model, changed or not'), jobsFlag()],
  });
  if (process.send) {
    process.on('disconnect', () => process.exit(1));
    process.channel.unref();
  }
  await underBakeLock(() => bakeAsked(args, { force, jobs }), process.send ? (waiting) => process.send({ waiting }) : console.log);
}

async function bakeAsked(args, { force, jobs }) {
  if (!args.length) {
    const { failures, remade, said } = await bakeAll(console.log, { force, jobs });
    for (const failure of failures) console.error(failure);
    process.send?.({ failures, remade, said });
    if (failures.length) process.exitCode = 1;
    return;
  }
  const { bakeNodes, nodeAssets } = await import('./nodes.mjs');
  const failures = [], only = new Set();
  for (const path of args) {
    try {
      for (const asset of nodeAssets(path)) only.add(asset);
    } catch (error) {
      failures.push(`bake ${path}: ${error.message}`);
    }
  }
  if (existsSync(PROJECT.baked)) sweepAside(PROJECT.baked);
  failures.push(...(await bakeLevels(console.log, { force, jobs, only })).failures);
  for (const path of args) {
    try {
      await bakeNodes(path);
    } catch (error) {
      failures.push(`bake ${path}: ${error.message}`);
    }
  }
  for (const failure of failures) console.error(failure);
  if (failures.length) process.exit(1);
}
