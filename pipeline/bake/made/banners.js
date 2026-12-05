import { LEVELS, bannerDesign, bannerFace, makeBanner, regionOf } from '../../../made/banners/banner.js';
import { DESIGNS } from '../../../made/banners/designs/index.js';

const STEP = 0.05;
const ERRORS = [0.004, 0.015];
const partsOf = (id) => id.split('~');
const stepped = (v) => (Math.max(STEP, Math.round(v / STEP) * STEP)).toFixed(2);

export function bannerMaker({ assets, designs = {} }) {
  const known = { ...DESIGNS, ...designs };
  const built = new Map();
  function pieceOf(id) {
    if (!built.has(id)) {
      const [, name, ...box] = partsOf(id), size = box.map(Number), design = bannerDesign(name, known);
      const lods = Array.from({ length: LEVELS }, (_, q) => { const geo = makeBanner(design, size, q); return geo.finish(0, Object.keys(geo.parts)); });
      const { min, max } = lods[0].bounds, keys = [...new Set(lods.flatMap((lod) => lod.groups.map((g) => g.material)))];
      built.set(id, { lods, regions: Object.fromEntries(keys.map((key) => [key, regionOf(key)])), diagonal: Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) });
    }
    return built.get(id);
  }
  return {
    designs: known,
    bannerFace: (name, box, picture) => bannerFace(name, box, picture, known),
    isBanner: (asset) => asset in assets,
    bannerBox: (asset) => assets[asset]?.box ?? null,
    defaultPiece: (asset) => [asset, [assets[asset].designs].flat()[0], ...assets[asset].box.map(stepped)].join('~'),
    pieceLevels(id) {
      const { lods, regions, diagonal } = pieceOf(id);
      return { levels: lods, errors: [0, ...ERRORS.map((error) => error / diagonal)], regions };
    },
  };
}

const STUDIO = bannerMaker({
  assets: {
    FLAG_STANDARD_INDOOR: { designs: ['standard_star', 'standard_snow', 'standard_sun', 'standard_lozenge', 'standard_crescent'], box: [1.31, 0.69, 3] },
  },
});

export const { isBanner, bannerBox, defaultPiece, pieceLevels } = STUDIO;
