import { cleanPath, sceneIdOf } from './nodes.js';

export const NODE = 'node';
export const CAMERA = 'camera';

export function askedNode(query) {
  const node = query.get(NODE), camera = query.get(CAMERA);
  if (node) return cleanPath(node);
  return camera ? sceneIdOf(cleanPath(camera)) : null;
}
