import { boxOf, cleanPath, isProp, levelOf, nameOf, padded, sceneIdOf } from '../scene/nodes.js';

const SHOWROOM = 'showroom';

export const firstScene = (names) => (names.includes(SHOWROOM) ? SHOWROOM : [...names].sort()[0]);
export const EYE = 1.7;

const FOV = 65;
const ASPECT = 1.6;
const RAD = Math.PI / 180;
const AERIAL = { pitch: 40, margin: 1.2, nearest: 12 };
const PLACE_PAD = 3;

export const slugOf = (words) => String(words).normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
const joined = (...parts) => parts.filter(Boolean).join('/');
const round = (v) => Math.round(v * 10) / 10;

export const ringOf = ([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

function placeNode(parent, entry) {
  const box = boxOf(entry);
  const made = { path: entry.path, slug: entry.id, name: nameOf(entry), kind: entry.kind, parent, children: [], cameras: [], entry, box, zone: box && ringOf(box), floor: levelOf(entry) ?? 0, props: entry.children.filter(isProp).length };
  parent.children.push(made);
  return made;
}

const childOf = (parent, slug) => parent.children.find((child) => child.slug === slug);

function aerialOver([x0, y0, x1, y1], floor) {
  const vertical = Math.tan((FOV / 2) * RAD), horizontal = vertical / ASPECT, tilt = AERIAL.pitch * RAD;
  const halfWide = (x1 - x0) / 2, halfDeep = (y1 - y0) / 2;
  const reach = Math.max(AERIAL.nearest, AERIAL.margin * Math.max(halfWide / horizontal, (halfDeep * Math.sin(tilt)) / vertical));
  return { at: [round((x0 + x1) / 2), round((y0 + y1) / 2 + reach * Math.cos(tilt))], z: round(floor + reach * Math.sin(tilt)), yaw: 0, pitch: -AERIAL.pitch };
}

function standIn(found) {
  if (!found.box || found.kind === 'world') return null;
  const whole = !found.parent?.parent;
  return { ...aerialOver(whole ? found.box : padded(found.box, PLACE_PAD), found.floor), note: whole ? `The whole of ${found.name} from above, from the south` : `${found.name} from above, from the south` };
}

export const sceneOf = (camera) => camera.path.split('/')[0];

export function camerasOf(found) {
  if (found.cameras.length) return found.cameras;
  const stand = found.standInCamera ?? standIn(found);
  if (stand) {
    found.standInCamera ??= { name: 'Seen from its stand-in camera', path: joined(found.path, 'stand-in'), under: found.path, node: found, standIn: true, ...stand };
    return [found.standInCamera];
  }
  return found.children.length ? camerasOf(found.children[0]).slice(0, 1) : [];
}

export function* nodesOf(root) {
  yield root;
  for (const child of root.children) yield* nodesOf(child);
}

export function cameraTree({ scenes, files }) {
  const root = { path: '', slug: '', name: 'The world', kind: 'world', parent: null, children: [], cameras: [] };
  const add = (parent, entry) => {
    const made = placeNode(parent, entry);
    for (const child of entry.children) if (!isProp(child)) add(made, child);
  };
  for (const scene of scenes instanceof Map ? scenes.values() : Object.values(scenes)) if (scene.root) add(root, scene.root);
  const byPath = new Map([...nodesOf(root)].map((found) => [found.path, found]));
  const cameraPaths = new Map();
  for (const [file, cameras] of Object.entries(files)) {
    if (!childOf(root, file)) throw new Error(`views/${file}.json names no scene: one file per scene of scenes/ (${root.children.map((child) => child.slug).join(', ')})`);
    for (const camera of cameras) {
      const under = cleanPath(camera.under ?? '');
      if (sceneIdOf(under) !== file) throw new Error(`views/${file}.json: "${camera.name}" is under ${under || 'nothing'}, not a path in the scene ${file} (studio scene check)`);
      let holder = byPath.get(under);
      if (!holder) {
        const ancestor = [...byPath.values()].filter((found) => found.path && under.startsWith(`${found.path}/`)).sort((a, b) => b.path.length - a.path.length)[0];
        if (!ancestor || ancestor.entry.opened) throw new Error(`views/${file}.json: "${camera.name}" is under ${under}, which is no place of the scene (studio scene check)`);
        holder = ancestor;
      }
      const path = joined(under, slugOf(camera.name));
      if (camera.lens !== undefined && !(camera.lens > 0 && camera.lens < 180)) throw new Error(`views/${file}.json: "${camera.name}" has the lens ${camera.lens}: the vertical field of view in degrees, more than 0 and less than 180`);
      if (cameraPaths.has(path)) throw new Error(`two cameras have the path ${path} (in views/${file}.json)`);
      const placed = { ...camera, under, path, node: holder, file };
      cameraPaths.set(path, placed);
      holder.cameras.push(placed);
    }
  }
  return root;
}

export const allCameras = (root) => [...nodesOf(root)].flatMap((found) => found.cameras);

export function nodeAt(root, path) {
  return cleanPath(path).split('/').filter(Boolean).reduce((found, slug) => found && childOf(found, slug), root) ?? null;
}

const NODE_ID = /^[a-z0-9_-]+$/;
const pathWith = (spec, part) => String(spec).split('/').map((word) => part(word.trim())).filter(Boolean).join('/');
export const placePaths = (spec) => [...new Set([pathWith(spec, (word) => (NODE_ID.test(word) ? word : slugOf(word))), pathWith(spec, slugOf)])];
export const placeAt = (root, spec) => placePaths(spec).map((path) => nodeAt(root, path)).find(Boolean) ?? null;

export function camerasFor(root, spec) {
  const cameras = allCameras(root), nodes = [...nodesOf(root)];
  const paths = placePaths(spec);
  const reaches = (path) => (one) => one.path === path || one.path.endsWith(`/${path}`);
  const wanted = paths.find((path) => cameras.some(reaches(path)) || nodes.some(reaches(path))) ?? paths.at(-1);
  const exactCamera = cameras.find((camera) => camera.path === wanted);
  if (exactCamera) return [exactCamera];
  const exactNode = nodes.find((found) => found.path === wanted && found !== root);
  if (exactNode) return camerasOf(exactNode);
  const ending = (path) => path.endsWith(`/${wanted}`);
  const endingCameras = cameras.filter((camera) => ending(camera.path)), endingNodes = nodes.filter((found) => ending(found.path));
  if (endingCameras.length + endingNodes.length === 1) return endingCameras.length ? endingCameras : camerasOf(endingNodes[0]);
  const lower = spec.toLowerCase();
  const named = cameras.filter((camera) => camera.name.toLowerCase() === lower);
  if (named.length === 1) return named;
  const partial = cameras.filter((camera) => camera.path.includes(wanted) || camera.name.toLowerCase().includes(lower));
  if (partial.length === 1) return partial;
  const choices = endingCameras.length + endingNodes.length > 1 ? [...endingNodes, ...endingCameras] : named.length > 1 ? named : partial;
  if (choices.length > 1) throw new Error(`"${spec}" names ${choices.length} cameras or places: ${choices.map((c) => c.path).join('; ')}`);
  return [];
}

export function treeLines(found, depth = 0) {
  const own = found.cameras.map((camera) => `${'  '.repeat(depth + 1)}· ${camera.name}  [${camera.path}]`);
  const facts = [found.kind, found.path, found.props && `${found.props} props`, !found.cameras.length && found.box && 'stand-in camera only', found.entry && !found.entry.opened && `in ${found.entry.sub}, not read`].filter(Boolean).join(', ');
  const head = found.path ? `${'  '.repeat(depth)}${found.name}  (${facts})` : found.name;
  return [head, ...own, ...found.children.flatMap((child) => treeLines(child, depth + 1))];
}
