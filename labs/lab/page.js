import '../../engine/shared/bench.css';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import NOTES from 'virtual:studio-files/{content}/labs/*/effects/*.json';
import CODE from 'virtual:studio-lazy/{content}/labs/*/effects/*.js';
import SCENES from 'virtual:studio-urls/{content}/labs/*/scene.glb';
import SETS from 'virtual:studio-urls/{content}/labs/*/sets/*.json';
import BRIEFS from 'virtual:studio-urls/{content}/labs/*/BRIEF.md';
import { PLACES } from '../../engine/shared/project.js';
import { countDrawnFrame } from '../../engine/shared/shot.js';
import { retractablePanel } from '../../engine/shared/panel.js';
import { createView, orbit } from '../../engine/scene/stage.js';
import { adoptEffect, featuresReady, framing, paramValues, setParam, showAlone, switchFeature } from './registry.js';
import { chainSurface } from './surfacechain.js';
import { SIZE, testScene } from './scene.js';

const LIGHT = { exposure: 0.95, sky: 0.42, sun: { colour: '#fff3e0', intensity: 3.3 } };
const SHADOW = 4096;
const SUN_DIRECTION = new Vector3(-0.45, 0.8, 0.55).normalize();
const API = '/api/lab';
const JSON_VALUES = 'json';
const SPLIT_SETTLE_MS = 250;

const $ = (id) => document.getElementById(id);
const say = (text, bad = false) => {
  $('said').textContent = text;
  $('said').classList.toggle('bad', bad);
};
const labOf = (path) => path.split('/').at(-3);
const ownOf = (lab, files) => Object.entries(files).filter(([path]) => path.startsWith(`${PLACES.content}/labs/${lab}/`));
const labs = [...new Set(Object.keys(NOTES).map(labOf))].sort();
const hash = new URLSearchParams(location.hash.slice(1));
const query = new URLSearchParams(location.search);
const state = { lab: query.get('lab') ?? labs[0] ?? '', effects: [], effect: hash.get('effect') ?? '', b: hash.get('b') ?? JSON_VALUES, sets: {}, split: hash.has('split'), mask: false };

retractablePanel();
const view = createView($('view'), { light: LIGHT, shadow: SHADOW, near: 0.05, far: 400, framing });
const controls = orbit(view, { maxPolarAngle: Math.PI / 2 - 0.01 });
view.camera.position.set(7, 4.5, 9);
controls.target.set(0, 1.2, -1);
controls.update();
view.shine({ centre: new Vector3(0, 0, -1), direction: SUN_DIRECTION, distance: SIZE * 3, reach: SIZE, near: 1, far: SIZE * 6, bias: -0.0004, normalBias: (SIZE / SHADOW) * 3 });
let ready = false;
view.run(() => {
  const drew = view.draw();
  if (drew && ready) countDrawnFrame();
  return drew;
});

function keepAddress() {
  const words = new URLSearchParams();
  if (state.effect) words.set('effect', state.effect);
  if (state.b !== JSON_VALUES) words.set('b', state.b);
  if (state.split) words.set('split', '');
  history.replaceState(null, '', `${location.pathname}${location.search}#${words.toString().replace(/=(&|$)/g, '$1')}`);
}

const noteOf = (id) => state.effects.find((note) => note.id === id);
const valuesIn = (note) => Object.fromEntries(Object.entries(note.params ?? {}).map(([name, spec]) => [name, spec.value]));

function sliders() {
  const box = $('params');
  box.replaceChildren();
  const note = noteOf(state.effect);
  if (!note) return;
  const values = paramValues(note.id);
  for (const [name, spec] of Object.entries(note.params ?? {})) {
    const row = Object.assign(document.createElement('div'), { className: 'param' });
    row.append(Object.assign(document.createElement('span'), { textContent: `${spec.label ?? name}${spec.unit ? ` (${spec.unit})` : ''}` }));
    if (spec.type === 'colour') {
      const pick = Object.assign(document.createElement('input'), { type: 'color', value: values[name] });
      pick.addEventListener('input', () => setParam(note.id, name, pick.value));
      row.append(pick);
    } else {
      const range = Object.assign(document.createElement('input'), { type: 'range', min: spec.min, max: spec.max, step: spec.step ?? 'any', value: values[name] });
      const number = Object.assign(document.createElement('input'), { type: 'number', min: spec.min, max: spec.max, step: spec.step ?? 'any', value: values[name] });
      const set = (value) => {
        range.value = number.value = value;
        setParam(note.id, name, Number(value));
        refreshSplit();
      };
      range.addEventListener('input', () => set(range.value));
      number.addEventListener('change', () => set(number.value));
      row.append(range, number);
    }
    box.append(row);
  }
  $('cost').textContent = [note.label, note.cost ? `cost: ${note.cost}` : '', note.input ? `input: ${note.input}` : ''].filter(Boolean).join('\n');
}

function listEffects() {
  $('effects').replaceChildren(...state.effects.map((note) => {
    const item = document.createElement('li');
    item.append(note.id, Object.assign(document.createElement('small'), { textContent: note.family }));
    item.classList.toggle('on', note.id === state.effect);
    item.addEventListener('click', () => choose(note.id));
    return item;
  }));
  const b = $('b');
  b.replaceChildren(new Option("the json's values", JSON_VALUES), ...Object.keys(state.sets[state.effect] ?? {}).map((name) => new Option(`kept: ${name}`, `set:${name}`)), ...state.effects.filter((note) => note.id !== state.effect).map((note) => new Option(`effect: ${note.id}`, `fx:${note.id}`)));
  b.value = [...b.options].some((option) => option.value === state.b) ? state.b : JSON_VALUES;
  state.b = b.value;
}

function choose(id) {
  if (state.effect && state.effect !== id) {
    showAlone(state.effect, false);
    switchFeature(state.effect, false);
  }
  state.effect = id;
  if (id) switchFeature(id, true);
  $('off').setAttribute('aria-pressed', 'false');
  $('mask').setAttribute('aria-pressed', 'false');
  listEffects();
  sliders();
  keepAddress();
  refreshSplit();
}

async function apply(side) {
  const id = state.effect;
  if (side.effect) {
    switchFeature(id, false);
    switchFeature(side.effect, true);
  } else if (side.values) for (const [name, value] of Object.entries(side.values)) setParam(id, name, value);
  await featuresReady();
  view.restate();
  return view.snapshot();
}

function sideB() {
  const note = noteOf(state.effect);
  if (state.b.startsWith('fx:')) return { effect: state.b.slice(3), words: state.b.slice(3) };
  if (state.b.startsWith('set:')) return { values: state.sets[state.effect]?.[state.b.slice(4)] ?? {}, words: `kept ${state.b.slice(4)}` };
  return { values: valuesIn(note), words: "the json's values" };
}

async function restore(saved, side) {
  if (side.effect) {
    switchFeature(side.effect, false);
    switchFeature(state.effect, true);
  }
  for (const [name, value] of Object.entries(saved)) setParam(state.effect, name, value);
  await featuresReady();
  view.restate();
}

let splitting = null, splitAgain = false;
async function drawSplit() {
  const box = $('split');
  box.hidden = !state.split;
  if (!state.split || !state.effect) return;
  if (splitting) {
    splitAgain = true;
    return;
  }
  splitting = (async () => {
    const saved = paramValues(state.effect), side = sideB();
    const a = await apply({ values: saved });
    const b = await apply(side);
    await restore(saved, side);
    const figure = (canvas, words) => {
      const made = document.createElement('figure');
      made.append(canvas, Object.assign(document.createElement('figcaption'), { textContent: words }));
      return made;
    };
    box.replaceChildren(figure(a, `A: ${state.effect}, these values`), figure(b, `B: ${side.words}`));
  })();
  await splitting;
  splitting = null;
  if (splitAgain) {
    splitAgain = false;
    drawSplit();
  }
}

let settle = null;
function refreshSplit() {
  if (!state.split) return;
  clearTimeout(settle);
  settle = setTimeout(drawSplit, SPLIT_SETTLE_MS);
}

async function loadSets() {
  state.sets = {};
  for (const [path, url] of ownOf(state.lab, SETS)) state.sets[path.split('/').pop().replace(/\.json$/, '')] = await (await fetch(url, { cache: 'no-store' })).json();
}

async function openLab() {
  const own = ownOf(state.lab, NOTES);
  state.effects = own.map(([, note]) => note);
  for (const [path, note] of own) {
    const load = CODE[path.replace(/\.json$/, '.js')];
    if (!load) {
      say(`${path}: no ${note.id}.js beside it`, true);
      continue;
    }
    const problems = adoptEffect(path, note, load);
    if (problems.length) say(problems.join('\n'), true);
  }
  const brief = ownOf(state.lab, BRIEFS)[0];
  if (brief) $('brief').textContent = (await (await fetch(brief[1])).text()).split('\n').find((line) => line.trim() && !line.startsWith('#')) ?? '';
  const own3d = ownOf(state.lab, SCENES)[0];
  const scene = own3d ? (await new GLTFLoader().loadAsync(own3d[1])).scene : testScene();
  scene.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = true;
    node.receiveShadow = true;
    for (const material of [node.material].flat()) chainSurface(material, material.name);
  });
  view.scene.add(scene);
  view.restate();
  await loadSets();
  choose(noteOf(state.effect) ? state.effect : state.effects[0]?.id ?? '');
  $('splitButton').setAttribute('aria-pressed', String(state.split));
  await featuresReady();
  await drawSplit();
  ready = true;
  view.invalidate();
}

async function desk(what, body) {
  const response = await fetch(`${API}/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!response || response.status === 404) throw new Error('keeping needs studio dev');
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error);
  return answer;
}

$('lab').replaceChildren(...labs.map((name) => new Option(name, name)));
$('lab').value = state.lab;
$('lab').addEventListener('change', () => {
  location.search = `?lab=${encodeURIComponent($('lab').value)}`;
});
$('mask').addEventListener('click', () => {
  state.mask = !state.mask;
  $('mask').setAttribute('aria-pressed', String(state.mask));
  showAlone(state.effect, state.mask);
});
$('off').addEventListener('click', () => {
  const off = $('off').getAttribute('aria-pressed') !== 'true';
  $('off').setAttribute('aria-pressed', String(off));
  switchFeature(state.effect, !off);
});
$('b').addEventListener('change', () => {
  state.b = $('b').value;
  keepAddress();
  refreshSplit();
});
$('splitButton').addEventListener('click', () => {
  state.split = !state.split;
  $('splitButton').setAttribute('aria-pressed', String(state.split));
  keepAddress();
  drawSplit();
});
$('split').addEventListener('click', () => $('splitButton').click());
let held = null;
$('hold').addEventListener('pointerdown', async () => {
  held = { saved: paramValues(state.effect), side: sideB() };
  await apply(held.side);
});
addEventListener('pointerup', async () => {
  if (!held) return;
  const { saved, side } = held;
  held = null;
  await restore(saved, side);
});
$('keep').addEventListener('click', async () => {
  try {
    const name = $('setName').value.trim();
    const values = paramValues(state.effect);
    const { written } = await desk('keep', { lab: state.lab, effect: state.effect, name, values });
    state.sets[state.effect] = { ...state.sets[state.effect], [name]: values };
    listEffects();
    say(`kept ${name} in ${written}`);
  } catch (error) {
    say(error.message, true);
  }
});
$('default').addEventListener('click', async () => {
  try {
    say(`written into ${(await desk('default', { lab: state.lab, effect: state.effect, values: paramValues(state.effect) })).written}; the page takes it on reload`);
  } catch (error) {
    say(error.message, true);
  }
});

if (state.lab) openLab();
else say(`No lab yet: studio lab new <name> makes one in ${PLACES.content}/labs/.`);
