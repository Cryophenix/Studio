import { boxOf, cleanPath, footprint, holds, isProp, levelOf, nodeAt as entryAt, openScene, padded, readAsync, sceneIdOf } from './nodes.js';
import { camerasFor, cameraTree, nodeAt, firstScene } from '../shared/cameras.js';

export const NODE = 'node';
export const CAMERA = 'camera';

const RAD = Math.PI / 180;

export function askedNode(query, sceneIds = []) {
  const node = query.get(NODE), camera = query.get(CAMERA);
  if (node) return cleanPath(node);
  if (camera) return sceneIdOf(cleanPath(camera));
  return sceneIds.length ? firstScene(sceneIds) : null;
}

const WALL_MARGIN = 1;
const PERSON = 0.4;
const STEP = 0.25;

const centreOf = ([x0, y0, x1, y1]) => [(x0 + x1) / 2, (y0 + y1) / 2];

function propsUnder(entry) {
  return entry.children.flatMap((child) => (isProp(child) ? [child] : propsUnder(child)));
}

function spotsOf([x0, y0, x1, y1]) {
  const [cx, cy] = centreOf([x0, y0, x1, y1]);
  const across = Math.floor(((x1 - x0) / 2 - Math.min(WALL_MARGIN, (x1 - x0) / 4)) / STEP), along = Math.floor(((y1 - y0) / 2 - Math.min(WALL_MARGIN, (y1 - y0) / 4)) / STEP), spots = [];
  for (let i = -across; i <= across; i++) for (let j = -along; j <= along; j++) spots.push([cx + i * STEP, cy + j * STEP]);
  return spots;
}

export function standPoint(entry, sizeOf = () => null) {
  if (entry.written.stand) return entry.written.stand;
  const box = boxOf(entry);
  if (!box) return [0, 0];
  const taken = propsUnder(entry).map((prop) => padded(footprint(prop, sizeOf(prop.written.asset)), PERSON));
  const centre = centreOf(box), away = ([x, y]) => Math.hypot(x - centre[0], y - centre[1]);
  const free = spotsOf(box).filter((spot) => !taken.some((around) => holds(around, [...spot, ...spot]))).sort((a, b) => away(a) - away(b));
  return free[0] ?? centre;
}

export function viewFrom(camera, stand) {
  const pitch = camera.pitch * RAD, yaw = camera.yaw * RAD;
  const position = [camera.at[0] - stand.at[0], camera.z - stand.level, camera.at[1] - stand.at[1]];
  const ahead = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  return { position, target: position.map((value, k) => value + ahead[k]) };
}

export function placeAddress({ scene, views = [], path, camera = null, sizeOf }) {
  const tree = cameraTree({ scenes: { [scene.id]: scene }, files: { [scene.id]: views } });
  const here = nodeAt(tree, path);
  if (!here || here === tree) throw new Error(`no place ${path} in the scene ${scene.id}`);
  const own = here.cameras[0];
  const stand = { at: standPoint(here.entry, sizeOf), level: levelOf(here.entry) ?? 0 };
  const chosen = camera ? camerasFor(here, camera)[0] ?? camerasFor(tree, camera)[0] ?? null : null;
  return { path: here.path, tree, here, stand, camera: chosen, view: chosen && viewFrom(chosen, stand), first: own ?? null };
}

export async function openAddressed(query, { sceneIds, read, views, sizeOf }) {
  const path = askedNode(query, sceneIds);
  if (!path) return null;
  const scene = await readAsync(openScene(sceneIdOf(path)), read);
  if (!scene.root) throw new Error(`the scene ${sceneIdOf(path)} does not read: ${scene.problems.join('; ')}`);
  if (!(await readAsync(entryAt(scene, path), read))) throw new Error(`no place ${path} in the scene ${scene.id}`);
  return { scene, ...placeAddress({ scene, views: views[scene.id] ?? [], path, camera: query.get(CAMERA), sizeOf }) };
}
