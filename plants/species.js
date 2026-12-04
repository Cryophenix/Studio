import { FLORAL_PLANTS } from './floral_species.js';
import { LOW_PLANTS } from './low_species.js';

const shaped = (base, changes) => Object.fromEntries(Object.entries({ ...base, ...changes }).map(([key, value]) => [key,
  value && typeof value === 'object' && !Array.isArray(value) && base[key] && typeof base[key] === 'object' && !Array.isArray(base[key]) ? { ...base[key], ...value } : value]));

const blossomTree = {
  habit: 'spreading',
  atlas: 'orchard',
  height: 5.2,
  spread: 5,
  trunk: { height: 1.5, radius: 0.15, lean: 0.06, wander: 0.05, flare: 0.7, sides: 12 },
  limbs: { count: 11, length: [1.6, 2.3], rise: [0.25, 0.9], radius: 0.075 },
  twigs: {
    step: [0.22, 0.16, 0.12], wander: [0.1, 0.18, 0.24], lift: [0.04, 0.06, 0.08], sides: [8, 6, 4],
    length: [0, 1, 0.5], spacing: [0.3, 0.22], radius: [0, 0.035, 0.014], tip: 0.006, angle: [0.6, 1.05],
  },
  cluster: { radius: [0.34, 0.52], flowers: 100, leaves: 12 },
  leaf: { size: 1, dark: [0.14, 0.34, 0.1], light: [0.42, 0.66, 0.22] },
};

const BLOSSOM_SHAPES = {
  '': {},
  _B: { height: 5.9, spread: 4.4, trunk: { height: 1.75, lean: 0.04 }, limbs: { count: 10, length: [1.7, 2.4], rise: [0.45, 1.1] } },
  _C: { height: 4.8, spread: 5.7, trunk: { height: 1.2, lean: 0.11, radius: 0.17 }, limbs: { count: 12, length: [1.8, 2.5], rise: [0.12, 0.7] } },
};

const BLOSSOMS = {
  TREE_BLOSSOM_WHITE: { seeds: [20261122, 7741, 90313], flower: { size: 1, heads: 0.45, sprays: 0.25, scatter: 0.35, tone: 0.95, shading: 0.14, tints: [[1, 1, 1], [1, 1, 1], [0.95, 0.97, 1]] } },
  TREE_BLOSSOM_LILAC: { seeds: [4127, 61519, 2203], flower: { size: 1, heads: 0.45, sprays: 0.25, scatter: 0.35, tone: 0.95, shading: 0.14, tints: [[0.8, 0.62, 0.96], [0.88, 0.75, 1], [0.7, 0.54, 0.92]] } },
  TREE_BLOSSOM_BLUE: { seeds: [4133, 61531, 2207], flower: { size: 1, heads: 0.45, sprays: 0.25, scatter: 0.35, tone: 0.95, shading: 0.14, tints: [[0.78, 0.8, 1], [0.86, 0.88, 1], [0.7, 0.74, 0.98]] } },
  TREE_BLOSSOM_ICE: { seeds: [4139, 61543, 2213], flower: { size: 1, heads: 0.45, sprays: 0.25, scatter: 0.35, tone: 0.95, shading: 0.14, tints: [[0.84, 0.93, 1], [0.92, 0.97, 1], [0.78, 0.89, 1]] } },
};

const whiteTree = shaped(blossomTree, {
  bark: 'pale',
  limbs: { radius: 0.085, buds: 3 },
  cluster: { radius: [0.36, 0.54], flowers: 60, leaves: 9 },
  leaf: { size: 0.7, dark: [0.16, 0.3, 0.2], light: [0.42, 0.58, 0.42] },
});

const WHITE_TREE_SHAPES = {
  '': {},
  _B: { height: 6.4, spread: 3.8, trunk: { height: 2.0, lean: 0.03, radius: 0.13 }, limbs: { count: 9, length: [1.8, 2.5], rise: [0.7, 1.25] } },
  _C: { height: 4.4, spread: 6.4, trunk: { height: 1.0, lean: 0.14, radius: 0.18 }, limbs: { count: 10, length: [2.0, 2.7], rise: [0.02, 0.5] } },
};

const WHITE_TREES = {
  TREE_WHITE: { seeds: [30031, 30047, 30059], flower: { size: 1.2, heads: 0.55, sprays: 0.15, scatter: 0.25, tone: 0.97, shading: 0.1, tints: [[1, 1, 1], [1, 1, 1], [0.96, 0.98, 1]] } },
};

const cypress = {
  habit: 'columnar',
  atlas: 'cypress',
  height: 8,
  width: 1.3,
  fullAt: 0.28,
  taper: 1.15,
  lumps: 0.1,
  trunk: { radius: 0.16, lean: 0.015, wander: 0.03, flare: 0.4, sides: 10 },
  branches: { count: 260, from: 0.04, reach: [0.75, 1.05], angle: [0.6, 0.3], curl: 0.1, radius: 0.03, sides: 4 },
  cluster: { radius: [0.15, 0.21], spacing: 0.12, cards: 60 },
  cards: { spray: [1, 0], fan: [0.8, 0], tuft: [0.6, 0], tip: [0, 1.2] },
  size: [0.34, 0.48],
  leaf: { dark: 0.9, light: 1.2, tint: [0.96, 1, 1.04] },
};

const CYPRESS_SHAPES = {
  '': {},
  _B: { width: 1.15, fullAt: 0.22, taper: 1.05, lumps: 0.14, trunk: { lean: 0.025 } },
  _TALL: { height: 11, width: 1.6, fullAt: 0.3, branches: { count: 300 } },
  _TALL_B: { height: 10.6, width: 1.4, fullAt: 0.24, taper: 1.1, lumps: 0.13, branches: { count: 290 }, trunk: { lean: 0.02 } },
};

const CYPRESSES = { TREE_CYPRESS: { seeds: [8803, 1515, 46021, 777] } };

const fir = {
  habit: 'columnar',
  atlas: 'cypress',
  height: 6,
  width: 3,
  fullAt: 0.08,
  taper: 1.05,
  lumps: 0.22,
  trunk: { radius: 0.17, lean: 0.01, wander: 0.02, flare: 0.5, sides: 10 },
  branches: { count: 240, from: 0.05, reach: [0.85, 1.05], angle: [1.35, 0.7], curl: 0.08, radius: 0.035, sides: 4 },
  cluster: { radius: [0.2, 0.28], spacing: 0.15, cards: 34 },
  cards: { spray: [1, 0.3], fan: [0.7, 0], tuft: [0.4, 0], tip: [0, 1] },
  size: [0.42, 0.58],
  leaf: { dark: 0.95, light: 1.3, tint: [1, 1, 1], gain: 1.45 },
  cardTints: { spray: [[0.62, 0.92, 0.6], [0.7, 1, 0.62]], fan: [[0.52, 0.8, 0.56], [0.6, 0.86, 0.6]], tuft: [[0.56, 0.84, 0.54]], tip: [[0.86, 1, 0.62], [0.95, 1, 0.66]] },
};

const pine = shaped(fir, {
  height: 5.5,
  width: 3.4,
  fullAt: 0.12,
  taper: 0.85,
  lumps: 0.34,
  trunk: { radius: 0.19, lean: 0.03, wander: 0.05 },
  branches: { count: 200, from: 0.12, angle: [1.25, 0.8], curl: 0.14 },
  cluster: { radius: [0.24, 0.32], spacing: 0.17, cards: 30 },
  leaf: { dark: 0.95, light: 1.3, tint: [1, 1, 1], gain: 1.7 },
  cardTints: { spray: [[0.95, 1, 0.42], [1, 1, 0.5]], fan: [[0.8, 0.95, 0.4], [0.88, 1, 0.45]], tuft: [[0.9, 1, 0.42]], tip: [[1, 1, 0.5], [1, 1, 0.6]] },
});

const CONIFER_SHAPES = {
  '': {},
  _B: { height: 7, width: 3.2, lumps: 0.26, branches: { count: 280 } },
  _C: { height: 4.6, width: 2.7, fullAt: 0.1, trunk: { lean: 0.03 } },
};

const FIRS = { TREE_FIR: { seeds: [7101, 7103, 7109] } };
const PINES = { TREE_PINE: { seeds: [7201, 7207, 7211] } };

const variants = (family, base, shapes) => Object.entries(family).flatMap(([id, { seeds, ...own }]) =>
  Object.entries(shapes).map(([suffix, shape], k) => [`${id}${suffix}`, { ...shaped(base, { ...shape, ...own }), seed: seeds[k] }]));

export const PLANTS = Object.fromEntries([...variants(BLOSSOMS, blossomTree, BLOSSOM_SHAPES), ...variants(WHITE_TREES, whiteTree, WHITE_TREE_SHAPES), ...variants(CYPRESSES, cypress, CYPRESS_SHAPES), ...variants(FIRS, fir, CONIFER_SHAPES), ...variants(PINES, pine, CONIFER_SHAPES), ...Object.entries(LOW_PLANTS), ...Object.entries(FLORAL_PLANTS)]);
