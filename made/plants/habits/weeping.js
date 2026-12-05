import { Vector3 } from 'three';
import { card, clamp01, lerp, randomUnit, smooth, wave } from '../grow.js';

const TAU = Math.PI * 2;

export function weeping(plant, random) {
  const between = ([a, b]) => lerp(a, b, random());
  const { height, spread, trunk, limbs, strands, cluster } = plant;
  const tubes = [], clusters = [], anchors = [];

  function shoot(from, heading, length, r0, r1, step, wander, droop) {
    const n = Math.max(3, Math.round(length / step)), p = from.clone(), d = heading.clone(), a = random() * 100, b = random() * 100;
    const path = [{ p: p.clone(), r: r0, shade: 1 }];
    for (let k = 1; k <= n; k++) {
      d.x += wave(k * 0.4, a) * wander;
      d.z += wave(k * 0.4, b) * wander;
      d.y -= droop;
      p.addScaledVector(d.normalize(), length / n);
      path.push({ p: p.clone(), r: lerp(r0, r1, Math.pow(k / n, 0.8)), shade: 0.9 });
    }
    return path;
  }

  const lean = new Vector3(lerp(-trunk.lean, trunk.lean, random()), 1, lerp(-trunk.lean, trunk.lean, random())).normalize();
  const stem = shoot(new Vector3(), lean, trunk.height, trunk.radius, trunk.radius * 0.7, 0.25, trunk.wander, 0);
  stem.forEach((point) => { point.r *= 1 + trunk.flare * Math.exp(-point.p.y / (trunk.radius * 1.5)); });
  tubes.push({ path: stem, sides: trunk.sides });
  const top = stem[stem.length - 1].p, turnBy = random() * TAU;

  for (let k = 0; k < limbs.count; k++) {
    const azimuth = turnBy + ((k + (random() - 0.5) * 0.6) / limbs.count) * TAU, tilt = between(limbs.tilt);
    const heading = new Vector3(Math.cos(azimuth) * Math.sin(tilt), Math.cos(tilt), Math.sin(azimuth) * Math.sin(tilt));
    const from = stem[stem.length - 1 - (k % 3)].p, length = between(limbs.length);
    const limb = shoot(from, heading, length, limbs.radius, limbs.radius * 0.3, 0.3, 0.08, limbs.droop);
    tubes.push({ path: limb, sides: 8 });
    for (let j = 0; j < limbs.branches; j++) {
      const i = Math.floor(lerp(0.35, 0.95, (j + random()) / limbs.branches) * (limb.length - 1)), at = limb[i].p;
      const out = new Vector3(at.x - top.x, 0, at.z - top.z).normalize(), side = new Vector3(-out.z, 0, out.x).multiplyScalar(lerp(-1, 1, random()));
      const dir = out.clone().multiplyScalar(0.8).add(side).setY(lerp(0.3, 0.9, random())).normalize();
      const twig = shoot(at, dir, between(limbs.twig), limb[i].r * 0.5, 0.012, 0.25, 0.15, limbs.droop * 3);
      tubes.push({ path: twig, sides: 4 });
      for (let t = 2; t < twig.length; t += 1) anchors.push(twig[t].p);
    }
    for (let i = Math.floor(limb.length * 0.6); i < limb.length; i++) anchors.push(limb[i].p);
  }

  const reach = spread / 2;
  for (let s = 0; s < strands.count; s++) {
    const anchor = anchors[Math.floor(random() * anchors.length)].clone();
    const out = new Vector3(anchor.x - top.x, 0, anchor.z - top.z), far = out.length() / reach;
    out.normalize();
    const length = Math.min(between(strands.length) * (0.55 + 0.6 * far), anchor.y - strands.floor);
    if (length < 0.5) continue;
    const start = out.clone().multiplyScalar(0.7).setY(lerp(0.2, 0.7, random())).normalize(), n = Math.max(4, Math.round(length / 0.25)), p = anchor.clone(), d = start.clone();
    const path = [{ p: p.clone(), r: 0.012, shade: 0.9 }];
    for (let k = 1; k <= n; k++) {
      d.y -= 0.55;
      d.x *= 0.82;
      d.z *= 0.82;
      p.addScaledVector(d.normalize(), length / n);
      path.push({ p: p.clone(), r: lerp(0.012, 0.004, k / n), shade: 0.9 });
    }
    tubes.push({ path, sides: 3 });
    for (let k = 1; k <= n; k++) clusters.push({ centre: path[k].p.clone(), radius: between(cluster.radius), hang: true, out, along: k / n });
  }
  for (const anchor of anchors) if (random() < cluster.crown) clusters.push({ centre: anchor.clone(), radius: cluster.radius[1] * 1.2, hang: false, out: new Vector3(anchor.x - top.x, 0, anchor.z - top.z).normalize(), along: 0 });

  const crownTop = Math.max(...anchors.map((p) => p.y));
  function dress(leaves) {
    const { leaf, tiles } = plant;
    for (const { centre, radius, hang, out, along } of clusters) {
      const ring = Math.hypot(centre.x - top.x, centre.z - top.z) / reach, outward = out.clone().setY(hang ? 0.15 : 0.8).normalize();
      const lit = (0.72 + 0.28 * smooth(0.2, 0.95, ring)) * lerp(0.9, 1.05, clamp01(centre.y / crownTop));
      for (let k = Math.round((hang ? cluster.cards : cluster.crownCards) * (0.4 + 0.6 * smooth(0.2, 0.9, ring))); k > 0; k--) {
        const u = randomUnit(random), spot = centre.clone().addScaledVector(u, radius * (hang ? 0.25 : 0.6) * random());
        const facing = outward.clone().addScaledVector(randomUnit(random), 0.7).setY(hang ? 0 : 1).normalize();
        const name = hang ? (random() < (strands.ice ?? 0) * (0.4 + along) ? 'ice' : random() < 0.5 ? 'curtain' : 'strand') : 'tuft';
        const tone = lerp(leaf.dark, leaf.light, random()), shade = lit * (0.78 + 0.22 * smooth(-0.6, 0.6, u.dot(outward)));
        const size = radius * between(plant.size) * (hang ? 1 : 1.4);
        card(leaves, spot, facing.lengthSq() > 0.01 ? facing : outward, hang ? (random() - 0.5) * 0.25 : random() * TAU, size, tiles[name],
          leaf.tint.map((c) => c * tone * shade), u.clone().multiplyScalar(0.4).add(outward).normalize());
      }
    }
  }

  return { tubes, clusters, crown: { centre: new Vector3(0, height * 0.6, 0), radii: new Vector3(reach, height * 0.4, reach) }, dress };
}
