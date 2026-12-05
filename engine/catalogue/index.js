import { UNIT, Z0, rgb } from '../../pipeline/bake/mesh.js';
import { bakeAlone } from './bake.js';
import { FAMILY, UNSORTED } from './asset.js';
import { madeAsset } from './made.js';
import { PROP } from '../scene/nodes.js';

export { UNSORTED };
export { scaleFigures, SCALE_FIGURES } from './figures.js';

const FILE = 'catalogue';
const STAND_IN = rgb('#C9CED8');
const GROUNDS = ['water'];
const groundOf = (word) => (GROUNDS.includes(word) ? word : null);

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

export const FIRST_SEED = 1;
export const SEEDS_SHOWN = 9;
export const seedVariants = (from = FIRST_SEED, count = SEEDS_SHOWN) => Array.from({ length: count }, (_, k) => ({ key: `seed-${from + k}`, label: `seed ${from + k}`, count: 0, params: { seed: from + k } }));

function codeAsset(kind, listed, uses, buildCode) {
  const total = uses.reduce((sum, use) => sum + use.count, 0);
  return {
    id: kind.id, kind: kind.kind, code: true, seeded: Boolean(kind.seeded), source: 'Prop source', file: 'the prop source',
    label: listed?.note.label ?? kind.label ?? kind.id, family: listed?.family ?? (FAMILY.test(kind.family ?? '') ? kind.family : UNSORTED),
    tags: Array.isArray(kind.tags) ? kind.tags.filter((tag) => typeof tag === 'string') : [],
    ground: groundOf(kind.ground), nominal: null, notes: listed?.notes ?? '', uses, total,
    variants: kind.seeded ? seedVariants() : [{ key: '', label: 'as built', count: total, params: {} }],
    build: buildCode ? (params) => buildCode(kind.id, params) : null,
  };
}

export function buildCatalogue(scenes, catalogue, { kinds = [], buildCode = null, banners = [] } = {}) {
  const where = usesOf(scenes), codeIds = new Set(kinds.map((kind) => kind.id));
  const usesAt = (id) => [...(where.get(id) ?? [])].map(([scene, count]) => ({ where: scene, count }));
  const assets = [...catalogue].filter((asset) => asset.size && !codeIds.has(asset.id)).map(({ id, size, label, notes, family, ground }) => {
    const [length, depth, height] = size, uses = usesAt(id);
    const total = uses.reduce((sum, use) => sum + use.count, 0);
    return madeAsset({
      id, source: 'Catalogue file', file: `${FILE}/${id}.json`, label, family: family ?? UNSORTED, ground: groundOf(ground),
      nominal: { length, depth, height }, notes, uses, total,
      variants: [{ key: '', label: 'as listed', count: total, params: {} }],
      build: () => bakeAlone((exp, layers) => plainBox(size, layers), {}),
    }, banners);
  });
  assets.push(...kinds.map((kind) => codeAsset(kind, catalogue.get(kind.id), usesAt(kind.id), buildCode)));
  return assets.sort((a, b) => a.family.localeCompare(b.family) || a.label.localeCompare(b.label));
}
