import { DirectionalLight, GridHelper, Group, Matrix4, Mesh, PerspectiveCamera, PlaneGeometry, Vector3, WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { countDrawnFrame, drawnAfter } from '../shared/shot.js';
import { entries, targetFor } from '../rig-bench/load.js';
import { motionSource } from '../rig-bench/retarget.js';
import { FOV, MARGIN, SIDES, dress, frameOn, stage } from '../rig-bench/stage.js';
import { stand } from '../rig-bench/stand.js';

const HERE = import.meta.url;
const FILES = import.meta.glob(['../../design/kit/motions/*.glb', '../../design/labs/motion-bench/**/*.glb', '../../design/labs/moves/*/*.glb'], { eager: true, query: '?url', import: 'default' });
const repoFiles = Object.fromEntries(Object.entries(FILES).map(([path, url]) => [path.replace(/^(\.\.\/)+/, ''), url]));
const PART_FILES = import.meta.glob('../../design/kit/parts/*.glb', { eager: true, query: '?url', import: 'default' });
const PART_NOTES = import.meta.glob('../../design/kit/parts/*.json', { eager: true, import: 'default' });
const partName = (path) => path.split('/').pop().replace(/\.(glb|json)$/, '');
const parts = Object.fromEntries(Object.entries(PART_FILES).map(([path, url]) => [partName(path), url]));
const notes = Object.fromEntries(Object.entries(PART_NOTES).map(([path, note]) => [partName(path), note]));
const WEAPONS = Object.keys(parts).filter((name) => /^weapon\./.test(notes[name]?.slot ?? '') || notes[name]?.bone).sort();
const SLOT_BONES = { 'weapon.right': 'RightHand', 'weapon.left': 'LeftHand' };
const STUDY = 'study/';
const BODY = 'design/kit/motions/body-female.glb';
const ENTRY = 'parts-at-source/vesper';
const SPEEDS = { '1': 1, '1/2': 0.5, '1/4': 0.25, '1/8': 0.125 };
const VIEWS = { front: 'front', side: 'side', back: 'back', three: 'three-quarter' };
const SHADOW = 1024;
const CELL_SHAPE = 0.8;
const STEP = 1 / 60;
const DRAG_STARTS = 4;
const HELD_AT_THE_END = 0.7;
const GROUND = 40;
const INK = '#10141c';

const asked = new URLSearchParams(location.search);
const keySpec = asked.get('key') ?? `${STUDY}keys/target.glb`;
const trySpecs = asked.getAll('try');
const views = asked.get('views')?.split(',').filter((side) => side in SIDES || Number.isFinite(Number(side))) ?? [];
const entryId = asked.get('entry') ?? ENTRY;
const weaponWords = asked.getAll('weapon').flatMap((words) => words.split(',')).filter(Boolean);

function weaponFor(word) {
  const named = WEAPONS.filter((name) => name === word || name.startsWith(`${word}-`));
  const chosen = named.find((name) => name === word) ?? named.find((name) => name.endsWith('-female')) ?? named[0];
  if (!chosen) throw new Error(`no kit weapon "${word}": give a kind (${[...new Set(WEAPONS.map((name) => name.split('-')[0]))].join(', ')}) or a part (${WEAPONS.join(', ')})`);
  return chosen;
}

const renderer = dress(new WebGLRenderer({ antialias: true }));
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setScissorTest(true);
const canvas = renderer.domElement;
document.body.prepend(canvas);
const bar = document.getElementById('bar');
const wall = document.getElementById('wall');

const state = { room: MARGIN };
let dirty = true;
let seen = null;

function readAddress() {
  const hash = new URLSearchParams(location.hash.slice(1));
  Object.assign(state, {
    turn: SIDES[hash.get('side')] ?? SIDES.three,
    speed: hash.get('speed') in SPEEDS ? hash.get('speed') : '1',
    paused: hash.has('paused'),
    still: hash.has('still'),
    bare: hash.has('bare'),
    room: Number(hash.get('room') ?? MARGIN),
    centre: hash.get('centre')?.split(',').map(Number) ?? null,
    clock: Number(hash.get('at') ?? 0),
  });
  document.body.classList.toggle('bare', state.bare);
  for (const member of cast) if (member.bench) member.bench.grid.visible = !state.bare;
}

function writeAddress() {
  const side = Object.entries(SIDES).find(([, degrees]) => degrees === state.turn)?.[0];
  const words = [...(side ? [`side=${side}`] : []), ...(state.speed === '1' ? [] : [`speed=${state.speed}`]), ...(state.still ? ['still'] : []), ...(state.bare ? ['bare'] : []), ...(state.room === MARGIN ? [] : [`room=${state.room.toFixed(2)}`]), ...(state.centre ? [`centre=${state.centre.join(',')}`] : []), ...(state.paused ? ['paused', `at=${state.clock.toFixed(3)}`] : [])];
  history.replaceState(null, '', `#${words.join('&')}`);
  seen = location.hash;
}

function urlOf(path) {
  if (path.startsWith(STUDY)) return new URL(`../shots/motion-study/${path.slice(STUDY.length)}`, HERE).href;
  const url = repoFiles[path];
  if (!url) throw new Error(`no clip file "${path}": give study/<path in the study folder> or one of ${Object.keys(repoFiles).join(', ')}`);
  return url;
}

const loader = new GLTFLoader();
const files = new Map();
async function load(path) {
  const url = urlOf(path);
  const response = await fetch(url);
  const missing = !response.ok || response.headers.get('content-type')?.includes('text/html');
  if (missing && path.startsWith(STUDY)) throw new Error(`no study folder on this machine: link it with node design/tools/motion/link-study.mjs [folder] (${path})`);
  if (missing) throw new Error(`no file at ${url}`);
  return loader.parseAsync(await response.arrayBuffer(), new URL('.', new URL(url, location.href)).href);
}

const fileOf = (path) => files.get(path) ?? files.set(path, load(path)).get(path);
const kitParts = new Map();
const partOf = (name) => kitParts.get(name) ?? kitParts.set(name, loader.loadAsync(parts[name])).get(name);

const plainBone = (name) => name.replace(/^mixamorig\d*:?/, '');
const boneIn = (root, wanted) => {
  let found = null;
  root.traverse((node) => { if (!found && node.isBone && plainBone(node.name) === wanted) found = node; });
  return found;
};

async function held(name) {
  const [gltf, body] = await Promise.all([partOf(name), partOf(`body-${notes[name].body}`)]);
  const object = gltf.scene.clone(true);
  const bone = object.userData?.bone ?? object.children[0]?.userData?.bone ?? SLOT_BONES[notes[name].slot];
  const rest = boneIn(body.scene, bone);
  if (!rest) throw new Error(`kit weapon "${name}" hangs on a bone the kit body lacks: ${bone}`);
  body.scene.updateMatrixWorld(true);
  object.traverse((node) => { if (node.isMesh) node.castShadow = node.receiveShadow = true; });
  const grip = new Group();
  grip.add(object);
  return { name, bone, grip, fromRest: rest.matrixWorld.clone().invert() };
}

const toward = new Matrix4(), sized = new Matrix4(), hand = new Vector3(), there = new Vector3();
function carry(weapon, source, target, scale) {
  const from = source.map.get(weapon.bone), to = target.map.get(weapon.bone);
  hand.setFromMatrixPosition(from.matrixWorld);
  there.setFromMatrixPosition(to.matrixWorld);
  toward.makeTranslation(-hand.x, -hand.y, -hand.z).premultiply(sized.makeScale(scale, scale, scale)).premultiply(new Matrix4().makeTranslation(there.x, there.y, there.z));
  toward.multiply(from.matrixWorld).multiply(weapon.fromRest);
  toward.decompose(weapon.grip.position, weapon.grip.quaternion, weapon.grip.scale);
}

async function clipOf(spec) {
  const [path, name] = spec.split('#');
  const gltf = await fileOf(path);
  const clip = name ? gltf.animations.find((each) => each.name === name) : gltf.animations[0];
  if (!clip) throw new Error(`no clip ${name ? `"${name}" ` : ''}in ${path} (${gltf.animations.map((each) => each.name).join(', ')})`);
  const copy = clip.clone();
  for (const track of copy.tracks) track.name = track.name.replace(/^mixamorig:?/, 'mixamorig');
  return copy;
}

function ground(scene) {
  const disc = scene.children.find((each) => each.isMesh && each.geometry.type === 'CircleGeometry');
  const floor = new Mesh(new PlaneGeometry(GROUND, GROUND), disc.material);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.remove(disc);
  scene.add(floor);
  const grid = new GridHelper(GROUND, GROUND * 2, '#6f746c', '#7d8279');
  grid.position.y = 0.002;
  scene.add(grid);
  const sun = scene.children.find((each) => each instanceof DirectionalLight);
  scene.add(sun.target);
  return { sun, from: sun.position.clone(), grid };
}

const cellOf = (role, spec) => {
  const cell = document.createElement('div');
  cell.className = 'cell waiting';
  cell.innerHTML = '<div class="label"><b></b><i>loading</i></div>';
  cell.querySelector('b').textContent = role;
  cell.querySelector('i').textContent = spec;
  return cell;
};

async function open(role, spec, side = null) {
  const cell = cellOf(role, spec);
  const member = { role, spec, cell, side, bench: null };
  member.opening = (async () => {
    const [clip, body, target, weapons] = await Promise.all([clipOf(spec), load(BODY), targetFor(entries[entryId]), Promise.all(weaponWords.map((word) => held(weaponFor(word))))]);
    const source = motionSource(body.scene, [clip]);
    const scene = stage(SHADOW);
    const light = ground(scene);
    const bench = stand(entries[entryId], target.root, source, scene);
    const hips = bench.rig.map.get('Hips');
    const ratio = hips.getWorldPosition(new Vector3()).y / source.hips;
    const start = source.rest.get('Hips').at;
    const follow = new Vector3();
    for (const weapon of weapons) {
      if (!source.map.has(weapon.bone) || !bench.rig.map.has(weapon.bone)) throw new Error(`kit weapon "${weapon.name}" hangs on ${weapon.bone}, which the motion or ${entryId} lacks`);
      scene.add(weapon.grip);
    }
    const travel = (seconds) => {
      source.pose(clip.name, seconds);
      bench.rig.follow();
      follow.set(0, 0, 0);
      if (state.still) return;
      const at = source.map.get('Hips').getWorldPosition(new Vector3());
      follow.set((at.x - start.x) * ratio, 0, (at.z - start.z) * ratio);
      hips.position.copy(hips.parent.worldToLocal(hips.getWorldPosition(new Vector3()).add(follow)));
      follow.y = Math.max(0, (at.y - start.y) * ratio);
      hips.updateMatrixWorld(true);
    };
    const poseAt = (seconds) => {
      travel(seconds);
      for (const weapon of weapons) carry(weapon, source, bench.rig, ratio);
    };
    light.grid.visible = !state.bare;
    member.bench = { ...bench, scene, light, grid: light.grid, clip, poseAt, follow, camera: new PerspectiveCamera(FOV, 1, 0.05, 80), settled: null };
    cell.classList.remove('waiting');
    cell.querySelector('i').textContent = [clip.name, `${clip.duration.toFixed(2)} s`, spec, ...weapons.map((weapon) => weapon.name)].join(' · ');
    dirty = true;
  })().catch((error) => {
    cell.querySelector('i').textContent = String(error.message ?? error);
    throw error;
  });
  return member;
}

const cast = await Promise.all(views.length ? views.map((side) => open(`key, ${VIEWS[side] ?? `${side}°`}`, keySpec, SIDES[side] ?? Number(side))) : [open('key', keySpec), ...trySpecs.map((spec, i) => open(trySpecs.length > 1 ? `try ${i + 1}` : 'try', spec))]);
const opened = () => cast.filter((member) => member.bench);
const longest = () => Math.max(0, ...opened().map((member) => member.bench.clip.duration));

function layout() {
  const width = wall.clientWidth, height = wall.clientHeight;
  let best = { columns: 1, side: 0 };
  for (let columns = 1; columns <= cast.length; columns++) {
    const rows = Math.ceil(cast.length / columns);
    const side = Math.min(width / columns, (height / rows) * CELL_SHAPE);
    if (side > best.side) best = { columns, side };
  }
  wall.style.gridTemplateColumns = `repeat(${best.columns}, 1fr)`;
  wall.style.gridTemplateRows = `repeat(${Math.ceil(cast.length / best.columns)}, 1fr)`;
  wall.replaceChildren(...cast.map((member) => member.cell));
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

const clockText = document.createElement('span');
clockText.id = 'clock';
const scrub = Object.assign(document.createElement('input'), { type: 'range', min: 0, step: STEP });
scrub.addEventListener('input', () => {
  state.paused = true;
  state.clock = Number(scrub.value);
  unsettle();
  controls();
});

function controls() {
  const view = Object.entries(SIDES).find(([, degrees]) => degrees === state.turn)?.[0];
  const scrubBox = document.createElement('div');
  scrubBox.className = 'group';
  scrubBox.append(scrub, clockText);
  bar.replaceChildren(
    group('view', Object.entries(VIEWS), view, (side) => { state.turn = SIDES[side]; state.room = MARGIN; controls(); dirty = true; }),
    group('speed', Object.keys(SPEEDS).map((speed) => [speed, speed]), state.speed, (speed) => { state.speed = speed; controls(); }),
    group('', [['pause', state.paused ? 'play' : 'pause']], state.paused ? 'pause' : null, () => { state.paused = !state.paused; controls(); }),
    group('', [['still', 'travel taken out']], state.still ? 'still' : null, () => { state.still = !state.still; unsettle(); controls(); }),
    scrubBox,
  );
  writeAddress();
}

function unsettle() {
  for (const member of cast) if (member.bench) member.bench.settled = null;
  dirty = true;
}

function poseAll(elapsed) {
  const period = longest() + HELD_AT_THE_END;
  const turn = Math.floor(state.clock / period);
  const into = state.clock - turn * period;
  for (const { bench } of opened()) {
    const seconds = Math.min(into, bench.clip.duration);
    const key = `${turn} ${state.still}`;
    const settling = bench.sway && bench.settled !== key;
    bench.settled = key;
    if (settling) bench.sway.through(bench.poseAt, seconds);
    else {
      bench.poseAt(seconds);
      if (elapsed > 0) bench.sway?.step(elapsed);
    }
  }
  scrub.max = longest().toFixed(3);
  scrub.value = into;
  clockText.textContent = `${into.toFixed(2)} s / ${longest().toFixed(2)} s`;
}

function draw() {
  if (canvas.width !== Math.floor(canvas.clientWidth * renderer.getPixelRatio()) || canvas.height !== Math.floor(canvas.clientHeight * renderer.getPixelRatio())) renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  renderer.setViewport(0, 0, canvas.clientWidth, canvas.clientHeight);
  renderer.setScissor(0, 0, canvas.clientWidth, canvas.clientHeight);
  renderer.setClearColor(INK);
  renderer.clear();
  for (const { bench, cell, side } of opened()) {
    const box = cell.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) continue;
    bench.camera.aspect = box.width / box.height;
    bench.camera.updateProjectionMatrix();
    frameOn(bench.camera, bench.height, side ?? state.turn, state.room);
    const centre = state.centre ? new Vector3(state.centre[0], state.centre[2] ?? 0, state.centre[1]) : bench.follow;
    bench.camera.position.add(centre);
    bench.camera.lookAt(centre.x, bench.height * 0.48 + centre.y, centre.z);
    bench.light.sun.position.copy(bench.light.from).add(bench.follow).setY(bench.light.from.y);
    bench.light.sun.target.position.copy(bench.follow).setY(0);
    bench.light.sun.target.updateMatrixWorld();
    renderer.setViewport(box.left, canvas.clientHeight - box.bottom, box.width, box.height);
    renderer.setScissor(box.left, canvas.clientHeight - box.bottom, box.width, box.height);
    renderer.render(bench.scene, bench.camera);
  }
  return opened().length === cast.length && countDrawnFrame();
}

let last = performance.now();
function tick(now) {
  if (location.hash !== seen) arrive();
  const elapsed = Math.min(0.05, (now - last) / 1000) * SPEEDS[state.speed];
  last = now;
  const moving = !state.paused && opened().length;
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
  drag = { x: event.clientX, turn: state.turn, moved: false };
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
  if (drag?.moved) controls();
  drag = null;
});
wall.addEventListener('wheel', (event) => {
  state.room = Math.min(4, Math.max(0.5, state.room * (event.deltaY > 0 ? 1.1 : 0.9)));
  dirty = true;
  event.preventDefault();
}, { passive: false });

function arrive() {
  readAddress();
  seen = location.hash;
  unsettle();
  layout();
}

const everything = Promise.all(cast.map((member) => member.opening));
drawnAfter(everything);
everything.catch(() => {
  window.drawnFrames = 1;
});
requestAnimationFrame(tick);
