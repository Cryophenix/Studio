import { LEVELS, makeBanner, regionOf } from '../../banners/banner.js';

const ASSETS = {
  FLAG_STANDARD_INDOOR: { designs: ['standard_star', 'standard_snow', 'standard_sun', 'standard_lozenge', 'standard_crescent'], box: [1.31, 0.69, 3] },
};
const STEP = 0.05;
const ERRORS = [0.004, 0.015];
export const isBanner = (asset) => asset in ASSETS;
export const makes = isBanner;
export const bannerBox = (asset) => ASSETS[asset]?.box ?? null;
const partsOf = (id) => id.split('~');
const stepped = (v) => (Math.max(STEP, Math.round(v / STEP) * STEP)).toFixed(2);
export const defaultPiece = (asset) => [asset, [ASSETS[asset].designs].flat()[0], ...ASSETS[asset].box.map(stepped)].join('~');

const built = new Map();
function pieceOf(id) {
  if (!built.has(id)) {
    const [, design, ...box] = partsOf(id), size = box.map(Number);
    const lods = Array.from({ length: LEVELS }, (_, q) => { const geo = makeBanner(design, size, q); return geo.finish(0, Object.keys(geo.parts)); });
    const { min, max } = lods[0].bounds, keys = [...new Set(lods.flatMap((lod) => lod.groups.map((g) => g.material)))];
    built.set(id, { design, size, lods, regions: Object.fromEntries(keys.map((key) => [key, regionOf(key)])), extent: [max[0] - min[0], max[2] - min[2], max[1] - min[1]], diagonal: Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) });
  }
  return built.get(id);
}

export function pieceLevels(id) {
  const { lods, regions, diagonal } = pieceOf(id);
  return { levels: lods, errors: [0, ...ERRORS.map((error) => error / diagonal)], regions };
}

