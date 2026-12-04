import { pierLantern } from './lantern.js';

const PIER = 'LANTERN_PIER_GILT';
const REGIONS = { gilt: 'gilt', iron: 'iron', blue: 'lapis', wax: 'wax', flame: 'flame', glass: 'glass' };
const ERRORS = [0.006, 0.02];
const GATE_FROM = 0.9;

const isLamp = (asset) => asset === PIER;
export const makes = isLamp;
const partsOf = (id) => id.split('~');

const built = new Map();
function lampOf(id) {
  if (!built.has(id)) {
    const [, size] = partsOf(id), lamp = pierLantern({ size }), { min, max } = lamp.lods[0].bounds;
    built.set(id, { lamp, diagonal: Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) });
  }
  return built.get(id);
}

export function pieceLevels(id) {
  const { lamp, diagonal } = lampOf(id);
  return { levels: lamp.lods, errors: [0, ...ERRORS.map((error) => error / diagonal)], regions: REGIONS, ownLight: true };
}

export const defaultPiece = (asset, size) => [asset, size[2] > GATE_FROM ? 'gate' : 'newel'].join('~');
