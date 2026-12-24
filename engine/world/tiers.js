export const TIERS = {
  weak: { label: 'Light', pixels: 1.1e6, pictures: 256, kinds: ['colour', 'orm'], aniso: 1, normals: false, soft: false, samples: 4, shadows: 4096, near: { size: 2048, half: 14, casts: { error: 0.05, walls: 0.03, least: 0.15 } }, casts: { error: 0.2, walls: 0.12, least: 0.45 }, errorPixels: 0.6, plantPixels: 12, leastPixels: 2, triangles: 850000, trianglesLeast: 600000, draws: 320, inside: 14, vertices: 1600000, light: [256, 128, 256] },
  middle: { label: 'Middle', pixels: 2.2e6, pictures: 512, kinds: ['colour', 'normal', 'orm'], aniso: 2, normals: true, soft: false, samples: 4, shadows: 4096, near: { size: 2048, half: 14, casts: { error: 0.02, walls: 0.015, least: 0.06 } }, casts: { error: 0.1, walls: 0.06, least: 0.25 }, errorPixels: 0.5, plantPixels: Infinity, leastPixels: 2, triangles: 800000, trianglesLeast: 0, draws: 400, inside: 25, vertices: 2400000, light: [256, 128, 256] },
  strong: { label: 'Full', pixels: 5e6, pictures: 512, kinds: ['colour', 'normal', 'orm'], aniso: 8, normals: true, soft: true, samples: 4, shadows: 4096, near: { size: 3072, half: 15, casts: { error: 0.01, walls: 0.01, least: 0.04 } }, casts: { error: 0.06, walls: 0.04, least: 0.15 }, errorPixels: 0.4, plantPixels: Infinity, leastPixels: 1.5, triangles: 1400000, trianglesLeast: 0, draws: 560, inside: 40, vertices: 3200000, light: [256, 128, 256] },
};

const { errorPixels, plantPixels, leastPixels, triangles, draws, casts, near, kinds, aniso, normals, soft, samples } = TIERS.weak;
export const firstOf = (tier) => ({ ...tier, errorPixels, plantPixels, leastPixels, triangles, draws, casts, near: { ...tier.near, casts: near.casts }, kinds, aniso, normals, soft, samples });

const CARDS = [
  ['strong', /geforce (rtx|gtx (9[78]0|1[06][5-8]0))|quadro rtx|rtx a?\d{4}|radeon (rx|pro) ?\w* ?[5-9]\d{3}|arc\(?t?m?\)? [ab][357]\d0|apple m\d+ (pro|max|ultra)|apple m[2-9]/i],
  ['middle', /geforce|quadro|iris|arc|radeon|vega|apple (m1|gpu)|adreno \(tm\) (7[3-9]\d|8\d\d)|mali-g7[1-9]\d|immortalis/i],
];
export const tierFor = (card) => CARDS.find(([, words]) => words.test(card))?.[0] ?? 'weak';
