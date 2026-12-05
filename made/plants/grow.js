import { Quaternion, Vector3 } from 'three';
import { columnar } from './habits/columnar.js';
import * as lowHabits from './habits/low.js';
import { standard } from './habits/standard.js';
import { weeping } from './habits/weeping.js';

const TAU = Math.PI * 2;
const BARK_TILE = 0.6;
const CROWN_EDGE = 0.78;

export function seeded(seed) {
  let a = seed;
  return () => {
    // mulberry32
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export function wave(x, seed) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  const hash = (n) => {
    const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  return (hash(i) * (1 - u) + hash(i + 1) * u) * 2 - 1;
}

class Surface {
  positions = [];
  normals = [];
  uvs = [];
  colours = [];
  indices = [];

  get count() {
    return this.positions.length / 3;
  }

  vertex(p, n, u, v, colour) {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(n.x, n.y, n.z);
    this.uvs.push(u, v);
    this.colours.push(colour[0], colour[1], colour[2]);
    return this.count - 1;
  }
}

export function tube(wood, path, sides, random, tint = [1, 1, 1]) {
  const around = Math.max(1, Math.round((TAU * path[0].r) / BARK_TILE)), alongScale = around / (TAU * path[0].r);
  const base = wood.count, tangent = new Vector3(), before = new Vector3(), normal = new Vector3(), binormal = new Vector3(), out = new Vector3(), turn = new Quaternion();
  let along = random() * 4;
  path.forEach(({ p, r, shade }, i) => {
    tangent.subVectors(path[Math.min(path.length - 1, i + 1)].p, path[Math.max(0, i - 1)].p).normalize();
    if (i === 0) normal.set(Math.abs(tangent.y) > 0.9 ? 1 : 0, Math.abs(tangent.y) > 0.9 ? 0 : 1, 0);
    else {
      normal.applyQuaternion(turn.setFromUnitVectors(before, tangent));
      along += p.distanceTo(path[i - 1].p) * alongScale;
    }
    normal.addScaledVector(tangent, -normal.dot(tangent)).normalize();
    before.copy(tangent);
    binormal.crossVectors(tangent, normal);
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * TAU;
      out.copy(normal).multiplyScalar(Math.cos(a)).addScaledVector(binormal, Math.sin(a));
      wood.vertex(new Vector3().copy(p).addScaledVector(out, r), out, (j / sides) * around, along, tint.map((c) => c * shade));
    }
  });
  const row = sides + 1;
  for (let i = 0; i + 1 < path.length; i++) {
    for (let j = 0; j < sides; j++) {
      const a = base + i * row + j, b = a + row;
      wood.indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
}

export function card(leaves, centre, facing, roll, size, tile, colour, shading) {
  const across = new Vector3(facing.z, 0, -facing.x);
  if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
  across.normalize();
  const up = new Vector3().crossVectors(facing, across), c = Math.cos(roll) * size / 2, s = Math.sin(roll) * size / 2;
  const a = new Vector3().copy(across).multiplyScalar(c).addScaledVector(up, s), b = new Vector3().copy(across).multiplyScalar(-s).addScaledVector(up, c);
  const [u0, v0, u1, v1] = tile, base = leaves.count;
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    leaves.vertex(new Vector3().copy(centre).addScaledVector(a, x).addScaledVector(b, y), shading, x < 0 ? u0 : u1, y < 0 ? v1 : v0, colour);
  }
  leaves.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

export function randomUnit(random) {
  const z = random() * 2 - 1, a = random() * TAU, s = Math.sqrt(1 - z * z);
  return new Vector3(s * Math.cos(a), z, s * Math.sin(a));
}

function spreading(plant, random) {
  const between = ([a, b]) => lerp(a, b, random());
  const { height, spread, trunk, limbs, twigs, cluster } = plant;
  const crown = { centre: new Vector3(0, lerp(trunk.height, height, 0.45), 0), radii: new Vector3(spread / 2, (height - trunk.height) * 0.75, spread / 2) };
  const inCrown = (p) => new Vector3().subVectors(p, crown.centre).divide(crown.radii);
  const tubes = [], clusters = [];

  function shoot(from, heading, length, radius, tip, level, wander = twigs.wander[level], lift = twigs.lift[level]) {
    const steps = Math.max(3, Math.round(length / twigs.step[level])), p = from.clone(), d = heading.clone(), a = random() * 100, b = random() * 100;
    const path = [{ p: p.clone(), r: radius, d: d.clone(), shade: 1 }];
    for (let k = 1; k <= steps; k++) {
      const s = k / steps;
      d.x += wave(k * 0.33, a) * wander;
      d.y += wave(k * 0.33, b) * wander * 0.55 + lift;
      d.z += wave(k * 0.33, a + b) * wander;
      const q = inCrown(p), edge = q.length();
      if (edge > CROWN_EDGE) d.addScaledVector(q.divide(crown.radii).normalize(), -(edge - CROWN_EDGE) * 2.2);
      p.addScaledVector(d.normalize(), length / steps);
      path.push({ p: p.clone(), r: lerp(radius, tip, Math.pow(s, 0.85)), d: d.clone(), shade: level > 1 ? 0.8 : 1 });
    }
    return path;
  }

  function bud(at, radius, scatter = 0) {
    const centre = at.clone();
    if (scatter) centre.add(new Vector3(lerp(-scatter, scatter, random()), lerp(-scatter * 0.3, scatter, random()), lerp(-scatter, scatter, random())));
    clusters.push({ centre, radius });
  }

  function branch(from, heading, length, radius, level) {
    const last = level === twigs.step.length - 1;
    const path = shoot(from, heading, length, radius, last ? twigs.tip : Math.max(twigs.tip, radius * 0.25), level);
    tubes.push({ path, sides: twigs.sides[level] });
    if (!last) offshoots(path, length, level, 0.22);
    bud(path[path.length - 1].p, between(cluster.radius));
    if (last && length > twigs.length[level] * 0.7) bud(path[Math.floor(path.length * 0.55)].p, between(cluster.radius) * 0.85);
    if (level === 1) for (const t of [0.4, 0.7]) bud(path[Math.floor(path.length * t)].p, between(cluster.radius), cluster.radius[1] * 0.8);
  }

  function offshoots(path, length, level, start) {
    const n = path.length - 1, count = Math.max(1, Math.floor((length * (1 - start)) / twigs.spacing[level]));
    let roll = random() * TAU;
    for (let j = 0; j < count; j++) {
      const s = start + ((1 - start) * (j + 0.5 + (random() - 0.5) * 0.6)) / count, x = s * n, i = Math.min(n - 1, Math.floor(x)), f = x - i;
      const at = path[i].p.clone().lerp(path[i + 1].p, f), r = lerp(path[i].r, path[i + 1].r, f), tangent = path[i + 1].d;
      roll += 2.4 + (random() - 0.5) * 0.7;
      const side = new Vector3(Math.abs(tangent.y) > 0.9 ? 1 : 0, Math.abs(tangent.y) > 0.9 ? 0 : 1, 0);
      side.addScaledVector(tangent, -side.dot(tangent)).normalize().applyAxisAngle(tangent, roll);
      if (side.y < -0.25) side.negate();
      const angle = between(twigs.angle), heading = tangent.clone().multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle)).normalize();
      branch(at, heading, twigs.length[level + 1] * (1 - 0.5 * s) * lerp(0.75, 1.2, random()), Math.min(r * 0.6, twigs.radius[level + 1]), level + 1);
    }
  }

  const lean = new Vector3(lerp(-trunk.lean, trunk.lean, random()), 1, lerp(-trunk.lean, trunk.lean, random())).normalize();
  const stem = shoot(new Vector3(), lean, trunk.height, trunk.radius, trunk.radius * 0.8, 0, trunk.wander, 0);
  stem.forEach((point) => { point.r *= 1 + trunk.flare * Math.exp(-point.p.y / (trunk.radius * 1.5)); });
  tubes.push({ path: stem, sides: trunk.sides });
  const fork = stem[stem.length - 1], turnBy = random() * TAU;
  for (let k = 0; k < limbs.count; k++) {
    const azimuth = turnBy + ((k + (random() - 0.5) * 0.5) / limbs.count) * TAU, rise = between(limbs.rise);
    const heading = new Vector3(Math.cos(azimuth) * Math.cos(rise), Math.sin(rise), Math.sin(azimuth) * Math.cos(rise));
    const from = stem[stem.length - 1 - (k % 2 ? Math.min(stem.length - 2, 1 + Math.floor(random() * 2)) : 0)].p;
    const length = between(limbs.length), path = shoot(from, heading, length, limbs.radius, twigs.radius[1] * 0.8, 0);
    tubes.push({ path, sides: twigs.sides[0] });
    offshoots(path, length, 0, 0.18);
    bud(path[path.length - 1].p, between(cluster.radius));
    for (let i = Math.floor(path.length * 0.35); i < path.length; i += limbs.buds || 2) bud(path[i].p, between(cluster.radius), cluster.radius[1]);
  }
  const leader = shoot(fork.p, new Vector3(lerp(-0.2, 0.2, random()), 1, lerp(-0.2, 0.2, random())).normalize(), (height - trunk.height) * 0.75, limbs.radius * 0.9, twigs.radius[1] * 0.8, 0);
  tubes.push({ path: leader, sides: twigs.sides[0] });
  offshoots(leader, (height - trunk.height) * 0.75, 0, 0.2);
  bud(leader[leader.length - 1].p, between(cluster.radius));
  return { tubes, clusters, crown };
}

const HABITS = { spreading, columnar, weeping, standard, ...lowHabits };
export const BARKS = { warm: 'bark_warm.jpg', pale: 'bark_pale.jpg' };
const FLOWER_SIZES = { head: [0.5, 0.66], spray: [0.45, 0.6], flower: [0.24, 0.32] };

function patchOf({ tints, patches }, random) {
  if (!patches) return tints;
  let left = random();
  for (const patch of patches) if ((left -= patch.share) <= 0) return patch.tints;
  return tints;
}

function dress(leaves, { clusters, crown }, plant, random) {
  const { cluster, flower, leaf, tiles } = plant;
  for (const { centre, radius } of clusters) {
    const outward = new Vector3(centre.x, (centre.y - crown.centre.y) * 1.2, centre.z).normalize();
    const depth = new Vector3().subVectors(centre, crown.centre).divide(crown.radii).length(), fill = 0.6 + 0.4 * smooth(0.35, 0.8, depth), lit = 0.88 + 0.12 * smooth(0.3, 0.9, depth);
    const scale = (radius / cluster.radius[1]) ** 2, tints = patchOf(flower, random);
    for (let k = Math.round(cluster.flowers * scale * fill); k > 0; k--) {
      const u = randomUnit(random).addScaledVector(outward, 0.25).normalize(), reach = radius * (0.62 + 0.45 * random());
      const facing = u.clone().addScaledVector(randomUnit(random), flower.scatter ?? 0.55).normalize(), pick = random(), kind = pick < (flower.heads || 0) ? 'head' : pick < (flower.heads || 0) + flower.sprays ? 'spray' : 'flower';
      const size = radius * lerp(...FLOWER_SIZES[kind], random()) * flower.size;
      const tone = lerp(flower.tone || 0.9, 1, random()), tint = tints[Math.floor(random() * tints.length)];
      const shade = (1 - (flower.shading ?? 0.2) * (1 - smooth(-0.9, 0.4, u.dot(outward)))) * lit * tone;
      card(leaves, new Vector3(centre.x + u.x * reach, centre.y + u.y * reach * 0.8, centre.z + u.z * reach), facing, random() * TAU, size, tiles[kind],
        tint.map((c) => c * shade), u.clone().multiplyScalar(1.2).add(outward).normalize());
    }
    for (let k = Math.round(cluster.leaves * scale * fill); k > 0; k--) {
      const u = randomUnit(random), t = Math.cbrt(random()), reach = radius * (0.35 + 0.65 * t) * 0.96;
      const facing = u.clone().multiplyScalar(0.7).addScaledVector(randomUnit(random), 0.8).normalize();
      const shade = (0.55 + 0.45 * t * t) * (0.65 + 0.35 * smooth(-0.9, 0.4, u.dot(outward))), h = random();
      card(leaves, new Vector3(centre.x + u.x * reach, centre.y + u.y * reach * 0.8, centre.z + u.z * reach), facing, random() * TAU, radius * lerp(0.4, 0.62, random()) * leaf.size, tiles.sprig,
        leaf.dark.map((c, i) => lerp(c, leaf.light[i], h) * shade), u);
    }
  }
}

export function growPlant(plant) {
  const random = seeded(plant.seed), wood = new Surface(), leaves = new Surface(), crystal = new Surface();
  const grown = HABITS[plant.habit](plant, random);
  for (const { path, sides, tint } of grown.tubes) tube(wood, path, sides, random, tint);
  (grown.dress || dress)(leaves, grown, plant, random, crystal);
  return { wood, leaves, crystal, clusters: grown.clusters.length };
}
