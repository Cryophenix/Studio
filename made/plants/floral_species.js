const WHITE = [[1, 1, 1], [0.97, 0.98, 1], [0.94, 0.96, 1]];
const SKY = [[0.42, 0.62, 1], [0.52, 0.72, 1], [0.62, 0.8, 1]];
const SAPPHIRE = [[0.12, 0.28, 0.92], [0.18, 0.36, 0.98], [0.1, 0.22, 0.84]];
const COBALT = [[0.05, 0.14, 0.76], [0.08, 0.2, 0.86], [0.04, 0.1, 0.64]];
const MIXED = [...WHITE, ...WHITE, ...SKY, ...SAPPHIRE];

const leafy = { dark: [0.04, 0.12, 0.05], light: [0.18, 0.34, 0.15] };
const glaucous = { dark: [0.08, 0.22, 0.12], light: [0.3, 0.48, 0.32] };

const delphinium = {
  habit: 'spire',
  atlas: 'floral',
  form: { stems: [6, 9], height: [1.35, 1.8], spread: 0.22, lean: 0.12, radius: 0.012, tint: [0.3, 0.42, 0.3] },
  base: { count: 18, length: [0.3, 0.45], aspect: 0.7, splay: 1.6, foot: 0.08, tiles: ['leaf'], ...leafy },
  florets: { share: 0.6, spacing: 0.022, whorl: 5, size: [0.075, 0.1], tip: 0.45, droop: 0.15, glassy: 0, budsFrom: 0.93, tiles: ['delph'], tints: COBALT, bud: [0.2, 0.3, 0.7] },
};

const roseLeaves = { tiles: ['leaf'], ...leafy };

const gardenRoseRings = [
  { petals: 6, rise: 0.45, length: 0.06, wide: 0.85, fold: 0.3 },
  { petals: 5, rise: 0.85, length: 0.055, wide: 0.85, fold: 0.4 },
  { petals: 5, rise: 1.15, length: 0.045, wide: 0.8, fold: 0.45 },
  { petals: 3, rise: 1.4, length: 0.035, wide: 0.75, fold: 0.4 },
];

const fillerBlooms = { count: 1.5, patchy: 0.6, low: 0.5, proud: 2, tiles: ['rosette'], size: { rosette: [0.1, 0.14] }, tints: WHITE };

const bloomingShrub = {
  habit: 'mound',
  atlas: 'floral',
  form: { radius: 0.6, height: 0.9, rise: 0.56, lumps: 12, lumpiness: 0.08, lobes: 4, lobe: 0.42, sprawl: 0.2, skirt: 0.25 },
  clusters: { count: 110, radius: [0.14, 0.22] },
  core: { inset: 0.05, colour: [0.14, 0.25, 0.13] },
  lining: { count: 160, size: [0.14, 0.2], shade: 0.8 },
  leaf: { ...roseLeaves, count: 8, size: [0.15, 0.21] },
  breaks: { count: 8, reach: [0.12, 0.32], size: 0.7, upright: 0.9 },
};

const gardenRose = {
  ...bloomingShrub,
  flower: fillerBlooms,
  roses: { floor: 0.15, count: 1.0, low: 0.5, upright: 0.7, buds: 0.12, scale: [1.45, 1.8], tile: 'rose', rings: gardenRoseRings, proud: 3.5, tints: WHITE },
};

const spillFlowers = (tints) => ({
  count: 14, patchy: 0.7, low: 0.8, proud: 1.8, tiles: ['starlets', 'starlets', 'star'], size: { starlets: [0.13, 0.17], star: [0.05, 0.07] }, tints,
});

const spill = {
  habit: 'mound',
  atlas: 'floral',
  form: { radius: 0.5, height: 0.38, rise: 0.8, lumps: 12, lumpiness: 0.08, lobes: 5, lobe: 0.45, sprawl: 0.35, skirt: 0.3 },
  clusters: { count: 120, radius: [0.1, 0.15] },
  core: { inset: 0.04, colour: [0.22, 0.34, 0.18] },
  lining: { count: 200, size: [0.1, 0.14], shade: 0.8 },
  leaf: { ...roseLeaves, count: 8, size: [0.07, 0.1] },
  breaks: { count: 14, reach: [0.14, 0.32], size: 0.6, upright: -0.35 },
  flower: spillFlowers(MIXED),
};

const hedgeCascade = {
  habit: 'climber',
  atlas: 'floral',
  form: { shape: 'curtain', width: 2, top: 0.8, reach: [0.3, 0.8], strands: 40, ledge: { back: -0.5, front: 0.03 }, rooted: true },
  leaf: { size: [0.05, 0.08], jitter: 0.5, ledge: 420, tiles: ['leaf'], fresh: 'leaf', ...leafy, young: [0.5, 0.62, 0.42] },
  flowers: { share: 0.55, size: [0.06, 0.1], tiles: ['starlets', 'star', 'starlets'], tints: MIXED },
};

const boxSkin = { density: 400, size: [0.055, 0.075], depth: 0.03, jitter: 0.2, lining: { density: 140, size: [0.12, 0.16], shade: 0.8 }, tiles: ['boxleaf'], dark: [0.06, 0.18, 0.06], light: [0.26, 0.46, 0.16] };
const frostTips = { share: 600, tints: [[0.9, 0.95, 1], [1, 1, 1], [0.8, 0.88, 0.96]], size: [0.045, 0.07], rise: [-0.5, 0.6] };
const topiary = { habit: 'clipped', atlas: 'floral', skin: { ...boxSkin, frost: frostTips }, core: { inset: 0.03, colour: [0.16, 0.32, 0.1] } };

const spiralForm = { shape: 'spiral', radius: 0.5, height: 2.0, foot: 0, turns: 4.5, tube: 0.17, trunk: 0.42 };
const garland = { count: 170, lift: [0.45, 1.35], size: [0.07, 0.11], tiles: ['rosette', 'rosette', 'flower', 'starlets'], tints: WHITE };

const CYPRESS_FORMS = {
  '': { height: 8, width: 1.3, fullAt: 0.28, taper: 1.15 },
  _B: { height: 8, width: 1.15, fullAt: 0.22, taper: 1.05 },
  _TALL: { height: 11, width: 1.6, fullAt: 0.3, taper: 1.15 },
};

const cypressVine = (form, seed) => ({
  habit: 'climber',
  atlas: 'floral',
  seed,
  form: { shape: 'wrap', ...form, from: 0.1, to: 0.86, turns: form.height / 3.2, offset: 0.14, stems: [{ radius: 0.026, phase: 0 }, { radius: 0.018, phase: Math.PI, turns: form.height / 3.8 }] },
  leaf: { perStep: 1, size: [0.2, 0.3], dark: [0.1, 0.26, 0.08], light: [0.32, 0.5, 0.16] },
  raceme: { every: 2, perStep: [1, 3], length: [0.35, 0.85], aspect: 0.22, lean: 0.3, tiles: ['raceme0', 'raceme1', 'raceme2'], tints: MIXED },
  roses: { share: 0.3, size: [0.09, 0.13], tiles: ['rosette'], tints: WHITE },
});

const cobaltSalvia = {
  habit: 'mound',
  atlas: 'floral',
  form: { radius: 0.5, height: 0.5, rise: 0.75, lumps: 10, lumpiness: 0.06 },
  clusters: { count: 100, radius: [0.12, 0.17] },
  core: { inset: 0.08, colour: [0.2, 0.3, 0.2] },
  lining: { count: 420, size: [0.12, 0.17], shade: 0.85 },
  leaf: { count: 12, size: [0.16, 0.22], tiles: ['shoots'], upright: 1.2, ...glaucous },
  spikes: { count: 700, length: [0.26, 0.36], aspect: 0.25, sink: 0.12, splay: 2, tiles: ['spike0', 'spike1'], tints: COBALT },
};

const columnTrunk = { radius: 0.14, lean: 0.015, wander: 0.03, flare: 0.35, sides: 10 };
const PALE_BLUE = [[0.62, 0.78, 1], [0.72, 0.85, 1], [0.54, 0.72, 1]];

const blossomColumn = {
  habit: 'columnar',
  atlas: 'floral',
  bark: 'pale',
  height: 7.5,
  width: 1.7,
  fullAt: 0.4,
  taper: 0.8,
  lumps: 0.14,
  trunk: columnTrunk,
  branches: { count: 230, from: 0.14, reach: [0.75, 1.05], angle: [0.5, 0.25], curl: 0.15, radius: 0.03, sides: 4 },
  cluster: { radius: [0.24, 0.32], spacing: 0.16, cards: 32 },
  cards: { head: [1, 0.3], spray: [0.5, 0.5], flower: [0.15, 0.45], sprig: [0.2, 0] },
  size: [0.5, 0.68],
  leaf: { dark: 0.9, light: 1.05, tint: [1, 1, 1] },
  cardTints: { head: [...WHITE, ...WHITE, ...PALE_BLUE], spray: [...WHITE, ...PALE_BLUE], flower: [...WHITE, ...PALE_BLUE, ...SKY], sprig: [[0.3, 0.46, 0.3], [0.4, 0.56, 0.38]] },
};

const wisteriaColumn = {
  habit: 'columnar',
  atlas: 'floral',
  bark: 'pale',
  height: 7,
  width: 1.9,
  fullAt: 0.45,
  taper: 0.7,
  lumps: 0.18,
  trunk: { ...columnTrunk, radius: 0.16, wander: 0.08 },
  branches: { count: 170, from: 0.25, reach: [0.7, 1.0], angle: [0.9, 0.5], curl: -0.1, radius: 0.035, sides: 4 },
  cluster: { radius: [0.22, 0.3], spacing: 0.2, cards: 10 },
  cards: { sprig: [1, 0.3], flower: [0.15, 0.3] },
  size: [0.4, 0.55],
  leaf: { dark: 0.9, light: 1.05, tint: [1, 1, 1] },
  cardTints: { sprig: [[0.2, 0.36, 0.14], [0.3, 0.46, 0.2]], flower: WHITE },
  racemes: { share: 0.75, perCluster: [1, 2.6], length: [0.4, 0.95], aspect: 0.22, lean: 0.2, tints: MIXED, tiles: ['raceme0', 'raceme1', 'raceme2'] },
};

export const FLORAL_PLANTS = {
  TREE_COLUMN_BLOSSOM: { ...blossomColumn, seed: 601 },
  TREE_COLUMN_BLOSSOM_B: { ...blossomColumn, seed: 602, height: 9.5, width: 1.9, fullAt: 0.35, branches: { ...blossomColumn.branches, count: 290 } },
  TREE_WISTERIA_COLUMN: { ...wisteriaColumn, seed: 621 },
  TREE_WISTERIA_COLUMN_B: { ...wisteriaColumn, seed: 622, height: 9, width: 2.1, fullAt: 0.4, branches: { ...wisteriaColumn.branches, count: 220 } },
  FLOWER_DELPHINIUM_COBALT: { ...delphinium, seed: 421 },
  FLOWER_DELPHINIUM_COBALT_B: { ...delphinium, seed: 422, form: { ...delphinium.form, stems: [4, 6], height: [1.6, 2.0] } },
  FLOWER_DELPHINIUM_SAPPHIRE: { ...delphinium, seed: 423, florets: { ...delphinium.florets, tints: SAPPHIRE } },
  FLOWER_DELPHINIUM_SAPPHIRE_B: { ...delphinium, seed: 424, form: { ...delphinium.form, stems: [8, 11], height: [1.1, 1.5], spread: 0.28 }, florets: { ...delphinium.florets, tints: [...SAPPHIRE, ...SKY] } },
  SHRUB_ROSE_WHITE: { ...gardenRose, seed: 441 },
  SHRUB_ROSE_WHITE_B: { ...gardenRose, seed: 442, form: { ...gardenRose.form, radius: 0.5, height: 1.1, rise: 0.58 } },
  SHRUB_ROSE_WHITE_C: { ...gardenRose, seed: 443, form: { ...gardenRose.form, radius: 0.72, height: 0.8, lumps: 16 }, clusters: { ...gardenRose.clusters, count: 130 } },
  FLOWER_SPILL_MIXED: { ...spill, seed: 451 },
  FLOWER_SPILL_WHITE: { ...spill, seed: 452, form: { ...spill.form, radius: 0.6, lumps: 14 }, flower: spillFlowers(WHITE) },
  FLOWER_SPILL_BLUE: { ...spill, seed: 453, flower: spillFlowers([...SKY, ...SAPPHIRE, ...WHITE.slice(0, 1)]) },
  FLOWER_CASCADE_HEDGE: { ...hedgeCascade, seed: 461 },
  FLOWER_CASCADE_HEDGE_WHITE: { ...hedgeCascade, seed: 462, flowers: { ...hedgeCascade.flowers, tints: WHITE } },
  TOPIARY_SPIRAL_GARLAND: { ...topiary, seed: 471, form: spiralForm, garland },
  TOPIARY_SPIRAL_GARLAND_B: { ...topiary, seed: 472, form: { ...spiralForm, height: 2.5, radius: 0.55, turns: 5.5 }, garland: { ...garland, count: 210, tints: MIXED } },
  ...Object.fromEntries(Object.entries(CYPRESS_FORMS).map(([suffix, form], k) => [`CLIMBER_WISTERIA_CYPRESS${suffix}`, cypressVine(form, 511 + k)])),
  SHRUB_SALVIA_COBALT: { ...cobaltSalvia, seed: 521 },
  SHRUB_SALVIA_COBALT_B: { ...cobaltSalvia, seed: 522, form: { ...cobaltSalvia.form, radius: 0.42, height: 0.55 }, spikes: { ...cobaltSalvia.spikes, count: 560, length: [0.3, 0.4], tints: SAPPHIRE } },
  SHRUB_SALVIA_COBALT_C: { ...cobaltSalvia, seed: 523, form: { ...cobaltSalvia.form, radius: 0.62, height: 0.44, lumps: 14 }, clusters: { ...cobaltSalvia.clusters, count: 130 }, spikes: { ...cobaltSalvia.spikes, count: 860, tints: [...COBALT, ...SAPPHIRE] } },
};
