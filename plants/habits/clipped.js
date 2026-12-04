import { Vector3 } from 'three';
import { card, lerp, randomUnit, smooth } from '../grow.js';
import { UP, between, block, grid, inner, pick, revolve, tinted } from './cards.js';

const TAU = Math.PI * 2;
const END_GAP = 0.005;

function hedge({ depth, height, length, round }) {
  const half = new Vector3(depth / 2, height, length / 2), inner = new Vector3(depth / 2 - round, height - round, length / 2);
  const faces = [
    { area: depth * length, at: (a, b) => new Vector3(lerp(-half.x, half.x, a), height, lerp(-half.z, half.z, b)) },
    { area: height * length, at: (a, b) => new Vector3(half.x, a * height, lerp(-half.z, half.z, b)) },
    { area: height * length, at: (a, b) => new Vector3(-half.x, a * height, lerp(-half.z, half.z, b)) },
    { area: depth * height, at: (a, b) => new Vector3(lerp(-half.x, half.x, a), b * height, half.z) },
    { area: depth * height, at: (a, b) => new Vector3(lerp(-half.x, half.x, a), b * height, -half.z) },
  ];
  const total = faces.reduce((sum, face) => sum + face.area, 0);
  const sample = (random) => {
    let pickAt = random() * total, face = faces[0];
    for (face of faces) if ((pickAt -= face.area) <= 0) break;
    const p = face.at(random(), random()), q = new Vector3(Math.max(-inner.x, Math.min(inner.x, p.x)), Math.min(inner.y, p.y), Math.max(-inner.z, Math.min(inner.z, p.z)));
    const away = new Vector3().subVectors(p, q);
    if (away.lengthSq() < 1e-8) return { p, normal: new Vector3(0, 0, Math.sign(p.z)), end: true };
    const normal = away.normalize();
    return { p: q.addScaledVector(normal, round), normal };
  };
  const core = (leaves, tile, colour, inset) => {
    // a rounded edge lies round * (sqrt(2) - 1) inside the sharp corner of the box
    const side = inset + round * (Math.SQRT2 - 1), end = inset + END_GAP;
    block(leaves, new Vector3(-half.x + side, 0, -half.z + end), new Vector3(half.x - side, height - side, half.z - end), tile, colour);
  };
  const keep = (p, size) => { p.z = Math.max(-half.z + size / 2, Math.min(half.z - size / 2, p.z)); };
  return { area: total, sample, core, height, keep };
}

function cone({ radius, height, foot }) {
  const slant = Math.hypot(radius, height), area = Math.PI * radius * slant;
  const sample = (random) => {
    const s = 1 - Math.sqrt(random()), a = random() * TAU, r = radius * (1 - s), c = Math.cos(a), d = Math.sin(a);
    return { p: new Vector3(c * r, foot + s * height, d * r), normal: new Vector3(c * height, radius, d * height).normalize() };
  };
  const core = (leaves, tile, colour, inset) => revolve(leaves, Array.from({ length: 13 }, (_, i) => {
    const s = i / 12;
    return { y: foot + s * (height - inset * 2), r: Math.max(0.001, (radius - inset) * (1 - s)), shade: lerp(0.7, 1, s) };
  }), tile, colour);
  return { area, sample, core, height: foot + height };
}

function ball({ radius, sink }) {
  const centre = radius * (1 - sink), area = 4 * Math.PI * radius * radius * (1 - sink / 2);
  const sample = (random) => {
    let normal;
    do normal = randomUnit(random); while (centre + normal.y * radius < radius * 0.04);
    return { p: new Vector3(0, centre, 0).addScaledVector(normal, radius), normal };
  };
  const core = (leaves, tile, colour, inset) => revolve(leaves, Array.from({ length: 17 }, (_, i) => {
    const polar = Math.PI * (1 - i / 16), y = centre + Math.cos(polar) * (radius - inset);
    return { y: Math.max(0.005, y), r: Math.max(0.001, Math.sin(polar) * (radius - inset)), shade: lerp(0.6, 1, i / 16) };
  }), tile, colour);
  return { area, sample, core, height: centre + radius };
}

function spiral({ radius, height, foot, turns, tube, trunk }) {
  const thick = (s) => tube * lerp(1, 0.4, s), reach = (s) => Math.max(0.02, (radius - thick(s)) * (1 - s) ** 0.85);
  const centreAt = (s) => {
    const a = turns * TAU * s;
    return { radial: new Vector3(Math.cos(a), 0, Math.sin(a)), centre: new Vector3(Math.cos(a) * reach(s), foot + tube + s * (height - tube * 1.6), Math.sin(a) * reach(s)) };
  };
  const STEPS = 96, weights = Array.from({ length: STEPS }, (_, i) => {
    const s = (i + 0.5) / STEPS;
    return thick(s) * Math.hypot(TAU * turns * reach(s), height) / STEPS * TAU;
  });
  const area = weights.reduce((sum, w) => sum + w, 0), most = Math.max(...weights);
  const point = (s, angle, out = 0) => {
    const { radial, centre } = centreAt(s), dir = radial.clone().multiplyScalar(Math.cos(angle)).addScaledVector(UP, Math.sin(angle));
    return { p: centre.addScaledVector(dir, thick(s) + out), normal: dir };
  };
  const sample = (random) => {
    let s;
    do s = random(); while (random() * most > weights[Math.min(STEPS - 1, Math.floor(s * STEPS))]);
    return point(s, random() * TAU);
  };
  const core = (leaves, tile, colour, inset) => {
    revolve(leaves, Array.from({ length: 9 }, (_, i) => {
      const s = i / 8;
      return { y: foot + s * height, r: Math.max(0.001, radius * trunk * (1 - s)), shade: lerp(0.45, 0.7, s) };
    }), tile, colour, 16);
    const [u0, v0, u1, v1] = inner(tile), rows = Math.round(turns * 24), around = 10, base = leaves.count;
    for (let i = 0; i <= rows; i++) {
      for (let j = 0; j <= around; j++) {
        const s = i / rows, { p, normal } = point(s, (j / around) * TAU, -inset - thick(s) * 0.05);
        leaves.vertex(p, normal, lerp(u0, u1, j / around), lerp(v0, v1, (i % 2)), tinted(colour, lerp(0.6, 1, smooth(-0.8, 0.8, normal.y))));
      }
    }
    grid(leaves, base, rows, around);
  };
  const garland = (random, lift) => point(random() ** 0.8, lerp(lift[0], lift[1], random()), 0.01);
  return { area, sample, core, garland, height: foot + height };
}

const SHAPES = { hedge, cone, ball, spiral };

const LINING_LIFT = 0.004;

export function clipped(plant) {
  return { tubes: [], clusters: [], shape: SHAPES[plant.form.shape](plant.form), dress: dressClipped };
}

function dressClipped(leaves, { shape }, plant, random) {
  const { skin, core, planter, tiles } = plant;
  shape.core(leaves, tiles.solid, core.colour, core.inset);
  if (planter) {
    const { width, height, rim, colour, gold } = planter;
    block(leaves, new Vector3(-width / 2, 0, -width / 2), new Vector3(width / 2, height, width / 2), tiles.marble, colour);
    block(leaves, new Vector3(-width / 2 - 0.02, height - rim, -width / 2 - 0.02), new Vector3(width / 2 + 0.02, height, width / 2 + 0.02), tiles.marble, gold);
  }
  for (let k = Math.round(shape.area * skin.lining.density); k > 0; k--) {
    const { p, normal } = shape.sample(random), colour = skin.dark.map((c, i) => lerp(c, skin.light[i], random()));
    p.addScaledVector(normal, LINING_LIFT - core.inset);
    card(leaves, p, normal, random() * TAU, between(random, skin.lining.size), tiles[pick(random, skin.tiles)], tinted(colour, skin.lining.shade), normal);
  }
  for (let k = Math.round(shape.area * skin.density); k > 0; k--) {
    const { p, normal, end } = shape.sample(random), deep = random(), size = between(random, skin.size);
    p.addScaledVector(normal, end ? -deep * skin.depth : -deep * skin.depth + size * 0.12);
    if (shape.keep && !end) shape.keep(p, size);
    const facing = end ? normal.clone() : normal.clone().addScaledVector(randomUnit(random), skin.jitter).normalize();
    const shade = lerp(0.62, 1, (1 - deep) ** 1.5) * (0.62 + 0.38 * smooth(0, shape.height * 0.6, p.y)) * (0.82 + 0.18 * smooth(-0.8, 0.6, normal.y)) * lerp(0.9, 1.08, random());
    const colour = skin.dark.map((c, i) => lerp(c, skin.light[i], random()));
    card(leaves, p, facing, random() * TAU, size, tiles[pick(random, skin.tiles)], tinted(colour, shade), normal.clone().addScaledVector(randomUnit(random), 0.15).normalize());
  }
  if (skin.frost) frost(leaves, shape, skin, tiles, random);
  if (plant.garland) wreathe(leaves, shape, plant.garland, tiles, random);
}

function frost(leaves, shape, { frost: { share, tints, size, rise, tiles: names = ['boxleaf'] } }, tiles, random) {
  for (let k = Math.round(shape.area * share); k > 0; k--) {
    const { p, normal, end } = shape.sample(random);
    if (end || random() > smooth(rise[0], rise[1], normal.y)) continue;
    const across = between(random, size);
    p.addScaledVector(normal, across * 0.15);
    const facing = normal.clone().addScaledVector(randomUnit(random), 0.5).normalize();
    card(leaves, p, facing, random() * TAU, across, tiles[pick(random, names)], tinted(pick(random, tints), lerp(0.88, 1.04, random())), normal.clone().addScaledVector(UP, 0.4).normalize());
  }
}

function wreathe(leaves, shape, garland, tiles, random) {
  for (let k = garland.count; k > 0; k--) {
    const { p, normal } = shape.garland(random, garland.lift), size = between(random, garland.size);
    const facing = normal.clone().addScaledVector(randomUnit(random), 0.35).normalize();
    card(leaves, p.addScaledVector(normal, size * 0.2), facing, random() * TAU, size, tiles[pick(random, garland.tiles)], tinted(pick(random, garland.tints), lerp(0.9, 1.04, random())), normal);
  }
}
