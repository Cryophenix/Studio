export const ROOT_FILE = 'world';
const SHOWROOM = 'showroom';

export const firstScene = (names) => (names.includes(SHOWROOM) ? SHOWROOM : [...names].sort()[0]);
export const EYE = 1.7;

const FOV = 65;
const ASPECT = 1.6;
const RAD = Math.PI / 180;
const AERIAL = { pitch: 40, margin: 1.2, nearest: 12 };
const AREA_PAD = 3;

export const slugOf = (words) => String(words).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
const wordsOf = (slug) => slug.charAt(0).toUpperCase() + slug.slice(1).replace(/-/g, ' ');
const joined = (...parts) => parts.filter(Boolean).join('/');
const round = (v) => Math.round(v * 10) / 10;

export const ringOf = ([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

function node(parent, slug, name, kind, facts = {}) {
  const made = { path: joined(parent?.path, slug), slug, name, kind, parent: parent ?? null, children: [], cameras: [], ...facts };
  parent?.children.push(made);
  return made;
}

const childOf = (parent, slug) => parent.children.find((child) => child.slug === slug);

function aerialOver([x0, y0, x1, y1], floor) {
  const vertical = Math.tan((FOV / 2) * RAD), horizontal = vertical / ASPECT, tilt = AERIAL.pitch * RAD;
  const halfWide = (x1 - x0) / 2, halfDeep = (y1 - y0) / 2;
  const reach = Math.max(AERIAL.nearest, AERIAL.margin * Math.max(halfWide / horizontal, (halfDeep * Math.sin(tilt)) / vertical));
  return { at: [round((x0 + x1) / 2), round((y0 + y1) / 2 + reach * Math.cos(tilt))], z: round(floor + reach * Math.sin(tilt)), yaw: 0, pitch: -AERIAL.pitch };
}

const padded = ([x0, y0, x1, y1], pad) => [x0 - pad, y0 - pad, x1 + pad, y1 + pad];

function standIn(found) {
  if (found.kind === 'scene') return { ...aerialOver(found.box, 0), note: `The whole of ${found.name} from above, from the south` };
  if (found.kind === 'area') return { ...aerialOver(padded(found.box, AREA_PAD), 0), note: `${found.name} from above, from the south` };
  return null;
}

export function sceneOf(camera) {
  let found = camera.node;
  while (found && found.kind !== 'scene') found = found.parent;
  return camera.scene ?? found?.slug ?? null;
}

export function camerasOf(found) {
  if (found.cameras.length) return found.cameras;
  const stand = found.standInCamera ?? standIn(found);
  if (stand) {
    found.standInCamera ??= { name: 'Seen from its stand-in camera', path: joined(found.path, 'stand-in'), node: found, standIn: true, ...stand };
    return [found.standInCamera];
  }
  return found.children.length ? camerasOf(found.children[0]).slice(0, 1) : [];
}

export function cameraTree({ scenes, files }) {
  const root = node(null, '', 'The world', 'world');
  for (const [id, scene] of Object.entries(scenes)) {
    const holder = node(root, id, scene.name ?? wordsOf(id), 'scene', { box: scene.ground.box, zone: ringOf(scene.ground.box) });
    for (const area of scene.areas ?? []) node(holder, slugOf(area.name), area.name, 'area', { box: area.box, zone: ringOf(area.box), scene: id });
  }
  const byPath = new Map();
  for (const [file, cameras] of Object.entries(files)) {
    const base = file === ROOT_FILE ? root : childOf(root, file);
    if (!base) throw new Error(`views/${file}.json names no scene: the files are ${ROOT_FILE}.json and one per scene of scenes/ (${Object.keys(scenes).join(', ')})`);
    for (const camera of cameras) {
      let under = base;
      for (const slug of (camera.under ?? '').split('/').filter(Boolean)) under = childOf(under, slug) ?? node(under, slug, wordsOf(slug), 'group');
      const path = joined(under.path, slugOf(camera.name));
      if (byPath.has(path)) throw new Error(`two cameras have the path ${path} (in views/${byPath.get(path).file}.json and ${file}.json)`);
      const placed = { ...camera, path, node: under, file };
      byPath.set(path, placed);
      under.cameras.push(placed);
    }
  }
  return root;
}

function* nodesOf(root) {
  yield root;
  for (const child of root.children) yield* nodesOf(child);
}

export const allCameras = (root) => [...nodesOf(root)].flatMap((found) => found.cameras);

export function nodeAt(root, path) {
  return path.split('/').filter(Boolean).reduce((found, slug) => found && childOf(found, slug), root) ?? null;
}

const asPath = (spec) => spec.split('/').map(slugOf).filter(Boolean).join('/');

export function camerasFor(root, spec) {
  const wanted = asPath(spec);
  const cameras = allCameras(root), nodes = [...nodesOf(root)];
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
  const head = found.path ? `${'  '.repeat(depth)}${found.name}  (${found.kind}, ${found.path})${found.cameras.length ? '' : found.kind === 'group' || found.kind === 'world' ? '' : ', stand-in camera only'}` : found.name;
  return [head, ...own, ...found.children.flatMap((child) => treeLines(child, depth + 1))];
}
