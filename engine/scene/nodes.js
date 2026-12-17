import { assetIdOf, isPiece } from '../catalogue/piece.js';

export const SCENE_FORMAT = 'scene/2';
export const PROP = 'prop';
export const SCENE_KIND = 'scene';

const FIELDS = ['id', 'name', 'kind', 'parent', 'box', 'level', 'sees', 'asset', 'at', 'turn', 'scale', 'open', 'file', 'note', 'terrain', 'built', 'light', 'glows', 'spots', 'paths', 'glb', 'stand'];
const ROOT_ONLY = ['terrain', 'light'];
const WALK = 'walk';
export const BED = 'bed';
const GATHERED = ['glows', 'spots'];
const MERGED_AWAY = ['file', 'parent'];
const PLACE_PAD = 1.5;

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isBox = (box) => Array.isArray(box) && box.length === 4 && box.every(isNumber) && box[0] < box[2] && box[1] < box[3];
const isPoint = (at) => Array.isArray(at) && at.length === 2 && at.every(isNumber);
const isScale = (scale) => (isNumber(scale) && scale > 0) || (Array.isArray(scale) && scale.length === 3 && scale.every((v) => isNumber(v) && v > 0));

const isLinePoint = (point) => Array.isArray(point) && (point.length === 2 || point.length === 3) && point.every(isNumber);
const OUTLINE_POINTS = 4;
export const isOutline = (line) => line.length >= OUTLINE_POINTS && line[0][0] === line.at(-1)[0] && line[0][1] === line.at(-1)[1];

function pathProblems(paths) {
  if (!Array.isArray(paths)) return ['paths is not a list of { line, width?, level?, area? }'];
  return paths.flatMap((path, n) => {
    const said = [];
    if (!Array.isArray(path?.line) || path.line.length < 2 || !path.line.every(isLinePoint)) said.push(`paths[${n}].line is not two or more points [x, y] or [x, y, h]`);
    if (path?.width !== undefined && !(isNumber(path.width) && path.width > 0)) said.push(`paths[${n}].width is not metres above 0`);
    if (path?.level !== undefined && !isNumber(path.level)) said.push(`paths[${n}].level is not a number`);
    if (path?.area !== undefined && ![WALK, BED].includes(path.area)) said.push(`paths[${n}].area is ${JSON.stringify(path.area)}, not ${WALK} or ${BED}`);
    return said;
  });
}

export const scaleOf =(written) => (Array.isArray(written.scale) ? written.scale : [0, 1, 2].map(() => written.scale ?? 1));

export const isNodeId = (id) => typeof id === 'string' && Boolean(id) && !id.includes('/');
export const pathOf = (parent, id) => (parent ? `${parent}/${id}` : id);
export const parentPathOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : null);
export const sceneIdOf = (path) => path.split('/')[0];
export const cleanPath = (path) => String(path).split('/').map((id) => id.trim()).filter(Boolean).join('/');

export const boxAround = (points) => [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))];
export const joinBoxes = (boxes) => boxAround(boxes.flatMap(([x0, y0, x1, y1]) => [[x0, y0], [x1, y1]]));
export const padded = ([x0, y0, x1, y1], pad) => [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
export const overlaps = ([ax0, ay0, ax1, ay1], [bx0, by0, bx1, by1]) => ax0 <= bx1 && ax1 >= bx0 && ay0 <= by1 && ay1 >= by0;
export const holds = ([ax0, ay0, ax1, ay1], [bx0, by0, bx1, by1]) => bx0 >= ax0 && by0 >= ay0 && bx1 <= ax1 && by1 <= ay1;
export const boxArea = ([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0);

function fileNear(file, named) {
  const parts = [...file.split('/').slice(0, -1), ...named.split('/')];
  const kept = [];
  for (const part of parts) {
    if (part === '..') kept.pop();
    else if (part && part !== '.') kept.push(part);
  }
  return kept.join('/');
}

export function readSync(work, read) {
  let step = work.next();
  while (!step.done) step = work.next(read(step.value));
  return step.value;
}

export async function readAsync(work, read) {
  let step = work.next();
  while (!step.done) step = work.next(await read(step.value));
  return step.value;
}

function entryOf(scene, written, parent, file) {
  const path = pathOf(parent?.path, written.id);
  const entry = { id: written.id, path, kind: written.kind, written, parent, children: [], file, sub: null, opened: true };
  if (typeof written.file === 'string') Object.assign(entry, { sub: fileNear(file, written.file), opened: false });
  parent?.children.push(entry);
  scene.byPath.set(path, entry);
  return entry;
}

function fieldProblems(written) {
  const said = [];
  if (!isNodeId(written.id)) said.push(`id ${JSON.stringify(written.id)} is not a word without /`);
  if (typeof written.kind !== 'string' || !written.kind) said.push('has no kind');
  if (written.box !== undefined && !isBox(written.box)) said.push('box is not [x0, y0, x1, y1] with x0 < x1 and y0 < y1');
  if (written.level !== undefined && !isNumber(written.level)) said.push('level is not a number');
  if (written.sees !== undefined && !(Array.isArray(written.sees) && written.sees.every((path) => typeof path === 'string'))) said.push('sees is not a list of node paths');
  if (written.turn !== undefined && !isNumber(written.turn)) said.push('turn is not a number of degrees');
  if (written.scale !== undefined && !isScale(written.scale)) said.push('scale is not a positive number nor three: [length, depth, height]');
  if (written.open !== undefined && !(isNumber(written.open) && written.open > 0)) said.push('open is not the metres of ground around the place, above 0');
  if (written.paths !== undefined) said.push(...pathProblems(written.paths));
  if (written.stand !== undefined && !isPoint(written.stand)) said.push('stand is not a plan point [x, y]');
  if (written.kind === PROP) {
    if (written.stand !== undefined) said.push('is a prop with stand: a stand point belongs to a place');
    if (written.paths !== undefined) said.push('is a prop with paths: paths belong to a place');
    if (written.open !== undefined) said.push('is a prop with open: only a place opens outside');
    if (typeof written.asset !== 'string') said.push('is a prop with no asset');
    if (!isPoint(written.at)) said.push('is a prop with no at [x, y]');
    if (written.file !== undefined) said.push('is a prop with a file');
  } else if (written.asset !== undefined) said.push(`has an asset but its kind is ${written.kind}, not ${PROP}`);
  return said;
}

function* readInto(scene, file, pointer) {
  const json = yield file;
  scene.files.push(file);
  const problem = (text) => scene.problems.push(`${file}: ${text}`);
  if (json === null) return problem('does not exist or does not read');
  if (json?.format !== SCENE_FORMAT) return problem(`format is ${JSON.stringify(json?.format)}, not ${SCENE_FORMAT}`);
  const nodes = Array.isArray(json.nodes) ? json.nodes : [];
  if (!nodes.length) return problem('has no nodes');
  const tops = nodes.filter((node) => node.parent === undefined);
  if (tops.length !== 1) return problem(`${tops.length} nodes have no parent (${tops.map((node) => node.id).join(', ')}); a file has one top node`);
  const [top] = tops;
  let topEntry;
  if (pointer) {
    if (top.id !== pointer.id) return problem(`its top node is ${top.id}, but ${pointer.file} points here from ${pointer.path}`);
    for (const [key, value] of Object.entries(top)) {
      if (key in pointer.written && !MERGED_AWAY.includes(key) && JSON.stringify(pointer.written[key]) !== JSON.stringify(value)) problem(`${pointer.path}: ${key} differs from the one in ${pointer.file}`);
    }
    pointer.written = { ...pointer.written, ...top, file: pointer.written.file, parent: pointer.written.parent };
    pointer.kind = pointer.written.kind;
    if (top.paths !== undefined) for (const said of pathProblems(top.paths)) problem(`${pointer.path} ${said}`);
    topEntry = pointer;
  } else {
    if (top.id !== scene.id) problem(`its top node is ${top.id}, but the file is named ${scene.id}`);
    topEntry = entryOf(scene, { ...top, id: scene.id }, null, file);
    for (const said of fieldProblems(topEntry.written)) problem(`${topEntry.path} ${said}`);
  }
  const inside = (path) => path === topEntry.path || path.startsWith(`${topEntry.path}/`);
  let left = nodes.filter((node) => node !== top);
  for (let grew = true; left.length && grew;) {
    grew = false;
    left = left.filter((node) => {
      const parent = typeof node.parent === 'string' ? scene.byPath.get(node.parent) : null;
      if (!parent || !inside(parent.path) || parent.kind === PROP) return true;
      const path = pathOf(parent.path, node.id);
      if (scene.byPath.has(path)) {
        problem(`two nodes have the path ${path}: ids are unique among siblings`);
        return false;
      }
      for (const said of fieldProblems(node)) problem(`${path} ${said}`);
      entryOf(scene, node, parent, file);
      grew = true;
      return false;
    });
  }
  const lastId = (path) => String(path).split('/').pop();
  const waiting = new Map(left.map((node) => [node.id, node]));
  for (const node of left) {
    const seen = new Set([node.id]);
    let at = lastId(node.parent);
    while (waiting.has(at) && !seen.has(at)) {
      seen.add(at);
      at = lastId(waiting.get(at).parent);
    }
    const parent = scene.byPath.get(node.parent);
    problem(`${node.id}: ${seen.has(at) ? `its parents run in a circle (${[...seen].join(' -> ')})` : parent?.kind === PROP ? `its parent ${node.parent} is a prop` : parent ? `its parent ${node.parent} is outside this file's top node ${topEntry.path}` : `its parent ${JSON.stringify(node.parent)} does not exist`}`);
  }
}

export function* openScene(id) {
  const scene = { id, root: null, byPath: new Map(), files: [], problems: [] };
  yield* readInto(scene, `${id}.json`, null);
  scene.root = scene.byPath.get(id) ?? null;
  return scene;
}

export function* opened(scene, entry) {
  if (entry.opened) return entry;
  entry.opened = true;
  yield* readInto(scene, entry.sub, entry);
  return entry;
}

export function* nodeAt(scene, path) {
  const [first, ...rest] = cleanPath(path).split('/');
  if (first !== scene.id || !scene.root) return null;
  let entry = scene.root;
  for (const id of rest) {
    yield* opened(scene, entry);
    entry = entry.children.find((child) => child.id === id);
    if (!entry) return null;
  }
  return entry;
}

export function* subtree(scene, entry) {
  yield* opened(scene, entry);
  const list = [entry];
  for (const child of entry.children) list.push(...(yield* subtree(scene, child)));
  return list;
}

export function* everything(scene) {
  return scene.root ? yield* subtree(scene, scene.root) : [];
}

export const isProp = (entry) => entry.kind === PROP;
export const placesOf = (entries) => entries.filter((entry) => !isProp(entry));

export function levelOf(entry) {
  for (let at = entry; at; at = at.parent) if (isNumber(at.written.level)) return at.written.level;
  return null;
}

export function nameOf(entry) {
  return entry.written.name ?? entry.id.charAt(0).toUpperCase() + entry.id.slice(1).replace(/-/g, ' ');
}

export function footprint(entry, size) {
  const [x, y] = entry.written.at, [alongLength, alongDepth] = scaleOf(entry.written), turn = ((entry.written.turn ?? 0) * Math.PI) / 180;
  const length = (size?.[0] ?? 0) * alongLength, depth = (size?.[1] ?? 0) * alongDepth;
  const halfX = (Math.abs(Math.cos(turn)) * length + Math.abs(Math.sin(turn)) * depth) / 2;
  const halfY = (Math.abs(Math.sin(turn)) * length + Math.abs(Math.cos(turn)) * depth) / 2;
  return [x - halfX, y - halfY, x + halfX, y + halfY];
}

export function boxOf(entry) {
  if (entry.written.box) return entry.written.box;
  if (isProp(entry)) return padded(footprint(entry), PLACE_PAD);
  const boxes = entry.children.map(boxOf).filter(Boolean);
  return boxes.length ? joinBoxes(boxes) : null;
}

const clipped = ([x0, y0, x1, y1], [bx0, by0, bx1, by1]) => [Math.max(x0, bx0), Math.max(y0, by0), Math.min(x1, bx1), Math.min(y1, by1)];

function groundOf(entry) {
  const box = boxOf(entry), open = entry.written.open, around = entry.parent?.written.box;
  if (!box || !open) return box;
  return around ? clipped(padded(box, open), around) : padded(box, open);
}

export function placeAt(entry, [x, y]) {
  const inside = (box) => box && x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];
  for (const child of entry.children) if (!isProp(child) && inside(child.written.box)) return placeAt(child, [x, y]);
  return entry;
}

export function placedProp(entry) {
  const { id: _id, kind: _kind, parent: _parent, ...written } = entry.written;
  const level = levelOf(entry);
  return { ...written, path: entry.path, ...(level !== null && { level }), turn: written.turn ?? 0, scale: scaleOf(written) };
}

export function* isolationOf(scene, path) {
  const node = yield* nodeAt(scene, path);
  if (!node) throw new Error(`no node "${path}" in the scene ${scene.id}${scene.problems.length ? ` (${scene.problems[0]})` : ''}`);
  const seen = [];
  for (const wanted of node.written.sees ?? []) {
    const found = yield* nodeAt(scene, wanted);
    if (!found) throw new Error(`${node.path} sees ${wanted}, which does not exist`);
    if (!found.path.startsWith(`${node.path}/`) && !seen.includes(found)) seen.push(found);
  }
  const tops = [node, ...seen.filter((one) => !seen.some((other) => one !== other && one.path.startsWith(`${other.path}/`)))];
  const nodes = [];
  for (const top of tops) nodes.push(...(yield* subtree(scene, top)));
  const props = nodes.filter(isProp);
  const boxes = tops.map(groundOf).filter(Boolean);
  return {
    path: node.path,
    node,
    tops,
    nodes,
    props,
    places: placesOf(nodes),
    assets: [...new Set(props.map((prop) => prop.written.asset))].sort(),
    files: [...scene.files],
    box: boxes.length ? joinBoxes(boxes) : null,
  };
}

export function placeOf(scene, isolation) {
  const gathered = Object.fromEntries(GATHERED.map((key) => [key, isolation.places.flatMap((entry) => entry.written[key] ?? [])]));
  const paths = [scene.root, ...isolation.places.filter((entry) => entry !== scene.root)].flatMap((entry) => entry.written.paths ?? []);
  const { nodes: _nodes, ...root } = scene.root.written;
  return { ...root, ...gathered, paths, path: isolation.path, box: isolation.box ?? scene.root.written.box, props: isolation.props.map(placedProp) };
}

export function checkScene(scene, entries, { assetSize, cameras = [] } = {}) {
  const problems = [...scene.problems], warnings = [];
  for (const entry of entries) {
    const { written } = entry;
    const unknown = isProp(entry) ? [] : Object.keys(written).filter((key) => !FIELDS.includes(key));
    if (unknown.length) warnings.push(`${entry.path}: fields the format does not name: ${unknown.join(', ')}`);
    if (entry.parent) for (const key of ROOT_ONLY) if (written[key] !== undefined) problems.push(`${entry.path}: ${key} belongs on the scene's root node`);
    for (const wanted of written.sees ?? []) {
      if (!scene.byPath.has(cleanPath(wanted))) problems.push(`${entry.path} sees ${wanted}, which does not exist`);
      else if (cleanPath(wanted) === entry.path) problems.push(`${entry.path} sees itself`);
    }
    if (isProp(entry)) {
      const size = typeof written.asset === 'string' ? assetSize(written.asset) : null;
      if (size === undefined && isPiece(written.asset)) problems.push(`${entry.path}: ${written.asset} names a variant, but ${assetIdOf(written.asset)} has no record of status made (catalogue/${assetIdOf(written.asset)}.json)`);
      else if (size === undefined) problems.push(`${entry.path}: the asset ${written.asset} has no record (catalogue/${written.asset}.json) and is no kind of the prop source`);
      if (written.seed !== undefined && !Number.isInteger(written.seed)) problems.push(`${entry.path}: seed is not a whole number`);
      const parentBox = entry.parent?.written.box;
      if (parentBox && size && !holds(parentBox, footprint(entry, size))) warnings.push(`${entry.path}: its footprint runs outside ${entry.parent.path}'s box`);
    } else {
      if (written.box && entry.parent?.written.box && !holds(entry.parent.written.box, written.box)) warnings.push(`${entry.path}: its box runs outside ${entry.parent.path}'s box`);
      const box = boxOf(entry);
      if (isPoint(written.stand) && box && !holds(box, [...written.stand, ...written.stand])) problems.push(`${entry.path}: its stand point ${written.stand.join(', ')} is outside its box`);
    }
  }
  const byCamera = new Map();
  for (const { file, camera } of cameras) {
    const where = `views/${file}.json: "${camera.name}"`;
    if (typeof camera.under !== 'string') {
      problems.push(`${where} has no under: the node path it attaches to`);
      continue;
    }
    const under = cleanPath(camera.under), node = scene.byPath.get(under);
    if (sceneIdOf(under) !== scene.id) problems.push(`${where} is under ${under}, outside the scene ${scene.id}`);
    else if (!node) problems.push(`${where} is under ${under}, which does not exist`);
    else if (isProp(node)) problems.push(`${where} is under the prop ${under}: cameras attach to places`);
    const key = `${under}|${camera.name}`;
    if (byCamera.has(key)) problems.push(`${where} is the second camera of that name under ${under}`);
    byCamera.set(key, true);
  }
  return { problems, warnings };
}
