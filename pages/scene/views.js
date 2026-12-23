import { VIEWS, openAddressedPlace } from '../../engine/scene/addressed.js';
import { cameraTree, camerasOf, nodeAt } from '../../engine/shared/cameras.js';

export async function openViews(asked) {
  const { scene, path, camera } = await openAddressedPlace(asked, { anyScene: true }), tree = cameraTree({ scenes: { [scene.id]: scene }, files: { [scene.id]: VIEWS[scene.id] ?? [] } });
  return { tree, top: nodeAt(tree, scene.id), here: nodeAt(tree, path), first: camera ?? camerasOf(nodeAt(tree, path))[0] };
}
