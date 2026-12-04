import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT, inProject } from '../config.mjs';
import { flag, readCommand } from './cli.mjs';
import { checkoutFile, readJson } from './files.mjs';
import { BARKS, growPlant } from '../plants/grow.js';
import { plantGlb } from '../plants/glb.js';
import { PLANTS } from '../plants/species.js';

const PLANTS_COMMAND = {
  name: 'plants',
  usage: `usage: studio plants [<id>...] [flags]
  <id>  a plant of plants/species.js (default every plant); grows it, writes its model to the main checkout and runs the intake`,
  flags: [flag('--out <folder>', 'writes the grown models into that folder instead, and takes none in', { as: resolve })],
  check: (options) => {
    const unknown = options.args.filter((id) => !PLANTS[id]);
    if (unknown.length) throw new Error(`${unknown.join(', ')} is not a plant of plants/species.js`);
    return { ...options, ids: options.args.length ? options.args : Object.keys(PLANTS) };
  },
};

const pictureFile = (file) => checkoutFile(join(inProject(PROJECT, PROJECT.content), 'plants', file));
const picture = (file) => ({ bytes: readFileSync(pictureFile(file)), kind: file.split('.').pop() });

const { ids, out } = readCommand(PLANTS_COMMAND);
const folder = out ?? PROJECT.sources;
mkdirSync(folder, { recursive: true });
for (const id of ids) {
  const plant = PLANTS[id];
  let grown, pictures;
  try {
    grown = growPlant({ ...plant, tiles: readJson(pictureFile(`atlas_${plant.atlas}.json`)).tiles });
    pictures = { barkColor: picture(BARKS[plant.bark || 'warm']), barkNormal: picture('bark_normal.jpg'), barkOrm: picture('bark_orm.jpg'), atlas: picture(`atlas_${plant.atlas}.png`) };
  } catch (error) {
    console.error(`plants: ${error.message}`);
    process.exit(1);
  }
  const file = join(folder, `${id}.glb`);
  writeFileSync(file, plantGlb(id, grown, pictures));
  console.log(`${id}  ${grown.clusters} clusters, ${grown.leaves.indices.length / 6} cards, ${grown.crystal.indices.length / 3} crystal and ${(grown.wood.indices.length + grown.leaves.indices.length + grown.crystal.indices.length) / 3} triangles in all`);
  if (out) {
    console.log(file);
    continue;
  }
  const taken = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'intake.mjs'), id], { stdio: 'inherit' });
  if (taken.status !== 0) process.exit(taken.status ?? 1);
}
