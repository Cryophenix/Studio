import { Vector3 } from 'three';
import { lerp, smooth } from '../grow.js';
import { UP, between, pick, ribbon, tinted } from './cards.js';

const TAU = Math.PI * 2;
const ROWS = 4;

export function tuft(plant, random) {
  const { count, height, foot, lean, aspect } = plant.form, blades = [];
  for (let k = 0; k < count; k++) {
    const azimuth = (k / count) * TAU + random() * 0.6, out = new Vector3(Math.cos(azimuth), 0, Math.sin(azimuth)), r = foot * Math.sqrt(random());
    blades.push({ from: out.clone().multiplyScalar(r), out, length: height * lerp(0.7, 1.05, random()), lean: between(random, lean) * lerp(0.5, 1, r / foot), turn: lerp(-0.5, 0.5, random()), aspect });
  }
  return { tubes: [], clusters: blades, dress: dressTuft };
}

function dressTuft(leaves, { clusters }, plant, random) {
  const { tints, tiles } = plant;
  for (const { from, out, length, lean, turn, aspect } of clusters) {
    const across = new Vector3(-out.z, 0, out.x).applyAxisAngle(UP, turn), tint = pick(random, tints), tile = tiles[pick(random, plant.form.tiles)];
    const points = [], colours = [], normals = [];
    for (let i = 0; i <= ROWS; i++) {
      const s = i / ROWS, bend = lean * s * s;
      points.push(from.clone().addScaledVector(out, length * Math.sin(bend) * 0.9).addScaledVector(UP, length * s * Math.cos(bend * 0.6)));
      colours.push(tinted(tint, lerp(0.45, 1.05, smooth(0, 0.7, s))));
      normals.push(out.clone().multiplyScalar(0.8).addScaledVector(UP, 0.6).normalize());
    }
    ribbon(leaves, points, across, length * aspect, tile, colours, normals);
  }
}
