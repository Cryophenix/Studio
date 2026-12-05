import { Geo } from '../../pipeline/bake/made/lantern.js';
import { border, clothSheet, emblem, fringe, pictureFace, surface, tassels } from './cloth.js';
import { ball, lathe, rod, slab, tube } from './solids.js';
import { DESIGNS } from './designs/index.js';

const METALS = ['gilt', 'silver', 'bronze', 'iron', 'marble'];
const QUALITY = [
  { perFold: 9, least: 24, rows: 18, cells: 26, sides: 12, small: 7, tube: 6, teeth: 40 },
  { perFold: 5, least: 14, rows: 9, cells: 13, sides: 7, small: 5, tube: 4, teeth: 18 },
  { perFold: 3, least: 7, rows: 5, cells: 6, sides: 4, small: 3, tube: 3, teeth: 6 },
];
const THICK = 0.012;
const FINIAL = 0.055;
const FACE_LIFT = 0.0045;

export const bannerDesign = (name, designs = DESIGNS) => {
  if (name && typeof name === 'object') return name;
  const design = designs[name];
  if (!design) throw new Error(`no banner design ${name}: one of ${Object.keys(designs).join(', ')}`);
  return design;
};

const THREADS = { gold: '#d0a440', silver: '#d9dde3' };

export const keyOf = (colour) => (METALS.includes(colour) ? colour : `cloth:${(THREADS[colour] ?? colour).toLowerCase()}`);
export const regionOf = (key) => (key.startsWith('cloth:') ? { material: 'cloth', colour: key.slice(6) } : { material: key, colour: null });

const shifted = ([x, y, z]) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

function finial(g, mat, kind, end, axis, r, sides) {
  const tip = axis.map((v) => v * r);
  const profiles = {
    ball: [[r * 1.3, 0], [r * 1.3, r * 0.7], [r * 0.7, r * 1.1], [r * 0.7, r * 1.5]],
    spear: [[r * 1.3, 0], [r * 1.3, r * 0.8], [r * 0.8, r * 1.3], [r * 1.9, r * 3.2], [r * 0.1, r * 7]],
    pine: [[r * 1.3, 0], [r * 1.3, r * 0.7], [r * 0.6, r * 1.1], [r * 1.6, r * 2.2], [r * 1.5, r * 3.2], [r * 0.7, r * 4.2], [r * 0.05, r * 4.8]],
    acorn: [[r * 1.2, 0], [r * 1.5, r * 0.9], [r * 1.6, r * 1.6], [r * 1.0, r * 2.0], [r * 1.25, r * 2.4], [r * 1.2, r * 3.4], [r * 0.08, r * 4.3]],
  };
  lathe(g, mat, profiles[kind] ?? profiles.ball, sides, { at: end, axis });
  if ((kind ?? 'ball') === 'ball') ball(g, mat, end.map((v, i) => v + tip[i] * 2.7), r * 1.6, sides, axis);
}

function crossbar(g, design, W, y, z, r, q) {
  const mat = design.rod?.metal ?? 'gilt', over = (design.rod?.over ?? 0.05) * W, half = W / 2 + over;
  rod(g, mat, [-half, y, z], [half, y, z], r, q.sides);
  for (const side of [-1, 1]) finial(g, mat, design.rod?.finial, [side * half, y, z], [side, 0, 0], r, q.sides);
  lathe(g, keyOf(design.cloth.colour), [[r * 1.6, -W / 2], [r * 1.6, W / 2]], q.sides, { at: [0, y, z], axis: [1, 0, 0] });
  return half;
}

const columnsOf = (design, q) => Math.max(q.least, Math.round((design.cloth.folds ?? 4) * q.perFold));
const twoSided = (design) => design.sides === 2 || design.kind === 'flag';

function faces(design) {
  const front = { border: design.border, emblem: design.emblem };
  if (design.back) return [{ ...front, sides: [1] }, { ...design.back, sides: [-1] }];
  return [{ ...front, sides: twoSided(design) ? [1, -1] : [1] }];
}

function dressed(g, design, S, q) {
  const cell = S.across / q.cells, colour = keyOf(design.cloth.colour);
  clothSheet(g, colour, S, { columns: columnsOf(design, q), rows: q.rows, thick: THICK });
  for (const face of faces(design)) {
    if (face.border && !face.emblem?.image) border(g, keyOf, S, face.border, { thick: THICK, cell, sides: face.sides });
    if (Array.isArray(face.emblem)) emblem(g, keyOf, S, face.emblem, { thick: THICK, cell, sides: face.sides });
  }
  if (design.fringe) fringe(g, keyOf(design.fringe.colour ?? 'gold'), S, design.fringe, { teeth: Math.max(4, Math.round((q.teeth * S.across) / 1.5)), thick: THICK });
  if (design.tassels) tassels(g, keyOf(design.tassels.colour ?? 'gold'), S, design.tassels, { sides: q.small });
}

const below = (design) => Math.max(design.tassels?.length ?? 0, design.fringe?.length ?? 0);

function standard(design, [L, D, H], q) {
  const g = new Geo(), metal = design.pole?.metal ?? 'gilt', pr = Math.max(0.014, 0.0085 * H), spear = pr * 7, poleTop = H - spear;
  const foot = Math.min(0.32, Math.min(L, D) * 0.45), footTop = foot * 0.75;
  const over = design.rod?.over ?? 0.05, W = Math.min(L / (1 + 2 * (over + FINIAL)), (design.cloth.width ?? 0.32) * H), r = pr * 0.7;
  const barY = poleTop - (design.crossbar?.below ?? 0.05) * H, z = pr * 2.4, top = barY - r * 0.7;
  const reach = Math.min((design.cloth.drop ?? 0.46) * H, top - footTop - below(design) * W - 0.2);
  rod(g, metal, [0, footTop * 0.9, 0], [0, poleTop, 0], pr, q.sides);
  finial(g, metal, design.pole?.finial ?? 'spear', [0, poleTop, 0], [0, 1, 0], pr, q.sides);
  const S = surface(design.cloth, { across: W, reach });
  const cloth = new Geo();
  dressed(cloth, design, S, q);
  g.add(cloth, shifted([0, top, z]));
  const half = crossbar(g, design, W, barY, z, r, q);
  for (const side of [-1, 1]) tube(g, keyOf(design.cords?.colour ?? 'gold'), [[side * (half - r * 2.5), barY, z], [0, poleTop - pr, pr]], r * 0.3, q.tube);
  lathe(g, metal, [[foot, 0.04], [foot, footTop * 0.2], [foot * 0.82, footTop * 0.32], [foot * 0.5, footTop * 0.48], [foot * 0.3, footTop * 0.7], [pr * 1.8, footTop * 0.85], [pr * 1.6, footTop]], q.sides, {});
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
    ball(g, metal, [Math.cos(a) * foot * 0.82, 0.04, Math.sin(a) * foot * 0.82], 0.04, q.small);
  }
  return { geo: g, surface: S, origin: [0, top, z] };
}

function hanging(design, [L, D, H], q) {
  const g = new Geo(), over = design.rod?.over ?? 0.05, W = L / (1 + 2 * (over + FINIAL)), r = Math.max(0.008, (design.rod?.radius ?? 0.012) * W);
  const mount = design.mount ?? 'rod', rise = mount === 'cords' ? (design.cords?.rise ?? 0.16) * W : r * 1.6, rodY = H - rise - r, top = rodY - r * 0.7;
  const reach = Math.max(W * 0.3, top - below(design) * W);
  const S = surface(design.cloth, { across: W, reach });
  const cloth = new Geo();
  dressed(cloth, design, S, q);
  g.add(cloth, shifted([0, top, 0]));
  const half = crossbar(g, design, W, rodY, 0, r, q), metal = design.rod?.metal ?? 'gilt';
  if (mount === 'cords') {
    const hook = [0, H - r, 0], cord = keyOf(design.cords?.colour ?? 'gold');
    for (const side of [-1, 1]) tube(g, cord, [[side * (half - r * 3), rodY, 0], [side * W * 0.2, rodY + rise * 0.7, 0], hook], r * 0.28, q.tube);
    ball(g, metal, hook, r * 0.9, q.small);
  }
  if (mount === 'brackets') {
    const wall = -D / 2, arm = Math.min(0.6, Math.max(0.12, -wall)), steps = 8;
    for (const side of [-1, 1]) {
      const x = side * (W / 2 + over * W * 0.45);
      const path = Array.from({ length: steps + 1 }, (_, i) => {
        const a = (Math.PI / 2) * (i / steps);
        return [x, rodY - arm * 0.55 * (1 - Math.sin(a)), wall * Math.cos(a)];
      });
      tube(g, metal, path, r * 0.45, q.tube);
      slab(g, metal, [x - r * 1.6, rodY - arm * 0.7, wall], [x + r * 1.6, rodY - arm * 0.4, wall + r * 0.5]);
      ball(g, metal, [x, rodY, 0], r * 1.15, q.small);
    }
  }
  return { geo: g, surface: S, origin: [0, top, 0] };
}

function flag(design, [L, , H], q) {
  const g = new Geo(), metal = design.pole?.metal ?? 'gilt', pr = 0.006 * H + 0.012, knob = pr * 2.3, poleTop = H - knob * 2;
  const block = Math.max(0.28, 0.07 * H), blockTop = block * 0.5;
  const A = (design.cloth.hoist ?? 0.3) * H, B = Math.min(A * (design.cloth.ratio ?? 1.5), L - pr - 0.05), top = poleTop - 0.03 * H;
  slab(g, design.pole?.base ?? 'marble', [-block / 2, 0, -block / 2], [block / 2, blockTop, block / 2]);
  lathe(g, metal, [[pr * 2.6, blockTop], [pr * 2.6, blockTop + pr * 1.2], [pr * 1.6, blockTop + pr * 2.4], [pr * 1.2, blockTop + pr * 3]], q.sides, {});
  rod(g, metal, [0, blockTop, 0], [0, poleTop, 0], pr, q.sides);
  lathe(g, metal, [[pr * 1.5, poleTop - pr * 0.4], [pr * 1.5, poleTop + pr * 0.4]], q.sides, {});
  ball(g, metal, [0, poleTop + knob, 0], knob, q.sides);
  for (const y of [top, top - A]) lathe(g, metal, [[pr * 1.25, y - pr * 0.5], [pr * 1.25, y + pr * 0.5]], q.small, {});
  const S = surface(design.cloth, { across: A, reach: B, hanging: false, offset: pr });
  const cloth = new Geo();
  dressed(cloth, design, S, q);
  g.add(cloth, shifted([0, top, 0]));
  return { geo: g, surface: S, origin: [0, top, 0] };
}

const KINDS = { standard, hanging, flag };
export const BANNER_KINDS = Object.keys(KINDS);

function built(name, box, q) {
  const design = bannerDesign(name), kind = KINDS[design.kind];
  if (!kind) throw new Error(`banner design ${name} has kind ${design.kind}: one of ${BANNER_KINDS.join(', ')}`);
  return kind(design, box, QUALITY[q]);
}

export const makeBanner = (name, box, q) => built(name, box, q).geo;

export function bannerFace(name, box, picture = null, designs = DESIGNS) {
  const design = bannerDesign(name, designs), all = faces(design);
  const pictured = picture ? all.map((face) => ({ ...face, emblem: { image: picture } })) : all.filter((face) => face.emblem?.image);
  if (!pictured.length) return null;
  const { surface: S, origin } = built(design, box, 0), face = pictureFace(S, { columns: columnsOf(design, QUALITY[0]), rows: QUALITY[0].rows });
  return {
    points: face.points.map((row) => row.map((p) => p.map((v, i) => v + origin[i]))),
    normals: face.normals,
    uvs: face.uvs,
    lift: THICK / 2 + FACE_LIFT,
    faces: pictured.flatMap((each) => each.sides.map((side) => ({ side, picture: each.emblem.image }))),
  };
}

export const LEVELS = QUALITY.length;
