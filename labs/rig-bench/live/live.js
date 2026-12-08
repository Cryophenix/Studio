import { PerspectiveCamera, WebGLRenderer } from 'three';
import { countDrawnFrame, drawnAfter } from '../../../engine/shared/shot.js';
import MODEL_FILES from 'virtual:studio-files/{bench}/models.json';
import RESULTS from 'virtual:studio-files/{bench}/results/*.json';
import { NO_BENCH, entries, motionsFor, ownClip, targetFor } from '../../../engine/figure/load.js';
import { FOV, MARGIN, SIDES, dress, frameOn, stage } from '../../../engine/figure/stage.js';
import { MOVES, stand } from '../../../engine/figure/stand.js';

const MODELS = Object.values(MODEL_FILES)[0] ?? [];
if (!MODELS.length) {
  document.body.append(Object.assign(document.createElement('p'), { className: 'empty', textContent: `${NO_BENCH}, with its models.json` }));
  window.drawnFrames = 1;
  throw new Error(NO_BENCH);
}
const results = Object.fromEntries(Object.values(RESULTS).map((result) => [result.entry, result.summary]));

const SPEEDS = { '1': 1, '1/2': 0.5, '1/4': 0.25, '1/8': 0.125 };
const VIEWS = { front: 'front', side: 'side', back: 'back', three: 'three-quarter' };
const SHADOW = 1024;
const CELL_SHAPE = 0.8;
const STEP = 1 / 30;
const DRAG_STARTS = 4;
const HELD_AT_THE_END = 0.7;
const SAME_POSE = 0.02;
const INK = '#10141c';

const renderer = dress(new WebGLRenderer({ antialias: true, reversedDepthBuffer: true }));
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setScissorTest(true);
const canvas = renderer.domElement;
document.body.prepend(canvas);
const bar = document.getElementById('bar');
const wall = document.getElementById('wall');

const state = { room: MARGIN, hidden: new Set() };
let dirty = true;
let seen = null;

function readAddress() {
  const asked = new URLSearchParams(location.hash.slice(1));
  Object.assign(state, {
    model: MODELS.some((model) => model.id === asked.get('model')) ? asked.get('model') : MODELS[0].id,
    move: asked.get('move') ?? 'run',
    turn: SIDES[asked.get('side')] ?? SIDES.three,
    speed: asked.get('speed') in SPEEDS ? asked.get('speed') : '1',
    paused: asked.has('paused'),
    solo: asked.get('solo'),
    clock: Number(asked.get('at') ?? 0),
  });
}

function writeAddress() {
  const side = Object.entries(SIDES).find(([, degrees]) => degrees === state.turn)?.[0];
  const words = [`model=${state.model}`, `move=${state.move}`, ...(side ? [`side=${side}`] : []), ...(state.speed === '1' ? [] : [`speed=${state.speed}`]), ...(state.solo ? [`solo=${state.solo}`] : []), ...(state.paused ? ['paused'] : [])];
  history.replaceState(null, '', `#${words.join('&')}`);
  seen = location.hash;
}

const sources = new Map();
const sourceFor = (name) => sources.get(name) ?? sources.set(name, motionsFor(name)).get(name);
const casts = new Map();

const stretchedOf = (id) => results[id]?.stretchedShare ?? Infinity;
const idsOf = (model) => Object.keys(entries).filter((id) => entries[id].model === model && !entries[id].failed).sort((a, b) => stretchedOf(a) - stretchedOf(b));

function wordsOf(id) {
  const summary = results[id];
  if (!summary || summary.stretchedShare === undefined) return { numbers: '', floor: '' };
  return {
    numbers: `${(summary.stretchedShare * 100).toFixed(2)} % stretched · worst edge x${summary.worstStretch}`,
    floor: summary.sinks.length ? `through the floor: ${summary.sinks.join(', ')}` : 'nothing through the floor',
  };
}

function cellOf(id) {
  const cell = document.createElement('div');
  cell.className = 'cell waiting';
  cell.dataset.id = id;
  const words = wordsOf(id);
  cell.innerHTML = '<div class="label"><b></b><span></span><i></i></div><button class="hide" title="hide this one">×</button>';
  cell.querySelector('b').textContent = id.split('/')[0];
  cell.querySelector('span').textContent = words.numbers;
  cell.querySelector('i').textContent = 'loading';
  cell.querySelector('.hide').addEventListener('click', (event) => {
    event.stopPropagation();
    state.hidden.add(id);
    if (state.solo === id) state.solo = null;
    layout();
  });
  return cell;
}

async function open(id, cell) {
  const entry = entries[id];
  const target = await targetFor(entry);
  const source = await sourceFor(entry.motions ?? target.body);
  const scene = stage(SHADOW);
  const bench = { id, cell, scene, ...stand(entry, target.root, source, scene), own: ownClip(target.root, target.clips, entry.own), camera: new PerspectiveCamera(FOV, 1, 0.05, 50), settled: null };
  cell.classList.remove('waiting');
  cell.querySelector('i').textContent = wordsOf(id).floor;
  dirty = true;
  return bench;
}

function fail(member, error) {
  member.bench = null;
  member.failed = String(error?.message ?? error);
  member.cell.classList.remove('waiting');
  member.cell.classList.add('failed');
  member.cell.querySelector('i').textContent = member.failed;
  member.cell.title = member.failed;
  dirty = true;
}

function castOf(model) {
  if (casts.has(model)) return casts.get(model);
  const cast = idsOf(model).map((id) => {
    const cell = cellOf(id);
    const member = { id, cell, bench: null };
    member.opening = open(id, cell).then((bench) => { member.bench = bench; }, (error) => fail(member, error));
    return member;
  });
  casts.set(model, cast);
  return cast;
}

const cast = () => castOf(state.model);
const shown = () => cast().filter((member) => !state.hidden.has(member.id) && (!state.solo || state.solo === member.id) && (state.move !== 'own' || entries[member.id].own !== undefined));

function movesOf(model) {
  const fits = MODELS.find((each) => each.id === model).motions !== null;
  const own = idsOf(model).some((id) => entries[id].own !== undefined);
  return [...(fits ? Object.keys(MOVES).filter((move) => move !== 'own') : ['rest']), ...(own ? ['own'] : [])];
}

function layout() {
  const members = shown();
  const width = wall.clientWidth, height = wall.clientHeight;
  let best = { columns: 1, side: 0 };
  for (let columns = 1; columns <= Math.max(1, members.length); columns++) {
    const rows = Math.ceil(members.length / columns);
    const side = Math.min(width / columns, (height / rows) * CELL_SHAPE);
    if (side > best.side) best = { columns, side };
  }
  wall.style.gridTemplateColumns = `repeat(${best.columns}, 1fr)`;
  wall.style.gridTemplateRows = `repeat(${Math.ceil(members.length / best.columns) || 1}, 1fr)`;
  wall.replaceChildren(...members.map((member) => member.cell));
  controls();
  unsettle();
}

function group(name, choices, current, choose) {
  const box = document.createElement('div');
  box.className = 'group';
  box.innerHTML = '<span class="name"></span>';
  box.firstChild.textContent = name;
  for (const [value, words] of choices) {
    const button = document.createElement('button');
    button.textContent = words;
    button.className = value === current ? 'on' : '';
    button.addEventListener('click', () => choose(value));
    box.append(button);
  }
  return box;
}

function unsettle() {
  for (const member of cast()) if (member.bench) member.bench.settled = null;
  dirty = true;
}

function restart() {
  state.clock = 0;
  unsettle();
}

function controls() {
  const moves = movesOf(state.model);
  if (!moves.includes(state.move)) state.move = moves.includes('run') ? 'run' : moves[0];
  const hiddenHere = cast().filter((member) => state.hidden.has(member.id)).length;
  const view = Object.entries(SIDES).find(([, degrees]) => degrees === state.turn)?.[0];
  bar.replaceChildren(
    group('model', MODELS.map((model) => [model.id, model.id]), state.model, (model) => { state.model = model; state.solo = null; restart(); layout(); }),
    group('move', moves.map((move) => [move, move]), state.move, (move) => { state.move = move; restart(); layout(); }),
    group('view', Object.entries(VIEWS), view, (side) => { state.turn = SIDES[side]; state.room = MARGIN; controls(); dirty = true; }),
    group('speed', Object.keys(SPEEDS).map((speed) => [speed, speed]), state.speed, (speed) => { state.speed = speed; controls(); }),
    group('', [['pause', state.paused ? 'play' : 'pause']], state.paused ? 'pause' : null, () => { state.paused = !state.paused; controls(); }),
    ...(state.solo ? [group('', [['all', 'back to all']], null, () => { state.solo = null; layout(); })] : []),
    ...(hiddenHere ? [group('', [['hidden', `show the ${hiddenHere} hidden`]], null, () => { for (const member of cast()) state.hidden.delete(member.id); layout(); })] : []),
  );
  writeAddress();
}

const looping = new WeakMap();
function loops(clip) {
  if (!looping.has(clip)) {
    looping.set(clip, clip.tracks.every((track) => {
      const size = track.getValueSize(), values = track.values, end = values.length - size;
      let dot = 0, apart = 0;
      for (let i = 0; i < size; i++) {
        dot += values[i] * values[end + i];
        apart = Math.max(apart, Math.abs(values[i] - values[end + i]));
      }
      return size === 4 ? Math.abs(dot) > 1 - SAME_POSE : apart < SAME_POSE;
    }));
  }
  return looping.get(clip);
}

function poseAll(elapsed) {
  const spec = MOVES[state.move];
  for (const member of shown().filter((each) => each.bench)) {
    try {
      poseOne(member.bench, spec, elapsed);
    } catch (error) {
      fail(member, error);
    }
  }
}

function poseOne(bench, spec, elapsed) {
  const clip = spec?.own ? bench.own : spec && bench.source.clips.find((each) => each.name === spec.clip);
  if (!spec?.own) bench.own?.stop();
  if (!clip) {
    if (bench.settled !== 'rest') {
      bench.sway?.rest();
      bench.rig.asDelivered();
      bench.settled = 'rest';
    }
    return;
  }
  const round = !spec.own && loops(clip);
  const period = clip.duration + (round ? 0 : HELD_AT_THE_END);
  const turn = Math.floor(state.clock / period);
  const poseAt = spec.own ? bench.own.pose : (seconds) => {
    bench.source.pose(clip.name, seconds);
    bench.rig.follow();
  };
  const seconds = Math.min(state.clock - turn * period, clip.duration);
  const key = `${state.move} ${round ? 0 : turn}`;
  const settling = bench.sway && bench.settled !== key;
  bench.settled = key;
  if (settling) bench.sway.through(poseAt, seconds);
  else {
    poseAt(seconds);
    if (elapsed > 0) bench.sway?.step(elapsed);
  }
}

function draw() {
  if (canvas.width !== Math.floor(canvas.clientWidth * renderer.getPixelRatio()) || canvas.height !== Math.floor(canvas.clientHeight * renderer.getPixelRatio())) renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  const members = shown().filter((member) => member.bench);
  renderer.setViewport(0, 0, canvas.clientWidth, canvas.clientHeight);
  renderer.setScissor(0, 0, canvas.clientWidth, canvas.clientHeight);
  renderer.setClearColor(INK);
  renderer.clear();
  for (const member of members) {
    const box = member.cell.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) continue;
    try {
      drawOne(member.bench, box);
    } catch (error) {
      fail(member, error);
    }
  }
  return shown().every((member) => member.bench || member.failed) && countDrawnFrame();
}

function drawOne(bench, box) {
  bench.camera.aspect = box.width / box.height;
  bench.camera.updateProjectionMatrix();
  frameOn(bench.camera, bench.height, state.turn, state.room);
  renderer.setViewport(box.left, canvas.clientHeight - box.bottom, box.width, box.height);
  renderer.setScissor(box.left, canvas.clientHeight - box.bottom, box.width, box.height);
  renderer.render(bench.scene, bench.camera);
}

let last = performance.now();
function tick(now) {
  if (location.hash !== seen) arrive();
  const elapsed = Math.min(0.05, (now - last) / 1000) * SPEEDS[state.speed];
  last = now;
  const moving = !state.paused && MOVES[state.move];
  if (moving) state.clock += elapsed;
  if (moving || dirty) {
    poseAll(moving ? elapsed : 0);
    dirty = !draw();
  }
  requestAnimationFrame(tick);
}

function step(seconds) {
  state.paused = true;
  state.clock = Math.max(0, state.clock + seconds);
  poseAll(Math.abs(seconds));
  controls();
  dirty = true;
}

new ResizeObserver(layout).observe(wall);
addEventListener('keydown', (event) => {
  if (event.key === ' ') {
    state.paused = !state.paused;
    controls();
  } else if (event.key === 'ArrowRight') step(STEP);
  else if (event.key === 'ArrowLeft') step(-STEP);
  else return;
  event.preventDefault();
});

let drag = null;
wall.addEventListener('pointerdown', (event) => {
  drag = { x: event.clientX, turn: state.turn, moved: false, id: event.target.closest('.cell')?.dataset.id };
  wall.setPointerCapture(event.pointerId);
});
wall.addEventListener('pointermove', (event) => {
  if (!drag) return;
  const travelled = event.clientX - drag.x;
  if (Math.abs(travelled) > DRAG_STARTS) drag.moved = true;
  if (!drag.moved) return;
  state.turn = drag.turn - travelled * 0.5;
  dirty = true;
});
wall.addEventListener('pointerup', () => {
  if (drag && !drag.moved && drag.id) {
    state.solo = state.solo ? null : drag.id;
    layout();
  } else if (drag?.moved) controls();
  drag = null;
});
wall.addEventListener('wheel', (event) => {
  state.room = Math.min(3, Math.max(0.5, state.room * (event.deltaY > 0 ? 1.1 : 0.9)));
  dirty = true;
  event.preventDefault();
}, { passive: false });

function arrive() {
  readAddress();
  seen = location.hash;
  drawnAfter(Promise.all(cast().map((member) => member.opening)));
  layout();
}

requestAnimationFrame(tick);
