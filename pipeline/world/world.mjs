import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';
import { PROJECT } from '../../config.mjs';
import { flag, readCommand } from '../../tools/cli.mjs';
import { writeAtomic } from '../../tools/atomic.mjs';
import { checkoutFile } from '../../tools/files.mjs';
import { FINISHES, MATERIAL_COLUMNS, OUTSIDE, encodePieces, writeIndex, writeShared } from '../../engine/world/format.js';
import { assetAt } from '../../engine/catalogue/files.mjs';
import { onDisk, sceneIds } from '../../engine/scene/disk.mjs';
import { cleanPath, isProp, nodeAt, openScene, sceneIdOf, subtree } from '../../engine/scene/nodes.js';
import { geometryOnDisk } from '../../engine/scene/places.mjs';
import { threadPool } from '../../tools/threads.mjs';
import { defaultJobs, jobsFlag } from '../bake/pool.mjs';
import { gatherCells, stampOf, tileOf } from './cells.mjs';
import { FAR, farLooks, farSources } from './far.mjs';
import { openGlb } from './glb.mjs';
import { packLight } from './light.mjs';
import { daylightOf, lookOf } from './daylight.mjs';
import { openMaterials } from './materials.mjs';
import { picturesOf, smallPictures, tidyPictures } from './pictures.mjs';
import { mirrorsOf } from './mirrors.mjs';
import { openSets } from './sets.mjs';
import { SHAPES } from './shapes.mjs';
import { openStore } from './store.mjs';
import { WALLS_ERROR, WAYS_CODE, WAYS_FILE, wallsOf } from './ways.mjs';

const LEVEL_ERRORS = [0.002, 0.02, 0.08, 0.2, 0.35];
const CODE = ['shapes.mjs', 'thinning.mjs', 'outline.mjs', 'glb.mjs', '../../engine/world/format.js'];
const NO_NODE = 65535;
const SHARED = 'shared.json';
const TOURS = 'tours';
const DIGITS = 4;
const rounded = (value) => Number(value.toFixed(3));
const SHORT = 12;
const SOON = Infinity;
const AT_ONCE = 3;

const printOf = (files) => createHash('sha1').update(files.map((file) => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\0')).digest('hex').slice(0, SHORT);
const code = printOf(CODE), farCode = printOf(['far.mjs']);
const mended = (value) => Number(value.toPrecision(DIGITS));
const jsonAt = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);

export const folderOf = (path) => path.split('/').join('_');

async function shaped(pool, job, weight) {
  try {
    return await pool.run(SHAPES, 'packShape', job, { weight });
  } catch (error) {
    throw new Error(`${job.name}: ${error.message}`);
  }
}

async function packModel(job, { store, pool }) {
  const { box, rows, levels, solid } = await shaped(pool, job, SOON);
  store.put(`model/${job.id}`, job.stamp, [...levels.map(({ bytes }) => bytes), ...(solid ? [solid] : [])], { box, rows, errors: levels.map(({ error }) => mended(error)), triangles: levels.map(({ triangles }) => triangles), isSolid: Boolean(solid) });
}

async function packCell(job, weight, { store, pool }) {
  const { box, rows, levels, blocks, solid, from } = await shaped(pool, job, weight), levelFacts = (list) => ({ errors: list.map(({ error }) => error), triangles: list.map(({ triangles }) => triangles) });
  store.put(`shape/${job.name}`, job.stamp, [...levels, ...blocks.flatMap((block) => block.levels)].map(({ bytes }) => bytes).concat(solid ? [solid] : []), { box, rows, ...levelFacts(levels), blocks: blocks.map((block) => ({ box: block.box, rows: block.rows, parts: block.parts, ...levelFacts(block.levels) })), from, isSolid: Boolean(solid) });
}

function modelsWaiting(ids, { models: store, materials, sets, listing, making }) {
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
    if (!making.has(id) && !store.get(`model/${id}`, stamp)) waiting.push({ id, name: id, stamp, file, looks, errors: entry.errors, height: asset?.scaleTo ? asset.size[2] : null, crystals, crystalRow });
  }
  return waiting;
}

function panesOf(parts, materials) {
  const at = (row, name) => materials.rows[row][MATERIAL_COLUMNS.indexOf(name)], rows = [...new Set(parts.filter(({ program }) => program === 'glass').flatMap(({ row }) => (typeof row === 'number' ? [row] : [...new Set(row)])))];
  return Object.fromEntries(rows.filter((row) => FINISHES[at(row, 'finish')] === 'plain').map((row) => [row, materials.rowOf({ tint: ['tintR', 'tintG', 'tintB'].map((name) => at(row, name)), roughness: at(row, 'roughness'), metalness: at(row, 'metalness'), opacity: at(row, 'opacity'), finish: 'clear' })]));
}

const handled = (promise) => {
  promise.catch(() => {});
  return promise;
};

async function gatherPlace(path, work) {
  const began = performance.now(), wanted = cleanPath(path), scene = onDisk(openScene(sceneIdOf(wanted))), place = scene.root && onDisk(nodeAt(scene, wanted));
  if (!place) throw new Error(`no node "${path}" in the scenes ${sceneIds().join(', ')}`);
  const { models, materials, listing, effects, making, pool } = work, entries = onDisk(subtree(scene, place)), folder = join(work.root, folderOf(wanted)), ids = [...new Set(entries.filter(isProp).map(({ written }) => written.asset))].filter((id) => listing[id]).sort();
  mkdirSync(folder, { recursive: true });
  const waiting = modelsWaiting(ids, work);
  for (const job of waiting) making.set(job.id, handled(packModel(job, { store: models, pool })));
  const { cells, problems } = await gatherCells(entries, place, { paths: PROJECT, materials, effects, drawnAsset: (id) => Boolean(listing[id]) });
  const store = openStore(folder, 'cells'), packing = [];
  for (const cell of cells) {
    cell.stamp = stampOf(code + LEVEL_ERRORS.join(), cell);
    const { parts, walls, crystals } = cell;
    if (!store.get(`shape/${cell.path}`, cell.stamp)) packing.push(packCell({ name: cell.path, stamp: cell.stamp, parts, walls, crystals, errors: LEVEL_ERRORS, panes: panesOf(parts, materials) }, parts.reduce((sum, { indices }) => sum + indices.length, 0), { store, pool }));
    for (const field of ['parts', 'walls', 'crystals']) delete cell[field];
  }
  const shapes = handled(Promise.all([...packing, ...ids.map((id) => making.get(id))]));
  return { place, folder, ids, cells, problems, store, shapes, counts: { cells: packing.length, models: waiting.length }, gather: performance.now() - began };
}

async function finishPlace(gathered, { models, pool, prepared, materials, sets }) {
  const { place, ids, cells, store } = gathered, modelAt = new Map(ids.map((id, k) => [id, k]));
  await gathered.shapes;
  const standing = await roomsOpened(place, cells, { models, store, pool });
  let blockAt = ids.length;
  await MeshoptEncoder.ready;
  const numbers = new Map(cells.map(({ path }, k) => [path, k]));
  const listed = cells.map((cell) => {
    const { ranges, facts } = store.get(`shape/${cell.path}`, cell.stamp), firstBlock = blockAt, pieces = encodePieces([...cell.pieces.map((piece) => ({ ...piece, model: modelAt.get(piece.asset) })), ...facts.blocks.map(() => ({ model: blockAt++, at: [0, 0, 0], turn: 0, scale: [1, 1, 1], node: NO_NODE }))], MeshoptEncoder), names = new TextEncoder().encode(JSON.stringify(cell.names)), print = createHash('sha1').update(pieces).update(names).digest('hex');
    const placed = store.get(`pieces/${cell.path}`, print) ?? store.put(`pieces/${cell.path}`, print, [pieces, names]);
    return { cell, facts, firstBlock, placed };
  });
  const boxes = listed.map(({ cell, facts }) => boxOf(cell, facts.box, (asset) => models.at(`model/${asset}`).facts.box)), openings = await openWays({ cells: listed, numbers }, boxes, { store, pool });
  await prepared;
  const mirrors = await mirrorsOf(place, cells, store), lit = await packLight(cells.map(({ path, kind }, k) => ({ path, kind, box: boxes[k] })), { module: PROJECT.light, store, pool });
  const { grade } = daylightOf(PROJECT.daylight), graded = grade ? readFileSync(checkoutFile(grade)) : null, print = graded && createHash('sha1').update(graded).digest('hex');
  const hasGrade = Boolean(graded && (store.get('grade', print) ?? store.put('grade', print, [graded]))), far = await farBlocks(listed, { store, models, pool, materials, sets });
  store.close();
  return { ...gathered, cells: listed, far, boxes, openings, mirrors, hasGrade, counts: { ...gathered.counts, open: standing.length, lit } };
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

const wallsLevel = (errors) => Math.max(0, errors.findLastIndex((error) => error <= WALLS_ERROR));

function wallsIn({ path }, { errors, blocks }, store, programs) {
  let at = errors.length;
  const levels = errors.length ? [wallsLevel(errors)] : [];
  for (const block of blocks) {
    if (!block.parts && block.errors.length) levels.push(at + wallsLevel(block.errors));
    at += block.errors.length;
  }
  return levels.map((level) => wallsOf(store.read(`shape/${path}`, level), programs));
}

const HIGH = 0.9;
const tileAt = (path) => path.split('/').at(-1).split(',').map(Number);

async function roomsOpened(place, cells, { models, store, pool }) {
  const boxes = new Map(), boxFor = (asset) => boxes.get(asset) ?? boxes.set(asset, models.at(`model/${asset}`).facts.box).get(asset), grounds = cells.filter(({ kind }) => kind === 'ground').map((cell) => ({ cell, tile: tileAt(cell.path) }));
  const groundOf = ([x, , y]) => {
    const [i, j] = tileAt(tileOf(place.path, x, y)), far = ({ tile }) => Math.hypot(tile[0] - i, tile[1] - j);
    return grounds.reduce((best, one) => (best && far(best) <= far(one) ? best : one), null)?.cell;
  };
  const asked = cells.flatMap((cell) => (cell.kind === 'room' ? cell.pieces.flatMap((piece) => {
    const reach = reachOf(piece, boxFor(piece.asset)), ground = groundOf(piece.at);
    return ground ? [{ cell, piece, ground, points: [0.5, HIGH].map((share) => [0, 1, 2].map((a) => reach[a] + (reach[a + 3] - reach[a]) * (a === 1 ? share : 0.5))) }] : [];
  }) : []));
  const print = createHash('sha1').update(WAYS_CODE).update(JSON.stringify([cells.map(({ path, stamp }) => [path, stamp]), asked.map(({ points }) => points)])).digest('hex');
  const standing = async () => (await pool.run(WAYS_FILE, 'inTheOpen', { asked: asked.map(({ points }) => points), meshes: cells.flatMap((cell, k) => wallsIn(cell, store.at(`shape/${cell.path}`).facts, store, ['surface', 'glass']).map((corners) => ({ cell: k, corners }))) }, { weight: SOON })).flatMap((isOpen, k) => (isOpen ? [k] : []));
  const open = store.get('open', print)?.facts ?? store.put('open', print, [], await standing()).facts;
  const moved = new Set(open.map((k) => asked[k].piece));
  for (const k of open) {
    const { cell, piece, ground } = asked[k];
    ground.pieces.push({ ...piece, node: ground.names.length });
    ground.names.push(cell.names[piece.node]);
  }
  for (const cell of cells) cell.pieces = cell.pieces.filter((piece) => !moved.has(piece));
  return open.map((k) => `${asked[k].piece.asset} of ${asked[k].cell.path}`);
}

async function openWays(packed, boxes, { store, pool }) {
  const cells = packed.cells.map(({ cell }, k) => ({ kind: cell.kind, box: boxes[k], openings: cell.openings.map(({ to, quad, box, isRoof }) => ({ to: to === null ? OUTSIDE : packed.numbers.get(to), quad, ...(box && { box }), ...(isRoof && { top: boxes[k][4] }) })) }));
  const print = createHash('sha1').update(WAYS_CODE).update(JSON.stringify([cells, packed.cells.map(({ cell }) => cell.stamp)])).digest('hex'), kept = store.get('ways', print);
  if (kept) return kept.facts;
  const meshes = packed.cells.flatMap(({ cell, facts }, k) => wallsIn(cell, facts, store).map((corners) => ({ cell: k, corners })));
  return store.put('ways', print, [], (await pool.run(WAYS_FILE, 'waysThrough', { cells, meshes }, { weight: SOON })).map((found, k) => [...cells[k].openings, ...found])).facts;
}

async function farBlocks(cells, { store, models, pool, materials, sets }) {
  const sources = farSources(cells, models), stores = { cells: store, models }, stamps = [...new Set(sources.map(({ store: held, key }) => `${key}|${stores[held].at(key).stamp}`))];
  const used = [...new Set(sources.filter(({ place }) => place).flatMap(({ key }) => models.at(key).facts.rows))].sort((a, b) => a - b), looks = farLooks(materials, used);
  const print = createHash('sha1').update(farCode).update(JSON.stringify([sources, stamps, looks])).digest('hex'), kept = store.get('far', print);
  if (!kept) {
    const numbers = [...new Set(used.map((row) => materials.rows[row][0]))].filter((set) => set >= 0);
    looks.rows = materials.rows;
    looks.pictures = await smallPictures(numbers.map((set) => [set, sets.notes.get(materials.sets[set])]));
    const read = new Map(), bytesOf = (held, key, level) => read.get(`${key}/${level}`) ?? read.set(`${key}/${level}`, stores[held].read(key, level)).get(`${key}/${level}`);
    const made = await pool.run(FAR, 'packFar', { looks, sources: sources.map(({ store: held, key, level, leaves, levels = [], long, isSmall, place }) => ({ long, isSmall, bytes: bytesOf(held, key, level), leaves: leaves.map((one) => bytesOf(held, key, one)), levels: levels.map((one) => bytesOf(held, key, one)), place })) }, { weight: SOON });
    made.parts.forEach((levels, k) => store.put(`far/${k}`, print, levels.map(({ bytes }) => bytes), { box: levels[0].box, rows: levels[0].rows, errors: levels.map(({ error }) => error), triangles: levels.map(({ triangles }) => triangles) }));
    store.put('far', print, [], { count: made.parts.length });
  }
  return Array.from({ length: store.at('far').facts.count }, (_, k) => ({ key: `far/${k}`, facts: store.get(`far/${k}`, print).facts }));
}

function writeChanged(file, text) {
  const isNew = !existsSync(file) || readFileSync(file, 'utf8') !== text;
  if (isNew) writeAtomic(file, text);
  return isNew;
}

const listOf = () => join(PROJECT.out, 'world', 'places.json');

function listPlaces(added, { only = false } = {}) {
  const before = jsonAt(listOf()) ?? {}, places = { ...(only ? {} : before), ...Object.fromEntries(added.map((path) => [path, folderOf(path)])) };
  writeChanged(listOf(), JSON.stringify(places, null, 1));
  if (only) for (const path of Object.keys(before)) if (!places[path]) rmSync(join(PROJECT.out, 'world', folderOf(path)), { recursive: true, force: true });
}

async function placesIn(node) {
  if (isProp(node)) return [];
  if (node.kind === 'place' || node.children.some(isProp) || (await geometryOnDisk(node)).length) return [node.path];
  return (await Promise.all(node.children.map(placesIn))).flat();
}

const everyPlace = async () => (await Promise.all(sceneIds().map((id) => {
  const scene = onDisk(openScene(id));
  onDisk(subtree(scene, scene.root));
  return placesIn(scene.root);
}))).flat();

async function writePlace(packed, { root, models, materials }, log) {
  const { place, folder, ids, store, far, boxes, openings, mirrors, hasGrade } = packed, modelNumbers = new Map(ids.map((id, k) => [id, k]));
  const setsOf = (rows) => [...new Set(rows.map((row) => materials.rows[row][0]))].filter((set) => set >= 0).sort((a, b) => a - b);
  const modelPack = 0, cellPack = 1;
  const cells = packed.cells.map(({ cell, facts, firstBlock }, k) => {
    const { ranges } = store.at(`shape/${cell.path}`), placed = store.at(`pieces/${cell.path}`), mirror = mirrors.kept.get(cell.path), light = store.at(`light/${cell.path}`);
    return {
      path: cell.path, kind: cell.kind, box: boxes[k],
      openings: openings[k],
      levels: facts.errors.map((error, k) => [cellPack, ...ranges[k], error]),
      sets: setsOf(facts.rows),
      models: [...[...new Set(cell.pieces.map(({ asset }) => modelNumbers.get(asset)))].sort((a, b) => a - b), ...facts.blocks.map((_, n) => firstBlock + n)],
      pieces: { range: [cellPack, ...placed.ranges[0]], count: cell.pieces.length + facts.blocks.length }, names: [cellPack, ...placed.ranges[1]],
      solid: facts.isSolid ? [cellPack, ...ranges.at(-1)] : null,
      ...(light && { light: { range: [cellPack, ...light.ranges[0]], ...light.facts } }),
      ...(mirror && { mirror: { range: [cellPack, ...store.at(mirror.key).ranges[0]], low: mirror.low.map(rounded), high: mirror.high.map(rounded), eye: mirror.eye.map(rounded), ...(mirror.round && { round: true }) } }),
    };
  });
  far.forEach(({ key, facts: { box, rows, errors } }, k) => {
    const { ranges } = store.at(key);
    cells.push({ path: `${place.path}#${k}`, kind: 'far', box, openings: [], levels: errors.map((error, l) => [cellPack, ...ranges[l], error]), sets: setsOf(rows), models: [], pieces: { range: [cellPack, 0, 0], count: 0 }, names: [cellPack, 0, 0], solid: null });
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
  const tour = jsonAt(join(PROJECT.content, TOURS, `${folderOf(place.path)}.json`));
  const index = writeIndex({ packs: [relative(folder, join(root, models.pack)), store.pack], cells, models: listedModels, look: await lookOf(place.path, { module: PROJECT.light, daylight: PROJECT.daylight }), ...(mirrors.facts && { mirrors: mirrors.facts }), ...(tour && { tour }), ...(hasGrade && { grade: [cellPack, ...store.at('grade').ranges[0]] }) });
  const isNew = writeChanged(join(folder, 'index.json'), index);
  const sum = (list) => list.reduce((all, value) => all + value, 0), megabytes = (bytes) => (bytes / 1e6).toFixed(1), levelSum = (list, k) => sum(list.map(({ levels }) => levels[Math.min(k, levels.length - 1)]?.[2] ?? 0));
  log(`${place.path}: ${cells.length} cells (${packed.counts.cells} made), ${ids.length} models (${packed.counts.models} made), ${sum(cells.map(({ pieces }) => pieces.count))} pieces, ${materials.rows.length} materials, ${materials.sets.length} sets, index ${(index.length / 1000).toFixed(0)} kB`);
  log(`  cells by level ${[0, 1, 2].map((k) => megabytes(levelSum(cells, k))).join(' / ')} MB, models ${[0, 1, 2].map((k) => megabytes(levelSum(listedModels.slice(0, ids.length), k))).join(' / ')} MB, triangles of the cells ${[0, 1, 2].map((k) => sum(packed.cells.map(({ facts }) => facts.triangles[Math.min(k, facts.triangles.length - 1)] ?? 0))).join(' / ')} from ${sum(packed.cells.map(({ facts }) => facts.from))}`);
  log(`  far ${far.map(({ facts }) => facts.triangles.join('/')).join(', ')} triangles, light ${megabytes(sum(cells.map(({ light }) => light?.range[2] ?? 0)))} MB (${packed.counts.lit} cells made), ${packed.counts.open} pieces of rooms stand outside, gathered in ${(packed.gather / 1000).toFixed(1)} s`);
  for (const problem of packed.problems.slice(0, 5)) log(`  ${problem}`);
  return isNew;
}

function placesWithoutPacks() {
  const root = join(PROJECT.out, 'world'), places = jsonAt(join(root, 'places.json')) ?? {};
  return Object.keys(places).filter((path) => jsonAt(join(root, places[path], 'index.json'))?.packs.some((pack) => !existsSync(join(root, places[path], pack))));
}

async function packPlaces(paths, { threads, log, prepared, failures, remade }) {
  const root = join(PROJECT.out, 'world'), sets = openSets(PROJECT), materials = openMaterials(root, sets.notes), models = openStore(root, 'models'), pool = threadPool(threads);
  const work = { root, sets, materials, models, pool, prepared, making: new Map(), listing: jsonAt(join(PROJECT.baked, 'models.json')).models, effects: jsonAt(join(PROJECT.baked, 'places.json'))?.places ?? {} };
  const shaping = new Set(), finishing = new Map(), fails = (path, error) => { failures.push(`the pack of ${path}: ${error.message}`); };
  try {
    for (const path of paths) {
      while (shaping.size >= AT_ONCE) await Promise.race(shaping);
      try {
        const gathered = await gatherPlace(path, work), shaped = gathered.shapes.catch(() => {}).then(() => shaping.delete(shaped));
        shaping.add(shaped);
        finishing.set(path, handled(finishPlace(gathered, work)));
      } catch (error) {
        fails(path, error);
      }
    }
    const pictures = await picturesOf(materials.sets, sets.notes, { root, pack: 0, threads }), packed = new Map();
    for (const [path, finished] of finishing) await finished.then((place) => packed.set(path, place), (error) => fails(path, error));
    models.close({ forget: false });
    materials.save();
    writeChanged(join(root, SHARED), writeShared({ packs: [pictures.pack], materials: materials.rows, sets: pictures.sets }));
    for (const [path, place] of packed) if (await writePlace(place, work, log)) remade.push(path);
  } finally {
    await pool.close();
  }
}

export async function packWorlds(asked, { threads = defaultJobs(), log = console.log, prepared = null } = {}) {
  const paths = asked ?? await everyPlace(), failures = [], remade = [], packAll = async (list) => {
    if (list.length) await packPlaces(list, { threads, log, prepared, failures, remade });
  };
  await packAll(paths);
  listPlaces(paths, { only: !asked });
  await packAll(placesWithoutPacks());
  const listing = jsonAt(join(PROJECT.baked, 'textures.json'));
  if (listing && !failures.length) tidyPictures(listing);
  return { failures, remade, said: paths.length ? `${remade.length} of ${paths.length} places packed again` : '' };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { args, jobs } = readCommand({
    name: 'world',
    usage: 'usage: studio world [<place>...] [--jobs <n>]\n  packs places for the scene page (default every place of every scene), only what changed, into <out>/world/',
    flags: [jobsFlag()],
    args: true,
  }), { failures } = await packWorlds(args.length ? args.map(cleanPath) : null, { threads: jobs ?? defaultJobs() });
  for (const failure of failures) console.error(failure);
  if (failures.length) process.exit(1);
}
