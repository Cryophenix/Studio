import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeJsonAtomic } from '../../tools/atomic.mjs';
import { allCameras, cameraTree, camerasOf, nodesOf, sceneOf } from '../../engine/shared/cameras.js';
import { scenesOnDisk, viewsOnDisk } from '../../engine/scene/disk.mjs';
import { isNodeId } from '../../engine/scene/nodes.js';

const FOLDER = 'places';

const scenesOf = (paths) => join(paths.content, 'scenes');
const viewsOf = (paths) => join(paths.content, 'views');
const folderOf = (paths) => join(paths.pictures, FOLDER);

export const placesManifest = (paths) => join(folderOf(paths), 'places.json');
export const placePictureFile = (paths, path) => (typeof path === 'string' && path.split('/').every(isNodeId) ? join(folderOf(paths), `${path.split('/').map(encodeURIComponent).join('.')}.png`) : null);

function readManifest(paths) {
  try {
    const file = placesManifest(paths);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  } catch {
    return {};
  }
}

function stateOf(file) {
  if (!existsSync(file)) return `${file}|gone`;
  const { size, mtimeMs } = statSync(file);
  return `${file}|${size}|${Math.round(mtimeMs)}`;
}

export function placesOnDisk(paths) {
  const scenes = scenesOnDisk(scenesOf(paths));
  const tree = cameraTree({ scenes: new Map([...scenes].map(([id, { scene }]) => [id, scene])), files: viewsOnDisk(viewsOf(paths)) });
  const states = new Map([...scenes].map(([id, { scene }]) => [id, scene.files.map((file) => stateOf(join(scenesOf(paths), file))).join('\n')]));
  const keyOf = (camera) => createHash('sha1').update(states.get(sceneOf(camera)) ?? '').update(JSON.stringify([camera.at, camera.z, camera.yaw, camera.pitch])).digest('hex').slice(0, 12);
  return { tree, keyOf };
}

const firstCamera = (found) => (found.path ? camerasOf(found)[0] ?? null : null);

export function pictureCameras(tree) {
  const cameras = new Map();
  for (const camera of [...[...nodesOf(tree)].map(firstCamera).filter(Boolean), ...allCameras(tree)]) cameras.set(camera.path, camera);
  return [...cameras.values()];
}

export function placesListing(paths) {
  const { tree, keyOf } = placesOnDisk(paths);
  const made = readManifest(paths);
  const pictures = Object.fromEntries(pictureCameras(tree).filter((camera) => made[camera.path] && existsSync(placePictureFile(paths, camera.path) ?? '')).map((camera) => [camera.path, { key: made[camera.path], current: made[camera.path] === keyOf(camera) }]));
  const listed = (found) => ({
    path: found.path,
    name: found.name,
    kind: found.kind,
    props: found.props ?? 0,
    picture: firstCamera(found)?.path ?? null,
    cameras: found.cameras.map((camera) => ({ path: camera.path, name: camera.name, note: camera.note ?? '' })),
    children: found.children.map(listed),
  });
  return { tree: listed(tree), pictures };
}

export function savePlacePictures(paths, pictures) {
  mkdirSync(folderOf(paths), { recursive: true });
  const made = readManifest(paths);
  const unnamed = [];
  for (const { path, png, key } of pictures) {
    const file = placePictureFile(paths, path);
    if (!file) {
      unnamed.push(`${path} (no picture file can be named after this path)`);
      continue;
    }
    writeFileSync(file, png);
    made[path] = key;
  }
  writeJsonAtomic(placesManifest(paths), Object.fromEntries(Object.entries(made).sort(([a], [b]) => a.localeCompare(b))));
  return unnamed;
}
