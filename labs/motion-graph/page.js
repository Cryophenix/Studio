import '../../engine/shared/bench.css';
import { Box3, PerspectiveCamera, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { gltfLoader } from '../../engine/shared/gltf.js';
import GRAPHS from 'virtual:studio-urls/{content}/graphs/*.json';
import MODELS from 'virtual:studio-urls/{content}/**/*.glb';
import { PLACES } from '../../engine/shared/project.js';
import { retractablePanel } from '../../engine/shared/panel.js';
import { countDrawnFrame } from '../../engine/shared/shot.js';
import { inPlace, player } from '../../engine/shared/player.js';
import { drawTimeline, marksOnTimeline, timeAt } from '../../engine/shared/timeline.js';
import { dress, placeView, stage } from '../../labs/rig-bench/stage.js';
import { reportFor } from '../../labs/model-lab/ask.js';
import { GRAPH_FORMAT, caseOf, graphProblems, isSignal, layersAt, pathSteps, placedSteps, startOf, transitionOf } from '../../pipeline/motion/graph.js';

const API = '/api/motion-graph';
const NODE = { width: 116, height: 36 };
const GRAB_PX = 6;
const LABEL_AT = 0.35;
const SPAN_COLOURS = ['#3b4a63', '#4f6a46'];
const BLEND_COLOUR = '#9a7a2e';
const FOV = 30;
const SVG = 'http://www.w3.org/2000/svg';

const $ = (id) => document.getElementById(id);
const say = (box, text, bad = false) => {
  box.textContent = text;
  box.classList.toggle('bad', bad);
};
const graphKey = (name) => `${PLACES.content}/graphs/${name}.json`;
const nameOfKey = (key) => key.split('/').pop().replace(/\.json$/, '');
const folderOf = (path) => path.split('/').slice(0, -1);
function joined(from, relative) {
  const parts = folderOf(from);
  for (const part of relative.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }
  return parts.join('/');
}
function relativeTo(from, path) {
  const base = folderOf(from), target = path.split('/');
  let shared = 0;
  while (shared < base.length && base[shared] === target[shared]) shared++;
  return [...base.slice(shared).map(() => '..'), ...target.slice(shared)].join('/');
}

const view = $('view'), svg = $('graph'), timeline = $('timeline');
const renderer = dress(new WebGLRenderer({ antialias: true }));
renderer.setPixelRatio(devicePixelRatio);
view.append(renderer.domElement);
const scene = stage();
const camera = new PerspectiveCamera(FOV, 1, 0.02, 200);
const controls = new OrbitControls(camera, renderer.domElement);
retractablePanel();

const query = new URLSearchParams(location.search), hash = new URLSearchParams(location.hash.slice(1));
const files = new Map(Object.keys(GRAPHS).map((key) => [nameOfKey(key), key]));
const state = {
  name: query.get('graph') ?? files.keys().next().value ?? '', graph: null, characterPath: '', root: null, clips: new Map(), play: null, marks: new Map(),
  path: [], caseName: query.get('case') ?? '', steps: [], time: Number(hash.get('at') ?? 0), playing: !hash.has('paused'), speed: 1, loop: true,
  chosen: null, ready: false, drag: null,
};

const lengthOf = (clip) => state.clips.get(clip)?.duration ?? 0;
const totalLength = () => (state.steps.length ? state.steps.at(-1).start + state.steps.at(-1).seconds : 0);

function keepAddress() {
  const words = new URLSearchParams(location.search);
  words.delete('case');
  if (state.name) words.set('graph', state.name);
  if (state.caseName && state.graph?.cases?.[state.caseName]) words.set('case', state.caseName);
  history.replaceState(null, '', `${location.pathname}?${words}${state.playing ? '' : `#paused&at=${state.time.toFixed(3)}`}`);
}

function replan() {
  try {
    state.steps = state.graph && state.root ? placedSteps(pathSteps(state.graph, state.path, lengthOf)) : [];
    say($('said'), '');
  } catch (error) {
    state.steps = [];
    say($('said'), error.message, true);
  }
  state.time = Math.min(state.time, totalLength());
  pose();
}

function pose() {
  if (!state.play) return;
  const merged = new Map();
  for (const layer of layersAt(state.steps, state.time, lengthOf)) {
    const was = merged.get(layer.clip);
    if (!was || was.weight < layer.weight) merged.set(layer.clip, { ...layer, weight: layer.weight + (was?.weight ?? 0) });
  }
  state.play.pose([...merged.values()].filter((layer) => state.play.has(layer.clip)));
}

function nowState() {
  let k = 0;
  while (k + 1 < state.steps.length && state.time >= state.steps[k + 1].start) k++;
  return state.steps[k]?.state;
}

function strip() {
  const spans = [], ticks = [], bars = [];
  state.steps.forEach((step, k) => {
    spans.push({ from: step.start, to: step.start + step.seconds, label: `${step.state} ×${step.rate}`, colour: SPAN_COLOURS[k % 2] });
    if (step.blend > 0) spans.push({ from: step.start, to: step.start + step.blend, label: `${step.blend.toFixed(2)}`, colour: BLEND_COLOUR });
    const until = step.start + step.seconds + (state.steps[k + 1]?.blend ?? 0);
    const placed = marksOnTimeline(state.marks.get(step.clip), { offset: step.start - step.from / step.rate, rate: step.rate, until });
    ticks.push(...placed.ticks.filter((tick) => tick.at >= step.start));
    bars.push(...placed.bars.filter((bar) => bar.to > step.start).map((bar) => ({ ...bar, from: Math.max(bar.from, step.start) })));
  });
  drawTimeline(timeline, { length: totalLength(), now: state.time, spans, ticks, bars });
  $('scrub').max = String(totalLength() || 1);
  $('scrub').value = String(state.time);
  $('clock').textContent = `${state.time.toFixed(2)} / ${totalLength().toFixed(2)} s · ${nowState() ?? ''}`;
  $('play').textContent = state.playing ? 'Pause' : 'Play';
}

function element(name, attributes = {}, parent = null) {
  const made = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) made.setAttribute(key, value);
  parent?.append(made);
  return made;
}

function placeOf(name) {
  const { width, height } = svg.getBoundingClientRect();
  const [x, y] = state.graph.states[name].at ?? [0.5, 0.5];
  return { x: NODE.width / 2 + x * (width - NODE.width), y: NODE.height / 2 + y * (height - NODE.height) };
}

function edgePoint(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const scale = Math.min(Math.abs(NODE.width / 2 / (dx || 1e-6)), Math.abs(NODE.height / 2 / (dy || 1e-6)));
  return { x: from.x + dx * Math.min(1, scale), y: from.y + dy * Math.min(1, scale) };
}

function drawGraph() {
  const edges = $('edges'), nodes = $('nodes');
  edges.replaceChildren();
  nodes.replaceChildren();
  if (!state.graph) return;
  const onPath = new Set(state.path.map((step) => (typeof step === 'string' ? step : step.state)));
  const pathPairs = new Set(state.path.slice(1).map((step, k) => `${typeof state.path[k] === 'string' ? state.path[k] : state.path[k].state}>${typeof step === 'string' ? step : step.state}`));
  const now = nowState();
  for (const [k, move] of (state.graph.transitions ?? []).entries()) {
    if (!state.graph.states[move.from] || !state.graph.states[move.to]) continue;
    const a = placeOf(move.from), b = placeOf(move.to);
    const back = transitionOf(state.graph, move.to, move.from);
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const shift = back ? 7 : 0, nx = (-(b.y - a.y) / length) * shift, ny = ((b.x - a.x) / length) * shift;
    const from = edgePoint({ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }), to = edgePoint({ x: b.x + nx, y: b.y + ny }, { x: a.x + nx, y: a.y + ny });
    const kind = move.when ? (isSignal(state.graph, move.when) ? 'signal' : 'text') : 'end';
    const chosen = state.chosen?.kind === 'move' && state.chosen.index === k;
    const line = element('line', { x1: from.x, y1: from.y, x2: to.x, y2: to.y, class: `arrow ${kind}${chosen ? ' on' : ''}${pathPairs.has(`${move.from}>${move.to}`) ? ' path' : ''}`, 'marker-end': 'url(#head)' }, edges);
    line.style.color = getComputedStyle(line).stroke;
    const hit = element('line', { x1: from.x, y1: from.y, x2: to.x, y2: to.y, class: 'hit' }, edges);
    hit.addEventListener('click', () => choose({ kind: 'move', index: k }));
    element('text', { x: from.x + (to.x - from.x) * LABEL_AT + nx * 2, y: from.y + (to.y - from.y) * LABEL_AT + ny * 2 - 3, class: 'small', 'text-anchor': 'middle' }, edges).textContent = `${move.blend.toFixed(2)} s${move.when ? ` · ${move.when}` : ''}`;
  }
  for (const [name, one] of Object.entries(state.graph.states)) {
    const at = placeOf(name);
    const group = element('g', { class: `node${state.chosen?.kind === 'state' && state.chosen.name === name ? ' on' : ''}${onPath.has(name) ? ' path' : ''}${now === name ? ' now' : ''}${startOf(state.graph) === name ? ' start' : ''}`, transform: `translate(${at.x - NODE.width / 2},${at.y - NODE.height / 2})` }, nodes);
    element('rect', { width: NODE.width, height: NODE.height, rx: 7 }, group);
    element('text', { x: 8, y: 15 }, group).textContent = `${name}${one.loop ? ', loops' : ''}`;
    element('text', { x: 8, y: 29, class: 'small' }, group).textContent = `${one.clip} ×${one.speed ?? 1}`;
    group.addEventListener('pointerdown', (event) => {
      if (event.shiftKey) return addToPath(name);
      state.drag = { kind: 'node', name, moved: false };
      svg.setPointerCapture(event.pointerId);
    });
  }
}

svg.addEventListener('pointermove', (event) => {
  if (state.drag?.kind !== 'node') return;
  const box = svg.getBoundingClientRect();
  const x = (event.clientX - box.left - NODE.width / 2) / Math.max(1, box.width - NODE.width), y = (event.clientY - box.top - NODE.height / 2) / Math.max(1, box.height - NODE.height);
  state.graph.states[state.drag.name].at = [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))].map((v) => Number(v.toFixed(3)));
  state.drag.moved = true;
  drawGraph();
});
svg.addEventListener('pointerup', () => {
  if (state.drag?.kind === 'node' && !state.drag.moved) choose({ kind: 'state', name: state.drag.name });
  state.drag = null;
});

function field(box, label, input) {
  const row = document.createElement('label');
  row.append(Object.assign(document.createElement('span'), { textContent: label }), input);
  box.append(row);
  return input;
}

function input(type, value, change, more = {}) {
  const made = Object.assign(document.createElement('input'), { type, ...more });
  if (type === 'checkbox') made.checked = Boolean(value);
  else made.value = value ?? '';
  made.addEventListener('change', () => change(type === 'checkbox' ? made.checked : type === 'number' ? Number(made.value) : made.value));
  return made;
}

function edited() {
  replan();
  everything();
}

function showChosen() {
  const stateBox = $('stateBox'), moveBox = $('moveBox');
  stateBox.replaceChildren();
  moveBox.replaceChildren();
  const chosen = state.chosen;
  if (chosen?.kind === 'state' && state.graph.states[chosen.name]) {
    const one = state.graph.states[chosen.name];
    stateBox.append(Object.assign(document.createElement('b'), { textContent: chosen.name }));
    const clip = document.createElement('select');
    clip.append(...[...state.clips.keys()].map((name) => new Option(name, name)));
    clip.value = one.clip;
    clip.addEventListener('change', () => { one.clip = clip.value; edited(); });
    field(stateBox, 'Clip', clip);
    field(stateBox, 'Speed', input('number', one.speed ?? 1, (value) => { one.speed = value > 0 ? value : 1; edited(); }, { step: 0.05, min: 0.05 }));
    field(stateBox, 'Loops', input('checkbox', one.loop, (value) => { one.loop = value; edited(); }));
    field(stateBox, 'Starts at', input('number', one.from ?? 0, (value) => { one.from = Math.max(0, value); edited(); }, { step: 0.05, min: 0 }));
    const drop = Object.assign(document.createElement('button'), { textContent: 'Remove this state' });
    drop.addEventListener('click', () => {
      delete state.graph.states[chosen.name];
      state.graph.transitions = state.graph.transitions.filter((move) => move.from !== chosen.name && move.to !== chosen.name);
      state.path = state.path.filter((step) => (typeof step === 'string' ? step : step.state) !== chosen.name);
      state.chosen = null;
      edited();
    });
    stateBox.append(drop);
  } else stateBox.textContent = 'Click a state.';
  const move = chosen?.kind === 'move' ? state.graph.transitions[chosen.index] : null;
  if (move) {
    moveBox.append(Object.assign(document.createElement('b'), { textContent: `${move.from} to ${move.to}` }));
    field(moveBox, 'Blend', input('number', move.blend, (value) => { move.blend = Math.max(0, value); edited(); }, { step: 0.05, min: 0 }));
    field(moveBox, 'When', input('text', move.when, (value) => {
      if (value.trim()) move.when = value.trim();
      else delete move.when;
      edited();
    }, { placeholder: 'a signal, or words; empty: at the end' }));
    moveBox.append(Object.assign(document.createElement('div'), { className: 'say', textContent: move.when ? (isSignal(state.graph, move.when) ? 'a named signal' : 'a condition in words') : 'leaves when the state ends' }));
    const drop = Object.assign(document.createElement('button'), { textContent: 'Remove this transition' });
    drop.addEventListener('click', () => {
      state.graph.transitions.splice(chosen.index, 1);
      state.chosen = null;
      edited();
    });
    moveBox.append(drop);
  } else moveBox.textContent = 'Click an arrow.';
}

function choose(chosen) {
  state.chosen = chosen;
  showChosen();
  drawGraph();
}

function addToPath(name) {
  const last = state.path.at(-1);
  const lastName = typeof last === 'string' ? last : last?.state;
  if (lastName && !transitionOf(state.graph, lastName, name)) return say($('said'), `no transition ${lastName} to ${name}: add it first`, true);
  state.path.push(name);
  edited();
}

function showPath() {
  $('path').replaceChildren(...state.path.map((step, k) => {
    const name = typeof step === 'string' ? step : step.state;
    const chip = Object.assign(document.createElement('button'), { textContent: `${name}${typeof step === 'object' && step.seconds !== undefined ? ` ${step.seconds} s` : ''} ×`, title: 'Remove this step and those after it' });
    chip.addEventListener('click', () => {
      state.path = state.path.slice(0, k);
      edited();
    });
    return chip;
  }));
}

function showCases() {
  const cases = state.graph?.cases ?? {};
  $('cases').replaceChildren(...Object.entries(cases).map(([name, one]) => {
    const item = document.createElement('li');
    item.append(name, Object.assign(document.createElement('small'), { textContent: `${one.path.length} steps` }));
    item.classList.toggle('on', name === state.caseName);
    item.addEventListener('click', () => openCase(name));
    return item;
  }));
}

function openCase(name) {
  state.caseName = name;
  $('caseName').value = name;
  state.path = structuredClone(caseOf(state.graph, name).path);
  state.time = 0;
  state.playing = true;
  edited();
}

function showCommands() {
  const file = graphKey(state.name);
  const lines = [`studio motion graph check ${file}`];
  if (state.caseName) lines.push(`studio motion graph case ${file} ${state.caseName}`, `studio motion audit ${file} --case ${state.caseName}`);
  say($('commands'), lines.join('\n'));
}

function showGraphFields() {
  const names = Object.keys(state.graph?.states ?? {});
  for (const id of ['start', 'newFrom', 'newTo']) $(id).replaceChildren(...names.map((name) => new Option(name, name)));
  $('start').value = startOf(state.graph ?? {}) ?? '';
  $('blendKind').value = state.graph?.blend ?? 'fade';
  $('signals').value = (state.graph?.signals ?? []).join(', ');
  $('character').replaceChildren(...Object.keys(MODELS).map((path) => new Option(path.split('/').pop(), path)));
  $('character').value = state.characterPath;
}

function everything() {
  showGraphFields();
  showChosen();
  showPath();
  showCases();
  showCommands();
  drawGraph();
  keepAddress();
}

function frame(root) {
  if (placeView(camera, controls)) return;
  const box = new Box3().setFromObject(root, true);
  const height = Math.max(0.1, box.max.y - box.min.y), centre = box.getCenter(new Vector3());
  const reach = (height * 1.4) / 2 / Math.tan((FOV * Math.PI) / 360) / Math.min(1, camera.aspect);
  camera.position.set(centre.x + reach * 0.35, centre.y + height * 0.1, centre.z + reach);
  controls.target.copy(centre);
  controls.update();
}

async function loadCharacter() {
  if (state.root) scene.remove(state.root);
  Object.assign(state, { root: null, play: null, clips: new Map(), marks: new Map() });
  const key = graphKey(state.name);
  state.characterPath = joined(key, state.graph.character ?? '');
  const extra = (state.graph.clips ?? []).map((relative) => joined(key, relative));
  const missing = [state.characterPath, ...extra].filter((path) => !MODELS[path]);
  if (missing.length) return say($('said'), `no file ${missing.join(', ')} in the content folder`, true);
  const loader = gltfLoader();
  const [body, ...more] = await Promise.all([state.characterPath, ...extra].map((path) => loader.loadAsync(MODELS[path])));
  state.root = body.scene;
  state.root.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = true;
    if (node.isSkinnedMesh) node.frustumCulled = false;
  });
  scene.add(state.root);
  state.clips = new Map([body, ...more].flatMap((gltf) => gltf.animations).map((clip) => [clip.name, inPlace(clip)]));
  state.play = player(state.root, [...state.clips.values()]);
  frame(state.root);
  for (const path of [state.characterPath, ...extra]) {
    const report = await reportFor(path).catch(() => null);
    for (const marks of report?.clips ?? []) state.marks.set(marks.clip, marks);
  }
}

async function openGraph(name, fresh = null) {
  state.ready = false;
  state.name = name;
  state.graph = fresh ?? (files.has(name) ? await (await fetch(GRAPHS[files.get(name)], { cache: 'no-store' })).json() : null);
  if (!state.graph) return say($('said'), `no graph ${name}`, true);
  state.graph.transitions ??= [];
  state.graph.states ??= {};
  state.chosen = null;
  await loadCharacter();
  if (state.caseName && state.graph.cases?.[state.caseName]) state.path = structuredClone(state.graph.cases[state.caseName].path);
  else state.path = startOf(state.graph) ? [startOf(state.graph)] : [];
  replan();
  everything();
  state.ready = true;
}

async function desk(what) {
  const response = await fetch(`${API}/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: state.name, graph: state.graph }) }).catch(() => null);
  if (!response || response.status === 404) throw new Error(`${what === 'save' ? 'saving' : 'the full check'} needs studio dev; from the terminal: studio motion graph check ${graphKey(state.name)}`);
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error);
  return answer;
}

$('file').replaceChildren(...[...files.keys()].map((name) => new Option(name, name)));
$('file').value = state.name;
$('file').addEventListener('change', () => {
  state.caseName = '';
  openGraph($('file').value);
});
$('newGraph').addEventListener('click', () => {
  const name = $('newName').value.trim();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return say($('said'), 'a name is lower-case letters, digits and dashes', true);
  const character = Object.keys(MODELS)[0];
  const graph = { format: GRAPH_FORMAT, character: relativeTo(graphKey(name), character), blend: 'fade', signals: [], states: {}, transitions: [], cases: {} };
  files.set(name, graphKey(name));
  $('file').append(new Option(name, name));
  $('file').value = name;
  state.caseName = '';
  openGraph(name, graph);
});
$('character').addEventListener('change', async () => {
  state.graph.character = relativeTo(graphKey(state.name), $('character').value);
  await loadCharacter();
  edited();
});
$('start').addEventListener('change', () => { state.graph.start = $('start').value; edited(); });
$('blendKind').addEventListener('change', () => { state.graph.blend = $('blendKind').value; edited(); });
$('signals').addEventListener('change', () => { state.graph.signals = $('signals').value.split(',').map((word) => word.trim()).filter(Boolean); edited(); });
$('addState').addEventListener('click', () => {
  const name = $('newState').value.trim();
  if (!name || state.graph.states[name]) return say($('said'), name ? `${name} is already a state` : 'give the state a name', true);
  state.graph.states[name] = { clip: state.clips.keys().next().value ?? '', at: [0.5, 0.5] };
  if (!state.path.length) state.path = [name];
  state.chosen = { kind: 'state', name };
  edited();
});
$('addMove').addEventListener('click', () => {
  const from = $('newFrom').value, to = $('newTo').value;
  if (!from || !to || transitionOf(state.graph, from, to)) return say($('said'), `there is already a transition ${from} to ${to}`, true);
  state.graph.transitions.push({ from, to, blend: 0.2 });
  state.chosen = { kind: 'move', index: state.graph.transitions.length - 1 };
  edited();
});
$('clearPath').addEventListener('click', () => {
  state.path = startOf(state.graph) ? [startOf(state.graph)] : [];
  edited();
});
$('saveCase').addEventListener('click', () => {
  const name = $('caseName').value.trim();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return say($('said'), 'a case name is lower-case letters, digits and dashes', true);
  state.graph.cases ??= {};
  state.graph.cases[name] = { path: structuredClone(state.path) };
  state.caseName = name;
  edited();
});
$('check').addEventListener('click', async () => {
  const shape = graphProblems(state.graph);
  if (shape.length) return say($('said'), shape.join('\n'), true);
  try {
    const { faults, transitions } = await desk('check');
    say($('said'), [...transitions.map((one) => `${one.pass ? 'pass' : 'FAIL'} ${one.from} to ${one.to} (${one.blend} s)`), ...faults].join('\n') || 'ok', faults.length > 0);
  } catch (error) {
    say($('said'), error.message, true);
  }
});
$('save').addEventListener('click', async () => {
  try {
    say($('said'), `saved ${(await desk('save')).saved}`);
  } catch (error) {
    say($('said'), error.message, true);
  }
});
$('play').addEventListener('click', () => { state.playing = !state.playing; keepAddress(); });
$('loop').addEventListener('click', () => {
  state.loop = !state.loop;
  $('loop').setAttribute('aria-pressed', String(state.loop));
});
$('speed').addEventListener('change', () => { state.speed = Number($('speed').value); });
$('scrub').addEventListener('input', () => {
  state.playing = false;
  state.time = Number($('scrub').value);
  pose();
  keepAddress();
});

function grabbed(time) {
  const near = (GRAB_PX / Math.max(1, timeline.clientWidth)) * totalLength();
  for (const [k, step] of state.steps.entries()) {
    if (k && step.blend > 0 && time >= step.start && time <= step.start + step.blend) return { kind: 'blend', k };
    if (Math.abs(time - (step.start + step.seconds)) < near && k + 1 < state.steps.length) return { kind: 'end', k };
  }
  return { kind: 'scrub' };
}

timeline.addEventListener('pointerdown', (event) => {
  const time = timeAt(timeline, event, totalLength());
  state.drag = { ...grabbed(time), length: totalLength() };
  timeline.setPointerCapture(event.pointerId);
  state.playing = false;
  if (state.drag.kind === 'scrub') {
    state.time = time;
    pose();
  }
});
timeline.addEventListener('pointermove', (event) => {
  const drag = state.drag;
  if (!drag || !['scrub', 'blend', 'end'].includes(drag.kind)) return;
  const time = timeAt(timeline, event, drag.length);
  const step = state.steps[drag.k];
  if (drag.kind === 'scrub') state.time = time;
  else if (drag.kind === 'blend') {
    const before = state.path[drag.k - 1], here = state.path[drag.k];
    const move = transitionOf(state.graph, typeof before === 'string' ? before : before.state, typeof here === 'string' ? here : here.state);
    move.blend = Number(Math.max(0, time - step.start).toFixed(2));
  } else {
    const entry = state.path[drag.k];
    const seconds = Math.max(0.05, time - step.start);
    if (typeof entry === 'object' && entry.seconds !== undefined) entry.seconds = Number(seconds.toFixed(2));
    else {
      const one = state.graph.states[step.state];
      const next = state.steps[drag.k + 1]?.blend ?? 0;
      one.speed = Number(Math.min(8, Math.max(0.05, (lengthOf(step.clip) - step.from) / (seconds + next))).toFixed(2));
    }
  }
  if (drag.kind === 'scrub') pose();
  else replan();
  if (drag.kind !== 'scrub') {
    showChosen();
    drawGraph();
  }
});
timeline.addEventListener('pointerup', () => {
  state.drag = null;
  keepAddress();
});
addEventListener('keydown', (event) => {
  if (event.target.closest?.('input,select,textarea') || event.code !== 'Space') return;
  event.preventDefault();
  state.playing = !state.playing;
  keepAddress();
});

function resize() {
  const { clientWidth: width, clientHeight: height } = view;
  renderer.setSize(width, height, false);
  camera.aspect = width / Math.max(1, height);
  camera.updateProjectionMatrix();
  if (state.graph) drawGraph();
}
new ResizeObserver(resize).observe(view);
resize();

let last = performance.now(), shown = null;
renderer.setAnimationLoop((now) => {
  const step = Math.min(0.1, (now - last) / 1000) * state.speed;
  last = now;
  const length = totalLength();
  if (state.playing && length > 0) {
    state.time += step;
    if (state.time > length) state.time = state.loop ? state.time % length : length;
    pose();
  }
  if (nowState() !== shown) {
    shown = nowState();
    drawGraph();
  }
  strip();
  renderer.render(scene, camera);
  if (state.ready) countDrawnFrame();
});

addEventListener('hashchange', () => {
  const asked = new URLSearchParams(location.hash.slice(1));
  state.playing = !asked.has('paused');
  if (asked.has('at')) state.time = Math.min(Number(asked.get('at')), totalLength());
  pose();
});

if (state.name) openGraph(state.name);
else say($('said'), `No graph yet: make one; it is saved in ${PLACES.content}/graphs/.`);
