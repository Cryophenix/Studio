import { Vector3 } from 'three';
import { card, lerp, randomUnit, smooth } from '../grow.js';

const TAU = Math.PI * 2;
const GOLDEN = 2.39996;
const POT_SIDES = 28;
const SOIL = [0.2, 0.15, 0.11];
const WHITE = [1, 1, 1];

function lathe(leaves, profile, tile, colour) {
  const [u0, v0, u1, v1] = tile, base = leaves.count, top = Math.max(...profile.map(([, y]) => y));
  profile.forEach(([r, y], i) => {
    const [ra, ya] = profile[Math.max(0, i - 1)], [rb, yb] = profile[Math.min(profile.length - 1, i + 1)];
    const slope = new Vector3(yb - ya, -(rb - ra), 0).normalize();
    for (let j = 0; j <= POT_SIDES; j++) {
      const a = (j / POT_SIDES) * TAU, c = Math.cos(a), s = Math.sin(a);
      leaves.vertex(new Vector3(r * c, y, r * s), new Vector3(slope.x * c, slope.y, slope.x * s), lerp(u0, u1, j / POT_SIDES), lerp(v1, v0, y / top), colour);
    }
  });
  const row = POT_SIDES + 1;
  for (let i = 0; i + 1 < profile.length; i++) {
    for (let j = 0; j < POT_SIDES; j++) {
      const a = base + i * row + j, b = a + row;
      leaves.indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
}

function disc(leaves, radius, y, tile, colour) {
  const [u0, v0, u1, v1] = tile, centre = leaves.count, up = new Vector3(0, 1, 0), mid = [(u0 + u1) / 2, (v0 + v1) / 2];
  leaves.vertex(new Vector3(0, y, 0), up, mid[0], mid[1], colour);
  for (let j = 0; j <= POT_SIDES; j++) {
    const a = (j / POT_SIDES) * TAU;
    leaves.vertex(new Vector3(radius * Math.cos(a), y, radius * Math.sin(a)), up, mid[0] + Math.cos(a) * (u1 - u0) * 0.45, mid[1] + Math.sin(a) * (v1 - v0) * 0.45, colour);
  }
  for (let j = 0; j < POT_SIDES; j++) leaves.indices.push(centre, centre + 1 + j, centre + 2 + j);
}

export function standard(plant, random) {
  const between = ([a, b]) => lerp(a, b, random());
  const { pot, stem, crown, cluster } = plant;
  const centre = new Vector3(lerp(-stem.lean, stem.lean, random()), stem.height, lerp(-stem.lean, stem.lean, random()));
  const soil = pot.soil, tubes = [], clusters = [];
  const path = [];
  for (let k = 0; k <= 8; k++) {
    const s = k / 8;
    path.push({ p: new Vector3(centre.x * s * s, lerp(soil - 0.05, centre.y, s), centre.z * s * s), r: lerp(stem.radius, stem.radius * 0.6, s), shade: 1 });
  }
  path[0].r *= 1.3;
  tubes.push({ path, sides: 8 });
  for (let b = 0; b < crown.limbs; b++) {
    const d = randomUnit(random);
    d.y = Math.abs(d.y) * 0.8 + 0.2;
    d.normalize();
    const tip = centre.clone().addScaledVector(d, crown.radius * between([0.5, 0.75]));
    tubes.push({ path: [{ p: centre.clone(), r: stem.radius * 0.5, shade: 0.8 }, { p: centre.clone().lerp(tip, 0.5), r: stem.radius * 0.3, shade: 0.8 }, { p: tip, r: 0.006, shade: 0.8 }], sides: 4 });
  }
  const squash = new Vector3(1, crown.squash, 1);
  for (let i = 0; i < crown.clusters; i++) {
    const y = 1 - (2 * (i + 0.5)) / crown.clusters, r = Math.sqrt(1 - y * y), a = i * GOLDEN;
    const u = new Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    clusters.push({ centre: centre.clone().add(u.multiply(squash).multiplyScalar(crown.radius * between([0.76, 0.86]))), radius: between(cluster.radius) });
  }
  for (let i = 0; i < crown.inner; i++) clusters.push({ centre: centre.clone().addScaledVector(randomUnit(random).multiply(squash), crown.radius * 0.5), radius: cluster.radius[1] });

  function dress(leaves) {
    const { leaf, tiles } = plant;
    lathe(leaves, pot.profile, tiles[pot.tile], pot.tint ?? WHITE);
    disc(leaves, pot.profile.at(-1)[0], soil, tiles[pot.tile], pot.soilTint ?? SOIL);
    const names = Object.keys(plant.cards), weights = Object.values(plant.cards), total = weights.reduce((a, b) => a + b, 0);
    for (const { centre: at, radius } of clusters) {
      const outward = new Vector3().subVectors(at, centre).divide(squash).normalize(), depth = at.distanceTo(centre) / crown.radius;
      for (let k = Math.round(cluster.cards * (0.35 + 0.65 * smooth(0.5, 0.8, depth))); k > 0; k--) {
        const u = randomUnit(random), spot = at.clone().addScaledVector(u, radius * between([0.2, 0.9]));
        const offset = new Vector3().subVectors(spot, centre).divide(squash);
        if (offset.length() > crown.radius) spot.copy(centre).add(offset.setLength(crown.radius).multiply(squash));
        let pick = random() * total, name = names[0];
        for (let i = 0; i < names.length; i++) if ((pick -= weights[i]) <= 0) { name = names[i]; break; }
        const facing = outward.clone().addScaledVector(randomUnit(random), 0.45).normalize();
        const tone = lerp(leaf.dark, leaf.light, random()), rim = smooth(0.45, 1, offset.length() / crown.radius);
        const shade = (0.5 + 0.5 * rim) * (0.85 + 0.15 * smooth(-1, 1, outward.y));
        card(leaves, spot, facing, random() * TAU, radius * between(plant.size), tiles[name], leaf.tint.map((c) => c * tone * shade), u.clone().multiplyScalar(0.35).add(outward).normalize());
      }
    }
  }

  return { tubes, clusters, crown: { centre, radii: new Vector3(crown.radius, crown.radius * crown.squash, crown.radius) }, dress };
}
