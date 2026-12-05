import { Vector3 } from 'three';
import { card, lerp, randomUnit, smooth } from '../grow.js';
import { UP, between, pick, ribbon, strip, tinted } from './cards.js';

const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const ROWS = 6;

export function rosette(plant, random) {
  const { count, length, rise, curl } = plant.form, leaves = [], tubes = [];
  for (let k = 0; k < count; k++) {
    const age = 1 - k / count, a = k * GOLDEN + random() * 0.2, out = new Vector3(Math.cos(a), 0, Math.sin(a));
    leaves.push({ out, length: between(random, length) * lerp(0.55, 1, age ** 0.5), rise: lerp(rise[1], rise[0], age) + lerp(-0.08, 0.08, random()), curl: curl * lerp(0.5, 1.2, random()), width: lerp(0.8, 1.05, random()) });
  }
  const heads = [];
  for (let k = 0; k < (plant.heads?.count || 0); k++) {
    const a = random() * TAU, lean = plant.heads.lean * random(), tall = between(random, plant.heads.height);
    const dir = new Vector3(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize(), path = [];
    for (let i = 0; i <= 5; i++) path.push({ p: dir.clone().multiplyScalar((tall * i) / 5), r: plant.heads.radius * lerp(1, 0.6, i / 5), shade: 1 });
    tubes.push({ path, sides: 4, tint: plant.heads.stem });
    heads.push({ top: path[5].p, dir });
  }
  return { tubes, clusters: leaves, heads, dress: dressRosette };
}

function dressRosette(surface, { clusters, heads }, plant, random) {
  const { form, leaf, tiles } = plant;
  for (const { out, length, rise, curl, width } of clusters) {
    const points = [], colours = [], normals = [], across = new Vector3(-out.z, 0, out.x), colour = leaf.dark.map((c, i) => lerp(c, leaf.light[i], random()));
    for (let i = 0; i <= ROWS; i++) {
      const s = i / ROWS, angle = rise - curl * s * s, dir = out.clone().multiplyScalar(Math.cos(angle)).addScaledVector(UP, Math.sin(angle));
      const at = i ? points[i - 1].clone().addScaledVector(dir, length / ROWS) : out.clone().multiplyScalar(form.foot);
      points.push(at);
      colours.push(tinted(colour, lerp(0.55, 1.05, smooth(0, 0.6, s))));
      normals.push(out.clone().multiplyScalar(-Math.sin(angle) + 0.3).addScaledVector(UP, Math.cos(angle) + 0.4).normalize());
    }
    ribbon(surface, points, across, length * form.aspect * width, tiles[pick(random, leaf.tiles)], colours, normals);
  }
  for (const { top, dir } of heads) {
    const { size, tints, tile } = plant.heads, tint = pick(random, tints), big = between(random, size);
    for (let j = 0; j < 2; j++) {
      const side = new Vector3(Math.cos(j * Math.PI / 2), 0, Math.sin(j * Math.PI / 2));
      strip(surface, top.clone().addScaledVector(dir, -big * 0.35), dir, side, big, big, tiles[tile], tint, dir.clone().add(side).normalize());
    }
    card(surface, top.clone().addScaledVector(dir, big * 0.15), UP.clone().addScaledVector(randomUnit(random), 0.2).normalize(), random() * TAU, big * 0.8, tiles[tile], tinted(tint, 1.05), UP);
  }
}
