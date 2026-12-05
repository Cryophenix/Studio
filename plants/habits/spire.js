import { Vector3 } from 'three';
import { card, lerp, randomUnit, smooth } from '../grow.js';
import { UP, between, cup, pick, sideOf, strip, tinted } from './cards.js';

const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const STEP = 0.06;

export function spire(plant, random) {
  const { stems, height, spread, lean, radius, tint } = plant.form, count = Math.round(between(random, stems)), tubes = [], clusters = [];
  for (let k = 0; k < count; k++) {
    const a = k * GOLDEN * 2 + random() * 0.5, d = spread * Math.sqrt((k + 0.5) / count), foot = new Vector3(Math.cos(a) * d, 0, Math.sin(a) * d);
    const tall = between(random, height) * lerp(1, 0.78, k / Math.max(1, count - 1)), heading = new Vector3(Math.cos(a) * lean * (d / spread + 0.3), 1, Math.sin(a) * lean * (d / spread + 0.3)).normalize();
    const steps = Math.max(4, Math.round(tall / STEP)), path = [], p = foot.clone(), dir = heading.clone(), bend = randomUnit(random).multiplyScalar(0.02);
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      path.push({ p: p.clone(), r: radius * lerp(1, 0.45, s), d: dir.clone(), shade: lerp(0.7, 1, s) });
      dir.add(bend).addScaledVector(UP, 0.02).normalize();
      p.addScaledVector(dir, tall / steps);
    }
    tubes.push({ path, sides: 5, tint });
    clusters.push({ path, tall });
  }
  return { tubes, clusters, dress: dressSpire };
}

function dressSpire(leaves, { clusters }, plant, random, crystal) {
  const { florets, globe, bloom, base, tiles } = plant;
  if (base) leafBase(leaves, base, tiles, random);
  for (const { path, tall } of clusters) {
    if (globe) head(leaves, crystal, globe, path, tiles, random);
    if (florets) raceme(leaves, crystal, florets, path, tall, tiles, random);
    if (bloom) open(bloom.crystal ? crystal : leaves, bloom, path, tiles, random);
  }
}

function open(petals, bloom, path, tiles, random) {
  const { p, d } = along(path, 1), outward = new Vector3(p.x, 0, p.z), bud = random() < bloom.buds;
  if (outward.lengthSq() < 1e-6) outward.copy(randomUnit(random)).setY(0);
  const axis = d.clone().addScaledVector(outward.normalize(), bloom.nod).addScaledVector(randomUnit(random), 0.15).normalize();
  const rings = bud ? bloom.bud : bloom.rings, scale = between(random, bloom.scale) * (bud ? 0.8 : 1);
  cup(petals, p, axis, scale, rings, tiles[bloom.tile], pick(random, bloom.tints), random);
}

function leafBase(leaves, base, tiles, random) {
  for (let k = 0; k < base.count; k++) {
    const a = k * GOLDEN + random() * 0.3, out = new Vector3(Math.cos(a), 0, Math.sin(a)), length = between(random, base.length);
    const dir = out.clone().multiplyScalar(base.splay * lerp(0.6, 1.2, random())).addScaledVector(UP, 1).normalize(), side = sideOf(dir).applyAxisAngle(dir, lerp(-0.4, 0.4, random()));
    const colour = base.dark.map((c, i) => lerp(c, base.light[i], random())), lit = dir.clone().add(out).normalize();
    strip(leaves, out.clone().multiplyScalar(base.foot * random()), dir, side, length, length * base.aspect, tiles[pick(random, base.tiles)], colour, lit);
  }
}

function along(path, s) {
  const x = s * (path.length - 1), i = Math.min(path.length - 2, Math.floor(x)), f = x - i;
  return { p: path[i].p.clone().lerp(path[i + 1].p, f), d: path[i].d.clone().lerp(path[i + 1].d, f).normalize() };
}

function raceme(leaves, crystal, florets, path, tall, tiles, random) {
  const from = 1 - florets.share, count = Math.round((tall * florets.share) / florets.spacing);
  let roll = random() * TAU;
  for (let k = 0; k < count; k++) {
    const s = from + ((1 - from) * (k + random() * 0.5)) / count, { p, d } = along(path, s), up = (s - from) / (1 - from);
    for (let j = 0; j < florets.whorl; j++) {
      roll += GOLDEN * 2 + (random() - 0.5) * 0.4;
      const side = sideOf(d).applyAxisAngle(d, roll), size = between(random, florets.size) * lerp(1, florets.tip, up ** 1.5);
      const at = p.clone().addScaledVector(side, size * lerp(0.3, 0.45, random())).addScaledVector(d, size * 0.1);
      const facing = side.clone().addScaledVector(d, -florets.droop).addScaledVector(randomUnit(random), 0.2).normalize();
      const glassy = random() < florets.glassy, shade = lerp(0.82, 1.02, random()) * lerp(0.86, 1, up);
      const tint = up > florets.budsFrom ? florets.bud : pick(random, florets.tints);
      card(glassy ? crystal : leaves, at, facing, random() * TAU, size, tiles[pick(random, florets.tiles)], tinted(tint, shade), side.clone().addScaledVector(UP, 0.3).normalize());
    }
  }
}

function head(leaves, crystal, globe, path, tiles, random) {
  const { p, d } = along(path, 1), centre = p.clone().addScaledVector(d, globe.radius * 0.8), tint = pick(random, globe.tints);
  for (let k = 0; k < globe.count; k++) {
    const y = 1 - ((k + 0.5) / globe.count) * 2, ring = Math.sqrt(1 - y * y), a = k * GOLDEN;
    const u = new Vector3(ring * Math.cos(a), y, ring * Math.sin(a)), shade = (0.72 + 0.28 * smooth(-0.8, 0.6, u.y)) * lerp(0.9, 1.04, random());
    card(random() < globe.glassy ? crystal : leaves, centre.clone().addScaledVector(u, globe.radius * lerp(0.88, 1.04, random())), u, random() * TAU, between(random, globe.size), tiles[globe.tile], tinted(tint, shade), u);
  }
}
