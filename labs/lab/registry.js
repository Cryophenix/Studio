import { drawnAfter } from '../../engine/shared/shot.js';
import { STEPS, bindFrame, drawFrame, plugsFor, usePictures } from './frame.js';
import { useSurfaceEffects } from './surfacechain.js';

const FAMILIES = ['surface', 'light', 'frame'];

const effects = new Map(), loads = new Map(), lights = new Map(), on = new Set(), shown = new Set();
let view = null, loading = null;

const valuesOf = (params = {}) => Object.fromEntries(Object.entries(params).map(([name, spec]) => [name, spec.value]));
const isColourParam = (spec) => spec?.type === 'colour' && /^#[0-9a-f]{6}$/i.test(spec.value);
const isNumberParam = (spec) => [spec?.value, spec?.min, spec?.max].every(Number.isFinite) && spec.min <= spec.max;

function noteProblems(file, note) {
  const problems = [];
  if (note?.id !== file.split('/').pop().replace(/\.json$/, '')) problems.push(`${file}: id "${note?.id}" is not its file name`);
  if (!FAMILIES.includes(note?.family)) problems.push(`${file}: family "${note?.family}" is not one of ${FAMILIES.join(', ')}`);
  if (typeof note?.label !== 'string' || !note.label) problems.push(`${file}: label must be plain words`);
  for (const [name, spec] of Object.entries(note?.params ?? {})) if (!isColourParam(spec) && !isNumberParam(spec)) problems.push(`${file}: param ${name} is neither { "value", "min", "max" } numbers nor { "type": "colour", "value": "#rrggbb" }`);
  for (const step of Object.keys(note?.plugs ?? {})) if (!STEPS.includes(step)) problems.push(`${file}: plugs into "${step}", which is not a step of the frame (${STEPS.join(', ')})`);
  return problems;
}

export function framing(bound) {
  view = bound;
  bindFrame(bound);
  return { draw: drawFrame };
}

const ofFamily = (family) => [...effects.values()].filter(({ note }) => note.family === family && on.has(note.id) && loads.get(note.id)?.code);

function loadOf({ note, load, values }) {
  const entry = { done: false, code: null };
  loads.set(note.id, entry);
  return load().then(async (code) => {
    await code.load?.(values);
    entry.code = code;
  }).catch((error) => console.error(`effect ${note.id} did not load; it does nothing`, error)).then(() => { entry.done = true; });
}

function applyLights() {
  const wanted = new Map(ofFamily('light').map((effect) => [effect.note.id, effect]));
  for (const [id, light] of lights) {
    if (wanted.has(id)) continue;
    light.detach();
    lights.delete(id);
  }
  for (const [id, { note, values }] of wanted) {
    if (lights.has(id)) lights.get(id).update(values);
    else lights.set(id, loads.get(id).code.attach({ scene: view.scene, renderer: view.renderer, camera: view.camera, frame: plugsFor(note), invalidate: view.invalidate }, values));
  }
}

function applySurfaces() {
  useSurfaceEffects(ofFamily('surface').map(({ note, values }) => {
    const { code } = loads.get(note.id);
    return {
      id: note.id,
      order: note.order ?? 0,
      show: shown.has(note.id),
      applies: note.applies ? new RegExp(note.applies) : null,
      uses: code.uses ?? [],
      key: (facts) => code.key(values, facts),
      patch: (shader, facts) => code.patch(shader, values, facts),
    };
  }));
}

function apply() {
  const waiting = [...on].filter((id) => !loads.has(id)).map((id) => loadOf(effects.get(id)));
  if (waiting.length) {
    const mine = Promise.all([loading, ...waiting]).then(() => {
      if (loading === mine) loading = null;
      apply();
    });
    loading = mine;
    drawnAfter(loading);
    return;
  }
  if (loading) return;
  applyLights();
  applySurfaces();
  usePictures(ofFamily('frame').map(({ note, values }) => ({ id: note.id, order: note.order ?? 0, needsDepth: note.depth === true, code: loads.get(note.id).code, params: values })));
  view.restate();
}

export function adoptEffect(file, note, load) {
  const problems = noteProblems(file, note);
  if (!problems.length) effects.set(note.id, { note, load, values: valuesOf(note.params) });
  return problems;
}

export const paramValues = (id) => ({ ...effects.get(id)?.values });

export function switchFeature(id, drawn) {
  if (!effects.has(id)) return;
  if (drawn) on.add(id);
  else {
    on.delete(id);
    shown.delete(id);
  }
  apply();
}

export function showAlone(id, alone) {
  if (!effects.has(id)) return;
  if (alone) {
    shown.add(id);
    on.add(id);
  } else shown.delete(id);
  apply();
}

export function setParam(id, name, value) {
  effects.get(id).values[name] = value;
  apply();
}

export async function featuresReady() {
  while (loading) await loading;
}
