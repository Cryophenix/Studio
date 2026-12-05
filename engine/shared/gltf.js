import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export const gltfLoader = () => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

const SKELETON_ROOT = 'Hips';

export function skeletonNodes(root) {
  const nodes = new Map();
  root.traverse((node) => { if (node.isBone && !nodes.has(node.name)) nodes.set(node.name, node); });
  let hips = nodes.get(SKELETON_ROOT) ?? null;
  root.traverse((node) => { if (!hips && node.name === SKELETON_ROOT && !node.isMesh) hips = node; });
  hips?.traverse((node) => { if (!node.isMesh && !node.isSkinnedMesh && !nodes.has(node.name)) nodes.set(node.name, node); });
  return nodes;
}
