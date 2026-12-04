import { Box3, Sphere, Vector3 } from 'three';
import { openBakeHead } from './baked.js';
import { placeMeshes } from './placemesh.js';
import { plug, ranked } from '../render/frame.js';
import { arrivedLate, drawnAfter, timed } from '../shared/shot.js';

const HERE = import.meta.url;

const SLICE_MS = 12;
const AHEAD_M = 60;
const FREED_BEYOND_M = 140;
const FETCHES_AT_ONCE = 3;
const CELLS_A_FETCH = 6;

const sources = new Map();
const built = new Map();
const queued = new Set();
const unseen = new Set();
const heaps = new Set();
const landed = [];
const placed = new Sphere();
let wanted = [];
let bound = null;
let fetching = 0;
let sight = null;
let everything = false;

const cellKey = (cell) => cell?.join(',') ?? '';
const pause = () => new Promise((resolve) => setTimeout(resolve));
const beyond = ({ reach, load: { drawnWithin } }) => (Number.isFinite(drawnWithin) ? reach - drawnWithin : reach);
const inSight = ({ reach, load: { drawnWithin } }) => reach <= drawnWithin;

function freeCell(cell) {
  queued.delete(cell);
  unseen.delete(cell);
  for (const mesh of cell.meshes) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  Object.assign(cell, { meshes: [], state: 'far', job: null, drawn: false });
}

function release(load) {
  load.cancelled = true;
  for (const cell of load.cells.values()) freeCell(cell);
  settleSight();
}

function planOf(effect, source) {
  const { parent } = sources.get(source), listing = source.effects[effect.id];
  parent.updateWorldMatrix(true, false);
  if (!listing.cells) console.warn(`no cells listed for ${effect.id} in ${source.id}: run "studio bake".`);
  const load = { effect, source, listing, within: Infinity, drawnWithin: Infinity, head: null, whole: null, cancelled: false, cells: new Map() };
  for (const { cell, sphere: [x, y, z, r] } of listing.cells ?? []) {
    const sphere = new Sphere(new Vector3(x, y, z), r).applyMatrix4(parent.matrixWorld);
    load.cells.set(cellKey(cell), { load, key: cellKey(cell), sphere, reach: Infinity, state: 'far', job: null, meshes: [], drawn: false });
  }
  return load;
}

async function bytesOf(load, from, to) {
  if (load.whole) return { buffer: load.whole, at: 0 };
  const response = await fetch(new URL(`./baked/${load.listing.file}.bin`, HERE), { headers: { Range: `bytes=${from}-${to - 1}` } });
  if (!response.ok) {
    response.body?.cancel();
    throw new Error(`${load.listing.file}: HTTP ${response.status}`);
  }
  const partial = response.status === 206, ranged = Number(response.headers.get('Content-Range')?.split('/')[1]);
  if (partial && ranged !== load.listing.bytes) {
    response.body?.cancel();
    throw new Error(`${load.listing.file}: ${ranged} bytes, the place's bake lists ${load.listing.bytes}`);
  }
  const buffer = await response.arrayBuffer();
  if (!partial && buffer.byteLength !== load.listing.bytes) throw new Error(`${load.listing.file}: ${buffer.byteLength} bytes, the place's bake lists ${load.listing.bytes}`);
  if (partial) return { buffer, at: from };
  load.whole = buffer;
  return { buffer, at: 0 };
}

function headOf(load) {
  load.head ??= bytesOf(load, 0, load.listing.head).then(({ buffer }) => {
    const bake = openBakeHead(buffer), layersOf = new Map();
    bake.layers.forEach(({ cell }, k) => layersOf.set(cellKey(cell), [...(layersOf.get(cellKey(cell)) ?? []), k]));
    return { ...bake, layersOf, end: (k) => (k + 1 < bake.count ? bake.start + bake.layers[k + 1].position : load.listing.bytes) };
  });
  return load.head;
}

function runsOf(layers) {
  const runs = [];
  for (const k of layers) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1] === k - 1) run.push(k);
    else runs.push([k]);
  }
  return runs;
}

async function fetchCells(load, cells, job) {
  const bake = await headOf(load);
  const { source } = load, { parent } = sources.get(source);
  const layers = cells.flatMap((cell) => bake.layersOf.get(cell.key) ?? []).sort((a, b) => a - b);
  let slice = performance.now();
  for (const run of runsOf(layers)) {
    if (load.cancelled || cells.every((cell) => cell.job !== job)) return;
    const { buffer, at } = await bytesOf(load, bake.start + bake.layers[run[0]].position, bake.end(run[run.length - 1]));
    for (const k of run) {
      const cell = load.cells.get(cellKey(bake.layers[k].cell));
      if (load.cancelled) return;
      if (cell.job !== job) continue;
      const layer = bake.layer(k, buffer, at);
      const [mesh] = placeMeshes([layer], source.surfaces, { ground: source.ground });
      ranked(mesh, `2|${load.effect.id}|${source.id}|${k}`);
      ranked(mesh.material, `2|${load.effect.id}`);
      mesh.visible = false;
      parent.add(mesh);
      cell.meshes.push(mesh);
      if (performance.now() - slice > SLICE_MS) {
        await pause();
        slice = performance.now();
      }
    }
  }
}

function land(cells, job, failed) {
  const arrived = cells.filter((cell) => cell.job === job);
  for (const cell of arrived) {
    if (failed) freeCell(cell);
    Object.assign(cell, { state: failed ? 'failed' : 'built', job: null });
    unseen.delete(cell);
  }
  for (const cell of arrived) arrivedLate(inSight(cell) ? 'fx cell in sight' : 'fx cell ahead');
  if (!failed) landed.push(...arrived.flatMap((cell) => cell.meshes));
  settleSight();
  if (!sight) landed.length = 0;
  if (!sight && arrived.some(inSight)) bound?.invalidate();
}

function pump() {
  while (fetching < FETCHES_AT_ONCE && queued.size) {
    const nearest = [...queued].reduce((a, b) => (beyond(b) < beyond(a) ? b : a)), { load } = nearest;
    if (unseen.size && !inSight(nearest)) return;
    const cells = [...queued].filter((cell) => cell.load === load && (!unseen.size || inSight(cell))).sort((a, b) => beyond(a) - beyond(b)).slice(0, CELLS_A_FETCH);
    const job = {};
    for (const cell of cells) {
      queued.delete(cell);
      Object.assign(cell, { state: 'loading', job });
    }
    fetching++;
    timed(`fx ${load.effect.id}`, () => fetchCells(load, cells, job))
      .then(() => false, (error) => {
        console.warn(`no geometry for ${load.effect.id} in ${load.source.id}: run "studio bake"; the flat layer stays.`, error);
        return true;
      })
      .then((failed) => {
        fetching--;
        land(cells, job, failed);
        pump();
      });
  }
}

function holdSight() {
  if (!unseen.size || sight) return;
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  sight = { promise, resolve };
  drawnAfter(promise);
}

function settleSight() {
  if (unseen.size || !sight) return;
  sight.resolve();
  sight = null;
  bound?.restate(landed.splice(0));
}

const eye = new Vector3();
const reachOf = (sphere) => Math.max(0, eye.distanceTo(sphere.center) - sphere.radius);

function followHeaps() {
  for (const heap of heaps) {
    const { holder } = heap;
    const want = wanted.find(({ effect }) => effect.id === heap.effectId);
    if (want && !heap.built) {
      heap.built = timed(`fx ${heap.effectId}`, heap.build).then((meshes) => {
        meshes.forEach((mesh, k) => {
          ranked(mesh, `3|${heap.effectId}|${holder.name}|${k}`);
          ranked(mesh.material, `2|${heap.effectId}`);
        });
        if (!meshes.length) return;
        holder.add(...meshes);
        arrivedLate('fx heap');
        const box = new Box3();
        for (const { geometry } of meshes) {
          geometry.computeBoundingBox();
          box.union(geometry.boundingBox);
        }
        heap.sphere = box.getBoundingSphere(new Sphere());
        bound?.invalidate();
      }, (error) => console.warn(`no ${heap.effectId} at ${holder.name}`, error));
      drawnAfter(heap.built);
    }
    const within = everything ? Infinity : want?.values.within ?? Infinity;
    if (!want || !heap.sphere) holder.visible = false;
    else {
      holder.updateWorldMatrix(true, false);
      holder.visible = reachOf(placed.copy(heap.sphere).applyMatrix4(holder.matrixWorld)) <= within;
    }
  }
}

function follow(camera) {
  camera.getWorldPosition(eye);
  followHeaps();
  if (!sources.size) return;
  for (const { effect } of wanted) {
    for (const load of built.get(effect.id)?.values() ?? []) {
      const within = everything ? Infinity : load.within;
      load.drawnWithin = within;
      for (const cell of load.cells.values()) {
        cell.reach = reachOf(cell.sphere);
        if (cell.state === 'far' && cell.reach <= within + AHEAD_M) {
          cell.state = 'queued';
          queued.add(cell);
        } else if (cell.state !== 'far' && cell.reach > within + FREED_BEYOND_M) freeCell(cell);
        const seen = inSight(cell);
        if (seen && !['built', 'failed'].includes(cell.state)) unseen.add(cell);
        else unseen.delete(cell);
        cell.drawn = seen && cell.state === 'built';
        for (const mesh of cell.meshes) mesh.visible = cell.drawn;
      }
    }
  }
  for (const [source, { replaceable }] of sources) {
    for (const [kind, cells] of replaceable) {
      const replacers = wanted.filter(({ effect }) => effect.hides.includes(kind)).map(({ effect }) => built.get(effect.id)?.get(source));
      for (const [key, meshes] of cells) {
        const hidden = replacers.some((load) => load?.cells.get(key)?.drawn);
        for (const mesh of meshes) mesh.visible = !hidden;
      }
    }
  }
  holdSight();
  settleSight();
  pump();
}

export function showGeometry(effects, view, { far = false } = {}) {
  bound = view ?? bound;
  everything = far;
  wanted = effects.filter(({ on }) => on);
  for (const { effect, on, values } of effects) {
    if (!built.has(effect.id)) built.set(effect.id, new Map());
    const loads = built.get(effect.id);
    for (const source of sources.keys()) {
      if (!source.effects?.[effect.id]) continue;
      if (on && !loads.has(source)) loads.set(source, planOf(effect, source));
      if (on) loads.get(source).within = values.within ?? Infinity;
      if (!on && loads.has(source)) {
        release(loads.get(source));
        loads.delete(source);
      }
    }
  }
  if (bound?.camera) follow(bound.camera);
  bound?.invalidate();
  return sight?.promise ?? Promise.resolve();
}

plug('scene', { pick: ({ camera }) => follow(camera) });
