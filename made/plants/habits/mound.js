import { Vector3 } from 'three';
import { card, lerp, randomUnit, smooth } from '../grow.js';
import { UP, between, cup, pick, shell, sideOf, strip, tinted } from './cards.js';

const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const FLOOR = 0.006;

function dome(form, random) {
  const { radius, height, rise, lumps, lumpiness, lobes = 0, lobe = 0, sprawl = 0, skirt = 0 } = form;
  const ry = height * rise, y0 = height - ry, bumps = [], swells = [];
  for (let k = 0; k < lumps; k++) bumps.push({ dir: randomUnit(random), amount: lerp(0.5, 1, random()) });
  for (let k = 0; k < lobes; k++) {
    const dir = randomUnit(random);
    dir.y = Math.abs(dir.y) * 0.7;
    swells.push({ dir: dir.normalize(), amount: lerp(-0.6, 1, random()) });
  }
  const swell = (u) => 1 + lumpiness * bumps.reduce((sum, { dir, amount }) => sum + amount * Math.exp((u.dot(dir) - 1) / 0.08), 0)
    + lobe * swells.reduce((sum, { dir, amount }) => sum + amount * Math.exp((u.dot(dir) - 1) / 0.35), 0);
  const top = swell(UP), grain = random() * TAU, stretch = new Vector3(1 + sprawl * Math.cos(grain), 1, 1 + sprawl * Math.sin(grain));
  const surface = (u) => {
    const r = swell(u) / top, foot = 1 + skirt * smooth(0.15, -0.5, u.y);
    const p = new Vector3(u.x * radius * r * foot * stretch.x, y0 + u.y * ry * r, u.z * radius * r * foot * stretch.z);
    const normal = new Vector3(p.x / (radius * radius), (p.y - y0) / (ry * ry), p.z / (radius * radius)).normalize();
    return { p, normal };
  };
  return { surface, centre: new Vector3(0, y0, 0), height };
}

export function mound(plant, random) {
  const shape = dome(plant.form, random), { count, radius } = plant.clusters, clusters = [], canes = [];
  for (let k = 0; k < count; k++) {
    const y = 1 - ((k + 0.5) / count) * 2, ring = Math.sqrt(1 - y * y), a = k * GOLDEN + random() * 0.4;
    const u = new Vector3(ring * Math.cos(a), y, ring * Math.sin(a)).addScaledVector(randomUnit(random), 0.08).normalize();
    const { p, normal } = shape.surface(u), r = between(random, radius);
    if (p.y < r * 0.15) continue;
    clusters.push({ centre: p.clone().addScaledVector(normal, -r * 0.5), normal, radius: r, bloom: random() });
  }
  const breaks = plant.breaks;
  for (let k = 0; breaks && k < breaks.count; k++) {
    const u = randomUnit(random);
    u.y = lerp(0.1, 0.95, random());
    const { p, normal } = shape.surface(u.normalize()), reach = between(random, breaks.reach), r = between(random, radius) * breaks.size;
    const heading = normal.clone().addScaledVector(UP, breaks.upright).addScaledVector(randomUnit(random), 0.25).normalize(), from = p.clone().addScaledVector(normal, -0.12);
    const centre = p.clone().addScaledVector(heading, reach), bend = randomUnit(random).multiplyScalar(reach * 0.12), path = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4, q = from.clone().lerp(centre, t).addScaledVector(bend, Math.sin(t * Math.PI));
      path.push(q);
    }
    canes.push(path);
    clusters.push({ centre, normal: heading, radius: r, bloom: 1, proud: true });
  }
  return { tubes: [], clusters, shape, canes, dress: dressMound };
}

const LINING_LIFT = 0.004;

function ground(y, height) {
  return 0.5 + 0.5 * smooth(0, height * 0.45, y);
}

function dressMound(leaves, { clusters, shape, canes }, plant, random, crystal) {
  const { leaf, flower, spikes, roses, core, tiles } = plant, height = shape.height;
  shell(leaves, (dir) => {
    const { p, normal } = shape.surface(dir);
    p.addScaledVector(normal, -core.inset);
    p.y = Math.max(FLOOR, p.y);
    return { p, normal, shade: ground(p.y, height) };
  }, tiles.solid, core.colour);
  for (let k = plant.lining.count; k > 0; k--) {
    const dir = randomUnit(random);
    dir.y = Math.abs(dir.y);
    const { p, normal } = shape.surface(dir), colour = leaf.dark.map((c, i) => lerp(c, leaf.light[i], random()));
    p.addScaledVector(normal, LINING_LIFT - core.inset);
    p.y = Math.max(FLOOR + LINING_LIFT, p.y);
    card(leaves, p, normal, random() * TAU, between(random, plant.lining.size), tiles[pick(random, leaf.tiles)], tinted(colour, plant.lining.shade * ground(p.y, height)), normal);
  }
  for (const { centre, normal, radius, bloom, proud } of clusters) {
    const area = (radius / plant.clusters.radius[1]) ** 2;
    for (let k = Math.round(leaf.count * area); k > 0; k--) {
      const w = randomUnit(random).addScaledVector(normal, 0.7).normalize(), t = Math.cbrt(random());
      const at = centre.clone().addScaledVector(w, radius * (0.3 + 0.7 * t));
      const facing = w.clone().multiplyScalar(0.6).addScaledVector(normal, 0.6).addScaledVector(randomUnit(random), 0.45).normalize();
      const shade = (0.5 + 0.5 * t * t) * (0.72 + 0.28 * smooth(-0.6, 0.6, w.dot(normal))) * ground(at.y, height) * lerp(0.88, 1.06, random());
      const colour = leaf.dark.map((c, i) => lerp(c, leaf.light[i], random() * 0.8 + 0.2 * t)), size = between(random, leaf.size);
      const lit = w.clone().add(normal).normalize(), tile = tiles[pick(random, leaf.tiles)];
      if (leaf.upright) {
        const dir = w.clone().add(normal).addScaledVector(UP, leaf.upright).addScaledVector(randomUnit(random), 0.3).normalize(), from = at.clone().addScaledVector(dir, -size * 0.45);
        const side = sideOf(dir).applyAxisAngle(dir, random() * TAU), other = new Vector3().crossVectors(dir, side).normalize();
        strip(leaves, from, dir, side, size, size, tile, tinted(colour, shade), lit);
        strip(leaves, from, dir, other, size, size, tile, tinted(colour, shade), lit);
        continue;
      }
      at.y = Math.max(at.y, size * 0.35);
      card(leaves, at, facing, random() * TAU, size, tile, tinted(colour, shade), lit);
    }
    if (roses) bloomRoses(roses, centre, normal, radius, area * (proud ? roses.proud : 1), tiles, random, roses.crystal ? crystal : leaves);
    if (!flower) continue;
    const lift = smooth(-0.2, 0.6, normal.y), many = flower.count * area * lerp(flower.patchy, 1, bloom) * lerp(flower.low, 1, lift) * (proud ? flower.proud ?? 1 : 1);
    for (let k = Math.round(many); k > 0; k--) {
      const w = randomUnit(random).addScaledVector(normal, 1.1).normalize(), at = centre.clone().addScaledVector(w, radius * lerp(0.85, 1.12, random()));
      const facing = normal.clone().addScaledVector(w, 0.5).addScaledVector(randomUnit(random), 0.35).normalize();
      const shade = (0.82 + 0.18 * smooth(-0.3, 0.7, w.dot(normal))) * (0.78 + 0.22 * ground(at.y, height)) * lerp(0.92, 1, random());
      const tile = pick(random, flower.tiles), size = between(random, flower.size[tile]);
      at.y = Math.max(at.y, size * 0.35);
      card(leaves, at, facing, random() * TAU, size, tiles[tile], tinted(pick(random, flower.tints), shade), w.clone().add(normal).normalize());
    }
  }
  if (spikes) spikeUp(leaves, shape, spikes, tiles, random);
  for (const cane of canes) leafCane(leaves, cane, leaf, tiles, random);
}

function leafCane(leaves, cane, leaf, tiles, random) {
  for (let i = 1; i < cane.length; i++) {
    const along = new Vector3().subVectors(cane[i], cane[i - 1]).normalize(), facing = sideOf(along).applyAxisAngle(along, random() * TAU).addScaledVector(UP, 0.5).normalize();
    const colour = leaf.dark.map((c, k) => lerp(c, leaf.light[k], random()));
    card(leaves, cane[i - 1].clone().lerp(cane[i], 0.5), facing, random() * TAU, between(random, leaf.size) * 0.8, tiles[pick(random, leaf.tiles)], colour, facing);
  }
}

function bloomRoses(roses, centre, normal, radius, area, tiles, random, petals) {
  const lift = smooth(-0.2, 0.6, normal.y);
  for (let k = Math.round(roses.count * area * lerp(roses.low, 1, lift) + random() - 0.5); k > 0; k--) {
    const w = randomUnit(random).addScaledVector(normal, 1.4).normalize(), at = centre.clone().addScaledVector(w, radius * lerp(0.8, 1.02, random()));
    if (roses.floor) at.y = Math.max(at.y, roses.floor);
    const axis = w.clone().addScaledVector(UP, roses.upright).addScaledVector(randomUnit(random), 0.25).normalize(), bud = random() < roses.buds;
    cup(petals, at, axis, between(random, roses.scale) * (bud ? 0.7 : 1), bud ? roses.rings.slice(-2) : roses.rings, tiles[roses.tile], pick(random, roses.tints), random);
  }
}

function spikeUp(leaves, shape, spikes, tiles, random) {
  for (let k = 0; k < spikes.count; k++) {
    const u = randomUnit(random);
    u.y = Math.abs(u.y) * 0.9 + 0.1;
    u.normalize();
    const { p, normal } = shape.surface(u);
    if (p.y < 0.05) continue;
    const from = p.clone().lerp(shape.centre, spikes.sink), dir = normal.clone().multiplyScalar(spikes.splay).add(UP).addScaledVector(randomUnit(random), 0.18).normalize();
    const length = between(random, spikes.length) * lerp(0.8, 1, smooth(0, 1, normal.y)), width = length * spikes.aspect;
    const side = sideOf(dir).applyAxisAngle(dir, random() * TAU), other = new Vector3().crossVectors(dir, side).normalize();
    const shade = lerp(0.82, 1.04, random()) * (0.75 + 0.25 * smooth(0, shape.height, p.y)), colour = tinted(pick(random, spikes.tints), shade), tile = tiles[pick(random, spikes.tiles)];
    const lit = dir.clone().add(normal).normalize();
    strip(leaves, from, dir, side, length, width, tile, colour, lit);
    strip(leaves, from, dir, other, length, width, tile, colour, lit);
  }
}
