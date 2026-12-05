import { Group } from 'three';
import { Z0, newLayers, packLayers } from '../../pipeline/bake/mesh.js';
import { encodeBake, decodeBake } from '../scene/baked.js';
import { placeMeshes } from '../scene/placemesh.js';

export function bakeAlone(bake, exp) {
  const layers = newLayers();
  bake(exp, layers);
  const packed = packLayers(layers);
  const group = new Group();
  group.userData.broken = packed.some((layer) => layer.position.some(Number.isNaN));
  if (!packed.length) return group;
  const { layers: decoded } = decodeBake(encodeBake({ meta: {}, layers: packed }));
  const lowered = new Group();
  lowered.position.y = -Z0;
  for (const mesh of placeMeshes(decoded)) lowered.add(mesh);
  group.add(lowered);
  return group;
}
