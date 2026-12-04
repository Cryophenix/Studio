import { UNIT, Z0, rgb } from '../bake/mesh.js';
import { bakeAlone } from './bake.js';
import { UNSORTED } from './asset.js';
import { madeAsset } from './made.js';
import { PROP } from '../scene/nodes.js';

export { UNSORTED };
export { scaleFigures, SCALE_FIGURES } from './figures.js';

const FILE = 'catalogue';
const STAND_IN = rgb('#C9CED8');

function plainBox([length, depth, height], { solid }) {
  solid.shape(UNIT.box, 0, 0, Z0 + height / 2, 0, length, height, depth, STAND_IN);
}

function usesOf(scenes) {
  const where = new Map();
  for (const [name, nodes] of Object.entries(scenes)) {
    for (const { asset } of nodes.filter((node) => node.kind === PROP)) {
      const tally = where.get(asset) ?? new Map();
      tally.set(name, (tally.get(name) ?? 0) + 1);
      where.set(asset, tally);
    }
  }
  return where;
}

export function buildCatalogue(scenes, catalogue) {
  const where = usesOf(scenes);
  const assets = [...catalogue].filter((asset) => asset.size).map(({ id, size, label, notes, family }) => {
    const [length, depth, height] = size, uses = [...(where.get(id) ?? [])].map(([scene, count]) => ({ where: scene, count }));
    const total = uses.reduce((sum, use) => sum + use.count, 0);
    return madeAsset({
      id, source: 'Catalogue file', file: `${FILE}/${id}.json`, label, family: family ?? UNSORTED,
      nominal: { length, depth, height }, notes, uses, total,
      variants: [{ key: '', label: 'as listed', count: total, params: {} }],
      build: () => bakeAlone((exp, layers) => plainBox(size, layers), {}),
    });
  });
  return assets.sort((a, b) => a.family.localeCompare(b.family) || a.label.localeCompare(b.label));
}
