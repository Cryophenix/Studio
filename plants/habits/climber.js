import { Vector3 } from 'three';
import { card, lerp, randomUnit, smooth, wave } from '../grow.js';
import { UP, between, pick, strip, tinted } from './cards.js';

const TAU = Math.PI * 2;
const DOWN = new Vector3(0, -1, 0);

function vine(length, top, sag, twist, phase, steps, radius) {
  const path = [];
  for (let i = 0; i <= steps; i++) {
    const s = i / steps, z = (s - 0.5) * length, a = phase + s * twist * TAU, droop = sag * (1 - (2 * s - 1) ** 2);
    path.push({ p: new Vector3(Math.cos(a) * radius, top - droop + Math.sin(a) * radius, z), r: 0, shade: 0.9 });
  }
  return path;
}

function swag(plant, random) {
  const { length, top, sag, stems } = plant.form, tubes = [], clusters = [];
  stems.forEach(({ radius, twist, coil }, k) => {
    const path = vine(length, top, sag, twist, k * Math.PI + random(), Math.round(length * 24), coil);
    path.forEach((point, i) => { point.r = radius * lerp(1, 0.75, Math.abs(i / (path.length - 1) - 0.5) * 2); });
    tubes.push({ path, sides: 7 });
    if (k === 0) clusters.push(...path.map(({ p }) => ({ centre: p, radius })));
  });
  return { tubes, clusters, dress: dressSwag };
}

function dressSwag(leaves, { clusters }, plant, random) {
  const { leaf, raceme, tiles } = plant;
  clusters.forEach(({ centre }, i) => {
    for (let k = 0; k < leaf.perStep; k++) {
      const side = random() < 0.5 ? -1 : 1, along = new Vector3(side * lerp(0.6, 1, random()), lerp(-0.6, 0.25, random()), lerp(-0.5, 0.5, random())).normalize();
      const across = new Vector3().crossVectors(along, UP).normalize(), size = between(random, leaf.size), shade = lerp(0.7, 1.05, random());
      strip(leaves, centre, along, across, size, size * 0.25, tiles.wleaf, tinted(leaf.dark.map((c, j) => lerp(c, leaf.light[j], random())), shade), along.clone().add(UP).normalize());
    }
    if (i % raceme.every) return;
    for (let k = between(random, raceme.perStep); k >= 1; k--) {
      const anchor = centre.clone().add(new Vector3(lerp(-0.18, 0.18, random()), -0.02 - 0.05 * random(), lerp(-0.04, 0.04, random())));
      const length = between(random, raceme.length), hang = DOWN.clone().addScaledVector(randomUnit(random), 0.12).normalize(), tip = anchor.clone().addScaledVector(hang, length);
      const up = hang.clone().negate(), face = new Vector3(lerp(-1, 1, random()), 0, lerp(-1, 1, random())).normalize(), other = new Vector3().crossVectors(up, face).normalize();
      const colour = tinted(pick(random, raceme.tints), lerp(0.85, 1.05, random())), tile = tiles[pick(random, raceme.tiles)], lit = new Vector3(anchor.x, 0.3, 0).normalize();
      strip(leaves, tip, up, face, length, length * raceme.aspect, tile, colour, lit);
      strip(leaves, tip, up, other, length, length * raceme.aspect, tile, colour, lit);
    }
  });
}

function curtain(plant, random) {
  const { width, top, reach, strands, ledge } = plant.form, tubes = [], clusters = [];
  const seed = random() * 100;
  for (let k = 0; k < strands; k++) {
    const z = ((k + random() * 0.8) / strands - 0.5) * width, fall = lerp(reach[0], reach[1], 0.5 + 0.5 * wave(z * 1.6, seed)) * lerp(0.75, 1, random());
    const steps = Math.max(4, Math.round(fall / 0.05)), path = [], sway = random() * 100;
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      path.push({ p: new Vector3(ledge.front + 0.07 * Math.sin(Math.PI * Math.min(1, s * 2)) + 0.03 * wave(s * 4, sway), top - fall * s, z + 0.06 * wave(s * 3, sway + 7)), r: 0.005 * (1 - 0.6 * s), shade: 0.8 });
    }
    path.unshift({ p: new Vector3(ledge.back * random(), top + 0.02, z), r: 0.006, shade: 0.8 });
    tubes.push({ path, sides: 3 });
    clusters.push({ centre: path[0].p, path, radius: fall });
  }
  if (plant.form.rooted) tubes.push({ path: [0, 0.5, 1].map((t) => ({ p: new Vector3(ledge.back, top * t, 0), r: 0.012, shade: 0.6 })), sides: 5 });
  return { tubes, clusters, dress: dressCurtain, ledge, top, width };
}

function dressCurtain(leaves, { clusters, ledge, top, width }, plant, random) {
  const { leaf, flowers, tiles } = plant;
  const ivy = (at, out, size, young, depth) => {
    if (flowers && random() < flowers.share * (young ? 2 : 1)) {
      const across = between(random, flowers.size), facing = out.clone().addScaledVector(UP, 0.3).addScaledVector(randomUnit(random), 0.45).normalize();
      card(leaves, at.clone().addScaledVector(out, across * 0.2), facing, random() * TAU, across, tiles[pick(random, flowers.tiles)], tinted(pick(random, flowers.tints), lerp(0.75, 1, depth) * lerp(0.9, 1.04, random())), facing);
      return;
    }
    const facing = out.clone().addScaledVector(randomUnit(random), leaf.jitter).normalize();
    const shade = lerp(0.62, 1, depth) * lerp(0.85, 1.08, random()), colour = young ? leaf.young : leaf.dark.map((c, i) => lerp(c, leaf.light[i], random()));
    card(leaves, at, facing, Math.PI + lerp(-0.6, 0.6, random()), size, tiles[young ? leaf.fresh ?? 'ivyyoung' : pick(random, leaf.tiles)], tinted(colour, shade), out.clone().addScaledVector(randomUnit(random), 0.2).normalize());
  };
  for (let k = Math.round((ledge.front - ledge.back) * width * leaf.ledge); k > 0; k--) {
    const at = new Vector3(lerp(ledge.back, ledge.front + 0.04, random()), top + 0.03 + 0.06 * random(), (random() - 0.5) * width);
    const edge = smooth(ledge.front - 0.12, ledge.front + 0.04, at.x);
    ivy(at, new Vector3(edge * 0.9, 1, 0).normalize(), between(random, leaf.size), random() < 0.08, lerp(0.7, 1, random()));
  }
  for (const { path } of clusters) {
    for (let i = 1; i < path.length; i++) {
      const s = i / (path.length - 1), p = path[i].p;
      for (let n = random() < 0.5 ? 1 : 2; n > 0; n--) {
        const depth = random(), at = p.clone().add(new Vector3(lerp(-0.03, 0.04, depth), lerp(-0.02, 0.02, random()), lerp(-0.045, 0.045, random())));
        ivy(at, new Vector3(1, 0.15, lerp(-0.3, 0.3, random())).normalize(), between(random, leaf.size) * lerp(1, 0.6, s), s > 0.85 && random() < 0.5, lerp(0.75, 1, depth) * lerp(1, 0.85, s));
      }
    }
  }
}

function wrap(plant, random) {
  const { height, width, fullAt, taper, from, to, turns, offset, stems } = plant.form, tubes = [], clusters = [];
  const reachAt = (h) => (width / 2) * Math.min(1, 0.5 + (0.5 * h) / fullAt) * Math.pow(Math.max(0, (1 - h) / (1 - fullAt)), taper) + offset;
  stems.forEach(({ radius, phase, turns: own = turns }) => {
    const length = Math.hypot(TAU * own * reachAt(fullAt), height * (to - from)), steps = Math.round(length * 20), path = [], wobble = random() * 100;
    for (let i = 0; i <= steps; i++) {
      const s = i / steps, h = lerp(from, to, s), a = phase + own * TAU * s + 0.15 * wave(s * 9, wobble), r = reachAt(h) * (1 + 0.06 * wave(s * 13, wobble + 3));
      path.push({ p: new Vector3(Math.cos(a) * r, h * height, Math.sin(a) * r), r: radius * lerp(1, 0.5, s), shade: 0.85 });
    }
    path.forEach(({ p }) => clusters.push({ centre: p, out: new Vector3(p.x, 0, p.z).normalize() }));
    const start = path[0].p;
    path.unshift(...[0, 0.5].map((t) => ({ p: new Vector3(start.x * lerp(0.6, 1, t), start.y * t, start.z * lerp(0.6, 1, t)), r: radius * 1.3, shade: 0.85 })));
    tubes.push({ path, sides: 6 });
  });
  return { tubes, clusters, dress: dressWrap };
}

function dressWrap(leaves, { clusters }, plant, random) {
  const { leaf, raceme, roses, tiles } = plant;
  clusters.forEach(({ centre, out }, i) => {
    const tangent = new Vector3().crossVectors(UP, out);
    for (let k = 0; k < leaf.perStep; k++) {
      const along = out.clone().multiplyScalar(lerp(0.4, 1, random())).addScaledVector(tangent, lerp(-0.8, 0.8, random())).setY(lerp(-0.5, 0.3, random())).normalize();
      const across = new Vector3().crossVectors(along, UP).normalize(), size = between(random, leaf.size), shade = lerp(0.7, 1.05, random());
      strip(leaves, centre, along, across, size, size * 0.25, tiles.wleaf, tinted(leaf.dark.map((c, j) => lerp(c, leaf.light[j], random())), shade), along.clone().add(UP).normalize());
    }
    if (roses && random() < roses.share) {
      const size = between(random, roses.size), facing = out.clone().addScaledVector(UP, 0.35).addScaledVector(randomUnit(random), 0.3).normalize();
      card(leaves, centre.clone().addScaledVector(out, size * 0.35), facing, random() * TAU, size, tiles[pick(random, roses.tiles)], tinted(pick(random, roses.tints), lerp(0.9, 1.04, random())), facing);
    }
    if (i % raceme.every) return;
    for (let k = between(random, raceme.perStep); k >= 1; k--) {
      const anchor = centre.clone().addScaledVector(out, lerp(0.02, 0.1, random())).addScaledVector(tangent, lerp(-0.12, 0.12, random()));
      const length = between(random, raceme.length), hang = DOWN.clone().addScaledVector(out, raceme.lean).addScaledVector(randomUnit(random), 0.1).normalize(), tip = anchor.clone().addScaledVector(hang, length);
      const up = hang.clone().negate(), face = out.clone().addScaledVector(tangent, lerp(-0.6, 0.6, random())).normalize(), other = new Vector3().crossVectors(up, face).normalize();
      const colour = tinted(pick(random, raceme.tints), lerp(0.85, 1.05, random())), tile = tiles[pick(random, raceme.tiles)], lit = out.clone().addScaledVector(UP, 0.3).normalize();
      strip(leaves, tip, up, other, length, length * raceme.aspect, tile, colour, lit);
      strip(leaves, tip, up, face, length, length * raceme.aspect * 0.8, tile, colour, lit);
    }
  });
}

const SHAPES = { swag, curtain, wrap };

export function climber(plant, random) {
  return SHAPES[plant.form.shape](plant, random);
}
