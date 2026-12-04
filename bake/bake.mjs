import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bakeLevels } from './levels.mjs';
import { compressTextures } from './compressed.mjs';
import { flag, readCommand } from '../tools/cli.mjs';

export async function bakeAll(log = console.log, { force = false } = {}) {
  const levels = await bakeLevels(log, { force });
  const textures = await compressTextures(log);
  return { failures: [...levels.failures, ...(textures.failures ?? [])], remade: levels.remade, said: [levels.said, textures.said].filter(Boolean).join('; ') };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { force = false } = readCommand({
    name: 'bake',
    usage: 'usage: pnpm bake [-- --force]\n  every catalogue model\'s levels of detail and its textures compressed for the graphics card, into studio/baked/',
    flags: [flag('--force', 'remakes every model, changed or not')],
  });
  const { failures, remade, said } = await bakeAll(console.log, { force });
  for (const failure of failures) console.error(failure);
  process.send?.({ remade, said });
  if (failures.length) process.exit(1);
}
