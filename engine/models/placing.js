import { InstancedMesh, Matrix4 } from 'three';
import { placedMatrix } from './frame.js';
import { loadModel } from './load.js';
import { grownPart } from './model.js';
import { watchLevels } from './levels.js';
import { drawn } from '../render/switches.js';
import { ranked } from '../render/frame.js';
import { REGION_WORDS } from './regionWords.js';
import { geometryGroups } from '../scene/fxgeometry.js';

const CULLING_CELL = 40;
const casts = (material) => [material].flat().every((one) => REGION_WORDS[one.userData.region?.material]?.cast !== false);

function copiesOf(model, placements) {
  const cells = new Map(), meshes = [];
  for (const placement of placements) {
    const cell = `${Math.floor(placement.at[0] / CULLING_CELL)},${Math.floor(placement.at[1] / CULLING_CELL)}`;
    cells.set(cell, [...(cells.get(cell) || []), placement]);
  }
  for (const [cell, group] of cells) {
    const placed = group.map(placedMatrix);
    const drawn = model.parts.map((part, k) => {
      const mesh = new InstancedMesh(part.geometry, part.material, placed.length);
      placed.forEach((matrix, i) => mesh.setMatrixAt(i, new Matrix4().multiplyMatrices(matrix, part.matrix)));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = casts(part.material);
      mesh.receiveShadow = true;
      grownPart(mesh, part);
      mesh.userData = { model: model.id, part: k, placements: group };
      ranked(mesh, `1|${model.id}|${k}|${cell}`);
      for (const material of [part.material].flat()) ranked(material, `1|${model.id}|${k}`, { keep: true });
      return mesh;
    });
    if (model.levelled) watchLevels(model, drawn, placed);
    meshes.push(...drawn);
  }
  return meshes;
}

export async function modelMeshes(models) {
  const meshes = [];
  await Promise.all(models.map(async ({ id, placements }) => {
    const model = await loadModel(id);
    if (model) meshes.push(...copiesOf(model, placements), ...(await geometryGroups(id, placements)));
  }));
  return meshes;
}
