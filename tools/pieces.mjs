import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT, inProject } from '../config.mjs';
import { checkoutFile } from './files.mjs';
import { readCommand } from './cli.mjs';
import { glbFile } from '../engine/shared/glb.js';
import { PIECES as COLUMN } from '../made/pieces/column.js';
import { PIECES as STONE } from '../made/pieces/stone.js';

const PIECES = { ...COLUMN, ...STONE };
const SOURCES = PROJECT.sources;
const GILT = { baseColorFactor: [0.95, 0.72, 0.3, 1], metallicFactor: 0.85, roughnessFactor: 0.3 };
const WALNUT = [0.2, 0.22, 0.32, 1];
const MATERIALS = {
  marble: { name: 'Marble', pictures: { marbleColor: 'marble_plain.png', marbleOrm: 'marble_plain_orm.png' }, of: (textureOf) => ({ pbrMetallicRoughness: { baseColorTexture: textureOf('marbleColor'), metallicRoughnessTexture: textureOf('marbleOrm') }, occlusionTexture: textureOf('marbleOrm') }) },
  gilt: { name: 'Gilt', pictures: {}, of: () => ({ pbrMetallicRoughness: GILT }) },
  wood: { name: 'Wood', pictures: { woodColor: 'wood_bench.png', woodOrm: 'wood_bench_orm.png' }, of: (textureOf) => ({ pbrMetallicRoughness: { baseColorFactor: WALNUT, baseColorTexture: textureOf('woodColor'), metallicRoughnessTexture: textureOf('woodOrm') }, occlusionTexture: textureOf('woodOrm') }) },
  paint: { name: 'Paint', pictures: {}, of: () => ({ pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.8 } }) },
};
const picture = (file) => ({ bytes: readFileSync(checkoutFile(join(inProject(PROJECT, PROJECT.content), 'materials', file))), kind: file.split('.').pop() });

const PIECES_COMMAND = {
  name: 'pieces',
  usage: `usage: studio pieces [<id>...]
  <id>  a piece made in studio/pieces (default every piece); makes it, writes its model to the main checkout and runs the intake`,
  check: (options) => {
    const unknown = options.args.filter((id) => !PIECES[id]);
    if (unknown.length) throw new Error(`${unknown.join(', ')} is not a piece made in studio/pieces`);
    return options.args.length ? options.args : Object.keys(PIECES);
  },
};

const ids = readCommand(PIECES_COMMAND);
mkdirSync(SOURCES, { recursive: true });
for (const id of ids) {
  const used = Object.entries(PIECES[id]()).filter(([, surface]) => surface.indices.length);
  writeFileSync(join(SOURCES, `${id}.glb`), glbFile({
    name: id,
    generator: 'studio pieces',
    primitives: used.map(([, surface], material) => ({ surface, material })),
    pictures: Object.fromEntries(used.flatMap(([name]) => Object.entries(MATERIALS[name].pictures).map(([key, file]) => [key, picture(file)]))),
    materials: (textureOf) => used.map(([name]) => ({ name: MATERIALS[name].name, ...MATERIALS[name].of(textureOf) })),
  }));
  const taken = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'intake.mjs'), id], { stdio: 'inherit' });
  if (taken.status !== 0) process.exit(taken.status ?? 1);
}
