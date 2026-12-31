import { chainScene, useSurfaceEffects } from '../scene/surfacechain.js';
import { showGeometry } from '../scene/fxgeometry.js';
import { onPlaceData, placeDataNamed } from '../scene/places.js';
import { problem } from '../shared/problems.js';
import { drawnAfter } from '../shared/shot.js';
import PROJECT_CODE from 'virtual:studio-lazy/{effects}/*.js';
import { DEFAULT_ON, FEATURES, PROJECT_SOURCE, adoptFeature, besideRender, drawnOf, everyday, feature, pickFeatures, shortestWords, wordsOf } from './features.js';
import { baselineSwitches, drawn, liveSwitches } from './switches.js';
import { plug, plugsFor, usePictures } from './frame.js';

const STUDIO_CODE = import.meta.glob('../scene/fx/*.js', { import: 'default' });
const valuesOf = (params = {}) => Object.fromEntries(Object.entries(params).map(([name, spec]) => [name, spec.value]));
const codeOf = (f) => (f.codeSource === PROJECT_SOURCE ? PROJECT_CODE[f.codeFile] : STUDIO_CODE[besideRender(f.codeFile)]);

const importerOf = new Map();
for (const each of FEATURES.filter((f) => f.effect)) {
  const found = codeOf(each);
  if (found) importerOf.set(each.id, found);
  else console.warn(`${each.file}: no ${each.id}.js beside it; left out`);
}
const code = new Map();
const provided = [];
const state = { on: new Set(DEFAULT_ON), asked: new Set(), drawn: new Set(DEFAULT_ON), show: new Set(), far: false, values: new Map(FEATURES.map((f) => [f.id, valuesOf(f.params)])) };
const listeners = new Set();
let view = null;
const lights = new Map();
const loads = new Map();
let loading = null;
let geometry = Promise.resolve();
let reading = Promise.resolve();
let dataStamp = 0;

const running = (f) => importerOf.has(f.id) || provided.includes(f.id);
const ofFamily = (family) => FEATURES.filter((f) => f.effect && f.family === family && importerOf.has(f.id));
const builtInTheBake = (f) => f.family === 'geometry';
const surfaceIds = () => ofFamily('surface').map((f) => f.id);

function chosenShow(words) {
  const picked = new Set();
  for (const word of wordsOf(words)) {
    if (word === 'all') surfaceIds().filter((id) => everyday(feature(id))).forEach((id) => picked.add(id));
    else if (word === 'none') picked.clear();
    else if (word.startsWith('-')) picked.delete(word.slice(1));
    else if (surfaceIds().includes(word)) picked.add(word);
    else console.warn(`show: no surface effect ${word}: ${surfaceIds().join(', ')}`);
  }
  return picked;
}

function settle() {
  const { drawn: now, refused } = drawnOf(state.on, state.asked);
  state.drawn = now;
  return refused;
}

function choose(words, show) {
  const picked = pickFeatures(words);
  state.on = picked.on;
  state.asked = picked.asked;
  state.show = chosenShow(show);
  for (const id of state.show) {
    state.on.add(id);
    state.asked.add(id);
  }
  for (const problem of [...picked.problems, ...settle()]) console.warn(`fx: ${problem}; it is not drawn`);
}

function readAddress() {
  const flags = liveSwitches();
  choose(flags.fx, flags.show);
  state.far = flags.far === 'all';
  for (const each of FEATURES) Object.assign(state.values.get(each.id), valuesOf(each.params));
  for (const [key, value] of Object.entries(flags.set)) {
    const [id, name] = key.split('.');
    if (state.values.has(id)) state.values.get(id)[name] = value;
  }
}

const isOn = (f) => state.drawn.has(f.id);
const valuesFor = (f) => state.values.get(f.id);

function loadOf(f) {
  if (!loads.has(f.id)) {
    const entry = { done: false };
    entry.promise = importerOf.get(f.id)()
      .then((own) => {
        code.set(f.id, own);
        return own.load?.(valuesFor(f), { data: placeDataNamed });
      })
      .catch((error) => {
        problem('Effects did not load, the picture goes without them', new Error(`${f.id}: ${error.message ?? error}`));
        if (!code.has(f.id)) importerOf.delete(f.id);
      })
      .then(() => { entry.done = true; });
    loads.set(f.id, entry);
  }
  return loads.get(f.id).promise;
}

const unloaded = () => FEATURES.filter((f) => importerOf.has(f.id) && !builtInTheBake(f) && isOn(f) && !loads.get(f.id)?.done);

function applyLights() {
  if (!view) return;
  const units = [...provided.map(feature), ...ofFamily('light')];
  for (const f of [...units].reverse()) {
    if (isOn(f) || !lights.has(f)) continue;
    lights.get(f).detach();
    lights.delete(f);
  }
  for (const f of units) {
    if (!isOn(f)) continue;
    if (lights.has(f)) lights.get(f).update(valuesFor(f));
    else lights.set(f, code.get(f.id).attach({ scene: view.scene, renderer: view.renderer, camera: view.camera, frame: plugsFor(f.id), invalidate: () => view?.invalidate(), data: placeDataNamed }, valuesFor(f)));
  }
}

onPlaceData(() => {
  for (const f of [...lights.keys()].filter((one) => one.data)) {
    lights.get(f).detach();
    lights.delete(f);
  }
  applyLights();
  view?.invalidate();
  const readers = ofFamily('surface').filter((f) => f.data && loads.has(f.id));
  if (!readers.length) return;
  const reread = (f) => loads.get(f.id).promise.then(() => code.get(f.id)?.load?.(valuesFor(f), { data: placeDataNamed })).catch((error) => problem('Effects did not read the data of the place', new Error(`${f.id}: ${error.message ?? error}`)));
  reading = Promise.all(readers.map(reread)).then(() => {
    dataStamp += 1;
    applySurfaces();
    view?.restate();
  });
  drawnAfter(reading);
});

function applySurfaces() {
  useSurfaceEffects(ofFamily('surface').filter(isOn).map((f) => {
    const own = code.get(f.id);
    return {
      id: f.id,
      order: f.order,
      params: valuesFor(f),
      show: state.show.has(f.id),
      applies: f.applies ? new RegExp(f.applies) : null,
      slots: f.slots.length ? f.slots : null,
      ...(f.data && { stamp: dataStamp }),
      uses: own.uses ?? [],
      key: (facts) => own.key(valuesFor(f), facts),
      patch: (shader, facts) => own.patch(shader, valuesFor(f), facts),
    };
  }));
}

function applyFrames() {
  usePictures(ofFamily('frame').filter(isOn).map((f) => ({ id: f.id, order: f.order, needsDepth: f.depth === true, code: code.get(f.id), params: valuesFor(f) })));
}

function applyGeometry() {
  geometry = showGeometry(ofFamily('geometry').map((f) => ({ effect: f, on: isOn(f), values: valuesFor(f) })), view, { far: state.far });
  drawnAfter(geometry);
}

function apply({ quiet = false } = {}) {
  const waiting = unloaded();
  if (waiting.length) {
    if (!loading) {
      loading = Promise.all(waiting.map(loadOf)).then(() => {
        loading = null;
        apply({ quiet });
      });
      drawnAfter(loading);
    }
    return;
  }
  applyLights();
  applySurfaces();
  applyFrames();
  applyGeometry();
  if (quiet) return;
  view?.restate();
  for (const listener of listeners) listener();
}

export function bindView(bound) {
  view = bound;
  plug('scene', { pick: ({ scene }) => chainScene(scene) });
  apply();
}

export function provide(id, attach) {
  if (!feature(id)) throw new Error(`no feature "${id}" in studio/render/features nor the project's features`);
  code.set(id, { attach });
  provided.push(id);
  if (view) apply();
}

export function adoptEffect(file, note, load) {
  const { feature: made, problems } = adoptFeature(file, note);
  if (!made) return problems;
  importerOf.set(made.id, load);
  state.values.set(made.id, valuesOf(made.params));
  apply();
  return [];
}

export function fromAddress() {
  const before = signatureOf();
  readAddress();
  if (signatureOf() !== before) apply();
}

const signatureOf = () => JSON.stringify([[...state.drawn].sort(), [...state.show].sort(), state.far, [...state.values]]);

const sameSet = (a, b) => a.size === b.size && [...a].every((id) => b.has(id));
const written = (value) => (typeof value === 'number' ? String(Number(value.toFixed(6))) : value);

export function addressPart() {
  const was = baselineSwitches();
  const before = pickFeatures(was.fx).on, show = new Set(wordsOf(was.show).filter((word) => surfaceIds().includes(word)));
  for (const id of show) before.add(id);
  const parts = [];
  if (!sameSet(state.on, before)) parts.push(`fx=${shortestWords(state.on, before)}`);
  if (!sameSet(state.show, show)) parts.push(`show=${state.show.size ? [...state.show].join(',') : 'none'}`);
  if (state.far !== (was.far === 'all')) parts.push(`far=${state.far ? 'all' : 'near'}`);
  const defaults = new Map(FEATURES.map((f) => [f.id, valuesOf(f.params)]));
  for (const [key, value] of Object.entries(was.set)) {
    const [id, name] = key.split('.');
    if (defaults.has(id)) defaults.get(id)[name] = value;
  }
  const changed = [...defaults].flatMap(([id, values]) => Object.entries(state.values.get(id)).filter(([name, value]) => values[name] !== value).map(([name, value]) => `${id}.${name}=${written(value)}`));
  if (changed.length) parts.push(`set=${changed.join(';')}`);
  return parts.join('&');
}

export const features = () => FEATURES.map((f) => ({ ...f, running: running(f) }));
export const isFeatureOn = (id) => isOn(feature(id));
export const isShown = (id) => state.show.has(id);
export const paramValues = (id) => ({ ...state.values.get(id) });
export const onFeaturesChange = (listener) => listeners.add(listener);
export const reloadWanted = () => FEATURES.some((f) => !f.live && isOn(f) !== drawn(f.id));

export function switchFeature(id, on) {
  if (on) {
    state.on.add(id);
    state.asked.add(id);
  } else {
    state.on.delete(id);
    state.asked.delete(id);
    state.show.delete(id);
  }
  for (const problem of settle()) console.warn(`fx: ${problem}; it is not drawn`);
  apply();
}

export function showAlone(id, on) {
  if (on) {
    state.show.add(id);
    state.on.add(id);
    state.asked.add(id);
  } else state.show.delete(id);
  settle();
  apply();
}

export function setParam(id, name, value) {
  state.values.get(id)[name] = value;
  apply();
}

export const currentParams = () => Object.fromEntries(FEATURES.filter(running).map((f) => [f.id, { on: isOn(f), ...state.values.get(f.id) }]));

export async function featuresReady() {
  while (loading) await loading;
  await reading;
  await geometry;
}

export function chooseFeatures(words) {
  choose(words, 'none');
  for (const f of FEATURES.filter((each) => !each.live)) {
    if (drawn(f.id)) state.on.add(f.id);
    else state.on.delete(f.id);
  }
  settle();
  apply();
  return [...FEATURES.filter((f) => isOn(f) && !f.default).map((f) => f.id), ...FEATURES.filter((f) => f.default && !isOn(f)).map((f) => `-${f.id}`)];
}

readAddress();
unloaded().forEach(loadOf);
