import { Vector3 } from 'three';
import { card, lerp } from '../grow.js';
import { UP, between, cup, pick } from './cards.js';

const TAU = Math.PI * 2;
const FLOAT = 0.012;
const LAYER = 0.0025;

export function pads(plant, random) {
  const { count, spread, size } = plant.form, placed = [];
  for (let tries = 0; placed.length < count && tries < count * 200; tries++) {
    const a = random() * TAU, d = spread * Math.sqrt(random()), r = between(random, size) / 2, x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (d + r > spread) continue;
    if (placed.some((p) => Math.hypot(p.centre.x - x, p.centre.z - z) < (p.radius + r) * 0.72)) continue;
    placed.push({ centre: new Vector3(x, FLOAT + placed.length * LAYER, z), radius: r });
  }
  return { tubes: [], clusters: placed, dress: dressPads };
}

function dressPads(leaves, { clusters }, plant, random, crystal) {
  const { pad, flower, tiles } = plant;
  for (const { centre, radius } of clusters) {
    const facing = UP.clone().addScaledVector(new Vector3(random() - 0.5, 0, random() - 0.5), 0.08).normalize();
    const colour = pad.dark.map((c, i) => lerp(c, pad.light[i], random()));
    card(leaves, centre, facing, random() * TAU, radius * 2.15, tiles[pick(random, pad.tiles)], colour, UP);
  }
  const hosts = [...clusters].sort((a, b) => b.radius - a.radius);
  for (let k = 0; k < flower.count + flower.buds && k < hosts.length; k++) {
    const host = hosts[Math.floor((k / (flower.count + flower.buds)) * hosts.length)];
    const at = host.centre.clone().add(new Vector3((random() - 0.5) * host.radius, 0.02, (random() - 0.5) * host.radius)), scale = between(random, flower.scale);
    const petals = flower.crystal ? crystal : leaves;
    if (k < flower.count) {
      cup(petals, at, UP, scale, flower.rings, tiles.petal, flower.tint, random);
      card(leaves, at.clone().add(new Vector3(0, 0.03 * scale, 0)), UP, random() * TAU, 0.075 * scale, tiles.heart, flower.heart || [1, 1, 1], UP);
    } else cup(petals, at, UP, scale * 0.8, flower.bud, tiles.petal, flower.tint, random);
  }
}
