import VIEW_FILES from 'virtual:studio-files/{content}/views/*.json';
import { fetchSceneFile } from '../../engine/catalogue/listing.js';
import { CAMERA, askedNode } from '../../engine/scene/address.js';
import { nodeAt as entryAt, openScene, readAsync, sceneIdOf } from '../../engine/scene/nodes.js';
import { cameraTree, camerasFor, camerasOf, nodeAt } from '../../engine/shared/cameras.js';

const viewsOf = (id) => Object.entries(VIEW_FILES).find(([file]) => file.endsWith(`/${id}.json`))?.[1] ?? [];

export async function openViews(asked) {
  const path = askedNode(asked), camera = asked.get(CAMERA), id = sceneIdOf(path), scene = await readAsync(openScene(id), fetchSceneFile);
  if (!scene.root) throw new Error(`the scene ${id} does not read: ${scene.problems.join('; ')}`);
  if (!(await readAsync(entryAt(scene, path), fetchSceneFile))) throw new Error(`no place ${path} in the scene ${id}`);
  const tree = cameraTree({ scenes: { [id]: scene }, files: { [id]: viewsOf(id) } }), here = nodeAt(tree, path);
  return { tree, top: nodeAt(tree, id), here, first: (camera && camerasFor(tree, camera)[0]) || camerasOf(here)[0] };
}
