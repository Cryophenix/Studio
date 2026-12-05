import { Vector3 } from 'three';
import { card, clamp01, lerp, randomUnit, smooth, wave } from '../grow.js';
import { between as within, pick as choose, sideOf, strip, tinted } from './cards.js';

const TAU = Math.PI * 2;
const DOWN = new Vector3(0, -1, 0);
const UP_AXIS = new Vector3(0, 1, 0);
const GOLDEN = 2.39996;

export function columnar(plant, random) {
  const between = ([a, b]) => lerp(a, b, random());
  const { height, width, fullAt, taper, trunk, branches, cluster } = plant;
  const lumps = random() * 100;
  const reachAt = (h, azimuth) => (width / 2) * Math.min(1, 0.5 + (0.5 * h) / fullAt) * Math.pow(clamp01((1 - h) / (1 - fullAt)), taper)
    * (1 + plant.lumps * wave(h * 7 + Math.cos(azimuth) * 1.3 + Math.sin(azimuth) * 0.9, lumps));
  const tubes = [], clusters = [];

  const lean = new Vector3(lerp(-trunk.lean, trunk.lean, random()), 1, lerp(-trunk.lean, trunk.lean, random())).normalize();
  const steps = Math.round(height / 0.3), stem = [], drift = random() * 100;
  for (let k = 0; k <= steps; k++) {
    const s = k / steps, y = s * height * 0.97;
    stem.push({ p: new Vector3(lean.x * y + wave(s * 4, drift) * trunk.wander, y, lean.z * y + wave(s * 4, drift + 7) * trunk.wander), r: lerp(trunk.radius, 0.015, Math.pow(s, 0.8)), shade: 1 });
  }
  stem[0].r *= 1 + trunk.flare;
  tubes.push({ path: stem, sides: trunk.sides });
  const axisAt = (y) => stem[Math.min(steps, Math.max(0, Math.round((y / (height * 0.97)) * steps)))].p;

  let azimuth = random() * TAU;
  for (let b = 0; b < branches.count; b++) {
    const h = lerp(branches.from, 0.96, Math.pow((b + random()) / branches.count, 0.9));
    azimuth += GOLDEN + (random() - 0.5) * 0.4;
    const from = axisAt(h * height), share = between(branches.reach), tilt = lerp(branches.angle[0], branches.angle[1], h) * lerp(0.85, 1.15, random());
    let reach = reachAt(h, azimuth) * share - cluster.radius[1] * 0.3;
    for (let k = 0; k < 4; k++) reach = Math.max(0, reachAt(clamp01(h + (reach / Math.tan(tilt)) / height), azimuth) * share - cluster.radius[1] * 0.3);
    if (reach < 0.08) {
      clusters.push({ centre: from.clone().add(new Vector3(Math.cos(azimuth) * 0.06, 0.05, Math.sin(azimuth) * 0.06)), radius: cluster.radius[0] });
      continue;
    }
    const length = reach / Math.sin(tilt), n = Math.max(3, Math.round(length / 0.18));
    const d = new Vector3(Math.cos(azimuth) * Math.sin(tilt), Math.cos(tilt), Math.sin(azimuth) * Math.sin(tilt)), p = from.clone(), path = [{ p: p.clone(), r: branches.radius, shade: 0.8 }];
    for (let k = 1; k <= n; k++) {
      d.y += branches.curl / n;
      d.normalize();
      p.addScaledVector(d, length / n);
      path.push({ p: p.clone(), r: lerp(branches.radius, 0.004, k / n), shade: 0.8 });
    }
    tubes.push({ path, sides: branches.sides });
    for (let along = length * 0.3; along <= length; along += cluster.spacing * lerp(0.8, 1.2, random())) {
      const at = path[Math.min(n, Math.round((along / length) * n))].p;
      clusters.push({ centre: at.clone().add(new Vector3(lerp(-0.06, 0.06, random()), lerp(-0.04, 0.08, random()), lerp(-0.06, 0.06, random()))), radius: between(cluster.radius) });
    }
  }
  for (let y = height * 0.88; y < height * 1.01; y += cluster.spacing * 0.8) clusters.push({ centre: axisAt(Math.min(y, height * 0.97)).clone().setY(y), radius: cluster.radius[0] * 0.8 });

  function dress(leaves, _grown, _plant, _random, crystal) {
    const { leaf, tiles, cardTints, racemes, ice } = plant, names = Object.keys(plant.cards);
    for (const { centre, radius } of clusters) {
      const h = centre.y / height, axis = axisAt(centre.y), spoke = new Vector3(centre.x - axis.x, 0, centre.z - axis.z);
      const out = spoke.length(), around = Math.atan2(spoke.z, spoke.x), edge = Math.max(0.05, reachAt(clamp01(h), around));
      const outward = (out > 1e-4 ? spoke.normalize() : randomUnit(random).setY(0).normalize()).setY(smooth(0.75, 1, h) * 1.2 + 0.1).normalize();
      const depth = out / edge, scale = (radius / cluster.radius[1]) ** 2;
      for (let k = Math.round(cluster.cards * scale * (0.3 + 0.7 * smooth(0.2, 0.85, depth))); k > 0; k--) {
        const u = randomUnit(random), t = Math.cbrt(random()), spot = centre.clone().addScaledVector(u, radius * (0.25 + 0.75 * t));
        const rim = clamp01((Math.hypot(spot.x - axis.x, spot.z - axis.z) / edge - 0.4) / 0.7);
        const facing = outward.clone().multiplyScalar(0.9).addScaledVector(randomUnit(random), 0.65).normalize();
        const pick = random() * names.reduce((sum, name) => sum + plant.cards[name][0] + plant.cards[name][1] * rim, 0);
        let name = names[0];
        for (let left = pick, i = 0; i < names.length; i++) {
          left -= plant.cards[names[i]][0] + plant.cards[names[i]][1] * rim;
          if (left <= 0) { name = names[i]; break; }
        }
        const tone = lerp(leaf.dark, leaf.light, random()), shade = (0.5 + 0.5 * rim * rim) * (0.72 + 0.28 * smooth(-0.6, 0.6, u.dot(outward))) * lerp(0.9, 1.05, h);
        const own = cardTints?.[name], colour = (own ? tinted(choose(random, own), tone * shade) : [0, 1, 2].map((i) => tone * leaf.tint[i] * shade)).map((c) => c * (leaf.gain ?? 1));
        card(leaves, spot, facing, (random() - 0.5) * 0.9, radius * between(plant.size), tiles[name], colour,
          u.clone().multiplyScalar(0.5).add(outward).normalize());
      }
      if (ice && random() < ice.share) icicle(crystal, centre.clone().addScaledVector(outward, radius * lerp(0.5, 0.95, random())), outward);
      if (racemes && random() < racemes.share) hang(leaves, centre, outward, radius);
    }
  }

  function hang(leaves, centre, outward, radius) {
    const { tiles } = plant, { perCluster, length, aspect, lean, tints, tiles: names } = plant.racemes;
    for (let k = Math.round(within(random, perCluster)); k > 0; k--) {
      const anchor = centre.clone().addScaledVector(outward, radius * lerp(0.3, 0.8, random())).add(randomUnit(random).multiplyScalar(radius * 0.3));
      const long = within(random, length), drop = DOWN.clone().addScaledVector(outward, lean).addScaledVector(randomUnit(random), 0.1).normalize(), tip = anchor.clone().addScaledVector(drop, long);
      const up = drop.clone().negate(), face = sideOf(up).applyAxisAngle(up, random() * TAU), other = new Vector3().crossVectors(up, face).normalize();
      const colour = tinted(choose(random, tints), lerp(0.85, 1.05, random())), tile = tiles[choose(random, names)], lit = outward.clone().addScaledVector(UP_AXIS, 0.3).normalize();
      strip(leaves, tip, up, face, long, long * aspect, tile, colour, lit);
      strip(leaves, tip, up, other, long, long * aspect, tile, colour, lit);
    }
  }

  function icicle(crystal, at, outward) {
    const { length, radius: thick, tints, uv } = plant.ice, long = within(random, length), r = thick * lerp(0.7, 1.2, random()), turn = random() * TAU;
    const colour = tinted(choose(random, tints), lerp(0.9, 1.05, random())), top = at.clone().addScaledVector(UP_AXIS, r * 1.5), tip = at.clone().addScaledVector(DOWN, long).addScaledVector(outward, long * 0.1);
    const ring = [0, 1, 2, 3, 4].map((k) => at.clone().add(new Vector3(Math.cos(turn + (k / 5) * TAU) * r, 0, Math.sin(turn + (k / 5) * TAU) * r)));
    for (let k = 0; k < 5; k++) {
      const a = ring[k], b = ring[(k + 1) % 5];
      for (const end of [top, tip]) {
        const normal = new Vector3().crossVectors(new Vector3().subVectors(b, a), new Vector3().subVectors(end, a)).normalize();
        if (normal.dot(new Vector3().subVectors(a, at)) < 0) normal.negate();
        const base = crystal.count;
        for (const p of [a, b, end]) crystal.vertex(p, normal, uv[0], uv[1], colour);
        crystal.indices.push(base, base + 1, base + 2);
      }
    }
  }

  return { tubes, clusters, crown: { centre: new Vector3(0, height / 2, 0), radii: new Vector3(width / 2, height / 2, width / 2) }, dress };
}
