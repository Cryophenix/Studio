import { hash2 } from '../../render/kit.js';

const LIFT = 0.002;
const mm = (v) => Math.round(v * 1000);
const DEG = Math.PI / 180;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const unit = (v) => {
  const length = Math.hypot(...v) || 1;
  return v.map((x) => x / length);
};

const SPAN = 67108864;
const edgeOf = (a, b) => (a < b ? a * SPAN + b : b * SPAN + a);

function upwardFaces(positions, indices, up, least) {
  const point = (i) => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
  const welded = new Map(), idOf = new Int32Array(positions.length / 3).fill(-1);
  const keyOf = (i) => {
    if (idOf[i] < 0) {
      const at = `${mm(positions[i * 3])},${mm(positions[i * 3 + 1])},${mm(positions[i * 3 + 2])}`;
      if (!welded.has(at)) welded.set(at, welded.size);
      idOf[i] = welded.get(at);
    }
    return idOf[i];
  };
  const faces = [];
  for (let t = 0; t < indices.length; t += 3) {
    const a = point(indices[t]), n = cross(sub(point(indices[t + 1]), a), sub(point(indices[t + 2]), a)), twice = Math.hypot(...n);
    if (!twice || dot(n, up) / twice < least) continue;
    faces.push({ t, keys: [keyOf(indices[t]), keyOf(indices[t + 1]), keyOf(indices[t + 2])], normal: n.map((x) => x / twice), area: twice / 2 });
  }
  return { faces, cornersOf: (face) => [0, 1, 2].map((k) => point(indices[face.t + k])) };
}

function ledgesOf(faces, bend) {
  const parent = faces.map((_, k) => k);
  const root = (k) => (parent[k] === k ? k : (parent[k] = root(parent[k])));
  const byEdge = new Map();
  faces.forEach((face, k) => {
    for (let e = 0; e < 3; e++) {
      const edge = edgeOf(face.keys[e], face.keys[(e + 1) % 3]);
      if (!byEdge.has(edge)) byEdge.set(edge, []);
      byEdge.get(edge).push(k);
    }
  });
  for (const sharing of byEdge.values()) {
    for (let i = 1; i < sharing.length; i++) if (dot(faces[sharing[0]].normal, faces[sharing[i]].normal) >= bend) parent[root(sharing[i])] = root(sharing[0]);
  }
  const ledges = new Map();
  faces.forEach((face, k) => {
    if (!ledges.has(root(k))) ledges.set(root(k), []);
    ledges.get(root(k)).push(face);
  });
  return [...ledges.values()];
}

function flatEnough(faces, curve) {
  const mean = unit(faces.reduce((sum, face) => sum.map((v, k) => v + face.normal[k] * face.area), [0, 0, 0]));
  return faces.every((face) => dot(face.normal, mean) >= curve);
}

function addLedge(out, faces, cornersOf, up, thickness, inset) {
  const uses = new Map();
  for (const face of faces) for (let e = 0; e < 3; e++) {
    const edge = edgeOf(face.keys[e], face.keys[(e + 1) % 3]);
    uses.set(edge, (uses.get(edge) ?? 0) + 1);
  }
  const inward = new Map(), points = new Map();
  const borders = [];
  for (const face of faces) for (let e = 0; e < 3; e++) {
    const [a, b, c] = [e, (e + 1) % 3, (e + 2) % 3];
    if (uses.get(edgeOf(face.keys[a], face.keys[b])) !== 1) continue;
    const corners = cornersOf(face);
    let towards = unit(cross(up, sub(corners[b], corners[a])));
    if (dot(towards, sub(corners[c], corners[a])) < 0) towards = towards.map((x) => -x);
    for (const k of [a, b]) {
      points.set(face.keys[k], corners[k]);
      inward.set(face.keys[k], (inward.get(face.keys[k]) ?? [0, 0, 0]).map((v, i) => v + towards[i]));
    }
    borders.push([face.keys[a], face.keys[b]]);
  }
  const placed = (key, p) => {
    const towards = inward.get(key);
    return towards ? p.map((v, i) => v + unit(towards)[i] * inset) : p;
  };
  const low = (key, p) => placed(key, p).map((v, k) => v + up[k] * LIFT);
  const high = (key, p) => placed(key, p).map((v, k) => v + up[k] * (LIFT + thickness));
  const face = (corners) => {
    const base = out.positions.length / 3, n = unit(cross(sub(corners[1], corners[0]), sub(corners[2], corners[0])));
    for (const p of corners) {
      out.positions.push(...p);
      out.normals.push(...n);
    }
    for (let k = 1; k + 1 < corners.length; k++) out.indices.push(base, base + k, base + k + 1);
  };
  for (const one of faces) face(cornersOf(one).map((p, k) => high(one.keys[k], p)));
  for (const [a, b] of borders) face([low(a, points.get(a)), low(b, points.get(b)), high(b, points.get(b)), high(a, points.get(a))]);
}

export default {
  build({ meshes, up, seed = 1 }, params) {
    const least = Math.cos(params.steepest * DEG), bend = Math.cos(params.bend * DEG), curve = Math.cos(params.curve * DEG);
    const out = { positions: [], normals: [], indices: [] };
    for (const { positions, indices } of meshes) {
      const { faces: upward, cornersOf } = upwardFaces(positions, indices, up, least);
      for (const faces of ledgesOf(upward, bend)) {
        if (faces.reduce((sum, face) => sum + face.area, 0) < params.smallest || !flatEnough(faces, curve)) continue;
        const [p] = cornersOf(faces[0]);
        if (hash2(mm(p[0]) + mm(p[1]) * 7, mm(p[2]), seed) > params.coverage) continue;
        const thickness = params.thickness * (1 - params.variation / 2 + params.variation * hash2(mm(p[2]), mm(p[0]), seed + 1));
        addLedge(out, faces, cornersOf, up, thickness, params.inset);
      }
    }
    if (!out.indices.length) return [];
    return [{ name: 'ledge-caps', material: { colour: params.colour, roughness: params.roughness, metalness: 0 }, positions: Float32Array.from(out.positions), normals: Float32Array.from(out.normals), indices: Uint32Array.from(out.indices) }];
  },
};
