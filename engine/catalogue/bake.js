import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial, SRGBColorSpace } from 'three';
import { Z0, newLayers, packLayers } from '../../pipeline/bake/mesh.js';

const ROUGHNESS = 0.7;

function meshOf({ position, color, index }) {
  const geometry = new BufferGeometry(), linear = new Float32Array(color.length), c = new Color();
  for (let i = 0; i < color.length; i += 3) c.setRGB(color[i] / 255, color[i + 1] / 255, color[i + 2] / 255, SRGBColorSpace).toArray(linear, i);
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(position), 3));
  geometry.setAttribute('color', new BufferAttribute(linear, 3));
  geometry.setIndex(new BufferAttribute(Uint32Array.from(index), 1));
  geometry.computeVertexNormals();
  return new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: ROUGHNESS }));
}

export function bakeAlone(bake, exp) {
  const layers = newLayers();
  bake(exp, layers);
  const packed = packLayers(layers), group = new Group();
  group.userData.broken = packed.some((layer) => layer.position.some(Number.isNaN));
  const lowered = new Group();
  lowered.position.y = -Z0;
  for (const layer of packed) lowered.add(meshOf(layer));
  if (packed.length) group.add(lowered);
  return group;
}
