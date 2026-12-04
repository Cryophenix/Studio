const greenCore = { inset: 0.04, colour: [0.3, 0.47, 0.16] };

const leafLining = { count: 420, size: [0.12, 0.17], shade: 0.85 };

const floweringShrub = {
  habit: 'mound',
  atlas: 'shrub',
  form: { radius: 0.68, height: 1.05, rise: 0.62, lumps: 14, lumpiness: 0.09 },
  clusters: { count: 200, radius: [0.16, 0.24] },
  core: greenCore,
  lining: leafLining,
  leaf: { count: 40, size: [0.08, 0.11], tiles: ['sprig'], dark: [0.04, 0.14, 0.03], light: [0.24, 0.44, 0.08] },
  flower: {
    count: 9, patchy: 0.3, low: 0.35, tiles: ['florets', 'florets', 'flower'], size: { florets: [0.15, 0.2], flower: [0.05, 0.07] },
    tints: [[1, 1, 1], [0.97, 0.98, 0.93]],
  },
};

const lavender = {
  habit: 'mound',
  atlas: 'shrub',
  form: { radius: 0.5, height: 0.48, rise: 0.75, lumps: 10, lumpiness: 0.06 },
  clusters: { count: 100, radius: [0.12, 0.17] },
  core: { inset: 0.08, colour: [0.3, 0.38, 0.27] },
  lining: leafLining,
  leaf: { count: 12, size: [0.16, 0.22], tiles: ['shoots'], upright: 1.2, dark: [0.38, 0.44, 0.35], light: [0.64, 0.72, 0.6] },
  spikes: { count: 650, length: [0.24, 0.34], aspect: 0.25, sink: 0.12, splay: 2, tiles: ['spike0', 'spike1', 'spike2', 'spike3'], tints: [[1, 1, 1], [0.92, 0.9, 1], [1, 0.95, 1]] },
};

const frostShrub = {
  habit: 'mound',
  atlas: 'shrub',
  form: { radius: 0.66, height: 1.25, rise: 0.6, lumps: 16, lumpiness: 0.1 },
  clusters: { count: 150, radius: [0.16, 0.24] },
  core: { inset: 0.06, colour: [0.5, 0.6, 0.72] },
  lining: leafLining,
  leaf: { count: 40, size: [0.08, 0.11], tiles: ['frost'], dark: [0.36, 0.46, 0.56], light: [0.78, 0.86, 0.96] },
  flower: { count: 5, patchy: 0.2, low: 0.4, tiles: ['stars'], size: { stars: [0.1, 0.13] }, tints: [[0.66, 0.76, 1], [0.86, 0.92, 1]] },
};

const flowerbed = {
  habit: 'mound',
  atlas: 'shrub',
  form: { radius: 0.92, height: 0.4, rise: 0.7, lumps: 18, lumpiness: 0.05 },
  clusters: { count: 150, radius: [0.13, 0.18] },
  core: greenCore,
  lining: leafLining,
  leaf: { count: 14, size: [0.07, 0.1], tiles: ['sprig'], dark: [0.04, 0.14, 0.03], light: [0.22, 0.42, 0.1] },
  flower: { count: 15, patchy: 0.8, low: 0.6, tiles: ['stars', 'flower', 'flower'], size: { stars: [0.2, 0.26], flower: [0.11, 0.15] } },
};

const boxSkin = { density: 800, size: [0.05, 0.07], depth: 0.03, jitter: 0.2, lining: { density: 300, size: [0.12, 0.16], shade: 0.8 }, tiles: ['boxleaf'], dark: [0.09, 0.22, 0.05], light: [0.34, 0.56, 0.14] };
const boxCore = { inset: 0.03, colour: [0.24, 0.42, 0.11] };
const clipped = { habit: 'clipped', atlas: 'shrub', skin: boxSkin, core: boxCore };

const roseRings = [
  { petals: 6, rise: 0.3, length: 0.08, wide: 0.78, fold: 0.55 }, { petals: 5, rise: 0.75, length: 0.07, wide: 0.78, fold: 0.6 },
  { petals: 5, rise: 1.1, length: 0.055, wide: 0.72, fold: 0.6 }, { petals: 3, rise: 1.4, length: 0.04, wide: 0.7, fold: 0.5 },
];
const greenFoliage = { tiles: ['roseleaf'], dark: [0.04, 0.12, 0.05], light: [0.18, 0.34, 0.15] };

const crystalRose = {
  habit: 'mound',
  atlas: 'fantasy',
  form: { radius: 0.6, height: 0.95, rise: 0.56, lumps: 12, lumpiness: 0.08, lobes: 4, lobe: 0.42, sprawl: 0.2, skirt: 0.25 },
  clusters: { count: 110, radius: [0.14, 0.22] },
  core: { inset: 0.05, colour: [0.14, 0.25, 0.13] },
  lining: { count: 320, size: [0.14, 0.2], shade: 0.8 },
  leaf: { ...greenFoliage, count: 16, size: [0.15, 0.21] },
  breaks: { count: 8, reach: [0.12, 0.32], size: 0.7, upright: 0.9 },
  roses: {
    count: 0.3, low: 0.1, upright: 0.7, buds: 0.15, scale: [1.45, 1.85], tile: 'petal', crystal: true, rings: roseRings, proud: 3.5,
    tints: [[0.52, 0.74, 1], [0.62, 0.82, 1], [0.58, 0.7, 1], [0.48, 0.7, 0.98]],
  },
};

const hydrangea = {
  habit: 'mound',
  atlas: 'fantasy',
  form: { radius: 0.62, height: 0.88, rise: 0.58, lumps: 12, lumpiness: 0.07, lobes: 4, lobe: 0.4, sprawl: 0.2, skirt: 0.26 },
  clusters: { count: 100, radius: [0.15, 0.22] },
  core: { inset: 0.05, colour: [0.16, 0.28, 0.14] },
  lining: { count: 300, size: [0.14, 0.2], shade: 0.8 },
  leaf: { ...greenFoliage, count: 12, size: [0.17, 0.24] },
  breaks: { count: 6, reach: [0.1, 0.24], size: 0.8, upright: 0.6 },
  flower: { count: 1.5, patchy: 0.6, low: 0.3, proud: 1.6, tiles: ['mophead'], size: { mophead: [0.22, 0.3] }, tints: [[1, 1, 1], [0.95, 0.97, 1]] },
};
const BLUE_HEADS = [[0.3, 0.45, 1], [0.38, 0.52, 1], [0.5, 0.62, 1]];
const SKY_HEADS = [[0.46, 0.66, 1], [0.54, 0.72, 1], [0.62, 0.78, 1]];
const ROYAL_SPIKES = [[0.3, 0.6, 1], [0.26, 0.54, 1], [0.36, 0.66, 1]];
const ROYAL_BELLS = [[0.3, 0.42, 1], [0.38, 0.5, 1], [0.46, 0.58, 1]];
const ROYAL_GLOBES = [[0.34, 0.46, 1], [0.4, 0.54, 1], [0.3, 0.42, 0.96]];
const WHITE_GLOBES = [[1, 1, 1], [0.96, 0.98, 1], [0.92, 0.95, 1]];

const spireBase = { count: 16, length: [0.3, 0.45], aspect: 0.5, splay: 1.6, foot: 0.06, tiles: ['stemleaf'], dark: [0.08, 0.2, 0.08], light: [0.24, 0.4, 0.18] };
const frostSpire = {
  habit: 'spire',
  atlas: 'fantasy',
  form: { stems: [4, 7], height: [1.3, 1.7], spread: 0.18, lean: 0.18, radius: 0.011, tint: [0.42, 0.55, 0.36] },
  base: spireBase,
  florets: {
    share: 0.62, spacing: 0.034, whorl: 3, size: [0.075, 0.095], tip: 0.45, droop: 0.25, glassy: 0.3, budsFrom: 0.9, tiles: ['bell'],
    tints: [[1, 1, 1], [0.88, 0.93, 1], [0.76, 0.85, 1]], bud: [0.78, 0.88, 0.8],
  },
};

const allium = {
  habit: 'spire',
  atlas: 'fantasy',
  form: { stems: [5, 8], height: [0.75, 1.0], spread: 0.2, lean: 0.22, radius: 0.006, tint: [0.7, 0.95, 0.6] },
  base: { ...spireBase, count: 10, length: [0.24, 0.34], aspect: 0.45, splay: 2.2 },
  globe: { radius: 0.075, count: 60, size: [0.05, 0.065], tile: 'floret', glassy: 0.15, tints: [[0.72, 0.55, 1], [0.78, 0.63, 1], [0.66, 0.5, 0.96]] },
};

const silverRosette = {
  habit: 'rosette',
  atlas: 'fantasy',
  form: { count: 26, length: [0.42, 0.6], rise: [0.25, 1.25], curl: 0.5, foot: 0.03, aspect: 0.22 },
  leaf: { tiles: ['agave'], dark: [0.55, 0.65, 0.72], light: [0.74, 0.83, 0.9] },
};

const lotusRings = [{ petals: 8, rise: 0.4, length: 0.15 }, { petals: 8, rise: 0.85, length: 0.13 }, { petals: 5, rise: 1.2, length: 0.1 }];

const wisteria = {
  habit: 'climber',
  atlas: 'climber',
  form: { shape: 'swag', length: 3, top: 1.05, sag: 0.25, stems: [{ radius: 0.032, twist: 2.5, coil: 0.05 }, { radius: 0.018, twist: -3.5, coil: 0.06 }] },
  leaf: { perStep: 2, size: [0.22, 0.32], dark: [0.12, 0.28, 0.08], light: [0.34, 0.52, 0.16] },
  raceme: { every: 1, perStep: [2, 4], length: [0.35, 0.7], aspect: 0.25, tiles: ['raceme0', 'raceme1', 'raceme2'], tints: [[1, 1, 1], [0.94, 0.9, 1], [1, 0.95, 1]] },
};

const meadowBush = {
  ...floweringShrub,
  form: { radius: 0.5, height: 0.62, rise: 0.62, lumps: 12, lumpiness: 0.1 },
  clusters: { count: 90, radius: [0.14, 0.2] },
  leaf: { ...floweringShrub.leaf, dark: [0.1, 0.24, 0.04], light: [0.44, 0.64, 0.12] },
  flower: { ...floweringShrub.flower, count: 3, patchy: 0.6, tiles: ['flower'], tints: [[1, 0.88, 0.36], [1, 0.98, 0.8]] },
};

export const LOW_PLANTS = {
  BUSH_MEADOW: { ...meadowBush, seed: 141 },
  BUSH_MEADOW_B: { ...meadowBush, seed: 142, form: { ...meadowBush.form, radius: 0.62, height: 0.5, lumps: 15 }, flower: { ...meadowBush.flower, count: 1, tints: [[0.95, 0.5, 0.6], [1, 0.95, 0.95]] } },
  SHRUB_FLOWERING_WHITE: { ...floweringShrub, seed: 11 },
  SHRUB_LAVENDER: { ...lavender, seed: 21 },
  SHRUB_FLOWERING_WHITE_B: { ...floweringShrub, seed: 12, form: { ...floweringShrub.form, radius: 0.58, height: 1.25, rise: 0.58 } },
  SHRUB_FLOWERING_WHITE_C: { ...floweringShrub, seed: 13, form: { ...floweringShrub.form, radius: 0.8, height: 0.95, rise: 0.66, lumps: 20 }, clusters: { ...floweringShrub.clusters, count: 190 } },
  SHRUB_LAVENDER_B: { ...lavender, seed: 22, form: { ...lavender.form, radius: 0.42, height: 0.52 }, spikes: { ...lavender.spikes, count: 520, length: [0.28, 0.38] } },
  SHRUB_LAVENDER_C: { ...lavender, seed: 23, form: { ...lavender.form, radius: 0.62, height: 0.42, lumps: 14 }, clusters: { ...lavender.clusters, count: 130 }, spikes: { ...lavender.spikes, count: 820 } },
  SHRUB_FROST_BLUE: { ...frostShrub, seed: 31 },
  SHRUB_FROST_BLUE_B: { ...frostShrub, seed: 32, form: { ...frostShrub.form, radius: 0.8, height: 1.05, rise: 0.64 }, clusters: { ...frostShrub.clusters, count: 180 } },
  HEDGE_BOX_SEGMENT: { ...clipped, seed: 71, form: { shape: 'hedge', depth: 1.0, height: 0.8, length: 4, round: 0.05 }, skin: { ...boxSkin, density: 560, size: [0.055, 0.075], depth: 0.02, jitter: 0.12 } },
  TOPIARY_CONE: {
    ...clipped, seed: 81, form: { shape: 'cone', radius: 0.4, height: 1.74, foot: 0.46 },
    planter: { width: 0.66, height: 0.5, rim: 0.04, colour: [1, 1, 1], gold: [0.86, 0.68, 0.32] },
  },
  GRASS_TUFT: {
    habit: 'tuft', atlas: 'shrub', seed: 101, form: { count: 16, height: 0.55, foot: 0.08, lean: [0.5, 1.1], aspect: 0.5, tiles: ['grass0', 'grass1'] },
    tints: [[0.85, 0.95, 0.8], [1, 1, 0.9], [0.75, 0.88, 0.7]],
  },
  GRASS_MEADOW: {
    habit: 'tuft', atlas: 'shrub', seed: 103, form: { count: 22, height: 0.5, foot: 0.12, lean: [0.5, 1.2], aspect: 0.5, tiles: ['grass0', 'grass1'] },
    tints: [[0.82, 1, 0.42], [0.95, 1, 0.5], [0.7, 0.92, 0.38]],
  },
  GRASS_MEADOW_B: {
    habit: 'tuft', atlas: 'shrub', seed: 104, form: { count: 30, height: 0.75, foot: 0.16, lean: [0.4, 1.0], aspect: 0.45, tiles: ['grass0', 'grass1'] },
    tints: [[0.78, 0.95, 0.4], [1, 1, 0.55], [0.66, 0.86, 0.34]],
  },
  LILY_PADS_CLUSTER: {
    habit: 'pads', atlas: 'climber', seed: 111, form: { count: 13, spread: 1.15, size: [0.46, 0.72] },
    pad: { tiles: ['pad0', 'pad1'], dark: [0.16, 0.34, 0.1], light: [0.32, 0.52, 0.16] },
    flower: { count: 3, buds: 1, scale: [1.3, 1.6], rings: lotusRings, bud: [{ petals: 5, rise: 1.35, length: 0.12 }], tint: [0.9, 0.95, 1], heart: [0.96, 0.94, 0.78], crystal: true },
  },
  WISTERIA_SWAG: { ...wisteria, seed: 121 },
  IVY_HANGING: {
    habit: 'climber', atlas: 'climber', seed: 131,
    form: { shape: 'curtain', width: 3, top: 2.2, reach: [0.7, 2.1], strands: 46, ledge: { back: -0.32, front: 0.04 } },
    leaf: { size: [0.07, 0.11], jitter: 0.45, ledge: 300, tiles: ['ivy', 'ivy', 'ivy3'], dark: [0.05, 0.16, 0.04], light: [0.2, 0.38, 0.1], young: [0.45, 0.6, 0.2] },
  },
  FLOWERBED_PATCH: { ...flowerbed, seed: 41, flower: { ...flowerbed.flower, tints: [[1, 1, 1], [1, 1, 1], [0.97, 0.98, 1], [0.3, 0.4, 0.98], [0.38, 0.5, 1]] } },
  FLOWERBED_PATCH_BLUE: { ...flowerbed, seed: 51, flower: { ...flowerbed.flower, tints: [[0.3, 0.44, 1], [0.38, 0.52, 1], [0.46, 0.6, 1], [0.92, 0.95, 1]] } },
  FLOWERBED_PATCH_B: { ...flowerbed, seed: 42, form: { ...flowerbed.form, radius: 0.8, height: 0.46 }, flower: { ...flowerbed.flower, tints: [[1, 1, 1], [0.97, 0.98, 1], [0.3, 0.4, 0.98], [0.38, 0.5, 1]] } },
  FLOWERBED_PATCH_BLUE_B: { ...flowerbed, seed: 52, form: { ...flowerbed.form, radius: 1.05, height: 0.36 }, clusters: { ...flowerbed.clusters, count: 190 }, flower: { ...flowerbed.flower, tints: [[0.3, 0.44, 1], [0.38, 0.52, 1], [0.92, 0.95, 1]] } },
  FLOWERBED_PATCH_LILAC_B: { ...flowerbed, seed: 62, form: { ...flowerbed.form, radius: 0.8, height: 0.44 }, flower: { ...flowerbed.flower, tints: [[0.64, 0.42, 0.95], [0.74, 0.54, 1], [0.96, 0.92, 1], [0.96, 0.92, 1]] } },
  FLOWERBED_PATCH_LILAC: { ...flowerbed, seed: 61, flower: { ...flowerbed.flower, tints: [[0.64, 0.42, 0.95], [0.74, 0.54, 1], [0.56, 0.36, 0.9], [0.96, 0.92, 1]] } },
  SHRUB_ROSE_CRYSTAL: { ...crystalRose, seed: 201 },
  SHRUB_ROSE_CRYSTAL_B: { ...crystalRose, seed: 202, form: { ...crystalRose.form, radius: 0.5, height: 1.15, rise: 0.58 } },
  SHRUB_ROSE_CRYSTAL_C: { ...crystalRose, seed: 203, form: { ...crystalRose.form, radius: 0.72, height: 0.85, lumps: 16 }, clusters: { ...crystalRose.clusters, count: 130 } },
  SHRUB_HYDRANGEA_WHITE: { ...hydrangea, seed: 211 },
  SHRUB_HYDRANGEA_WHITE_B: { ...hydrangea, seed: 212, form: { ...hydrangea.form, radius: 0.72, height: 0.8, lumps: 15 } },
  SHRUB_HYDRANGEA_BLUE: { ...hydrangea, seed: 213, flower: { ...hydrangea.flower, tints: BLUE_HEADS } },
  SHRUB_HYDRANGEA_BLUE_B: { ...hydrangea, seed: 214, form: { ...hydrangea.form, radius: 0.54, height: 1.0 }, flower: { ...hydrangea.flower, tints: BLUE_HEADS } },
  FLOWER_ALLIUM_LILAC: { ...allium, seed: 231 },
  FLOWER_ALLIUM_LILAC_B: { ...allium, seed: 232, form: { ...allium.form, stems: [3, 5], height: [0.9, 1.15] }, globe: { ...allium.globe, radius: 0.09, count: 80 } },
  FLOWER_ALLIUM_BLUE: { ...allium, seed: 233, globe: { ...allium.globe, tints: ROYAL_GLOBES } },
  FLOWER_ALLIUM_BLUE_B: { ...allium, seed: 234, form: { ...allium.form, stems: [3, 5], height: [0.9, 1.15] }, globe: { ...allium.globe, radius: 0.09, count: 80, tints: ROYAL_GLOBES } },
  FLOWER_ALLIUM_WHITE: { ...allium, seed: 235, globe: { ...allium.globe, glassy: 0.3, tints: WHITE_GLOBES } },
  FLOWER_ALLIUM_WHITE_B: { ...allium, seed: 236, form: { ...allium.form, stems: [3, 5], height: [0.9, 1.15] }, globe: { ...allium.globe, radius: 0.09, count: 80, glassy: 0.3, tints: WHITE_GLOBES } },
  FLOWER_SPIRE_BLUE: { ...frostSpire, seed: 224, florets: { ...frostSpire.florets, glassy: 0.1, tints: ROYAL_BELLS, bud: [0.5, 0.6, 0.9] } },
  FLOWER_SPIRE_BLUE_B: { ...frostSpire, seed: 225, form: { ...frostSpire.form, stems: [3, 5], height: [1.5, 1.9] }, florets: { ...frostSpire.florets, glassy: 0.1, tints: ROYAL_BELLS, bud: [0.5, 0.6, 0.9] } },
  SHRUB_SALVIA_BLUE: { ...lavender, seed: 24, spikes: { ...lavender.spikes, tints: ROYAL_SPIKES } },
  SHRUB_SALVIA_BLUE_B: { ...lavender, seed: 25, form: { ...lavender.form, radius: 0.42, height: 0.52 }, spikes: { ...lavender.spikes, count: 520, length: [0.28, 0.38], tints: ROYAL_SPIKES } },
  SHRUB_SALVIA_BLUE_C: { ...lavender, seed: 26, form: { ...lavender.form, radius: 0.62, height: 0.42, lumps: 14 }, clusters: { ...lavender.clusters, count: 130 }, spikes: { ...lavender.spikes, count: 820, tints: ROYAL_SPIKES } },
  SHRUB_HYDRANGEA_SKY: { ...hydrangea, seed: 215, flower: { ...hydrangea.flower, tints: SKY_HEADS } },
  SHRUB_HYDRANGEA_SKY_B: { ...hydrangea, seed: 216, form: { ...hydrangea.form, radius: 0.72, height: 0.8, lumps: 15 }, flower: { ...hydrangea.flower, tints: SKY_HEADS } },
  GRASS_SILVER: {
    habit: 'tuft', atlas: 'fantasy', seed: 241, form: { count: 26, height: 0.85, foot: 0.12, lean: [0.4, 1.0], aspect: 0.55, tiles: ['frostgrass0', 'frostgrass1'] },
    tints: [[0.9, 0.98, 1], [1, 1, 1], [0.82, 0.92, 0.95]],
  },
  GRASS_SILVER_B: {
    habit: 'tuft', atlas: 'fantasy', seed: 242, form: { count: 20, height: 0.6, foot: 0.1, lean: [0.6, 1.3], aspect: 0.6, tiles: ['frostgrass0', 'frostgrass1'] },
    tints: [[0.95, 1, 1], [0.86, 0.95, 1]],
  },
  SUCCULENT_AGAVE_SILVER: { ...silverRosette, seed: 251 },
  SUCCULENT_AGAVE_SILVER_B: { ...silverRosette, seed: 252, form: { ...silverRosette.form, count: 20, length: [0.32, 0.46], rise: [0.35, 1.3], curl: 0.6 } },
  FLOWER_SEA_HOLLY: {
    ...silverRosette, seed: 261, form: { ...silverRosette.form, count: 14, length: [0.2, 0.3], rise: [0.2, 0.8], curl: 0.3, aspect: 0.3 },
    heads: { count: 9, height: [0.45, 0.7], lean: 0.4, radius: 0.007, stem: [0.6, 0.68, 0.76], size: [0.12, 0.16], tile: 'thistle', tints: [[0.86, 0.9, 1], [0.78, 0.86, 1], [0.92, 0.94, 1]] },
  },
};
