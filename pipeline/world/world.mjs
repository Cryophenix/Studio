import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';
import { PROJECT } from '../../config.mjs';
import { flag, readCommand } from '../../tools/cli.mjs';
import { writeAtomic } from '../../tools/atomic.mjs';
import { OUTSIDE, encodePieces, writeIndex } from '../../engine/world/format.js';
import { assetAt } from '../../engine/catalogue/files.mjs';
import { onDisk, sceneIds } from '../../engine/scene/disk.mjs';
import { cleanPath, isProp, nodeAt, openScene, sceneIdOf, subtree } from '../../engine/scene/nodes.js';
import { defaultJobs, jobsFlag, runPool } from '../bake/pool.mjs';
import { gatherCells, stampOf } from './cells.mjs';
import { openGlb } from './glb.mjs';
import { packLight } from './light.mjs';
import { openMaterials } from './materials.mjs';
import { picturesOf, tidyPictures } from './pictures.mjs';
import { mirrorsOf } from './mirrors.mjs';
import { openSets } from './sets.mjs';
import { ROLE, SHAPES, packShape } from './shapes.mjs';
import { openStore } from './store.mjs';

const LEVEL_ERRORS = [0.002, 0.02, 0.08, 0.2, 0.35];
const CODE = ['shapes.mjs', 'thinning.mjs', 'glb.mjs', '../../engine/world/format.js'];
const NO_NODE = 65535;
const TOURS = 'tours';
const GRADE = ['grade', 'table.png'];
const DIGITS = 4;
const rounded = (value) => Number(value.toFixed(3));
const SHORT = 12;

const code = createHash('sha1').update(CODE.map((file) => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\0')).digest('hex').slice(0, SHORT);
const mended = (value) => Number(value.toPrecision(DIGITS));
const jsonAt = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);

export const folderOf = (path) => path.split('/').join('_');

async function shaped(jobs, threads, options) {
  const results = await runPool(SHAPES, ROLE, jobs, Math.min(threads, jobs.length), packShape, options), failed = results.findIndex((result) => result.error);
  if (failed >= 0) throw new Error(`${jobs[failed].name}: ${results[failed].error}`);
  return results;
}

async function packModels(ids, { store, materials, sets, listing, threads }) {
  const waiting = [];
  for (const id of ids) {
    const entry = listing[id], file = join(PROJECT.baked, entry.file), asset = assetAt(PROJECT.content, id.split('~')[0]), print = createHash('sha1').update([entry.version, code, JSON.stringify([asset?.look, asset?.painted, asset?.scaleTo, asset?.size, asset?.model.crystals])].join('|')).digest('hex');
    const kept = store.get(`head/${id}`, print), glb = kept ? null : openGlb(file, { headOnly: true }), heads = kept?.facts.materials ?? glb.json.materials ?? [], isPiece = kept?.facts.isPiece ?? /\bpieces$/.test((glb.json.asset?.generator ?? '').split(',')[0]);
    const images = kept?.facts.images ?? glb.json.images ?? [], textures = kept?.facts.textures ?? glb.json.textures ?? [], nodes = kept?.facts.nodes ?? glb.json.nodes.filter(({ mesh }) => mesh !== undefined).map(({ name }) => name ?? '');
    if (!kept) store.put(`head/${id}`, print, [], { materials: heads, isPiece, images, textures, nodes });
    const looks = [];
    for (const material of heads) {
      const region = material.extras?.region;
      looks.push(region && !asset?.painted ? materials.ofRegion(region) : materials.ofModel(material, { asset, id, node: nodes[0], isPiece, set: sets.ofImages({ images, textures }, material) }));
    }
    const crystals = asset?.model.crystals ?? [], crystalRow = crystals.length ? materials.rowOf({ roughness: 0.14, finish: 'crystal' }) : 0;
    const stamp = createHash('sha1').update(print).update(JSON.stringify([looks, crystalRow])).digest('hex');
    if (!store.get(`model/${id}`, stamp)) waiting.push({ id, name: id, stamp, file, looks, errors: entry.errors, height: asset?.scaleTo ? asset.size[2] : null, crystals, crystalRow });
  }
  const made = await shaped(waiting, threads, { handedAtOnce: true });
  made.forEach(({ box, rows, levels, solid }, k) => store.put(`model/${waiting[k].id}`, waiting[k].stamp, [...levels.map(({ bytes }) => bytes), ...(solid ? [solid] : [])], { box, rows,errors: levels.map(({ error }) => mended(error)), triangles: levels.map(({ triangles }) => triangles), isSolid: Boolean(solid) }));
  return waiting.length;
}

async function packPlace(place, entries, { models, materials, sets, listing, threads, folder }) {
  const started = performance.now(), effects = jsonAt(join(PROJECT.baked, 'places.json'))?.places ?? {};
  const ids = [...new Set(entries.filter(isProp).map(({ written }) => written.asset))].filter((id) => listing[id]).sort(), modelAt = new Map(ids.map((id, k) => [id, k])), modelling = packModels(ids, { store: models, materials, sets, listing, threads });
  modelling.catch(() => {});
  const { cells, problems } = await gatherCells(entries, place, { paths: PROJECT, materials, effects, drawnAsset: (id) => Boolean(listing[id]) });
  const gatheredAt = performance.now(), madeModels = await modelling, modelsAt = performance.now();
  const store = openStore(folder, 'cells'), waiting = [];
  for (const cell of cells) {
    cell.stamp = stampOf(code + LEVEL_ERRORS.join(), cell);
    if (!store.get(`shape/${cell.path}`, cell.stamp)) waiting.push({ name: cell.path, stamp: cell.stamp, parts: cell.parts, walls: cell.walls, crystals: cell.crystals, errors: LEVEL_ERRORS });
  }
  const weightOf = ({ parts }) => parts.reduce((sum, { indices }) => sum + indices.length, 0), weights = new Map(waiting.map((job) => [job, weightOf(job)]));
  waiting.sort((a, b) => weights.get(b) - weights.get(a));
  const made = await shaped(waiting, threads);
  made.forEach(({ box, rows, levels, blocks, solid, from }, k) => {
    const levelFacts = (list) => ({ errors: list.map(({ error }) => error), triangles: list.map(({ triangles }) => triangles) });
    store.put(`shape/${waiting[k].name}`, waiting[k].stamp, [...levels, ...blocks.flatMap((block) => block.levels)].map(({ bytes }) => bytes).concat(solid ? [solid] : []), { box, rows, ...levelFacts(levels), blocks: blocks.map((block) => ({ box: block.box, rows: block.rows, parts: block.parts, ...levelFacts(block.levels) })), from, isSolid: Boolean(solid) });
  });
  let blockAt = ids.length;
  await MeshoptEncoder.ready;
  const numbers = new Map(cells.map(({ path }, k) => [path, k]));
  const listed = cells.map((cell) => {
    const { ranges, facts } = store.get(`shape/${cell.path}`, cell.stamp), firstBlock = blockAt, pieces = encodePieces([...cell.pieces.map((piece) => ({ ...piece, model: modelAt.get(piece.asset) })), ...facts.blocks.map(() => ({ model: blockAt++, at: [0, 0, 0], turn: 0, scale: [1, 1, 1], node: NO_NODE }))], MeshoptEncoder), names = new TextEncoder().encode(JSON.stringify(cell.names)), print = createHash('sha1').update(pieces).update(names).digest('hex');
    const placed = store.get(`pieces/${cell.path}`, print) ?? store.put(`pieces/${cell.path}`, print, [pieces, names]);
    return { cell, facts, firstBlock, placed };
  });
  return { cells: listed, numbers, ids, store, problems, times: { gather: gatheredAt - started, models: modelsAt - gatheredAt, cells: performance.now() - modelsAt }, counts: { cells: waiting.length, models: madeModels } };
}

const unionOf = (boxes) => boxes.reduce((all, box) => all.map((v, k) => (k < 3 ? Math.min(v, box[k]) : Math.max(v, box[k]))));

function reachOf({ at, turn, scale }, box) {
  const angle = (-turn * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle), out = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let corner = 0; corner < 8; corner++) {
    const x = box[corner & 1 ? 3 : 0] * scale[0], h = box[corner & 2 ? 4 : 1] * scale[1], y = box[corner & 4 ? 5 : 2] * scale[2], point = [at[0] + x * cos + y * sin, at[1] + h, at[2] - x * sin + y * cos];
    point.forEach((v, k) => {
      out[k] = Math.min(out[k], v);
      out[k + 3] = Math.max(out[k + 3], v);
    });
  }
  return out;
}

function boxOf(cell, own, modelBox) {
  const boxes = [...(own ? [own] : []), ...cell.pieces.map((piece) => reachOf(piece, modelBox(piece.asset)))], whole = boxes.length ? unionOf(boxes) : [0, 0, 0, 0, 0, 0], { box, level } = (cell.kind === 'room' && cell.entry.written) || {};
  return (box ? [box[0], level, box[1], box[2], boxes.length ? whole[4] : level + 3, box[3]] : whole).map((v) => Number(v.toFixed(2)));
}

function listPlace(root, place) {
  const file = join(root, 'places.json'), places = Object.fromEntries(Object.entries(jsonAt(file) ?? {}).filter(([, entry]) => entry.place !== place.path));
  for (let node = place; node && (node === place || node.children.length === 1); node = node.parent) places[node.path] = { place: place.path, folder: folderOf(place.path) };
  writeAtomic(file, JSON.stringify(places, null, 1));
}

export async function packWorld(path, { threads = defaultJobs(), log = console.log, prepared = null } = {}) {
  const began = performance.now(), wanted = cleanPath(path), scene = onDisk(openScene(sceneIdOf(wanted))), place = scene.root && onDisk(nodeAt(scene, wanted));
  if (!place) throw new Error(`no node "${path}" in the scenes ${sceneIds().join(', ')}`);
  const entries = onDisk(subtree(scene, place)), root = join(PROJECT.out, 'world'), folder = join(root, folderOf(wanted)), listing = JSON.parse(readFileSync(join(PROJECT.baked, 'models.json'), 'utf8')).models;
  mkdirSync(folder, { recursive: true });
  const sets = openSets(PROJECT), materials = openMaterials(root, sets.notes), models = openStore(root, 'models');
  const packed = await packPlace(place, entries, { models, materials, sets, listing, threads, folder }), { store, ids, numbers } = packed, picturesAt = performance.now();
  const pictures = await picturesOf(materials.sets, sets.notes, { root, pack: 2, threads }), mirrorsAt = performance.now();
  await prepared;
  const mirrors = await mirrorsOf(place, packed.cells.map(({ cell }) => cell), store);
  const table = PROJECT.effects && join(PROJECT.effects, ...GRADE), graded = table && existsSync(table) ? readFileSync(table) : null, print = graded && createHash('sha1').update(graded).digest('hex');
  const grade = graded && (store.get('grade', print) ?? store.put('grade', print, [graded]));
  const modelFacts = ids.map((id) => models.at(`model/${id}`)), modelNumbers = new Map(ids.map((id, k) => [id, k])), boxes = packed.cells.map(({ cell, facts }) => boxOf(cell, facts.box, (asset) => modelFacts[modelNumbers.get(asset)].facts.box));
  const lightAt = performance.now(), lit = await packLight(packed.cells.map(({ cell }, k) => ({ path: cell.path, kind: cell.kind, box: boxes[k] })), { module: PROJECT.light, store, threads }), lightMs = performance.now() - lightAt;
  models.close({ forget: false });
  store.close();
  materials.save();
  const setsOf = (rows) => [...new Set(rows.map((row) => materials.rows[row][0]))].filter((set) => set >= 0).sort((a, b) => a - b);
  const modelPack = 0, cellPack = 1;
  const cells = packed.cells.map(({ cell, facts, firstBlock }, k) => {
    const { ranges } = store.at(`shape/${cell.path}`), placed = store.at(`pieces/${cell.path}`), mirror = mirrors.kept.get(cell.path), light = store.at(`light/${cell.path}`);
    return {
      path: cell.path, kind: cell.kind, box: boxes[k],
      openings: cell.openings.map(({ to, quad, box }) => ({ to: to === null ? OUTSIDE : numbers.get(to), quad, ...(box && { box }) })),
      levels: facts.errors.map((error, k) => [cellPack, ...ranges[k], error]),
      sets: setsOf(facts.rows),
      models: [...[...new Set(cell.pieces.map(({ asset }) => modelNumbers.get(asset)))].sort((a, b) => a - b), ...facts.blocks.map((_, n) => firstBlock + n)],
      pieces: { range: [cellPack, ...placed.ranges[0]], count: cell.pieces.length + facts.blocks.length }, names: [cellPack, ...placed.ranges[1]],
      solid: facts.isSolid ? [cellPack, ...ranges.at(-1)] : null,
      ...(light && { light: { range: [cellPack, ...light.ranges[0]], ...light.facts } }),
      ...(mirror && { mirror: { range: [cellPack, ...store.at(mirror.key).ranges[0]], low: mirror.low.map(rounded), high: mirror.high.map(rounded), eye: mirror.eye.map(rounded), ...(mirror.round && { round: true }) } }),
    };
  });
  const listedModels = ids.map((id) => {
    const { ranges, facts } = models.at(`model/${id}`);
    return { id, box: facts.box, sets: setsOf(facts.rows), levels: facts.errors.map((error, l) => [modelPack, ...ranges[l], error]), solid: facts.isSolid ? [modelPack, ...ranges.at(-1)] : null };
  });
  for (const { cell, facts } of packed.cells) {
    const { ranges } = store.at(`shape/${cell.path}`);
    let at = facts.errors.length;
    facts.blocks.forEach(({ box, rows, errors, parts }, n) => listedModels.push({ id: `${cell.path}#${n}`, box, sets: setsOf(rows), levels: errors.map((error) => [cellPack, ...ranges[at++], error]), solid: null, ...(parts && { parts }) }));
  }
  const tour = jsonAt(join(PROJECT.content, TOURS, `${folderOf(wanted)}.json`));
  const index = writeIndex({ packs: [relative(folder, join(root, models.pack)), store.pack, relative(folder, join(root, pictures.pack))], cells, models: listedModels, materials: materials.rows, sets: pictures.sets, ...(mirrors.facts && { mirrors: mirrors.facts }), ...(tour && { tour }), ...(grade && { grade: [cellPack, ...store.at('grade').ranges[0]] }) });
  const file = join(folder, 'index.json'), before = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (index !== before) writeAtomic(file, index);
  listPlace(root, place);
  const sum = (list) => list.reduce((all, value) => all + value, 0), megabytes = (bytes) => (bytes / 1e6).toFixed(1), levelSum = (list, k) => sum(list.map(({ levels }) => levels[Math.min(k, levels.length - 1)]?.[2] ?? 0));
  log(`${wanted}: ${cells.length} cells (${packed.counts.cells} made), ${ids.length} models (${packed.counts.models} made), ${sum(cells.map(({ pieces }) => pieces.count))} pieces, ${materials.rows.length} materials, ${materials.sets.length} sets, index ${(index.length / 1000).toFixed(0)} kB`);
  log(`  cells by level ${[0, 1, 2].map((k) => megabytes(levelSum(cells, k))).join(' / ')} MB, models ${[0, 1, 2].map((k) => megabytes(levelSum(listedModels.slice(0, ids.length), k))).join(' / ')} MB, triangles of the cells ${[0, 1, 2].map((k) => sum(packed.cells.map(({ facts }) => facts.triangles[Math.min(k, facts.triangles.length - 1)] ?? 0))).join(' / ')} from ${sum(packed.cells.map(({ facts }) => facts.from))}`);
  log(`  light ${megabytes(sum(cells.map(({ light }) => light?.range[2] ?? 0)))} MB (${lit} cells made), ${(lightMs / 1000).toFixed(1)} s`);
  log(`  gather ${(packed.times.gather / 1000).toFixed(1)} s, models ${(packed.times.models / 1000).toFixed(1)} s, cells ${(packed.times.cells / 1000).toFixed(1)} s, pictures ${((mirrorsAt - picturesAt) / 1000).toFixed(1)} s, in all ${((performance.now() - began) / 1000).toFixed(1)} s`);
  for (const problem of packed.problems.slice(0, 5)) log(`  ${problem}`);
  return index !== before;
}

function placesWithoutPacks() {
  const root = join(PROJECT.out, 'world'), places = jsonAt(join(root, 'places.json')) ?? {};
  return Object.keys(places).filter((path) => places[path].place === path && jsonAt(join(root, places[path].folder, 'index.json'))?.packs.some((pack) => !existsSync(join(root, places[path].folder, pack))));
}

export async function packWorlds(paths, options) {
  const failures = [], remade = [], packAll = async (list) => {
    for (const path of list) {
      try {
        if (await packWorld(path, options)) remade.push(path);
      } catch (error) {
        failures.push(`the pack of ${path}: ${error.message}`);
      }
    }
  };
  await packAll(paths);
  await packAll(placesWithoutPacks());
  const listing = jsonAt(join(PROJECT.baked, 'textures.json'));
  if (listing && !failures.length) tidyPictures(listing);
  return { failures, remade, said: paths.length ? `${remade.length} of ${paths.length} places packed again` : '' };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { args, jobs } = readCommand({
    name: 'world',
    usage: 'usage: studio world [<place>...] [--jobs <n>]\n  packs places for the scene page (default those `packed` names in studio.config.mjs), only what changed, into <out>/world/',
    flags: [jobsFlag()],
    args: true,
  }), { failures } = await packWorlds(args.length ? args : PROJECT.config.packed, { threads: jobs ?? defaultJobs() });
  for (const failure of failures) console.error(failure);
  if (failures.length) process.exit(1);
}
