import { Vector3 } from 'three';

const STRETCHED = 1.6;
const SINKS_BELOW = -0.01;

function skinnedPoints(mesh) {
  const position = mesh.geometry.attributes.position;
  const points = new Float32Array(position.count * 3);
  const v = new Vector3();
  mesh.updateMatrixWorld(true);
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    mesh.applyBoneTransform(i, v);
    v.applyMatrix4(mesh.matrixWorld);
    points[i * 3] = v.x;
    points[i * 3 + 1] = v.y;
    points[i * 3 + 2] = v.z;
  }
  return points;
}

const length = (p, a, b) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);

function stretchOf(points, corners, edges, t) {
  let most = 1;
  for (let k = 0; k < 3; k++) {
    const before = edges[t + k];
    if (before < 1e-5) continue;
    most = Math.max(most, length(points, corners[t + k], corners[t + ((k + 1) % 3)]) / before);
  }
  return most;
}

function heaviestBone(mesh, vertex) {
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  let heaviest = 0;
  for (let k = 1; k < 4; k++) if (skinWeight.getComponent(vertex, k) > skinWeight.getComponent(vertex, heaviest)) heaviest = k;
  return mesh.skeleton.bones[skinIndex.getComponent(vertex, heaviest)].name;
}

export function meshesOf(root) {
  const meshes = [];
  root.traverse((node) => { if (node.isSkinnedMesh && node.visible) meshes.push(node); });
  return meshes;
}

export function restLengths(meshes) {
  return meshes.map((mesh) => {
    const points = skinnedPoints(mesh);
    const index = mesh.geometry.index;
    const corners = index ? index.array : Uint32Array.from({ length: points.length / 3 }, (_, i) => i);
    const edges = new Float32Array(corners.length), areas = new Float32Array(corners.length / 3);
    for (let t = 0; t < corners.length; t += 3) {
      for (let k = 0; k < 3; k++) edges[t + k] = length(points, corners[t + k], corners[t + ((k + 1) % 3)]);
      const [a, b, c] = [edges[t], edges[t + 1], edges[t + 2]], half = (a + b + c) / 2;
      areas[t / 3] = Math.sqrt(Math.max(0, half * (half - a) * (half - b) * (half - c)));
    }
    return { corners, edges, areas };
  });
}

export function measurePose(meshes, rest) {
  let triangles = 0, surface = 0, stretched = 0, lowest = Infinity;
  const stretches = [];
  meshes.forEach((mesh, m) => {
    const points = skinnedPoints(mesh);
    const { corners, edges, areas } = rest[m];
    for (let i = 1; i < points.length; i += 3) lowest = Math.min(lowest, points[i]);
    for (let t = 0; t < corners.length; t += 3) {
      const most = stretchOf(points, corners, edges, t);
      triangles++;
      surface += areas[t / 3];
      if (most > STRETCHED) stretched += areas[t / 3];
      stretches.push(most);
    }
  });
  return {
    triangles,
    stretchedShare: surface ? Number((stretched / surface).toFixed(4)) : 0,
    worstStretch: Number(Math.min(stretches.sort((a, b) => a - b)[Math.floor(stretches.length * 0.999)] ?? 1, 99).toFixed(2)),
    lowest: Number(lowest.toFixed(3)),
    sinks: lowest < SINKS_BELOW,
  };
}

export function blamePose(meshes, rest) {
  const stretched = {}, under = {};
  let surface = 0;
  meshes.forEach((mesh, m) => {
    const points = skinnedPoints(mesh);
    const { corners, edges, areas } = rest[m];
    for (let i = 0; i < points.length / 3; i++) {
      if (points[i * 3 + 1] >= SINKS_BELOW) continue;
      const bone = heaviestBone(mesh, i);
      under[bone] = Math.min(under[bone] ?? 0, points[i * 3 + 1]);
    }
    for (let t = 0; t < corners.length; t += 3) {
      surface += areas[t / 3];
      if (stretchOf(points, corners, edges, t) <= STRETCHED) continue;
      const bone = heaviestBone(mesh, corners[t]);
      stretched[bone] = (stretched[bone] ?? 0) + areas[t / 3];
    }
  });
  return {
    stretched: Object.entries(stretched).map(([bone, area]) => ({ bone, share: area / surface })).sort((a, b) => b.share - a.share),
    under: Object.entries(under).map(([bone, lowest]) => ({ bone, lowest })).sort((a, b) => a.lowest - b.lowest),
  };
}
