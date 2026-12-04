import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { PROJECT } from '../config.mjs';
import { writeAtomic } from '../tools/atomic.mjs';
import { makeRng } from '../shared/grid.js';
import { matches, rulesFor } from './lodrules.js';
import { catalogueAt, regionsListing } from '../catalogue/files.mjs';
import { codeFiles, filesPrint } from './inputs.mjs';
import { geometryPrint } from '../tools/regions/mesh.mjs';
import { drawnColour, drawnGroups, FINISHES, regionLabels, REGION_WORDS } from '../models/regionWords.js';

const here = dirname(fileURLToPath(import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const OUT = PROJECT.baked;
const SETTINGS = join(here, 'lod.json');
const DESIGN = PROJECT.content;
const LISTING = join(OUT, 'models.json');
const REGIONS_LISTING = join(OUT, 'regions.json');
const REGIONS = join(DESIGN, 'regions');
const LFS_POINTER = 'version https://git-lfs';
const MESHOPT = 'EXT_meshopt_compression';
const QUANTIZED = 'KHR_mesh_quantization';
const GLB = { magic: 0x46546c67, json: 0x4e4f534a, bin: 0x004e4942 };
const TRIANGLES = 4;
const ARRAY_BUFFER = 34962, ELEMENT_ARRAY_BUFFER = 34963;
const UNUSED = 0xffffffff;
const IMAGE_KINDS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const COMPONENTS = { 5120: [1, 'getInt8', 127], 5121: [1, 'getUint8', 255], 5122: [2, 'getInt16', 32767], 5123: [2, 'getUint16', 65535], 5125: [4, 'getUint32', 0], 5126: [4, 'getFloat32', 0] };
const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

const levelFile = (id) => `model.${id}.glb`;
const imageFile = (hash, mime) => `image.${hash}.${IMAGE_KINDS[mime]}`;
const align = (n) => (n + 3) & ~3;

export function readGlb(bytes) {
  if (bytes.readUInt32LE(0) !== GLB.magic) throw new Error('not a binary glTF');
  let json = null, bin = null;
  for (let at = 12; at < bytes.length;) {
    const length = bytes.readUInt32LE(at), type = bytes.readUInt32LE(at + 4), body = bytes.subarray(at + 8, at + 8 + length);
    if (type === GLB.json) json = JSON.parse(body.toString('utf8'));
    if (type === GLB.bin) bin = body;
    at += 8 + length;
  }
  return { json, bin };
}

function writeGlb(json, chunks) {
  const text = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonChunk = Buffer.concat([text, Buffer.alloc(align(text.length) - text.length, 0x20)]);
  const binChunk = Buffer.concat(chunks);
  const header = Buffer.alloc(12), jsonHead = Buffer.alloc(8), binHead = Buffer.alloc(8);
  header.writeUInt32LE(GLB.magic, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length, 8);
  jsonHead.writeUInt32LE(jsonChunk.length, 0);
  jsonHead.writeUInt32LE(GLB.json, 4);
  binHead.writeUInt32LE(binChunk.length, 0);
  binHead.writeUInt32LE(GLB.bin, 4);
  return Buffer.concat([header, jsonHead, jsonChunk, binHead, binChunk]);
}

function viewBytes({ json, bin }, index) {
  const view = json.bufferViews[index];
  if ((view.buffer ?? 0) !== 0) throw new Error('only the binary chunk is read');
  return bin.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength);
}

function readAccessor(gltf, index, Out = Float32Array) {
  const accessor = gltf.json.accessors[index], width = WIDTHS[accessor.type];
  const values = new Out(accessor.count * width);
  if (accessor.sparse) throw new Error('sparse accessors are not read');
  if (accessor.bufferView === undefined || !accessor.count) return { values, width };
  const [size, getter, most] = COMPONENTS[accessor.componentType];
  const view = gltf.json.bufferViews[accessor.bufferView], stride = view.byteStride || size * width;
  const bytes = viewBytes(gltf, accessor.bufferView);
  const data = new DataView(bytes.buffer, bytes.byteOffset + (accessor.byteOffset || 0));
  const scale = accessor.normalized && most ? most : 0;
  for (let i = 0; i < accessor.count; i++) {
    for (let k = 0; k < width; k++) {
      const v = data[getter](i * stride + k * size, true);
      values[i * width + k] = scale ? Math.max(v / scale, -1) : v;
    }
  }
  return { values, width };
}

export function primitiveOf(gltf, primitive) {
  if ((primitive.mode ?? TRIANGLES) !== TRIANGLES) throw new Error(`primitive mode ${primitive.mode} is not triangles`);
  if (primitive.targets) throw new Error('morph targets are not kept');
  const attributes = Object.entries(primitive.attributes).map(([name, index]) => ({ name, ...readAccessor(gltf, index) }));
  const position = attributes.find((a) => a.name === 'POSITION');
  const count = position.values.length / 3;
  const indices = primitive.indices === undefined ? Uint32Array.from({ length: count }, (_, i) => i) : readAccessor(gltf, primitive.indices, Uint32Array).values;
  const material = gltf.json.materials?.[primitive.material];
  return { attributes, position: position.values, count, indices, material: primitive.material, cards: material?.alphaMode === 'MASK' };
}

function blendOf(part, weights) {
  const used = part.attributes.filter((a) => a.name === 'NORMAL' || a.name === 'TEXCOORD_0' || a.name === 'COLOR_0');
  const width = used.reduce((sum, a) => sum + a.width, 0), blend = new Float32Array(part.count * width), each = [];
  let at = 0;
  for (const attribute of used) {
    const { values, width: w } = attribute;
    let extent = 1;
    if (attribute.name === 'TEXCOORD_0') {
      for (let k = 0; k < w; k++) {
        let lo = Infinity, hi = -Infinity;
        for (let i = k; i < values.length; i += w) { lo = Math.min(lo, values[i]); hi = Math.max(hi, values[i]); }
        extent = Math.max(extent, hi - lo);
      }
    }
    const weight = { NORMAL: weights.normal, TEXCOORD_0: weights.uv / extent, COLOR_0: weights.color }[attribute.name];
    for (let i = 0; i < part.count; i++) for (let k = 0; k < w; k++) blend[i * width + at + k] = values[i * w + k];
    for (let k = 0; k < w; k++) each.push(weight);
    at += w;
  }
  return { blend, width, weights: each };
}

function piecesOf(part) {
  const { position, indices, count } = part, keys = new Map(), weld = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const key = `${position[3 * i]},${position[3 * i + 1]},${position[3 * i + 2]}`;
    if (!keys.has(key)) keys.set(key, keys.size);
    weld[i] = keys.get(key);
  }
  const parent = Int32Array.from({ length: keys.size }, (_, i) => i);
  const root = (x) => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  for (let t = 0; t < indices.length; t += 3) {
    const a = root(weld[indices[t]]);
    parent[root(weld[indices[t + 1]])] = a;
    parent[root(weld[indices[t + 2]])] = a;
  }
  const byRoot = new Map();
  for (let t = 0; t < indices.length; t += 3) {
    const r = root(weld[indices[t]]);
    if (!byRoot.has(r)) byRoot.set(r, []);
    byRoot.get(r).push(t);
  }
  return [...byRoot.values()].map((triangles) => {
    const vertices = [...new Set(triangles.flatMap((t) => [indices[t], indices[t + 1], indices[t + 2]]))];
    const centre = [0, 1, 2].map((a) => vertices.reduce((sum, v) => sum + position[3 * v + a], 0) / vertices.length);
    const reach = vertices.reduce((most, v) => Math.max(most, Math.hypot(...[0, 1, 2].map((a) => position[3 * v + a] - centre[a]))), 0);
    return { triangles, vertices, centre, reach };
  });
}

function tileLocks(part, extent, edge) {
  const { position, count } = part, lock = new Uint8Array(count), near = edge * extent.size;
  for (let i = 0; i < count; i++) {
    const x = position[3 * i], z = position[3 * i + 2];
    if (Math.abs(x - extent.min[0]) < near || Math.abs(x - extent.max[0]) < near || Math.abs(z - extent.min[2]) < near || Math.abs(z - extent.max[2]) < near) lock[i] = 1;
  }
  return lock;
}

function extentOf(parts) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const { position } of parts) {
    for (let i = 0; i < position.length; i += 3) for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], position[i + a]);
      max[a] = Math.max(max[a], position[i + a]);
    }
  }
  return { min, max, size: Math.max(...[0, 1, 2].map((a) => max[a] - min[a]), 1e-6) };
}

const subset = (indices, triangles) => {
  const out = new Uint32Array(triangles.length * 3);
  triangles.forEach((t, i) => out.set(indices.subarray(t, t + 3), i * 3));
  return out;
};

function simplifiedSolid(part, triangles, share, { error, lock, tile }) {
  const source = subset(part.indices, triangles);
  const target = Math.max(3, Math.floor((source.length / 3) * share) * 3);
  if (target >= source.length) return { indices: source, error: 0 };
  const flags = tile ? ['LockBorder'] : [];
  const [kept, relative] = MeshoptSimplifier.simplifyWithAttributes(source, part.position, 3, part.blend.blend, part.blend.width, part.blend.weights, lock, target, error, flags);
  return { indices: kept, error: relative * part.scale };
}

function withChances(pieces, rng, outward) {
  if (!pieces.length) return pieces;
  const middle = [0, 1, 2].map((a) => pieces.reduce((sum, piece) => sum + piece.centre[a], 0) / pieces.length);
  const out = pieces.map((piece) => Math.hypot(...[0, 1, 2].map((a) => piece.centre[a] - middle[a])));
  const farthest = Math.max(...out, 1e-6);
  const extremes = new Set([0, 1, 2].flatMap((a) => [pieces.reduce((best, piece) => (piece.centre[a] < best.centre[a] ? piece : best)), pieces.reduce((best, piece) => (piece.centre[a] > best.centre[a] ? piece : best))]));
  return pieces.map((piece, i) => ({ ...piece, chance: extremes.has(piece) ? 0 : rng() * (1 + outward * (1 - 2 * out[i] / farthest)) }));
}

function thinnedCards(part, pieces, { cards, widest }, make, { min, max }) {
  const keep = Math.max(cards, make.cards.least / Math.max(pieces.length, 1));
  const kept = pieces.filter((piece) => piece.chance < keep);
  const widen = Math.min(widest, keep ** (-make.cards.cover / 2));
  const error = pieces.reduce((most, piece) => Math.max(most, 2 * piece.reach), 0) * (1 / Math.sqrt(Math.min(keep, 1)) - 1);
  const position = part.position.slice();
  for (const piece of kept) {
    for (const v of piece.vertices) for (let a = 0; a < 3; a++) position[3 * v + a] = Math.min(max[a], Math.max(min[a], piece.centre[a] + (part.position[3 * v + a] - piece.centre[a]) * widen));
  }
  return { indices: subset(part.indices, kept.flatMap((piece) => piece.triangles)), position, error };
}

function partLevel(part, level, make, asset) {
  const step = make.levels[level - 1];
  const share = step.share ?? Math.min(1, step.triangles / Math.max(asset.solidTriangles, 1));
  const options = { error: step.error, lock: part.lock, tile: asset.tile || part.region !== undefined };
  if (!part.cards) return { ...simplifiedSolid(part, part.all, share, options), position: part.position };
  const cards = part.pieces.filter((piece) => asset.isCard(piece));
  const cores = part.pieces.filter((piece) => !asset.isCard(piece));
  const thinned = thinnedCards(part, cards, step, make, asset.extent);
  const core = cores.length ? simplifiedSolid(part, cores.flatMap((piece) => piece.triangles), share, options) : { indices: new Uint32Array(0), error: 0 };
  const indices = new Uint32Array(thinned.indices.length + core.indices.length);
  indices.set(thinned.indices);
  indices.set(core.indices, thinned.indices.length);
  return { indices, position: thinned.position, error: Math.max(thinned.error, core.error) };
}

function compacted(part, { indices, position }, keepOrder) {
  const order = indices.slice();
  const [remap, unique] = MeshoptEncoder.reorderMesh(order, !keepOrder, false);
  const attributes = part.attributes.map(({ name, width, values }) => {
    const from = name === 'POSITION' ? position : values, out = new Float32Array(unique * width);
    for (let v = 0; v < remap.length; v++) if (remap[v] !== UNUSED) out.set(from.subarray(v * width, v * width + width), remap[v] * width);
    return { name, width, values: out };
  });
  return { attributes, indices: order, count: unique };
}

function packer(bits) {
  const chunks = [], accessors = [], bufferViews = [];
  let size = 0, fallback = 0;
  const view = (encoded, count, stride, mode, filter, target) => {
    const byteOffset = size;
    chunks.push(Buffer.from(encoded), Buffer.alloc(align(encoded.length) - encoded.length));
    size += align(encoded.length);
    const decoded = { buffer: 1, byteOffset: fallback, byteLength: count * stride, ...(mode === 'ATTRIBUTES' && { byteStride: stride }), target };
    fallback += align(count * stride);
    bufferViews.push({ ...decoded, extensions: { [MESHOPT]: { buffer: 0, byteOffset, byteLength: encoded.length, byteStride: stride, count, mode, ...(filter && { filter }) } } });
    return bufferViews.length - 1;
  };
  const accessor = (fields) => accessors.push(fields) - 1;
  const TYPE = { 1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4' };
  const attribute = ({ name, width, values }, count) => {
    if (name === 'NORMAL') {
      const four = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) four.set([values[3 * i], values[3 * i + 1], values[3 * i + 2], 1], 4 * i);
      const filtered = MeshoptEncoder.encodeFilterOct(four, count, 4, bits.normal);
      const bufferView = view(MeshoptEncoder.encodeGltfBuffer(filtered, count, 4, 'ATTRIBUTES'), count, 4, 'ATTRIBUTES', 'OCTAHEDRAL', ARRAY_BUFFER);
      return accessor({ bufferView, componentType: 5120, normalized: true, count, type: 'VEC3' });
    }
    const stride = width * 4, precision = { POSITION: bits.position, TEXCOORD_0: bits.uv, COLOR_0: bits.color }[name] ?? bits.position;
    const filtered = MeshoptEncoder.encodeFilterExp(values, count, stride, precision, 'Separate');
    const bufferView = view(MeshoptEncoder.encodeGltfBuffer(filtered, count, stride, 'ATTRIBUTES'), count, stride, 'ATTRIBUTES', 'EXPONENTIAL', ARRAY_BUFFER);
    const fields = { bufferView, componentType: 5126, count, type: TYPE[width] };
    if (name === 'POSITION') {
      const slack = 2 ** -(precision - 2);
      fields.min = [0, 1, 2].map((a) => { let m = Infinity; for (let i = a; i < values.length; i += 3) m = Math.min(m, values[i]); return m - Math.abs(m) * slack; });
      fields.max = [0, 1, 2].map((a) => { let m = -Infinity; for (let i = a; i < values.length; i += 3) m = Math.max(m, values[i]); return m + Math.abs(m) * slack; });
    }
    return accessor(fields);
  };
  const indices = (list, count) => {
    const wide = count > 65535, typed = wide ? list : Uint16Array.from(list), stride = wide ? 4 : 2;
    const bufferView = view(MeshoptEncoder.encodeGltfBuffer(new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength), list.length, stride, 'TRIANGLES'), list.length, stride, 'TRIANGLES', null, ELEMENT_ARRAY_BUFFER);
    return accessor({ bufferView, componentType: wide ? 5125 : 5123, count: list.length, type: 'SCALAR' });
  };
  const primitive = (geometry, material) => ({
    attributes: Object.fromEntries(geometry.attributes.map((a) => [a.name, attribute(a, geometry.count)])),
    indices: indices(geometry.indices, geometry.count),
    material,
  });
  return { primitive, accessors, bufferViews, chunks, fallbackLength: () => fallback };
}

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

function byRegions(id, json, parts) {
  const file = join(REGIONS, `${id}.json`);
  if (!existsSync(file)) return parts;
  const written = JSON.parse(readFileSync(file, 'utf8'));
  if (written.model?.print !== geometryPrint(parts)) throw new Error(`regions/${id}.json was cut from another model: studio regions ${id} --again`);
  const labels = regionLabels(written.triangles), { groups, groupOf } = drawnGroups(written.regions);
  json.materials ??= [];
  const materials = groups.map((group) => {
    const { roughness, metalness } = REGION_WORDS[group.material] ?? REGION_WORDS.paint;
    return json.materials.push({ name: `region ${group.material}`, pbrMetallicRoughness: { baseColorFactor: [...drawnColour(group).map((v) => toLinear(v / 255)), 1], metallicFactor: metalness, roughnessFactor: roughness }, extras: { region: group } }) - 1;
  });
  let start = 0;
  return parts.flatMap((part) => {
    const count = part.indices.length / 3, lists = groups.map(() => []);
    for (let t = 0; t < count; t++) lists[groupOf[labels[start + t]]].push(t * 3);
    start += count;
    return lists.flatMap((triangles, g) => (triangles.length ? [{ ...part, indices: subset(part.indices, triangles), material: materials[g], region: g }] : []));
  });
}

const isRigged = (bytes) => {
  const { json } = readGlb(bytes);
  return Boolean(json.skins?.length || json.animations?.length);
};

function deriveAsset(id, bytes, rules, listed) {
  const make = rules.make, gltf = readGlb(bytes), json = gltf.json;
  if ((json.extensionsRequired ?? []).length) throw new Error(`needs ${json.extensionsRequired.join(', ')}`);
  const images = (json.images ?? []).map((image) => {
    if (image.bufferView === undefined || !IMAGE_KINDS[image.mimeType]) throw new Error(`image ${image.name ?? ''} is not an embedded jpeg, png or webp`);
    const data = viewBytes(gltf, image.bufferView);
    return { data, file: imageFile(createHash('sha1').update(data).digest('hex').slice(0, 20), image.mimeType), image };
  });
  const delivered = json.meshes.flatMap((mesh, m) => mesh.primitives.map((primitive, p) => ({ mesh: m, primitive: p, ...primitiveOf(gltf, primitive) }))).filter((part) => part.indices.length);
  const parts = listed.regions ? byRegions(id, json, delivered) : delivered;
  if (!parts.length) throw new Error('no triangles');
  const extent = extentOf(parts);
  const tile = matches(id, make.tiles), keepOrder = listed.looks.includes('ice');
  const rng = makeRng(make.cards.seed, id);
  for (const part of parts) {
    part.all = Array.from({ length: part.indices.length / 3 }, (_, t) => t * 3);
    part.blend = blendOf(part, make.weights);
    part.scale = MeshoptSimplifier.getScale(part.position, 3);
    part.lock = tile ? tileLocks(part, extent, make.tileEdge) : null;
    part.pieces = part.cards ? withChances(piecesOf(part), rng, make.cards.outward) : [];
  }
  const triangles = (list) => list.reduce((sum, g) => sum + g.indices.length / 3, 0);
  const isCard = (piece) => piece.triangles.length <= make.cards.mostTriangles && piece.reach <= make.cards.largest * extent.size;
  const solid = (part) => (part.cards ? part.pieces.filter((piece) => !isCard(piece)).reduce((sum, piece) => sum + piece.triangles.length, 0) : part.indices.length / 3);
  const asset = { tile, isCard, extent, solidTriangles: parts.reduce((sum, part) => sum + solid(part), 0) };
  const chain = [parts.map((part) => ({ indices: part.indices, position: part.position, error: 0 }))];
  const same = [0];
  for (let level = 1; level <= make.levels.length; level++) {
    const before = chain[level - 1], previous = triangles(before);
    const made = previous <= make.smallest ? null : parts.map((part, i) => {
      const coarser = partLevel(part, level, make, asset);
      return coarser.indices.length ? coarser : before[i];
    });
    const worth = made && triangles(made) <= previous * make.worthAtMost;
    chain.push(worth ? made : before);
    same.push(worth ? level : same[level - 1]);
  }
  const diagonal = Math.hypot(...[0, 1, 2].map((a) => extent.max[a] - extent.min[a]));
  const errors = [];
  chain.forEach((geometries, l) => errors.push(Math.max(errors[l - 1] ?? 0, ...geometries.map((geometry) => geometry.error / diagonal))));
  const pack = packer(make.bits);
  const meshes = json.meshes.map((mesh) => ({ ...mesh, primitives: [] }));
  const levels = [], counts = chain.map(() => 0), made = new Map();
  parts.forEach((part, i) => {
    const meshOf = (level) => {
      const key = same[level];
      if (made.has(`${i}/${key}`)) return made.get(`${i}/${key}`);
      const geometry = compacted(part, chain[key][i], keepOrder || key === 0);
      const primitive = pack.primitive(geometry, part.material);
      if (key === 0) {
        part.kept = meshes[part.mesh].primitives.push({ ...json.meshes[part.mesh].primitives[part.primitive], ...primitive }) - 1;
        made.set(`${i}/0`, part.mesh);
        return part.mesh;
      }
      meshes.push({ name: `${json.meshes[part.mesh].name ?? id} level ${key}`, primitives: [primitive] });
      made.set(`${i}/${key}`, meshes.length - 1);
      return meshes.length - 1;
    };
    meshOf(0);
    levels.push({ mesh: part.mesh, primitive: part.kept, levels: chain.slice(1).map((_, l) => (same[l + 1] === 0 ? null : meshOf(l + 1))) });
    chain.forEach((geometries, l) => { counts[l] += geometries[i].indices.length / 3; });
  });
  const renumbered = [];
  meshes.forEach((mesh, m) => { renumbered[m] = mesh.primitives.length ? renumbered.filter((n) => n !== null).length : null; });
  const nodes = json.nodes?.map(({ mesh, ...node }) => (mesh === undefined || renumbered[mesh] === null ? node : { ...node, mesh: renumbered[mesh] }));
  for (const level of levels) {
    level.mesh = renumbered[level.mesh];
    level.levels = level.levels.map((mesh) => (mesh === null ? null : renumbered[mesh]));
  }
  const used = new Set([...(json.extensionsUsed ?? []), MESHOPT, QUANTIZED]);
  const out = {
    ...json,
    asset: { ...json.asset, generator: `${json.asset?.generator ?? 'unknown'}, levels by bake/levels.mjs` },
    extensionsUsed: [...used],
    extensionsRequired: [MESHOPT, QUANTIZED],
    images: images.map(({ image, file }) => ({ ...Object.fromEntries(Object.entries(image).filter(([key]) => key !== 'bufferView')), uri: file })),
    ...(nodes && { nodes }),
    meshes: meshes.filter((mesh) => mesh.primitives.length),
    accessors: pack.accessors,
    bufferViews: pack.bufferViews,
    buffers: [{ byteLength: pack.chunks.reduce((sum, c) => sum + c.length, 0) }, { byteLength: pack.fallbackLength(), extensions: { [MESHOPT]: { fallback: true } } }],
    extras: { ...json.extras, levels },
  };
  return { glb: writeGlb(out, pack.chunks), images, triangles: counts, errors: errors.map((error) => Number(error.toPrecision(3))), cards: parts.some((part) => part.pieces.some((piece) => isCard(piece))) };
}

function splitByMaterial({ position, normal, grain, index, groups, occlusion }) {
  return new Map(groups.map(({ material, start, count }) => {
    const used = new Map(), positions = [], normals = [], grains = [], occluded = [], indices = new Uint32Array(count);
    for (let k = 0; k < count; k++) {
      const v = index[start + k];
      if (!used.has(v)) {
        used.set(v, used.size);
        positions.push(position[3 * v], position[3 * v + 1], position[3 * v + 2]);
        normals.push(normal[3 * v], normal[3 * v + 1], normal[3 * v + 2]);
        if (grain) grains.push(grain[3 * v], grain[3 * v + 1], grain[3 * v + 2]);
        if (occlusion) occluded.push(occlusion[v]);
      }
      indices[k] = used.get(v);
    }
    return [material, { position: Float32Array.from(positions), normal: Float32Array.from(normals), indices, ...(grain && { grain: Float32Array.from(grains) }), ...(occlusion && { occlusion: Float32Array.from(occluded) }) }];
  }));
}

const nothing = (occluded, grained) => ({ position: new Float32Array(9), normal: Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0]), indices: Uint32Array.from([0, 1, 2]), ...(grained && { grain: new Float32Array(9) }), ...(occluded && { occlusion: Float32Array.from([1, 1, 1]) }) });

function madeAsset(id, { levels, errors, regions, ownLight = false }, make) {
  const split = levels.map(splitByMaterial), names = [...split[0].keys()], pack = packer(make.bits), occluded = Boolean(levels[0].occlusion);
  const regionOf = (name) => (typeof regions[name] === 'string' ? { material: regions[name] } : regions[name]);
  const grainedPart = (name) => Boolean(regionOf(name).grained && levels[0].grain);
  const geometryOf = ({ position, normal, grain, occlusion, indices }, grained) => compacted({ attributes: [{ name: 'POSITION', width: 3, values: position }, { name: 'NORMAL', width: 3, values: normal }, ...(grained ? [{ name: '_GRAIN', width: 3, values: grain }] : []), ...(occlusion ? [{ name: '_OCCLUSION', width: 1, values: occlusion }] : [])] }, { indices, position }, false);
  const materials = names.map((name) => {
    const { material, colour = null, roughness: own, grained, finish, figure } = regionOf(name), region = { material, colour, ...(own !== undefined && { roughness: own }), ...(grainedPart(name) && { grained }), ...(finish && { finish }), ...(figure && { figure }), ...(occluded && { occluded }), ...(ownLight && { ownLight }) }, { roughness, metalness } = { ...REGION_WORDS[region.material], ...FINISHES[finish] };
    return { name: `region ${region.material}`, pbrMetallicRoughness: { baseColorFactor: [...(FINISHES[finish]?.colour ?? drawnColour(region)).map((v) => toLinear(v / 255)), 1], metallicFactor: metalness, roughnessFactor: own ?? roughness }, extras: { region } };
  });
  const meshes = [], levelled = [], counts = levels.map(() => 0);
  names.forEach((name, m) => {
    const blank = nothing(occluded, grainedPart(name)), ofLevel = split.map((byName) => byName.get(name) ?? blank);
    ofLevel.forEach((part, l) => { counts[l] += part === blank ? 0 : part.indices.length / 3; });
    meshes.push({ name: `${id} ${name}`, primitives: [pack.primitive(geometryOf(ofLevel[0], grainedPart(name)), m)] });
    levelled.push({ mesh: m, primitive: 0, levels: [] });
  });
  names.forEach((name, m) => {
    const blank = nothing(occluded, grainedPart(name));
    for (const part of split.slice(1).map((byName) => byName.get(name) ?? blank)) {
      levelled[m].levels.push(meshes.push({ name: `${id} ${name} level ${levelled[m].levels.length + 1}`, primitives: [pack.primitive(geometryOf(part, grainedPart(name)), m)] }) - 1);
    }
  });
  const out = {
    asset: { version: '2.0', generator: 'studio code pieces, levels by bake/levels.mjs' },
    extensionsUsed: [MESHOPT, QUANTIZED],
    extensionsRequired: [MESHOPT, QUANTIZED],
    scene: 0,
    scenes: [{ nodes: names.map((_, m) => m) }],
    nodes: names.map((name, m) => ({ name, mesh: m })),
    meshes,
    materials,
    accessors: pack.accessors,
    bufferViews: pack.bufferViews,
    buffers: [{ byteLength: pack.chunks.reduce((sum, c) => sum + c.length, 0) }, { byteLength: pack.fallbackLength(), extensions: { [MESHOPT]: { fallback: true } } }],
    extras: { levels: levelled },
  };
  return { glb: writeGlb(out, pack.chunks), triangles: counts, errors: errors.map((error) => Number(error.toPrecision(3))) };
}

const MAKERS = ['lanterns.js', 'banners.js'];
const COMPOSED = join(DESIGN, 'composed');
const COMPOSE_CODE = resolve(here, '..', 'composed', 'compose.js');
const SIZE_SLACK = 0.002;

const PART_LEVELS = [1, 0.4, 0.15];
const PART_ERROR = 0.02;
const partsRead = new Map();

function partModel(asset) {
  const source = sourceOf(asset);
  if (!source) throw new Error(`the part ${asset} has no model in the content's assets`);
  const gltf = readGlb(readFileSync(source)), position = [], normal = [], indices = [];
  for (const mesh of gltf.json.meshes) {
    for (const one of mesh.primitives) {
      const part = primitiveOf(gltf, one), normals = part.attributes.find((a) => a.name === 'NORMAL'), base = position.length / 3;
      if (!normals) throw new Error(`the part ${asset} has no normals`);
      position.push(...part.position);
      normal.push(...normals.values);
      for (const i of part.indices) indices.push(base + i);
    }
  }
  return { position, normal, indices };
}

export function partTriangles(asset, level = 0) {
  const key = `${asset}|${level}|${statSync(sourceOf(asset) ?? SELF).mtimeMs}`;
  if (!partsRead.has(key)) {
    const whole = level ? partTriangles(asset, 0) : partModel(asset);
    if (!level) partsRead.set(key, whole);
    else {
      const target = Math.max(3, Math.floor((whole.indices.length * PART_LEVELS[level]) / 3) * 3);
      const [kept] = MeshoptSimplifier.simplify(Uint32Array.from(whole.indices), Float32Array.from(whole.position), 3, target, PART_ERROR);
      partsRead.set(key, { ...whole, indices: Array.from(kept) });
    }
  }
  return partsRead.get(key);
}

const modelParts = (parts = []) => parts.flatMap((part) => (part.kind === 'model' ? [part.asset] : modelParts(part.parts)));
const partsPrint = (description) => [...new Set(modelParts(description.parts))].sort()
  .map((asset) => { const source = sourceOf(asset); return `${asset}:${source ? createHash('sha1').update(readFileSync(source)).digest('hex').slice(0, 12) : 'none'}`; }).join(',');

export const compositionFile = (id) => join(COMPOSED, `${id}.json`);

function composedProp(composed, { id, model: { size: listed } }, settings, before, force, models, failures, remade) {
  const file = compositionFile(id);
  if (!existsSync(file)) return false;
  const text = readFileSync(file, 'utf8'), stamp = `composed/${createHash('sha1').update(text).digest('hex').slice(0, 16)}/${partsPrint(JSON.parse(text))}/${filesPrint(codeFiles(COMPOSE_CODE, SELF))}/${JSON.stringify(settings.make.bits)}/${listed}`, kept = before.models?.[id];
  if (!force && kept?.stamp === stamp && existsSync(join(OUT, kept.file))) {
    models[id] = kept;
    return true;
  }
  try {
    const made = composed(id, JSON.parse(text), partTriangles);
    if (made.extent.some((v, k) => Math.abs(v - listed[k]) > SIZE_SLACK)) throw new Error(`its catalogue model.size is ${JSON.stringify(listed)}, the parts measure ${JSON.stringify(made.extent.map((v) => Number(v.toFixed(3))))}: studio compose ${id}`);
    const { glb, triangles, errors } = madeAsset(id, made, settings.make);
    writeAtomic(join(OUT, levelFile(id)), glb);
    models[id] = { file: levelFile(id), stamp, version: createHash('sha1').update(glb).digest('hex').slice(0, 12), triangles, errors, cards: false, bytes: glb.length, images: [] };
    remade.push(`${id} ${triangles.join('/')}`);
  } catch (error) {
    failures.push(`levels of ${id}: ${error.message}`);
  }
  return true;
}

async function madeModels(made, settings, before, force, models, failures, remade) {
  const makers = await Promise.all(MAKERS.map(async (file) => ({ maker: await import(`./made/${file}`), print: filesPrint(codeFiles(join(here, 'made', file), SELF)) })));
  for (const asset of made) {
    const found = makers.find(({ maker }) => maker.makes(asset.id));
    if (!found) {
      failures.push(`levels of ${asset.id}: its status is made, but no maker in studio/bake/made makes it`);
      continue;
    }
    const { maker, print } = found, id = maker.defaultPiece(asset.id, asset.size), stamp = `made/${print}/${JSON.stringify(settings.make.bits)}`, kept = before.models?.[id];
    if (!force && kept?.stamp === stamp && existsSync(join(OUT, kept.file))) {
      models[id] = models[asset.id] = kept;
      continue;
    }
    try {
      const { glb, triangles, errors } = madeAsset(id, maker.pieceLevels(id), settings.make);
      writeAtomic(join(OUT, levelFile(id)), glb);
      models[id] = models[asset.id] = { file: levelFile(id), piece: id, stamp, version: createHash('sha1').update(glb).digest('hex').slice(0, 12), triangles, errors, cards: false, bytes: glb.length, images: [] };
      remade.push(`${id} ${triangles.join('/')}`);
    } catch (error) {
      failures.push(`levels of ${id}: ${error.message}`);
    }
  }
}

function isModel(file) {
  if (!existsSync(file)) return false;
  const head = Buffer.alloc(LFS_POINTER.length), handle = openSync(file, 'r');
  try {
    readSync(handle, head, 0, head.length, 0);
  } finally {
    closeSync(handle);
  }
  return head.toString('utf8') !== LFS_POINTER;
}

function sourceOf(id) {
  return [join(DESIGN, 'assets', `${id}.glb`), join(PROJECT.mainContent, 'assets', `${id}.glb`)].find(isModel) ?? null;
}

const settingsPrint = (settings) => createHash('sha1').update(JSON.stringify([settings.make, settings.overrides.map((o) => [o.ids, o.make])])).update(filesPrint(codeFiles(SELF))).digest('hex').slice(0, 16);

export async function bakeLevels(log = console.log, { force = false } = {}) {
  const began = performance.now();
  await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);
  mkdirSync(OUT, { recursive: true });
  const settings = JSON.parse(readFileSync(SETTINGS, 'utf8'));
  const print = settingsPrint(settings);
  const before = existsSync(LISTING) ? JSON.parse(readFileSync(LISTING, 'utf8')) : { models: {} };
  const models = {}, failures = [], remade = [], rigged = [], { composed } = await import(pathToFileURL(COMPOSE_CODE).href);
  for (const asset of [...catalogueAt(DESIGN)].filter((one) => one.modelled)) {
    const { id } = asset;
    if (composedProp(composed, asset, settings, before, force, models, failures, remade)) continue;
    const source = sourceOf(id);
    if (!source) continue;
    if (isRigged(readFileSync(source))) {
      rigged.push(id);
      continue;
    }
    const { size, mtimeMs } = statSync(source);
    const stamp = `${size}/${Math.round(mtimeMs)}/${print}/${JSON.stringify(asset.look)}/${asset.regions ?? ''}`;
    const kept = before.models?.[id];
    if (!force && kept?.stamp === stamp && existsSync(join(OUT, kept.file)) && kept.images.every((file) => existsSync(join(OUT, file)))) {
      models[id] = kept;
      continue;
    }
    try {
      const { glb, images, triangles, errors, cards } = deriveAsset(id, readFileSync(source), rulesFor(settings, id), asset);
      for (const { data, file } of images) if (!existsSync(join(OUT, file))) writeAtomic(join(OUT, file), data);
      writeAtomic(join(OUT, levelFile(id)), glb);
      models[id] = { file: levelFile(id), stamp, version: createHash('sha1').update(glb).digest('hex').slice(0, 12), triangles, errors, cards, bytes: glb.length, images: [...new Set(images.map((i) => i.file))] };
      remade.push(`${id} ${triangles.join('/')}`);
    } catch (error) {
      failures.push(`levels of ${id}: ${error.message}`);
    }
  }
  await madeModels([...catalogueAt(DESIGN)].filter((one) => one.status === 'made' && one.size), settings, before, force, models, failures, remade);
  const files = new Set([...Object.values(models).flatMap((m) => [m.file, ...m.images])]);
  for (const name of readdirSync(OUT)) if (/^(model|image)\.[^/]+\.(glb|jpg|png|webp)$/.test(name) && !files.has(name)) rmSync(join(OUT, name), { force: true });
  writeAtomic(LISTING, JSON.stringify({ models }));
  writeAtomic(REGIONS_LISTING, JSON.stringify(regionsListing(DESIGN)));
  const seconds = ((performance.now() - began) / 1000).toFixed(1);
  const asDelivered = rigged.length ? `; ${rigged.length} rigged, drawn as delivered (${rigged.join(', ')})` : '';
  log(`levels: ${Object.keys(models).length} models, ${remade.length} remade, ${files.size - Object.keys(models).length} shared images (${seconds} s)${asDelivered}${remade.length ? `\n  ${remade.join(', ')}` : ''}`);
  return { failures, remade, said: `${remade.length ? `levels: ${remade.length} of ${Object.keys(models).length} models remade` : `levels unchanged (${Object.keys(models).length} models)`}${asDelivered}` };
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  const { failures } = await bakeLevels();
  for (const failure of failures) console.error(failure);
  if (failures.length) process.exit(1);
}
