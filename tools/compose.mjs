import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PROJECT } from '../config.mjs';
import { readCommand } from './cli.mjs';
import { sweepAside, writeJsonAtomic } from './atomic.mjs';
import { assetFile } from '../engine/catalogue/files.mjs';
import { composed } from '../made/composed/compose.js';
import { MeshoptSimplifier } from 'meshoptimizer';
import { compositionFile, partTriangles } from '../pipeline/bake/levels.mjs';

const FOOT_SLACK = 0.002;
const DESIGN = PROJECT.content;
const FOLDER = join(DESIGN, 'composed');

const COMPOSE = {
  name: 'compose',
  usage: `usage: studio compose [<id>...]
  <id>  a prop described by its parts in <content>/composed/<id>.json (default every one): builds it, prints its triangles per level and material,
        and writes its catalogue model fields (status model, model.size, front, triangles, the grown crystals; model.tops is kept as it was); the bake makes its levels from the same file`,
  check: (options) => {
    const ids = options.args.length ? options.args : readdirSync(FOLDER).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));
    const missing = ids.filter((id) => !existsSync(compositionFile(id)));
    if (missing.length) throw new Error(`${missing.map((id) => `composed/${id}.json`).join(', ')} does not exist in the content folder`);
    return ids;
  },
};

await MeshoptSimplifier.ready;
const ids = readCommand(COMPOSE);
const catalogue = dirname(assetFile(DESIGN, 'ANY'));
if (existsSync(catalogue)) sweepAside(catalogue);
for (const id of ids) {
  const description = JSON.parse(readFileSync(compositionFile(id), 'utf8')), made = composed(id, description, partTriangles);
  const size = made.extent.map((v) => Number(v.toFixed(3))), [fx, fy, fz] = made.foot;
  if (Math.hypot(fx, fz) > FOOT_SLACK || Math.abs(fy) > FOOT_SLACK) console.log(`${id}  its foot is not at the origin: centre (${fx.toFixed(3)}, ${fz.toFixed(3)}), lowest point ${fy.toFixed(3)} m`);
  const file = assetFile(DESIGN, id);
  if (!existsSync(file)) throw new Error(`catalogue/${id}.json does not exist in the content folder: write its request first`);
  const note = JSON.parse(readFileSync(file, 'utf8'));
  const { size: before, tops } = note.model ?? {};
  if (tops && String(before) !== String(size)) console.log(`${id}  its size was ${before?.join(' x ')} m: the model.tops kept in its record may no longer fit, measure them again`);
  note.status = 'model';
  note.model = { parts: `composed/${id}.json`, front: description.front ?? '+Z', size, triangles: made.triangles[0] + made.crystalTriangles, ...(made.crystals.length && { crystals: made.crystals }), ...(tops && { tops }) };
  writeJsonAtomic(file, note);
  console.log(`${id}  ${size.join(' x ')} m, triangles by level ${made.triangles.join(' / ')}${made.crystals.length ? `, and ${made.crystalTriangles} in ${made.crystals.length} grown crystal${made.crystals.length > 1 ? 's' : ''}` : ''}`);
  const level = made.levels[0];
  console.log(`  ${level.groups.map(({ material, count }) => `${material} ${count / 3}`).join(', ')}`);
}
