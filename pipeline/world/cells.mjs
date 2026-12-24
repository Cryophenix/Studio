import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { rgbOf, toLinear } from '../../engine/models/regionWords.js';
import { saltOf, slabCuts, turned, vertexMean } from '../../engine/models/laying.js';
import { slotOf } from '../../engine/render/slots.js';
import { isProp, placedProp, sceneIdOf } from '../../engine/scene/nodes.js';
import { dataOnDisk, geometryOnDisk, openingsOnDisk } from '../../engine/scene/places.mjs';
import { inBytes, laidByWidest } from './shapes.mjs';
import { openGlb, partsOf } from './glb.mjs';

const TILE = 40;
const ANY = '*';
const SEED = 'slabSeed';
const TURN_BY_SEED = 2.399;
const LAYERS = {
  ground: { roughness: 0.5 },
  floor: { roughness: 0.5 },
  solid: { roughness: 0.62 },
  glass: { program: 'glass', roughness: 0.12 },
  clear: { program: 'glass', roughness: 0.12, finish: 'dome', opacity: 0.35 },
  windows: { program: 'glass', roughness: 0.12, finish: 'street', opacity: 0.35 },
  panes: { roughness: 0.05, finish: 'rooms', ownUv: true },
  water: { program: 'water', roughness: 0.1, finish: 'water' },
};
const GLAZED = { tint: [0.38, 0.49, 0.72], roughness: 0.05, metalness: 0 };
const BARS = { tint: [1.08, 0.82, 0.44], roughness: 0.27, metalness: 0.92, finish: 'bars' };
const PANE_BLUE = 0.09;
const EDGE = 0.3;
const HEAD = 2.5;
const SILL = 0.1;
const ON_EDGE = 0.1;
const WELL_IN = 0.4;
const SAME_FLOOR = 0.5;
const BREATH = 10;
const LEFT_OUT = ['crowd'];
const EFFECTS = {
  'snow-caps': { roughness: 0.78, finish: 'snow', tint: [0.905, 0.939, 1] },
  'snow-drifts': { roughness: 0.78, finish: 'snow', tint: [0.905, 0.939, 1] },
  icicles: { roughness: 0.05, finish: 'ice', tint: [0.347, 0.503, 0.687] },
};
const STANDING = { roughness: 0.14, finish: 'crystal', opacity: 1 };

export const tileOf = (place, x, y) => `${place}/ground/${Math.floor(x / TILE)},${Math.floor(y / TILE)}`;

function slabsLaid(mesh, { row, whole, cut, tile }, salt) {
  const seeds = mesh.attributes[SEED].values, laid = laidByWidest(mesh), { cut: cuts, turn } = slabCuts(laid.positions, laid.source.map((v) => seeds[v]), cut, { x: tile[0], y: tile[1] }, salt), rows = new Uint16Array(laid.source.length).fill(row);
  for (let v = 0; v < rows.length; v++) {
    if (!turn[v]) continue;
    const [across, down] = turned(turn[v] - 1, laid.positions[v * 3], laid.positions[v * 3 + 2]);
    laid.uvs[v * 2] = across - cuts[v * 4] + cuts[v * 4 + 2] * tile[0];
    laid.uvs[v * 2 + 1] = down - cuts[v * 4 + 1] + cuts[v * 4 + 3] * tile[1];
    rows[v] = whole;
  }
  return { ...laid, row: rows };
}

const isPane = (colours, v) => {
  const [r, g, b] = [0, 1, 2].map((a) => colours[v * 3 + a]);
  return (b - Math.max(r, g * 0.8)) / Math.max(b, 1e-3) > PANE_BLUE;
};

function glazedParts(mesh, look, materials) {
  const shape = { positions: mesh.positions, normals: mesh.normals, colours: mesh.colours && inBytes(mesh.colours, 3), indices: mesh.indices }, laid = { ...laidByWidest(shape), occlusion: null }, sides = [[], []];
  const from = laid.source ?? null, paneAt = (v) => !mesh.colours || isPane(mesh.colours, from ? from[v] : v);
  for (let t = 0; t < laid.indices.length; t += 3) sides[paneAt(laid.indices[t]) ? 0 : 1].push(laid.indices[t], laid.indices[t + 1], laid.indices[t + 2]);
  return [['glass', { ...GLAZED, finish: look.finish, opacity: look.opacity }], ['surface', BARS]].flatMap(([program, words], k) => (sides[k].length ? [compact({ ...laid, program, row: materials.rowOf(words) }, sides[k])] : []));
}

function drawnParts(mesh, materials) {
  const layer = LAYERS[mesh.look] ?? {};
  if (layer.program === 'glass') return glazedParts(mesh, layer, materials);
  const { colour, roughness, metalness } = mesh.material, tint = rgbOf(colour).map((v) => toLinear(v / 255));
  const { program = 'surface', ownUv = false, ...look } = layer, given = { tint, roughness, metalness, ...look };
  if (program !== 'surface' || ownUv) {
    const shape = { positions: mesh.positions, normals: mesh.normals, colours: mesh.colours && inBytes(mesh.colours, 3), indices: mesh.indices };
    return [{ program, row: materials.rowOf(given), ...(ownUv && mesh.uvs ? { ...shape, uvs: mesh.uvs } : laidByWidest(shape)) }];
  }
  const slot = slotOf(ANY, mesh.name, mesh.name), laying = materials.slotted(slot, given), { row, cut, colours } = laying, mean = colours === 'own' && mesh.colours ? vertexMean([{ values: mesh.colours, width: 3 }]) : null;
  const painted = !mesh.colours || colours === 'set' ? null : inBytes(mean ? materials.ownColour(mesh.colours.map((v, k) => v / mean[k % 3])) : mesh.colours, 3);
  const shape = { positions: mesh.positions, normals: mesh.normals, colours: painted, indices: mesh.indices, attributes: mesh.attributes };
  if (cut && mesh.attributes[SEED]) return [{ program, ...slabsLaid(shape, laying, saltOf(slot)) }];
  return [{ program, row, ...(laying.ownUv && mesh.uvs ? { ...shape, uvs: mesh.uvs } : laidByWidest(shape)) }];
}

function splitByTile(part, place) {
  const { positions, indices } = part, lists = new Map();
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3], path = tileOf(place, (positions[a] + positions[b] + positions[c]) / 3, (positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3);
    if (!lists.has(path)) lists.set(path, []);
    lists.get(path).push(indices[t], indices[t + 1], indices[t + 2]);
  }
  return [...lists].map(([path, list]) => [path, compact(part, list)]);
}

function compact({ program, row, positions, normals, uvs, colours, occlusion }, list) {
  const numbers = new Map(), indices = new Uint32Array(list.length);
  list.forEach((v, k) => {
    if (!numbers.has(v)) numbers.set(v, numbers.size);
    indices[k] = numbers.get(v);
  });
  const kept = [...numbers.keys()], taken = (values, width) => {
    const out = new values.constructor(kept.length * width);
    kept.forEach((v, k) => { for (let a = 0; a < width; a++) out[k * width + a] = values[v * width + a]; });
    return out;
  };
  return { program, row: typeof row === 'number' ? row : taken(row, 1), positions: taken(positions, 3), normals: taken(normals, 3), uvs: taken(uvs, 2), colours: colours && taken(colours, 4), occlusion: occlusion && taken(occlusion, 1), indices };
}

const standing = (mesh) => ({ program: 'surface', row: 0, positions: mesh.positions, normals: mesh.normals ?? new Float32Array(mesh.positions.length), uvs: new Float32Array(mesh.positions.length / 3 * 2), indices: mesh.indices });

function roofed(rooms, cells) {
  const lit = new Map();
  for (const { parts } of cells) for (const { program, positions, indices } of parts) if (program === 'glass') for (let t = 0; t < indices.length; t += 3) {
    const [x, y, z] = [0, 1, 2].map((a) => (positions[indices[t] * 3 + a] + positions[indices[t + 1] * 3 + a] + positions[indices[t + 2] * 3 + a]) / 3);
    let under = null;
    for (const room of rooms) {
      const { box: [x0, z0, x1, z1], level = 0 } = room.entry.written;
      if (x > x0 + EDGE && x < x1 - EDGE && z > z0 + EDGE && z < z1 - EDGE && y > level + HEAD && level > (under?.entry.written.level ?? -Infinity)) under = room;
    }
    if (!under) continue;
    const box = lit.get(under) ?? lit.set(under, [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]).get(under);
    [x, y, z].forEach((v, a) => {
      box[a] = Math.min(box[a], v);
      box[a + 3] = Math.max(box[a + 3], v);
    });
  }
  for (const [room, [x0, y0, z0, x1, , z1]] of lit) room.skylight = [x0, y0, z0, x1, y0 + SILL, z1].map((v) => Number(v.toFixed(2)));
}

const depthIn = ({ box: [x0, z0, x1, z1] }, x, z) => Math.min(x - x0, x1 - x, z - z0, z1 - z);

function standsIn(own, cells, x, z) {
  const room = own?.kind === 'room' && own.entry.written;
  if (!room?.box || depthIn(room, x, z) > ON_EDGE) return own;
  let best = own, deep = WELL_IN;
  for (const cell of cells) {
    const other = cell.kind === 'room' && cell.entry?.written;
    if (!other?.box || Math.abs((other.level ?? 0) - (room.level ?? 0)) > SAME_FLOOR || depthIn(other, x, z) <= deep) continue;
    best = cell;
    deep = depthIn(other, x, z);
  }
  return best;
}

export async function gatherCells(entries, place, { paths, materials, effects, drawnAsset }) {
  const cells = new Map(), rooms = new Set(), problems = [];
  const cellAt = (path, kind) => {
    if (!cells.has(path)) cells.set(path, { path, kind, parts: [], walls: [], pieces: [], names: [], crystals: [] });
    return cells.get(path);
  };
  const put = (own, field, part) => {
    if (own) own[field].push(part);
    else for (const [path, piece] of splitByTile(part, place.path)) cellAt(path, 'ground')[field].push(piece);
  };
  const crystalRow = materials.rowOf(STANDING);
  const ownOf = new Map();
  let since = performance.now();
  for (const entry of entries) {
    if (isProp(entry)) continue;
    if (performance.now() - since > BREATH) {
      await new Promise((done) => { setImmediate(done); });
      since = performance.now();
    }
    const own = entry.kind === 'room' || entry.kind === 'shell' ? cellAt(entry.path, entry.kind) : null;
    ownOf.set(entry.path, own ?? ownOf.get(entry.parent?.path) ?? null);
    if (entry.kind === 'room') rooms.add(entry.path);
    if (own) own.entry = entry;
    for (const mesh of await geometryOnDisk(entry)) {
      if (LEFT_OUT.includes(mesh.layer)) continue;
      if (mesh.drawn) for (const part of drawnParts(mesh, materials)) put(own, 'parts', part);
      else put(own, 'walls', standing(mesh));
    }
    for (const [effect, { file }] of Object.entries(effects[entry.path]?.effects ?? {})) {
      if (!file || !EFFECTS[effect]) continue;
      const row = materials.rowOf(EFFECTS[effect]);
      for (const { shapes: [shape] } of partsOf(openGlb(join(paths.baked, file)))) put(own, 'parts', { program: 'surface', row, ...laidByWidest(shape()) });
    }
    for (const { at: [x, y, height], turn = 0, seed, recipe, tint, height: tall } of (await dataOnDisk(entry)).crystals ?? []) {
      (own ?? cellAt(tileOf(place.path, x, y), 'ground')).crystals.push({ recipe, seed, tint, at: [x, height, y], turn: ((seed * TURN_BY_SEED - turn) * 180) / Math.PI, height: tall, row: crystalRow });
    }
  }
  for (const entry of entries) {
    if (!isProp(entry)) continue;
    const { asset } = entry.written;
    if (!drawnAsset(asset)) {
      problems.push(`${entry.path}: ${asset} has no baked model`);
      continue;
    }
    const { at: [x, y], level = 0, turn, scale: [length, depth, tall] } = placedProp(entry);
    const cell = standsIn(ownOf.get(entry.parent.path), cells.values(), x, y) ?? cellAt(tileOf(place.path, x, y), 'ground');
    cell.pieces.push({ asset, at: [x, level, y], turn, scale: [length, tall, depth], node: cell.names.length });
    cell.names.push(entry.path);
  }
  roofed([...cells.values()].filter(({ kind, entry }) => kind === 'room' && entry.written.box), cells.values());
  const openings = await openingsOnDisk(place), sideOf = (path) => (rooms.has(path) ? path : null);
  for (const cell of cells.values()) cell.openings = cell.skylight ? [{ to: null, quad: null, box: cell.skylight, isRoof: true }] : [];
  for (const { between, line, foot, top } of openings) {
    const [one, other] = between.map(sideOf);
    if (one === other) continue;
    const quad = line && [...line, foot, top].map((v) => Number(v.toFixed(2)));
    if (one) cells.get(one).openings.push({ to: other, quad });
    if (other) cells.get(other).openings.push({ to: one, quad });
  }
  return { cells: [...cells.values()].sort((a, b) => a.path.localeCompare(b.path)), problems, scene: sceneIdOf(place.path) };
}

export function stampOf(code, { parts, walls, crystals }) {
  const hash = createHash('sha1').update(code).update(JSON.stringify(crystals));
  for (const part of [...parts, ...walls]) {
    hash.update(`${part.program}|${typeof part.row === 'number' ? part.row : ''}`);
    for (const list of [typeof part.row === 'number' ? null : part.row, part.positions, part.normals, part.uvs, part.colours, part.occlusion, part.indices]) if (list) hash.update(new Uint8Array(list.buffer, list.byteOffset, list.byteLength));
  }
  return hash.digest('hex');
}
