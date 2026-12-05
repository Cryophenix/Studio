import { createHash } from 'node:crypto';
import { Matrix4 } from 'three';
import { placed, placedNodes, primitiveOf, readable, readGlb } from '../../pipeline/export/glb.mjs';

export function geometryPrint(parts) {
  const hash = createHash('sha1');
  for (const { position, indices } of parts) {
    hash.update(new Uint8Array(position.buffer, position.byteOffset, position.byteLength));
    hash.update(new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength));
  }
  return hash.digest('hex').slice(0, 16);
}

export const glbParts = (gltf) => gltf.json.meshes.flatMap((mesh, m) => mesh.primitives.map((primitive, p) => ({ mesh: m, primitive: p, ...primitiveOf(gltf, primitive) }))).filter((part) => part.indices.length);

function inPlace(part, worlds) {
  const world = worlds.get(part.mesh) ?? new Matrix4();
  const moved = placed({ attributes: { POSITION: { values: part.position, width: 3 } }, indices: part.indices }, world);
  return { position: moved.attributes.POSITION.values, indices: moved.indices, count: part.count };
}

export function modelMesh(bytes) {
  const gltf = readable(readGlb(bytes)), parts = glbParts(gltf);
  const worlds = new Map(placedNodes(gltf.json).filter(({ node }) => node.mesh !== undefined).reverse().map(({ node, world }) => [node.mesh, world]));
  const textured = (gltf.json.images ?? []).length > 0;
  const vertices = parts.reduce((sum, part) => sum + part.count, 0), corners = parts.reduce((sum, part) => sum + part.indices.length, 0);
  const position = new Float32Array(vertices * 3), triangles = new Uint32Array(corners);
  let v = 0, c = 0;
  for (const part of parts.map((each) => inPlace(each, worlds))) {
    position.set(part.position, v * 3);
    for (let i = 0; i < part.indices.length; i++) triangles[c + i] = part.indices[i] + v;
    v += part.count;
    c += part.indices.length;
  }
  return { position, triangles, count: corners / 3, textured, print: geometryPrint(parts) };
}

function welded(position, triangles) {
  const { low, high } = bounds(position), size = Math.max(...high.map((v, k) => v - low[k]));
  const step = size * 1e-5, keys = new Map(), weld = new Uint32Array(position.length / 3);
  for (let i = 0; i < weld.length; i++) {
    const key = `${Math.round(position[3 * i] / step)},${Math.round(position[3 * i + 1] / step)},${Math.round(position[3 * i + 2] / step)}`;
    if (!keys.has(key)) keys.set(key, keys.size);
    weld[i] = keys.get(key);
  }
  return Uint32Array.from(triangles, (v) => weld[v]);
}

export function adjacency(position, triangles, { normal, centre }) {
  const shared = welded(position, triangles), byEdge = new Map(), links = [];
  for (let t = 0; t < shared.length / 3; t++) {
    for (let k = 0; k < 3; k++) {
      const a = shared[3 * t + k], b = shared[3 * t + ((k + 1) % 3)];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (!byEdge.has(key)) byEdge.set(key, { corners: [triangles[3 * t + k], triangles[3 * t + ((k + 1) % 3)]], faces: [] });
      byEdge.get(key).faces.push(t);
    }
  }
  for (const { corners: [a, b], faces: list } of byEdge.values()) {
    if (list.length < 2) continue;
    const length = Math.hypot(position[3 * a] - position[3 * b], position[3 * a + 1] - position[3 * b + 1], position[3 * a + 2] - position[3 * b + 2]);
    for (let i = 1; i < list.length; i++) {
      const s = list[0], t = list[i];
      const dot = normal[3 * s] * normal[3 * t] + normal[3 * s + 1] * normal[3 * t + 1] + normal[3 * s + 2] * normal[3 * t + 2];
      const ahead = [0, 1, 2].reduce((sum, k) => sum + (centre[3 * t + k] - centre[3 * s + k]) * normal[3 * s + k], 0);
      links.push({ s, t, length, angle: (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI, concave: ahead > 0 });
    }
  }
  return links;
}

export function bounds(position) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k], position[i + k]);
      high[k] = Math.max(high[k], position[i + k]);
    }
  }
  return { low, high };
}

export function faces(position, triangles) {
  const count = triangles.length / 3, normal = new Float32Array(count * 3), centre = new Float32Array(count * 3), area = new Float32Array(count);
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => triangles[3 * t + k] * 3);
    const e1 = [0, 1, 2].map((k) => position[b + k] - position[a + k]), e2 = [0, 1, 2].map((k) => position[c + k] - position[a + k]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const length = Math.hypot(...n) || 1;
    area[t] = length / 2;
    for (let k = 0; k < 3; k++) {
      normal[3 * t + k] = n[k] / length;
      centre[3 * t + k] = (position[a + k] + position[b + k] + position[c + k]) / 3;
    }
  }
  return { normal, centre, area };
}
