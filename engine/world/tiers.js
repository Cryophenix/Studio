export const TIERS = {
  weak: { label: 'Light', pixels: 1.1e6, pictures: 256, kinds: ['colour', 'orm'], aniso: 1, normals: false, soft: false, samples: 0, shadows: 4096, casts: { error: 0.35, walls: 0.15, least: 0.6 }, sky: 2048, errorPixels: 0.6, leastPixels: 2, triangles: 320000, draws: 230, inside: 14, light: [256, 128, 256] },
  middle: { label: 'Middle', pixels: 2.2e6, pictures: 512, kinds: ['colour', 'normal', 'orm'], aniso: 2, normals: true, soft: false, samples: 2, shadows: 4096, casts: { error: 0.25, walls: 0.15, least: 0.4 }, sky: 4096, errorPixels: 0.5, leastPixels: 2, triangles: 800000, draws: 400, inside: 25, light: [256, 128, 256] },
  strong: { label: 'Full', pixels: 5e6, pictures: 512, kinds: ['colour', 'normal', 'orm'], aniso: 8, normals: true, soft: true, samples: 4, shadows: 5120, casts: { error: 0.15, walls: 0.15, least: 0.25 }, sky: 6144, errorPixels: 0.4, leastPixels: 1.5, triangles: 1300000, draws: 560, inside: 40, light: [256, 128, 256] },
};

const CARDS = [
  ['strong', /geforce (rtx|gtx (9[78]0|1[06][5-8]0))|quadro rtx|rtx a?\d{4}|radeon (rx|pro) ?\w* ?[5-9]\d{3}|arc\(?t?m?\)? [ab][357]\d0|apple m\d+ (pro|max|ultra)|apple m[2-9]/i],
  ['middle', /geforce|quadro|iris|arc|radeon|vega|apple (m1|gpu)|adreno \(tm\) (7[3-9]\d|8\d\d)|mali-g7[1-9]\d|immortalis/i],
];
export const tierFor = (card) => CARDS.find(([, words]) => words.test(card))?.[0] ?? 'weak';
