import { boxOf, cleanPath, levelOf, nodeAt as entryAt, openScene, readAsync, sceneIdOf } from './nodes.js';
import { camerasFor, cameraTree, nodeAt, firstScene } from '../shared/cameras.js';

export const NODE = 'node';
export const CAMERA = 'camera';

const RAD = Math.PI / 180;
const FARTHEST_TARGET = 60;

export function askedNode(query, sceneIds = []) {
  const node = query.get(NODE), camera = query.get(CAMERA);
  if (node) return cleanPath(node);
  if (camera) return sceneIdOf(cleanPath(camera));
  return sceneIds.length ? firstScene(sceneIds) : null;
}

const WALL_MARGIN = 1;

function inside([x0, y0, x1, y1], [x, y]) {
  const mx = Math.min(WALL_MARGIN, (x1 - x0) / 4), my = Math.min(WALL_MARGIN, (y1 - y0) / 4);
  return [Math.min(x1 - mx, Math.max(x0 + mx, x)), Math.min(y1 - my, Math.max(y0 + my, y))];
}

function groundTarget(camera, level) {
  const pitch = camera.pitch * RAD, yaw = camera.yaw * RAD, drop = camera.z - level;
  if (pitch >= 0 || drop <= 0) return null;
  const reach = Math.min(FARTHEST_TARGET, drop / Math.tan(-pitch));
  return [camera.at[0] + Math.sin(yaw) * reach, camera.at[1] - Math.cos(yaw) * reach];
}

export function viewFrom(camera, stand) {
  const pitch = camera.pitch * RAD, yaw = camera.yaw * RAD;
  const position = [camera.at[0] - stand.at[0], camera.z - stand.level, camera.at[1] - stand.at[1]];
  const ahead = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  return { position, target: position.map((value, k) => value + ahead[k]) };
}

export function placeAddress({ scene, views = [], path, camera = null }) {
  const tree = cameraTree({ scenes: { [scene.id]: scene }, files: { [scene.id]: views } });
  const here = nodeAt(tree, path);
  if (!here || here === tree) throw new Error(`no place ${path} in the scene ${scene.id}`);
  const box = here.box ?? boxOf(here.entry), level = levelOf(here.entry) ?? 0;
  const own = here.cameras[0];
  const aimed = own && box && groundTarget(own, level);
  const at = aimed ? inside(box, aimed) : box ? [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2] : [0, 0];
  const stand = { at, level };
  const chosen = camera ? camerasFor(here, camera)[0] ?? camerasFor(tree, camera)[0] ?? null : null;
  return { path: here.path, tree, here, stand, camera: chosen, view: chosen && viewFrom(chosen, stand), first: own ?? null };
}

export async function openAddressed(query, { sceneIds, read, views }) {
  const path = askedNode(query, sceneIds);
  if (!path) return null;
  const scene = await readAsync(openScene(sceneIdOf(path)), read);
  if (!scene.root) throw new Error(`the scene ${sceneIdOf(path)} does not read: ${scene.problems.join('; ')}`);
  if (!(await readAsync(entryAt(scene, path), read))) throw new Error(`no place ${path} in the scene ${scene.id}`);
  return { scene, ...placeAddress({ scene, views: views[scene.id] ?? [], path, camera: query.get(CAMERA) }) };
}
