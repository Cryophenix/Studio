import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { cross, dot, facing } from '../../engine/world/maths.js';
import { decodePieces, decodeSolid } from '../../engine/world/format.js';

const FARTHEST = 1500;
const FLAT = 1e-9;
const tenth = (value) => Math.round(value * 10) / 10;

const minus = (a, b) => a.map((v, k) => v - b[k]);

function throughBox({ from, way }, [...box]) {
  let enters = 0, leaves = FARTHEST;
  for (let a = 0; a < 3; a++) {
    const one = (box[a] - from[a]) / way[a], other = (box[a + 3] - from[a]) / way[a];
    enters = Math.max(enters, Math.min(one, other));
    leaves = Math.min(leaves, Math.max(one, other));
  }
  return enters <= leaves;
}

function throughFaces({ from, way }, { positions, indices }) {
  let nearest = FARTHEST;
  const corner = (v) => [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]];
  for (let t = 0; t < indices.length; t += 3) {
    const a = corner(indices[t]), u = minus(corner(indices[t + 1]), a), v = minus(corner(indices[t + 2]), a), p = cross(way, v), det = dot(u, p);
    if (Math.abs(det) < FLAT) continue;
    const s = minus(from, a), along = dot(s, p) / det, q = cross(s, u), beside = dot(way, q) / det, far = dot(v, q) / det;
    if (along >= 0 && beside >= 0 && along + beside <= 1 && far > 0 && far < nearest) nearest = far;
  }
  return nearest;
}

function seenByPiece({ from, way }, { at, turn, scale }) {
  const angle = (-turn * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  const local = ([x, y, z]) => [(x * cos - z * sin) / scale[0], y / scale[1], (x * sin + z * cos) / scale[2]];
  return { from: local(minus(from, at)), way: local(way) };
}

export function createPointing({ index, reader, streaming }) {
  const solids = new Map();
  const solidAt = (range) => solids.get(range) ?? solids.set(range, reader.read(range).then((bytes) => decodeSolid(bytes, MeshoptDecoder))).get(range);

  async function inCell(ray, k) {
    const { solid, pieces: { range, count, numbers } } = index.cells[k], found = [];
    if (solid) found.push({ away: throughFaces(ray, await solidAt(solid)) });
    if (!count) return found;
    const models = decodePieces(await reader.read(range), count, MeshoptDecoder).map((piece) => ({ piece, ray: seenByPiece(ray, piece), model: index.models[numbers[piece.model]] })).filter(({ ray: own, model: { box, solid: body } }) => body && throughBox(own, box));
    await Promise.all(models.map(async ({ piece, ray: own, model }) => found.push({ away: throughFaces(own, await solidAt(model.solid)), object: model.id, k, node: piece.node })));
    return found;
  }

  return ({ eye, heading, pitch, lens, wide }) => async (u, v) => {
    const { way, right, up } = facing(heading, pitch), high = Math.tan(lens * Math.PI / 360), ray = { from: eye, way: way.map((w, a) => w + right[a] * (u * 2 - 1) * high * wide + up[a] * (1 - v * 2) * high) }, long = Math.hypot(...ray.way);
    ray.way = ray.way.map((w) => w / long);
    const met = index.cells.map((_, k) => k).filter((k) => throughBox(ray, index.cells[k].box)), [hit] = (await Promise.all(met.map((k) => inCell(ray, k)))).flat().filter(({ away }) => away < FARTHEST).sort((a, b) => a.away - b.away);
    if (!hit) return null;
    const [x, height, y] = ray.from.map((from, a) => tenth(from + ray.way[a] * hit.away));
    return { ...(hit.object && { object: hit.object, node: (await streaming.namesOf(hit.k))[hit.node] }), at: [x, y], height, away: tenth(hit.away) };
  };
}
