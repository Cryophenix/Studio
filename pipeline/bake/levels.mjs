import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { PROJECT } from '../../config.mjs';
import { writeAtomic } from '../../tools/atomic.mjs';
import { makeRng } from '../../engine/shared/grid.js';
import { lodProblems, matches, rulesFor, withProjectRules } from './lodrules.js';
import { makerOf } from './makers.mjs';
import { bakeGeometry, effectsForAsset, geometryFile, isGeometryFile, modelMeshes, seedOf, stampOf } from './geometry.mjs';
import { assetIdOf, isPiece } from '../../engine/catalogue/piece.js';
import { propsOnDisk } from '../../engine/scene/disk.mjs';
import { catalogueAt, modelOf, regionsListing } from '../../engine/catalogue/files.mjs';
import { codePrint, contentPrint, filesPrint, packageFile, statPrint } from './inputs.mjs';
import { geometryPrint, glbParts } from '../../tools/regions/mesh.mjs';
import { meshoptPacker, readable, readGlb, readModel, viewBytes, writeGlb } from '../export/glb.mjs';
import { drawnColour, drawnGroups, FINISHES, glowFor, ownColour, regionLabels, REGION_WORDS, setFor, setProblems, slideFor, toLinear } from '../../engine/models/regionWords.js';
import { FACES, coordinatesOf } from './made/coordinates.mjs';
import { CODE_KINDS } from '../../engine/catalogue/source.mjs';
import { isMainThread } from 'node:worker_threads';
import { defaultJobs, runPool, serveJobs, threadsFor } from './pool.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const OUT = PROJECT.baked;
const SETTINGS = join(here, 'lod.json');
const DESIGN = PROJECT.content;
const PROJECT_SETTINGS = join(DESIGN, 'lod.json');
const LISTING = join(OUT, 'models.json');
const REGIONS_LISTING = join(OUT, 'regions.json');
const REGIONS = join(DESIGN, 'regions');
const MESHOPT = 'EXT_meshopt_compression';
const QUANTIZED = 'KHR_mesh_quantization';
const UNUSED = 0xffffffff;
const IMAGE_KINDS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

const LEVELS_ROLE = 'levels';
const STUDIO_ROOT = resolve(here, '..', '..');
const BAKING_CODE = [SELF, ...['pipeline/export/glb.mjs', 'tools/regions/mesh.mjs', 'engine/models/regionWords.js', 'engine/shared/grid.js', 'pipeline/bake/lodrules.js', 'engine/catalogue/piece.js', 'pipeline/bake/made/coordinates.mjs', 'made/composed/space.js'].map((file) => join(STUDIO_ROOT, file)), packageFile('meshoptimizer'), packageFile('three')];
const bakingPrint = (() => {
  let print = null;
  return () => (print ??= filesPrint(BAKING_CODE));
})();

const levelFile = (id) => `model.${id}.glb`;
const imageFile = (hash, mime) => `image.${hash}.${IMAGE_KINDS[mime]}`;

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
  const { position, indices, count } = part, weld = MeshoptSimplifier.generatePositionRemap(position, 3), parent = Int32Array.from({ length: count }, (_, i) => i);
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
  const held = new Uint8Array(count);
  return [...byRoot.values()].map((triangles) => {
    const vertices = [], centre = [0, 0, 0];
    for (const t of triangles) for (let k = t; k < t + 3; k++) {
      const v = indices[k];
      if (held[v]) continue;
      held[v] = 1;
      vertices.push(v);
      for (let a = 0; a < 3; a++) centre[a] += position[3 * v + a];
    }
    for (let a = 0; a < 3; a++) centre[a] /= vertices.length;
    let reach = 0;
    for (const v of vertices) reach = Math.max(reach, Math.hypot(position[3 * v] - centre[0], position[3 * v + 1] - centre[1], position[3 * v + 2] - centre[2]));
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
    for (let v = 0; v < remap.length; v++) if (remap[v] !== UNUSED) for (let a = 0; a < width; a++) out[remap[v] * width + a] = from[v * width + a];
    return { name, width, values: out };
  });
  return { attributes, indices: order, count: unique };
}

let picturesRead = null;
function pictures() {
  if (picturesRead) return picturesRead;
  const file = join(DESIGN, 'words.json'), folder = join(DESIGN, 'materials'), chosen = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}, problems = setProblems(chosen);
  if (problems.length) throw new Error(`words.json: ${problems.join('; ')}`);
  const notes = new Set(existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)) : []);
  const slides = new Map([...notes].map((name) => [name, JSON.parse(readFileSync(join(folder, `${name}.json`), 'utf8')).slide]));
  return (picturesRead = { chosen, held: (name) => notes.has(name), slideOf: (name) => slides.get(name) });
}

const answerOf = ({ set, chosen }) => (set ? `${set}${chosen ? ', chosen' : ''}${pictures().slideOf(set) ? `, slides ${pictures().slideOf(set)}` : ''}` : set);
const setsHold = (sets = []) => sets.every(({ answer, ...region }) => answerOf(setFor(region, pictures().chosen, pictures().held)) === answer);

function byRegions(id, json, parts, asked) {
  const file = join(REGIONS, `${id}.json`);
  if (!existsSync(file)) return parts;
  const written = JSON.parse(readFileSync(file, 'utf8'));
  if (written.model?.print !== geometryPrint(parts)) throw new Error(`regions/${id}.json was cut from another model: studio regions ${id} --again`);
  const labels = regionLabels(written.triangles), { groups, groupOf } = drawnGroups(written.regions);
  json.materials ??= [];
  const materials = groups.map((group) => {
    const { roughness, metalness } = REGION_WORDS[group.material] ?? REGION_WORDS.paint, picture = pictureOf(group);
    asked.push(picture.asked);
    return json.materials.push({ name: `region ${group.material}`, pbrMetallicRoughness: { baseColorFactor: [...drawnColour(picture.region).map((v) => toLinear(v / 255)), 1], metallicFactor: metalness, roughnessFactor: roughness }, extras: { region: picture.region } }) - 1;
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
  const make = rules.make, gltf = readable(readGlb(bytes)), json = gltf.json;
  const images = (json.images ?? []).map((image) => {
    if (image.bufferView === undefined || !IMAGE_KINDS[image.mimeType]) throw new Error(`image ${image.name ?? ''} is not an embedded jpeg, png or webp`);
    const data = viewBytes(gltf, image.bufferView);
    return { data, file: imageFile(createHash('sha1').update(data).digest('hex').slice(0, 20), image.mimeType), image };
  });
  const delivered = glbParts(gltf);
  const asked = [], parts = listed.regions ? byRegions(id, json, delivered, asked) : delivered;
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
  const pack = meshoptPacker(make.bits);
  const meshes = json.meshes.map((mesh) => ({ ...mesh, primitives: [] }));
  const levels = [], counts = chain.map(() => 0), made = new Map();
  parts.forEach((part, i) => {
    const meshOf = (level) => {
      const key = same[level];
      if (made.has(`${i}/${key}`)) return made.get(`${i}/${key}`);
      const geometry = compacted(part, chain[key][i], keepOrder || key === 0);
      const primitive = { ...pack.geometry(geometry), material: part.material };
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
    asset: { ...json.asset, generator: `${json.asset?.generator ?? 'unknown'}, levels by pipeline/bake/levels.mjs` },
    extensionsUsed: [...used],
    extensionsRequired: [...new Set([...(json.extensionsRequired ?? []), MESHOPT, QUANTIZED])],
    images: images.map(({ image, file }) => ({ ...Object.fromEntries(Object.entries(image).filter(([key]) => key !== 'bufferView')), uri: file })),
    ...(nodes && { nodes }),
    meshes: meshes.filter((mesh) => mesh.primitives.length),
    accessors: pack.accessors,
    bufferViews: pack.bufferViews,
    buffers: pack.buffers(),
    extras: { ...json.extras, levels },
  };
  return { glb: writeGlb(out, pack.chunks), images, triangles: counts, errors: errors.map((error) => Number(error.toPrecision(3))), cards: parts.some((part) => part.pieces.some((piece) => isCard(piece))), sets: asked };
}

const WIDTHS = { position: ['POSITION', 3], normal: ['NORMAL', 3], grain: ['_GRAIN', 3], occlusion: ['_OCCLUSION', 1], uv: ['TEXCOORD_0', 2] };

function valuesAt(values, corners, width) {
  const out = new Float32Array(corners.length * width);
  for (let i = 0; i < corners.length; i++) for (let a = 0; a < width; a++) out[i * width + a] = values[corners[i] * width + a];
  return out;
}

function splitByMaterial(level, plans) {
  const { index, groups } = level;
  return new Map(groups.map(({ material, start, count }) => {
    const { seed, laid, grained, mirrored, slide } = plans.get(material), coordinates = laid && coordinatesOf(level, { seed, mirrored, slide });
    const kept = ['position', 'normal', ...(grained ? ['grain'] : []), ...(level.occlusion ? ['occlusion'] : [])], used = new Int32Array((level.position.length / 3) * (laid ? FACES : 1)).fill(-1), corners = new Uint32Array(count), uv = new Float32Array(laid ? count * 2 : 0), indices = new Uint32Array(count);
    let filled = 0;
    for (let t = 0; t < count; t += 3) {
      const face = laid ? coordinates(index.subarray(start + t, start + t + 3)) : null;
      for (let k = t; k < t + 3; k++) {
        const v = index[start + k], corner = laid ? v * FACES + face.key : v;
        if (used[corner] < 0) {
          if (laid) uv.set(face.at(v), filled * 2);
          corners[filled] = v;
          used[corner] = filled++;
        }
        indices[k] = used[corner];
      }
    }
    const lists = Object.fromEntries(kept.map((name) => [name, valuesAt(level[name], corners.subarray(0, filled), WIDTHS[name][1])]));
    return [material, { indices, ...lists, ...(laid && { uv: uv.slice(0, filled * 2) }) }];
  }));
}

const nothing = (part) => ({ ...Object.fromEntries(Object.keys(part).map((name) => [name, new Float32Array(3 * (WIDTHS[name]?.[1] ?? 0)).fill(name === 'occlusion' ? 1 : 0)])), normal: Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0]), indices: Uint32Array.from([0, 1, 2]) });

function pictureOf({ material, colour = null, set, ...region }) {
  const { chosen, held } = pictures(), picture = setFor({ material, colour, set, ...region }, chosen, held);
  return { region: { material, colour: ownColour({ material, colour, set, ...region }, held), ...region, ...picture }, asked: { material, ...(colour && { colour }), ...(region.finish && { finish: region.finish }), ...(set && { set }), ...(region.grained && { grained: true }), answer: answerOf(picture) } };
}

function madeAsset(id, { levels, errors, regions, ownLight = false }, make) {
  const occluded = Boolean(levels[0].occlusion), asked = [];
  const plans = new Map(Object.keys(regions).map((name) => {
    const given = typeof regions[name] === 'string' ? { material: regions[name] } : regions[name], { material, colour, roughness, finish, figure, set, slide, glow } = given, glows = Boolean(glowFor(given));
    const picture = pictureOf({ material, colour, set, ...(roughness !== undefined && { roughness }), ...(given.grained && levels[0].grain && { grained: true }), ...(finish && { finish }), ...(figure && { figure }), ...(slide !== undefined && { slide }), ...(glows && { glow }), ...(occluded && { occluded }), ...(ownLight && { ownLight }) });
    const { grained: noisy, ...region } = picture.region, figured = Boolean(FINISHES[finish]?.figured), grained = Boolean(noisy && !region.chosen && !figured), laid = Boolean(region.set || figured);
    asked.push(picture.asked);
    return [name, { seed: `${id}/${name}`, laid, grained, mirrored: !REGION_WORDS[material]?.oneWay, slide: slideFor(given, pictures().slideOf(region.set)), region: { ...region, ...(grained && { grained }), ...(laid && { laid }) } }];
  }));
  const split = levels.map((level) => splitByMaterial(level, plans)), names = [...split[0].keys()], pack = meshoptPacker(make.bits);
  const geometryOf = ({ indices, ...lists }) => compacted({ attributes: Object.entries(lists).map(([name, values]) => ({ name: WIDTHS[name][0], width: WIDTHS[name][1], values })) }, { indices, position: lists.position }, false);
  const materials = names.map((name) => {
    const { region } = plans.get(name), { roughness, metalness, colour } = { ...REGION_WORDS[region.material], colour: null, ...FINISHES[region.finish] };
    return { name: `region ${region.material}`, pbrMetallicRoughness: { baseColorFactor: [...((!region.chosen && colour) || drawnColour(region)).map((v) => toLinear(v / 255)), 1], metallicFactor: metalness, roughnessFactor: region.roughness ?? roughness }, extras: { region } };
  });
  const meshes = [], levelled = [], counts = levels.map(() => 0);
  names.forEach((name, m) => {
    split.forEach((byName, l) => { counts[l] += (byName.get(name)?.indices.length ?? 0) / 3; });
    meshes.push({ name: `${id} ${name}`, primitives: [{ ...pack.geometry(geometryOf(split[0].get(name))), material: m }] });
    levelled.push({ mesh: m, primitive: 0, levels: [] });
  });
  names.forEach((name, m) => {
    for (const part of split.slice(1).map((byName) => byName.get(name) ?? nothing(split[0].get(name)))) {
      levelled[m].levels.push(meshes.push({ name: `${id} ${name} level ${levelled[m].levels.length + 1}`, primitives: [{ ...pack.geometry(geometryOf(part)), material: m }] }) - 1);
    }
  });
  const out = {
    asset: { version: '2.0', generator: 'studio code pieces, levels by pipeline/bake/levels.mjs' },
    extensionsUsed: [MESHOPT, QUANTIZED],
    extensionsRequired: [MESHOPT, QUANTIZED],
    scene: 0,
    scenes: [{ nodes: names.map((_, m) => m) }],
    nodes: names.map((name, m) => ({ name, mesh: m })),
    meshes,
    materials,
    accessors: pack.accessors,
    bufferViews: pack.bufferViews,
    buffers: pack.buffers(),
    extras: { levels: levelled },
  };
  return { glb: writeGlb(out, pack.chunks), triangles: counts, errors: errors.map((error) => Number(error.toPrecision(3))), sets: asked };
}

const COMPOSED = join(DESIGN, 'composed');
const COMPOSE_CODE = resolve(STUDIO_ROOT, 'made', 'composed', 'compose.js');
const SIZE_SLACK = 0.002;

const PART_LEVELS = [1, 0.4, 0.15];
const PART_ERROR = 0.02;
const partsRead = new Map();

function partModel(asset) {
  const source = sourceOf(asset);
  if (!source) throw new Error(`the part ${asset} has no model in the content's assets`);
  const position = [], normal = [], indices = [];
  for (const part of glbParts(readable(readGlb(readFileSync(source))))) {
    const normals = part.attributes.find((a) => a.name === 'NORMAL'), base = position.length / 3;
    if (!normals) throw new Error(`the part ${asset} has no normals`);
    position.push(...part.position);
    normal.push(...normals.values);
    for (const i of part.indices) indices.push(base + i);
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
const partReads = (description, kept = {}) => Object.fromEntries([...new Set(modelParts(description.parts))].sort().map((asset) => {
  const source = sourceOf(asset);
  return [asset, source ? statPrint(source, kept[asset]) : null];
}));
const partsPrint = (reads) => Object.entries(reads).map(([asset, read]) => `${asset}:${read ? read.print.slice(0, 12) : 'none'}`).join(',');

export const compositionFile = (id) => join(COMPOSED, `${id}.json`);

function composedProp(plan, { id, model: { size: listed } }, settings, before, force) {
  const file = compositionFile(id);
  if (!existsSync(file)) return false;
  const kept = before.models?.[id], text = readFileSync(file, 'utf8'), parts = partReads(JSON.parse(text), kept?.parts);
  const stamp = `composed/${createHash('sha1').update(text).digest('hex').slice(0, 16)}/${partsPrint(parts)}/${codePrint(COMPOSE_CODE)}/${bakingPrint()}/${JSON.stringify(settings.make.bits)}/${listed}`;
  if (!force && kept?.stamp === stamp && setsHold(kept.sets) && existsSync(join(OUT, kept.file))) plan.keep(id, { ...kept, parts });
  else plan.make(id, { kind: 'composed', id, text, listed, make: settings.make }, ({ glb, triangles, errors, sets }) => ({ file: levelFile(id), stamp, sets, parts, version: createHash('sha1').update(glb).digest('hex').slice(0, 12), triangles, errors, cards: false, bytes: glb.length, images: [] }));
  return true;
}

function placedPieces() {
  const pieces = new Map();
  for (const { prop } of propsOnDisk()) {
    if (typeof prop.asset !== 'string' || !isPiece(prop.asset)) continue;
    const asset = assetIdOf(prop.asset);
    pieces.set(asset, new Set([...(pieces.get(asset) ?? []), prop.asset]));
  }
  return pieces;
}

async function madeModels(plan, made, settings, before, force, failures, wanted) {
  const placed = placedPieces();
  for (const asset of made) {
    let found;
    try {
      found = await makerOf(asset.maker);
    } catch (error) {
      failures.push(`levels of ${asset.id}: ${error.message}`);
      continue;
    }
    const { file, maker } = found, { make } = rulesFor(settings, asset.id, asset.family), stamp = `made/${codePrint(file)}/${bakingPrint()}/${JSON.stringify(make.bits)}`;
    const own = maker.defaultPiece(asset.id, asset.size);
    for (const id of [...new Set([own, ...(placed.get(asset.id) ?? [])])].filter((one) => wanted(one) || (one === own && wanted(asset.id)))) {
      const kept = before.models?.[id];
      if (!force && kept?.stamp === stamp && setsHold(kept.sets) && existsSync(join(OUT, kept.file))) plan.keep(id, kept);
      else plan.make(id, { kind: 'made', id, maker: asset.maker, make }, ({ glb, triangles, errors, sets }) => ({ file: levelFile(id), piece: id, stamp, sets, version: createHash('sha1').update(glb).digest('hex').slice(0, 12), triangles, errors, cards: false, bytes: glb.length, images: [] }));
    }
    if (wanted(asset.id)) plan.alias(asset.id, own);
  }
}

async function levelJob(job) {
  await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);
  if (job.kind === 'composed') {
    const { composed } = await import(pathToFileURL(COMPOSE_CODE).href);
    const made = composed(job.id, JSON.parse(job.text), partTriangles);
    if (made.extent.some((v, k) => Math.abs(v - job.listed[k]) > SIZE_SLACK)) throw new Error(`its catalogue model.size is ${JSON.stringify(job.listed)}, the parts measure ${JSON.stringify(made.extent.map((v) => Number(v.toFixed(3))))}: studio compose ${job.id}`);
    return madeAsset(job.id, made, job.make);
  }
  if (job.kind === 'made') return madeAsset(job.id, (await makerOf(job.maker)).maker.pieceLevels(job.id), job.make);
  return deriveAsset(job.id, readFileSync(job.source), job.rules, job.listed);
}

function levelPlan() {
  const order = [], jobs = [];
  return {
    jobs,
    keep: (id, entry) => order.push({ id, entry }),
    make: (id, job, entryOf) => order.push({ id, at: jobs.push(job) - 1, entryOf }),
    alias: (id, of) => order.push({ id, of }),
    settle(results, models, failures, remade) {
      for (const { id, entry, at, entryOf, of } of order) {
        if (of !== undefined) { if (models[of]) models[id] = models[of]; continue; }
        if (entry) { models[id] = entry; continue; }
        const result = results[at];
        if (result.error) { failures.push(`levels of ${id}: ${result.error}`); continue; }
        for (const { data, file } of result.images ?? []) if (!existsSync(join(OUT, file))) writeAtomic(join(OUT, file), data);
        writeAtomic(join(OUT, levelFile(id)), result.glb);
        models[id] = entryOf(result);
        remade.push(`${id} ${result.triangles.join('/')}`);
      }
    },
  };
}

const sourceOf = (id) => modelOf(PROJECT, id).file;

async function modelGeometry(models, before, force, failures, remade) {
  const catalogue = catalogueAt(DESIGN);
  for (const [id, entry] of Object.entries(models)) {
    if (entry.piece && entry.piece !== id) continue;
    const effects = await effectsForAsset(id, catalogue.get(assetIdOf(id))?.family);
    if (!effects.length) continue;
    const keptEffects = before.models?.[id]?.effects ?? {};
    entry.effects = {};
    let model = null;
    for (const effect of effects) {
      const stamp = stampOf(effect, entry.version), kept = keptEffects[effect.f.id];
      if (!force && kept?.stamp === stamp && existsSync(join(OUT, kept.file))) {
        entry.effects[effect.f.id] = kept;
        continue;
      }
      try {
        model ??= readModel(join(OUT, entry.file));
        const glb = await bakeGeometry(effect, modelMeshes(model), id, seedOf(id));
        if (!glb) continue;
        const file = geometryFile(effect.f.id, id);
        writeAtomic(join(OUT, file), glb);
        entry.effects[effect.f.id] = { file, stamp };
        remade.push(`${id} ${effect.f.id}`);
      } catch (error) {
        failures.push(`${effect.f.id} on ${id}: ${error.message}`);
      }
    }
  }
}

function readSettings() {
  const studio = JSON.parse(readFileSync(SETTINGS, 'utf8'));
  if (!existsSync(PROJECT_SETTINGS)) return studio;
  const shown = `${relative(PROJECT.root, PROJECT_SETTINGS)}`, project = JSON.parse(readFileSync(PROJECT_SETTINGS, 'utf8')), problems = lodProblems(shown, project);
  if (problems.length) throw new Error(problems.join('; '));
  return withProjectRules(studio, project);
}

export async function bakeLevels(log = console.log, { force = false, jobs = defaultJobs(), only = null } = {}) {
  const began = performance.now();
  picturesRead = null;
  mkdirSync(OUT, { recursive: true });
  const settings = readSettings();
  const before = existsSync(LISTING) ? JSON.parse(readFileSync(LISTING, 'utf8')) : { models: {} };
  const models = {}, failures = [], remade = [], rigged = [], plan = levelPlan();
  const wanted = (id) => !only || only.has(id);
  for (const asset of [...catalogueAt(DESIGN)].filter((one) => one.modelled && wanted(one.id))) {
    const { id } = asset;
    if (composedProp(plan, asset, settings, before, force)) continue;
    const source = sourceOf(id);
    if (!source) continue;
    if (isRigged(readFileSync(source))) {
      rigged.push(id);
      continue;
    }
    const kept = before.models?.[id], rules = rulesFor(settings, id, asset.family), read = statPrint(source, kept?.source);
    const stamp = `${read.print}/${bakingPrint()}/${JSON.stringify(rules.make)}/${JSON.stringify(asset.looks)}/${asset.regions ? contentPrint(join(REGIONS, `${id}.json`)) : ''}`;
    if (!force && kept?.stamp === stamp && setsHold(kept.sets) && existsSync(join(OUT, kept.file)) && kept.images.every((file) => existsSync(join(OUT, file)))) plan.keep(id, { ...kept, source: read });
    else plan.make(id, { kind: 'plain', id, source, rules, listed: { regions: asset.regions, looks: asset.looks } }, ({ glb, images, triangles, errors, cards, sets }) => ({ file: levelFile(id), stamp, ...(sets.length && { sets }), source: read, version: createHash('sha1').update(glb).digest('hex').slice(0, 12), triangles, errors, cards, bytes: glb.length, images: [...new Set(images.map((i) => i.file))] }));
  }
  await madeModels(plan, [...catalogueAt(DESIGN)].filter((one) => one.status === 'made' && one.size), settings, before, force, failures, wanted);
  plan.settle(await runPool(SELF, LEVELS_ROLE, plan.jobs, threadsFor(plan.jobs.length, jobs), levelJob), models, failures, remade);
  const grown = [];
  await modelGeometry(models, before, force, failures, grown);
  const files = new Set([...Object.values(models).flatMap((m) => [m.file, ...m.images, ...Object.values(m.effects ?? {}).map((one) => one.file)])]);
  if (!only) for (const name of readdirSync(OUT)) if ((/^(model|image)\.[^/]+\.(glb|jpg|png|webp)$/.test(name) || isGeometryFile(name)) && !files.has(name)) rmSync(join(OUT, name), { force: true });
  writeAtomic(LISTING, JSON.stringify({ models: only ? { ...before.models, ...models } : models }));
  writeAtomic(REGIONS_LISTING, JSON.stringify(regionsListing(DESIGN)));
  const seconds = ((performance.now() - began) / 1000).toFixed(1);
  const { chosen, held } = pictures(), absent = [...new Set([...Object.values(chosen), ...Object.values(models).flatMap((model) => (model.sets ?? []).map(({ set }) => set))])].filter((set) => set && !held(set)).sort();
  const asDelivered = `${absent.length ? `; asked for and not in materials/ yet: ${absent.join(', ')}` : ''}${rigged.length ? `; ${rigged.length} rigged, drawn as delivered (${rigged.join(', ')})` : ''}${CODE_KINDS.length ? `; skipped ${CODE_KINDS.length} built in code by the prop source, drawn as built` : ''}`;
  log(`levels: ${Object.keys(models).length} models, ${remade.length} remade, ${files.size - new Set(Object.values(models).map((m) => m.file)).size} shared images (${seconds} s)${asDelivered}${remade.length ? `\n  ${remade.join(', ')}` : ''}${grown.length ? `\n  geometry effects: ${grown.join(', ')}` : ''}`);
  return { failures, remade: [...remade, ...grown], said: `${remade.length ? `levels: ${remade.length} of ${Object.keys(models).length} models remade` : `levels unchanged (${Object.keys(models).length} models)`}${grown.length ? `, ${grown.length} geometry effects made` : ''}${asDelivered}` };
}

if (!serveJobs(LEVELS_ROLE, levelJob) && isMainThread && process.argv[1] && resolve(process.argv[1]) === SELF) {
  const { failures } = await bakeLevels();
  for (const failure of failures) console.error(failure);
  if (failures.length) process.exit(1);
}
