import { AxesHelper, Box3, BoxHelper, BufferAttribute, BufferGeometry, Color, GridHelper, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, OctahedronGeometry, PerspectiveCamera, Raycaster, Vector2, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { gltfLoader, skeletonNodes } from '../../engine/shared/gltf.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { clone as cloneRigged } from 'three/addons/utils/SkeletonUtils.js';
import MODELS from 'virtual:studio-urls/{content}/**/*.glb';
import CATALOGUE from 'virtual:studio-files/{content}/catalogue/*.json';
import shell from 'virtual:studio-shell';
import { PLACES, projectUrl } from '../../engine/shared/project.js';
import { buildAhead } from '../../engine/render/builtahead.js';
import { countDrawnFrame } from '../../engine/shared/shot.js';
import { onVisit } from '../../engine/shared/steps.js';
import { arenaAsked, arenaIn, arenaRow } from '../../engine/shared/arena.js';
import { socketsFrom } from '../../engine/models/sockets.js';
import { choice, settingsMenu, toggle } from '../shell/settings.js';
import { against } from './against.js';
import { broadside } from './broadside.js';
import { reportFor } from './ask.js';
import { countRows, countsOf, glbParts, hasSkeleton, kindWords, textureRows } from './counts.js';
import { BACKGROUNDS, DRAWS, LIGHTS, drawer, lighting } from './draw.js';
import { faultGroups } from './faults.js';
import { chooser } from './choose.js';
import { clipFacts, clipList, standingClip } from './clips.js';
import { keep, kept } from './keep.js';
import { modelName, picker } from './picker.js';
import { featured, presentationFor } from './browse.js';
import { planList } from './planList.js';
import { readPlan } from './planned.js';
import { STATUS_TITLES, plannedModels } from './cells.js';
import { retractableList } from '../../engine/shared/sidebar.js';
import { fadeWeight, inPlace, player } from '../../engine/shared/player.js';
import { LANE_GUTTER, drawLanes, lanesKept, marksOnTimeline, scrubbing } from '../../engine/shared/timeline.js';
import { dress, placeView, stage } from '../../engine/figure/stage.js';
import { CAMERA, NODE } from '../../engine/scene/address.js';

const KIND_COLOURS = { body: '#5b8fe0', extra: '#e0802c', socket: '#3fbf73', helper: '#a46ee0' };
const PICKED = '#f2a33a';
const FOV = 30;
const ASKED = new URLSearchParams(location.search);
const PICTURE = ASKED.get('shot') === '1' && ASKED.get('picture') === '1';
const FIT = PICTURE ? 1.2 : 1.5;
const USUAL_VIEW = { draw: 'shaded', light: 'stage', background: 'grey', grid: false, axes: false, turntable: false, skeleton: false, names: false, mesh: true };
const FOLDS = ['rigBox', 'countsBox', 'partsBox', 'partBox'];
const OPEN_WHEN_STILL = ['countsBox', 'partsBox'];
const SIDE_GAP = 1.15;
const BODY_GAP = 0.4;
const LEG_LIMIT = 5;
const CLICK_PIXELS = 4;
const TURN_SPEED = 2;
const FPS = 30;
const MOST_FPS = 240;
const FACT_NAMES = 3;
const HURRY = 1.6;
const THING_FIT = 1.12;
const FROM_BODY = '\u0001';
const CHANNEL_MAPS = { base: 'map', normal: 'normalMap', roughness: 'roughnessMap', metalness: 'metalnessMap', occlusion: 'aoMap', emissive: 'emissiveMap' };
const VIEW_WORDS = ['draw', 'light', 'bg', 'grid', 'axes', 'skeleton', 'names', 'mesh', 'travel', 'speed', 'loop'];
const PLAIN_STAGE = [{ id: 'plain', name: 'Plain stage' }];
const ABOVE_THE_GROUND = 0.6;
const OPENS = /\.(glb|vrm|fbx)$/i;
const ICONS = { play: 'M7 5v14l12-7z', pause: 'M6 5h4v14H6zM14 5h4v14h-4z' };

const $ = (id) => document.getElementById(id);
const app = document.querySelector('.app');
const view = $('view'), labelsBox = $('labels'), timeline = $('timeline');
const say = (box, text, bad = false) => {
  box.textContent = text;
  box.classList.toggle('bad', bad);
};
const element = (tag, props = {}, ...children) => {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children);
  return made;
};
const fileName = (path) => path.split('/').pop();
const PEOPLE = Object.entries(CATALOGUE).filter(([, asset]) => /^(people|nature\/animal)(\/|$)/.test(asset.family ?? '')).map(([path]) => fileName(path).replace(/\.json$/, ''));
const thousands = (n) => n.toLocaleString('en-US');
const listed = (names) => names.join(', ') || 'none';

const renderer = dress(new WebGLRenderer({ antialias: true })), ahead = buildAhead(renderer, 'the model');
renderer.setPixelRatio(devicePixelRatio);
view.prepend(renderer.domElement);
const labels = new CSS2DRenderer({ element: labelsBox });
const scene = stage();
const sun = scene.children.find((node) => node.isDirectionalLight), floor = scene.children.find((node) => node.isMesh);
const sunAt = sun.position.clone(), shadowBox = { ...sun.shadow.camera };
const light = lighting(renderer, scene);
const arena = arenaIn(scene, renderer, view);
const camera = new PerspectiveCamera(FOV, 1, 0.02, 200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.autoRotateSpeed = TURN_SPEED;

const comparison = against({
  stage: document.querySelector('.stage'), app, button: $('againstButton'), renderer,
  onLeave() {
    resize();
    if (state.root) buildView();
  },
  onRebuilt: () => open(state.file),
  boxed: () => state.boxes,
  onChange() {
    keepComparison();
    if (state.clips.size) showClips();
  },
});
function keepComparison() {
  const query = new URLSearchParams(location.search);
  for (const word of ['drawing', 'fit']) query.delete(word);
  if (comparison.wanted) query.set('drawing', comparison.source);
  if (comparison.wanted && comparison.fitting) query.set('fit', '1');
  const search = query.size ? `?${query}` : '';
  history.replaceState(null, '', `${location.pathname}${search}${location.hash}`);
}
const narrow = matchMedia('(max-width: 800px)');
function showInspector(open, remember = true) {
  app.classList.toggle('panel-closed', !open);
  $('panelToggle').setAttribute('aria-expanded', String(open));
  $('panelToggle').title = open ? 'Hide the panel' : 'Show the panel';
  if (remember && !narrow.matches) keep('inspector', open);
}
showInspector(!narrow.matches && kept('inspector', true), false);
$('panelToggle').addEventListener('click', () => showInspector(app.classList.contains('panel-closed')));

function wordsOf(hash) {
  const remembered = kept('view', {});
  for (const word of VIEW_WORDS) if (!hash.has(word) && word in remembered) hash.set(word, remembered[word]);
  const listedNumbers = (word) => (hash.get(word) ?? '').split('.').filter(Boolean).map(Number);
  return {
    first: hash.get('clip') ?? '', second: hash.get('second') ?? '', mode: hash.get('mode') === 'side' ? 'side' : 'after', blend: Number(hash.get('blend') ?? 0.25),
    time: Number(hash.get('at') ?? 0), playing: !hash.has('paused'), speed: Number(hash.get('speed') ?? 1), loop: hash.get('loop') !== 'off',
    boxes: hash.has('boxes'), skeleton: hash.get('skeleton') === 'on', names: hash.has('names'), mesh: hash.get('mesh') !== 'off', still: hash.get('travel') !== 'on',
    partFile: hash.get('part') ?? '', socket: hash.get('on') ?? '',
    withFile: hash.get('with') ?? '', withClip: hash.get('withclip') ?? '', same: hash.has('same'),
    draw: DRAWS[hash.get('draw')] ? hash.get('draw') : 'shaded', light: LIGHTS[hash.get('light')] ? hash.get('light') : 'stage', background: BACKGROUNDS[hash.get('bg')] ? hash.get('bg') : 'grey',
    grid: hash.has('grid'), axes: hash.has('axes'), turntable: hash.has('turn'), hidden: new Set(listedNumbers('hide')), picked: hash.has('pick') ? Number(hash.get('pick')) : null,
  };
}

const state = {
  file: ASKED.get('file') ?? '', item: null, dropped: null, gltf: null, root: null, twin: null, beside: null, report: null, checked: null, checking: false, counts: null, rigged: false, clips: new Map(), fps: new Map(),
  part: null, players: [], overlays: [], ready: false, ...wordsOf(new URLSearchParams(location.hash.slice(1))), ...(PICTURE && { playing: false, time: 0 }),
  nodes: [], drawer: null, helpers: { grid: null, axes: null, box: null }, compare: kept('compare', false), opening: 0, pictured: 0, besideOpening: 0, then: [], shown: '', tall: 0, lanes: lanesKept([]),
};

const switchOf = (key, after = () => {}) => toggle(state[key], (on) => {
  state[key] = on;
  after();
  showView();
  pose();
  keepAddress();
});
const choiceOf = (key, words) => choice(Object.entries(words), state[key], (value) => {
  state[key] = value;
  showView();
  keepAddress();
});
const BACKGROUND_WORDS = Object.fromEntries(Object.keys(BACKGROUNDS).map((name) => [name, name[0].toUpperCase() + name.slice(1)]));
const SWITCHES = ['turntable', 'grid', 'axes', 'mesh', 'skeleton', 'names'];
const CHOICES = ['draw', 'light', 'background'];
const viewControls = {
  turntable: switchOf('turntable'), grid: switchOf('grid'), axes: switchOf('axes'),
  mesh: switchOf('mesh', () => showParts()), skeleton: switchOf('skeleton'), names: switchOf('names'),
  draw: choiceOf('draw', DRAWS), light: choiceOf('light', LIGHTS), background: choiceOf('background', BACKGROUND_WORDS),
};
const usualView = element('button', { type: 'button', textContent: 'Back to the usual view', title: 'Every setting above as the page opens' });
const usualRow = element('div', { className: 'actions' }, usualView);
const firstPortrait = featured(ASKED);
const portraitStart = firstPortrait && !ASKED.has('file') && (!ASKED.has('item') || ASKED.get('item') === firstPortrait);
const firstArena = [NODE, CAMERA].some((word) => ASKED.has(word))
  ? PLAIN_STAGE[0].id : arenaAsked(PLAIN_STAGE, portraitStart ? { usual: PLAIN_STAGE[0].id } : {});
const arenaChoice = PICTURE ? null : arenaRow({ own: PLAIN_STAGE, value: firstArena, onPick: showArena });
let settingsShape = '';

function drawSettings() {
  const collection = files?.collection ?? null;
  const shape = `${state.rigged} ${Boolean(arena.on)} ${Boolean(collection)}`;
  if (shape === settingsShape) return;
  settingsShape = shape;
  const row = (key, label, title) => ({ label, title, control: viewControls[key] });
  settingsMenu([
    { title: 'List', rows: [{ label: 'Collection', title: 'Show only the models of one collection: a named list you fill from the pages or with the collection verb', shown: Boolean(collection), control: collection }] },
    { title: 'View', rows: [
      row('turntable', 'Turntable', 'Turn around the model (T)'),
      row('grid', 'Grid', 'A floor grid of one metre squares (G)'),
      row('axes', 'Axes', 'The axes at the origin: x red, y green (up), z blue'),
    ] },
    { title: 'Rig', rows: [
      row('mesh', 'Mesh', 'The mesh'),
      row('skeleton', 'Skeleton', 'Bones over the mesh: body bones blue, extra bones orange, sockets green, helper nodes purple'),
      row('names', 'Bone names', 'Every bone\'s name beside it'),
    ].map((one) => ({ ...one, shown: state.rigged })) },
    { title: 'Place', rows: arenaChoice ? [arenaChoice] : [] },
    { title: 'Drawing', rows: [
      row('draw', 'Draw', 'Shaded, its wireframe, its normals, or one texture channel at a time (where a material has no texture, its factor)'),
      { ...row('light', 'Light', 'The stage\'s sun and sky, a room\'s soft reflections, or flat'), shown: !arena.on },
      { ...row('background', 'Background', 'The colour behind the model'), shown: !arena.on },
      { control: usualRow },
    ] },
  ], { before: $('keysButton'), title: 'How the model is drawn: turning, grid, rig, drawing, light, arena' });
}

let portrait;

function keepAddress() {
  if (PICTURE) return;
  const words = new URLSearchParams();
  if (state.first) words.set('clip', state.first);
  if (state.second) words.set('second', state.second);
  if (state.second) words.set('mode', state.mode);
  if (state.second && state.mode === 'after') words.set('blend', String(state.blend));
  if (state.withFile) words.set('with', state.withFile);
  if (state.withFile && state.withClip) words.set('withclip', state.withClip);
  if (state.withFile && state.same) words.set('same', '');
  if (state.partFile) words.set('part', state.partFile);
  if (state.partFile && state.socket) words.set('on', state.socket);
  if (!state.playing) {
    words.set('paused', '');
    words.set('at', state.time.toFixed(3));
  }
  if (state.speed !== 1) words.set('speed', String(state.speed));
  if (!state.loop) words.set('loop', 'off');
  if (state.boxes) words.set('boxes', '');
  if (state.skeleton) words.set('skeleton', 'on');
  if (state.names) words.set('names', '');
  if (!state.mesh) words.set('mesh', 'off');
  if (!state.still) words.set('travel', 'on');
  if (state.draw !== 'shaded') words.set('draw', state.draw);
  if (state.light !== 'stage') words.set('light', state.light);
  if (state.background !== 'grey') words.set('bg', state.background);
  if (state.grid) words.set('grid', '');
  if (state.axes) words.set('axes', '');
  if (state.turntable) words.set('turn', '');
  if (state.hidden.size) words.set('hide', [...state.hidden].sort((a, b) => a - b).join('.'));
  if (state.picked !== null) words.set('pick', String(state.picked));
  keep('view', Object.fromEntries(VIEW_WORDS.filter((word) => words.has(word)).map((word) => [word, words.get(word)])));
  const query = new URLSearchParams(location.search);
  if (portrait?.has(state.first)) query.set('pose', state.first.toLowerCase());
  else query.delete('pose');
  if (query.has('gallery')) for (const key of ['gallery', 'tab', 'study', 'view', 'opening']) query.delete(key);
  query.delete('file');
  query.delete('item');
  if (state.item) query.set('item', state.item.id);
  else if (state.file && !state.dropped) query.set('file', state.file);
  const search = query.size ? `?${query}` : '';
  history.replaceState(null, '', `${location.pathname}${search}#${words.toString().replace(/=(&|$)/g, '$1')}`);
}

function kindsOf(root, report) {
  const extras = new Set(report?.facts?.extras ?? []);
  const kinds = new Map();
  const skinned = Boolean(root.getObjectsByProperty('isBone', true).length);
  const skeleton = new Set(skeletonNodes(root).values());
  root.traverse((node) => {
    if (node.isBone || (!skinned && skeleton.has(node) && !node.name.startsWith('socket_'))) kinds.set(node, extras.has(node.name) ? 'extra' : 'body');
    else if (node.name.startsWith('socket_')) kinds.set(node, 'socket');
  });
  root.traverse((node) => {
    if (kinds.has(node) || node.isMesh || node === root) return;
    for (let up = node.parent; up; up = up.parent) if (up.isBone) return kinds.set(node, 'helper');
  });
  return kinds;
}

function overlayOf(root, kinds, height) {
  const group = new Group();
  const pairs = [...kinds.keys()].filter((node) => kinds.has(node.parent));
  const positions = new Float32Array(pairs.length * 6), colours = new Float32Array(pairs.length * 6);
  pairs.forEach((node, k) => {
    const colour = new Color(KIND_COLOURS[kinds.get(node)]);
    colour.toArray(colours, k * 6);
    colour.toArray(colours, k * 6 + 3);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
  const lines = new LineSegments(geometry, new LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true }));
  lines.renderOrder = 10;
  lines.frustumCulled = false;
  group.add(lines);
  const markers = [], tags = [];
  const marker = new OctahedronGeometry(height * 0.012);
  for (const [node, kind] of kinds) {
    if (kind === 'socket' || kind === 'helper') {
      const dot = new Mesh(marker, new MeshBasicMaterial({ color: KIND_COLOURS[kind], depthTest: false, transparent: true }));
      dot.renderOrder = 11;
      group.add(dot);
      markers.push({ node, dot });
    }
    const tag = Object.assign(document.createElement('span'), { className: `bone ${kind}`, textContent: node.name });
    const label = new CSS2DObject(tag);
    label.userData.kind = kind;
    node.add(label);
    tags.push(label);
  }
  scene.add(group);
  const at = new Vector3();
  return {
    update() {
      group.visible = state.skeleton;
      pairs.forEach((node, k) => {
        node.parent.getWorldPosition(at).toArray(positions, k * 6);
        node.getWorldPosition(at).toArray(positions, k * 6 + 3);
      });
      geometry.attributes.position.needsUpdate = true;
      for (const { node, dot } of markers) node.getWorldPosition(dot.position);
      for (const tag of tags) tag.visible = state.skeleton && (state.names || tag.userData.kind === 'socket' || tag.userData.kind === 'helper');
    },
    remove() {
      scene.remove(group);
      for (const tag of tags) tag.removeFromParent();
    },
  };
}

const clipNamed = (name) => state.clips.get(name);
const lengthOf = (name) => clipNamed(name)?.duration ?? 0;
const marksOf = (name) => state.report?.clips?.find((marks) => marks.clip === name) ?? null;
const sequenceStart = () => Math.max(0, lengthOf(state.first) - state.blend);

function fpsOf(name) {
  if (state.fps.has(name)) return state.fps.get(name);
  const clip = clipNamed(name);
  const track = clip?.tracks.reduce((most, one) => (one.times.length > (most?.times.length ?? 0) ? one : most), null);
  const step = track && track.times.length > 1 ? (track.times.at(-1) - track.times[0]) / (track.times.length - 1) : 0;
  const fps = marksOf(name)?.fps ?? (step > 0 ? Math.min(MOST_FPS, Math.max(1, Math.round(1 / step))) : FPS);
  state.fps.set(name, fps);
  return fps;
}

function besideClip() {
  const beside = state.beside;
  if (!beside || state.same) return '';
  if (beside.own.has(state.first)) return state.first;
  if (beside.own.has(state.withClip)) return state.withClip;
  return beside.own.keys().next().value ?? '';
}

function sequenceLength() {
  if (!state.first) return 0;
  if (!state.second) return lengthOf(state.first);
  if (state.mode === 'side') return Math.max(lengthOf(state.first), lengthOf(state.second));
  return sequenceStart() + lengthOf(state.second);
}

const totalLength = () => Math.max(sequenceLength(), state.beside?.own.get(besideClip())?.duration ?? 0);

function layersAt(time) {
  if (!state.first) return { main: [], twin: [] };
  if (!state.second) return { main: [{ clip: state.first, time }], twin: [] };
  if (state.mode === 'side') return { main: [{ clip: state.first, time }], twin: [{ clip: state.second, time }] };
  const start = sequenceStart();
  if (time < start) return { main: [{ clip: state.first, time }], twin: [] };
  const weight = fadeWeight(time - start, Math.min(state.blend, lengthOf(state.first)));
  if (weight >= 1) return { main: [{ clip: state.second, time: time - start }], twin: [] };
  return { main: [{ clip: state.first, time, weight: 1 - weight }, { clip: state.second, time: time - start, weight }], twin: [] };
}

function pose() {
  if (portrait?.needs(state)) return;
  const { main, twin } = layersAt(state.time);
  if (portrait?.sample(state, camera, controls, Math.max(1, view.clientWidth) / Math.max(1, view.clientHeight))) {
    frame();
  }
  if (!portrait?.active) state.players[0]?.pose(main);
  if (state.twin) state.players[1]?.pose(twin);
  if (state.part) state.part.player.pose(main.filter((layer) => state.part.player.has(layer.clip)));
  const beside = state.beside;
  if (beside?.player) {
    const own = besideClip();
    beside.player.pose(state.same ? main.map((layer) => ({ ...layer, clip: FROM_BODY + layer.clip })).filter((layer) => beside.player.has(layer.clip)) : own ? [{ clip: own, time: state.time }] : []);
  }
  for (const overlay of [...state.overlays, beside?.overlay]) overlay?.update();
  state.helpers.box?.update();
}

function marksTicks() {
  if (!state.first) return { ticks: [], bars: [] };
  const first = marksOnTimeline(marksOf(state.first), { until: state.second && state.mode === 'after' ? lengthOf(state.first) : Infinity });
  if (!state.second || state.mode === 'side') return first;
  const second = marksOnTimeline(marksOf(state.second), { offset: sequenceStart() });
  return { ticks: [...first.ticks, ...second.ticks], bars: [...first.bars, ...second.bars] };
}

function drawStrip() {
  if (!state.clips.size || portrait?.needs(state)) return;
  const length = totalLength();
  const spans = !state.first ? [] : state.second && state.mode === 'after'
    ? [{ from: 0, to: lengthOf(state.first), label: state.first, colour: '#3b4a63' }, { from: sequenceStart(), to: sequenceStart() + lengthOf(state.second), label: state.second, colour: '#4f6a46' }]
    : [{ from: 0, to: lengthOf(state.first), label: state.first, colour: '#3b4a63' }];
  const tall = drawLanes(timeline, { length, now: state.time, spans, ...marksTicks(), kept: state.lanes });
  if (tall !== state.tall) {
    state.tall = tall;
    timeline.style.height = `${tall}px`;
  }
  const fps = fpsOf(state.first);
  const shown = `${state.time.toFixed(2)}| / ${length.toFixed(2)} s · frame ${Math.round(state.time * fps)} / ${Math.round(length * fps)} · ${fps} fps|${state.playing}`;
  if (shown === state.shown) return;
  state.shown = shown;
  const [seconds, rest] = shown.split('|');
  $('clock').replaceChildren(seconds, element('small', { textContent: rest }));
  $('play').querySelector('path').setAttribute('d', state.playing ? ICONS.pause : ICONS.play);
}

const boxOf = (root) => new Box3().setFromObject(root, true);
const bodies = () => [state.root, state.twin, state.beside?.root].filter(Boolean);

function wholeBox() {
  const box = new Box3();
  for (const root of bodies()) box.union(boxOf(root));
  return box;
}

function frameBroadside({ facing, diagonal, seen }) {
  const upright = new Vector3(0, 1, 0).projectOnPlane(facing), up = PICTURE ? diagonal : upright.length() > 0.05 ? upright.normalize() : new Vector3(0, 0, -1);
  const { centre, w, h, d } = seen(up), reach = Math.max(h, w / camera.aspect) * (PICTURE ? THING_FIT : FIT) / 2 / Math.tan((FOV * Math.PI) / 360) + d / 2;
  camera.position.copy(centre).addScaledVector(facing, reach);
  if (PICTURE) {
    camera.up.copy(up);
    sun.position.copy(camera.position).addScaledVector(up, reach * 0.6);
    sun.target.position.copy(centre);
    sun.target.updateMatrixWorld();
  }
  return { centre, reach };
}

function frameWhole(bounds) {
  const box = bounds ?? wholeBox();
  const size = box.getSize(new Vector3()), centre = box.getCenter(new Vector3());
  const height = Math.max(0.1, size.y), wide = PICTURE ? Math.hypot(size.x, size.z) : Math.max(size.x, size.z);
  const across = bodies().length > 1 ? Math.max(height, wide / camera.aspect) : Math.max(wide, height) / Math.min(1, camera.aspect);
  const reach = (across * FIT) / 2 / Math.tan((FOV * Math.PI) / 360);
  camera.position.set(centre.x + reach * 0.35, centre.y + height * 0.1, centre.z + reach);
  return { centre, reach };
}

function frame(bounds) {
  if (!state.root || placeView(camera, controls)) return;
  if (portrait) {
    camera.clearViewOffset();
    camera.zoom = 1;
    camera.fov = FOV;
  }
  camera.up.set(0, 1, 0);
  const side = state.rigged || bodies().length > 1 ? null : broadside(state.root);
  floor.visible = !(PICTURE && side);
  const { centre, reach } = side ? frameBroadside(side) : frameWhole(bounds);
  camera.near = Math.max(0.005, reach / 200);
  camera.far = Math.max(200, reach * 20);
  camera.updateProjectionMatrix();
  controls.target.copy(centre);
  controls.update();
}

async function showArena(id) {
  if (!(await arena.show(id))) return;
  fitStage();
  await buildView();
}

function fitStage(box = wholeBox()) {
  if (box.isEmpty()) return showView();
  const size = box.getSize(new Vector3()), centre = box.getCenter(new Vector3());
  const reach = Math.max(1, Math.max(size.x, size.y, size.z) / 2);
  arena.on?.standAt(state.rigged ? 0 : box.min.y - ABOVE_THE_GROUND);
  floor.scale.setScalar(reach);
  floor.position.x = centre.x;
  sun.position.copy(sunAt).multiplyScalar(reach);
  sun.position.x += centre.x;
  sun.target.position.x = centre.x;
  sun.target.updateMatrixWorld();
  Object.assign(sun.shadow.camera, { left: shadowBox.left * reach, right: shadowBox.right * reach, top: shadowBox.top * reach, bottom: shadowBox.bottom * reach, near: shadowBox.near, far: shadowBox.far * reach });
  sun.shadow.camera.updateProjectionMatrix();
  for (const helper of [state.helpers.grid, state.helpers.axes]) helper?.removeFromParent();
  const across = Math.max(2, Math.ceil(Math.max(size.x + Math.abs(centre.x) * 2, size.z) * 2));
  state.helpers.grid = new GridHelper(across, across, '#4b5563', '#6b7380');
  state.helpers.grid.position.y = 0.001;
  state.helpers.axes = new AxesHelper(Math.max(0.5, Math.max(size.x, size.y, size.z) * 0.6));
  state.helpers.axes.renderOrder = 9;
  scene.add(state.helpers.grid, state.helpers.axes);
  showView();
}

function showView() {
  if (!arena.on) scene.background = new Color(BACKGROUNDS[state.background]);
  light(arena.on ? 'arena' : state.light);
  floor.material.visible = !arena.on;
  drawSettings();
  state.drawer?.show(state.draw);
  state.beside?.drawer.show(state.draw);
  if (state.helpers.grid) state.helpers.grid.visible = state.grid;
  if (state.helpers.axes) state.helpers.axes.visible = state.axes;
  controls.autoRotate = state.turntable;
  for (const [id, key] of [['inPlace', 'still'], ['loop', 'loop'], ['boxes', 'boxes'], ['same', 'same'], ['compare', 'compare']]) $(id).setAttribute('aria-pressed', String(state[key]));
  for (const key of SWITCHES) viewControls[key].checked = state[key];
  for (const key of CHOICES) viewControls[key].value = state[key];
  $('speed').value = String(state.speed);
  $('settingsButton').classList.toggle('changed', Object.entries(USUAL_VIEW).some(([key, usual]) => state[key] !== usual));
}

function removeBeside() {
  const beside = state.beside;
  if (!beside) return;
  scene.remove(beside.root);
  beside.overlay?.remove();
  beside.drawer.dispose();
  state.beside = null;
}

function clearModel() {
  if (portrait) {
    portrait.dispose();
    portrait = null;
    camera.clearViewOffset();
    camera.zoom = 1;
    camera.fov = FOV;
    resize();
  }
  for (const overlay of state.overlays) overlay.remove();
  for (const root of [state.root, state.twin]) if (root) scene.remove(root);
  state.part?.scene.removeFromParent();
  state.helpers.box?.removeFromParent();
  state.drawer?.dispose();
  Object.assign(state, { root: null, twin: null, part: null, players: [], overlays: [], gltf: null, report: null, checked: null, checking: false, counts: null, rigged: false, clips: new Map(), fps: new Map(), nodes: [], drawer: null });
  state.helpers.box = null;
  showFacts();
}

const clipsIn = (animations) => new Map(animations.map((clip) => [clip.name, state.still ? inPlace(clip) : clip]));

function bindBeside() {
  const beside = state.beside;
  if (!beside) return;
  beside.own = clipsIn(beside.raw);
  const borrowed = [...state.clips.values()].map((clip) => Object.assign(clip.clone(), { name: FROM_BODY + clip.name }));
  beside.player = player(beside.root, [...beside.own.values(), ...borrowed]);
}

function bindClips() {
  state.clips = new Map([...(portrait?.clips ?? []).map(clip => [clip.name, clip]), ...clipsIn(state.gltf.animations)]);
  state.fps = new Map((portrait?.clips ?? []).map(({ name }) => [name, portrait.fps(name)]));
  state.players[0] = player(state.root, [...state.clips.values()]);
  bindBeside();
}

function placeBodies() {
  if (state.twin) {
    scene.remove(state.twin);
    state.overlays[1]?.remove();
    state.overlays.length = Math.min(state.overlays.length, 1);
    state.players.length = Math.min(state.players.length, 1);
    state.twin = null;
  }
  if (!state.root || (!state.beside && !(state.second && state.mode === 'side'))) return;
  const box = boxOf(state.root);
  const width = box.max.x - box.min.x;
  if (state.second && state.mode === 'side') {
    state.twin = cloneRigged(state.root);
    for (const label of state.twin.getObjectsByProperty('isCSS2DObject', true)) label.removeFromParent();
    state.twin.position.x = width * SIDE_GAP + BODY_GAP;
    scene.add(state.twin);
    state.players[1] = player(state.twin, [...state.clips.values()]);
    if (state.rigged) state.overlays[1] = overlayOf(state.twin, kindsOf(state.twin, state.report), box.max.y - box.min.y);
  }
  const beside = state.beside;
  if (beside) {
    const right = (state.twin?.position.x ?? 0) + box.max.x;
    beside.root.position.x = right + BODY_GAP + Math.max(width, beside.width) * (SIDE_GAP - 1) - beside.left;
  }
}

function showCheck(report) {
  const box = $('check'), verdict = $('verdict');
  box.replaceChildren();
  verdict.className = '';
  const fact = (label, text) => box.append(element('div', { className: 'fact' }, element('em', { textContent: `${label} ` }), text));
  if (report.error) {
    say(verdict, report.error, true);
    box.append(element('div', { className: 'say bad', textContent: report.error }));
    return;
  }
  if (report.ok) {
    const { facts } = report;
    say(verdict, 'On the Studio skeleton');
    verdict.className = 'good';
    fact('height', `${facts.height} m, ${facts.bones} body bones, ${facts.clips} clips`);
    fact(`extra bones (${facts.extras.length})`, listed(facts.extras));
    fact(`sockets (${facts.sockets.length})`, listed(facts.sockets));
    fact(`helper nodes (${facts.helpers.length})`, listed(facts.helpers));
  } else {
    say(verdict, `${report.faults.length} fault${report.faults.length === 1 ? '' : 's'}: not on the Studio skeleton`, true);
    for (const group of faultGroups(report.faults)) {
      if (!group.items.length) box.append(element('div', { className: 'single', textContent: group.head }));
      else box.append(element('details', {}, element('summary', { textContent: `${group.head}: ${group.items.slice(0, FACT_NAMES).join(', ')}${group.items.length > FACT_NAMES ? ', ...' : ''}` }), element('ul', {}, ...group.items.map((item) => element('li', { textContent: item })))));
    }
    if (report.fit) {
      box.append(element('h3', { textContent: report.fit.chosen ? `Family: ${report.fit.chosen}` : `No family found by its names; closest ${report.fit.closest}` }));
      const table = element('table');
      const refused = report.fit.families.some((one) => one.refused);
      table.createTHead().insertRow().append(...['map', 'found', 'body', 'required', ...(refused ? ['refused'] : []), 'faults'].map((word) => element('th', { textContent: word })));
      const body = table.createTBody();
      for (const one of report.fit.families) {
        const row = body.insertRow();
        row.classList.toggle('chosen', one.family === (report.fit.chosen ?? report.fit.closest));
        for (const value of [one.family, one.detected && one.generator ? 'yes' : 'no', one.body, `${one.required}/20`, ...(refused ? [one.refused] : []), one.faults]) row.insertCell().textContent = value;
      }
      box.append(table);
      if (!report.intake) box.append(element('div', { className: 'say', textContent: 'No map finds the body: not a humanoid rig.' }));
      else {
        const copy = element('button', { type: 'button', textContent: 'Copy' });
        copy.addEventListener('click', async () => {
          await navigator.clipboard.writeText(report.intake).then(() => { copy.textContent = 'Copied'; }, () => { copy.textContent = 'Select it by hand'; });
          setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
        });
        box.append(element('h3', { textContent: 'Convert it once' }), element('div', { className: 'command' }, element('code', { textContent: report.intake }), copy));
      }
    }
  }
  if (report.parts?.length) fact('parts written beside it', listed(report.parts));
}

function unfold(id) {
  showInspector(true);
  $(id).open = true;
  $(id).scrollIntoView({ block: 'nearest' });
}

function showFacts() {
  const chips = [];
  const chip = (box, className, title, ...children) => {
    const made = element('button', { type: 'button', className, title }, ...children);
    made.addEventListener('click', () => unfold(box));
    chips.push(made);
  };
  const report = state.checked;
  if (state.checking) chip('rigBox', '', 'The rig check is running', 'checking the rig...');
  else if (state.rigged && report?.ok) chip('rigBox', 'good', 'The rig check passes: open it', 'Studio skeleton');
  else if (state.rigged && report?.faults) chip('rigBox', 'bad', 'Not on the Studio skeleton: open the rig check', `${report.faults.length} rig fault${report.faults.length === 1 ? '' : 's'}`);
  else if (state.rigged) chip('rigBox', 'bad', report?.error ?? 'No rig check', 'no rig check');
  if (state.counts) {
    const rows = Object.fromEntries(countRows(state.counts));
    const height = report?.facts?.height ?? state.counts.box?.size[1];
    const [amount, unit] = rows.file.split(' ');
    if (height) chip('countsBox', '', 'Its height: open the counts', element('b', { textContent: Number(height).toFixed(2) }), ' m tall');
    chip('countsBox', '', 'Open the counts', element('b', { textContent: rows.triangles }), ' triangles');
    chip('countsBox', '', "The file's size: open the counts", element('b', { textContent: amount }), ` ${unit}`);
  }
  $('facts').replaceChildren(...chips);
}

function trianglesUnder(node) {
  let count = 0;
  node.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.geometry) return;
    const { index, attributes } = mesh.geometry;
    count += Math.floor((index ? index.count : attributes.position?.count ?? 0) / 3);
  });
  return count;
}

function sceneCounts(root, bytes) {
  const counts = { bytes, triangles: 0, vertices: 0, draws: 0, materials: 0, textures: [], box: null };
  const materials = new Set();
  root.traverse((node) => {
    if (!node.isMesh || !node.geometry) return;
    counts.triangles += trianglesUnder(node);
    counts.vertices += node.geometry.attributes.position?.count ?? 0;
    const used = [node.material].flat();
    counts.draws += Math.max(1, node.geometry.groups.length);
    for (const material of used) materials.add(material);
  });
  counts.materials = materials.size;
  const box = boxOf(root);
  if (!box.isEmpty()) counts.box = { min: box.min.toArray(), max: box.max.toArray(), size: box.getSize(new Vector3()).toArray() };
  return counts;
}

const nameOf = (node) => node.name || `(${node.type.toLowerCase()})`;

function showCounts() {
  if (!state.counts) return;
  const counted = countRows(state.counts);
  const value = (name) => counted.find(([word]) => word === name)[1];
  $('countsLine').textContent = `${value('draws')} draws · ${value('materials')} materials`;
  const rows = element('dl');
  for (const [name, said] of counted) rows.append(element('dt', { textContent: name }), element('dd', { textContent: said }));
  const parts = [rows];
  const textures = textureRows(state.counts);
  if (textures.length) {
    const list = element('dl');
    for (const [uses, size, name] of textures) list.append(element('dt', { textContent: uses, title: name }), element('dd', { textContent: size }));
    parts.push(element('h3', { textContent: `Textures (${textures.length})` }), list);
  }
  const picked = state.nodes[state.picked];
  if (picked) parts.push(element('div', { className: 'picked', textContent: `${nameOf(picked.node)}: ${thousands(trianglesUnder(picked.node))} triangles` }));
  $('counts').replaceChildren(...parts);
}

function listNodes() {
  const skeleton = new Set(skeletonNodes(state.root).values());
  const nodes = [];
  const walk = (node, depth) => {
    if (node.isBone || skeleton.has(node) || node.isCSS2DObject) return;
    nodes.push({ node, depth });
    for (const child of node.children) walk(child, depth + 1);
  };
  for (const child of state.root.children) walk(child, 0);
  state.nodes = nodes;
  if (state.picked !== null && !nodes[state.picked]) state.picked = null;
  for (const index of [...state.hidden]) if (!nodes[index]) state.hidden.delete(index);
  const picked = nodes[state.picked];
  $('partsLine').textContent = [`${nodes.length} nodes`, picked && `picked ${nameOf(picked.node)}`, state.hidden.size && `${state.hidden.size} hidden`].filter(Boolean).join(' · ');
  $('nodes').replaceChildren(...nodes.map(({ node, depth }, index) => {
    const hide = element('button', { type: 'button', textContent: state.hidden.has(index) ? 'Show' : 'Hide' });
    const item = element('li', { title: `${nameOf(node)}: ${thousands(trianglesUnder(node))} triangles` }, element('span', { textContent: nameOf(node) }), hide);
    item.style.setProperty('--depth', depth);
    item.classList.toggle('on', index === state.picked);
    item.classList.toggle('hidden', state.hidden.has(index));
    item.addEventListener('click', (event) => {
      if (event.target === hide) {
        if (state.hidden.has(index)) state.hidden.delete(index);
        else state.hidden.add(index);
      } else state.picked = state.picked === index ? null : index;
      partsChanged();
    });
    return item;
  }));
}

function showParts() {
  state.nodes.forEach(({ node }, index) => {
    node.visible = !state.hidden.has(index) && (state.mesh || !node.isMesh);
  });
  state.helpers.box?.removeFromParent();
  state.helpers.box = null;
  const picked = state.nodes[state.picked];
  if (!picked) return;
  state.helpers.box = new BoxHelper(picked.node, PICKED);
  state.helpers.box.renderOrder = 12;
  state.helpers.box.material.depthTest = false;
  scene.add(state.helpers.box);
}

function partsChanged() {
  listNodes();
  showParts();
  showCounts();
  keepAddress();
}

const clipNote = (name, length = lengthOf(name)) => {
  const marks = marksOf(name);
  const main = marks?.strikes?.find((strike) => strike.main);
  if (!length) return '';
  return `${length.toFixed(2)} s${marks?.loop ? ' · loops' : ''}${main ? ` · ${main.limb} ${main.contact.at.toFixed(2)} s` : ''}`;
};

function showClips() {
  $('clip').querySelector('span').textContent = state.first || 'no clip';
  clips.show({ names: [...state.clips.keys()], sets: portrait?.sets ?? [], current: comparison.on && comparison.source !== 'clip' ? '' : state.first, marksOf, factsOf: (name) => clipFacts(lengthOf(name), marksOf(name)) });
  $('boxes').hidden = !portrait?.moves;
  $('boxes').disabled = !portrait?.boxed(state.first);
  $('second').querySelector('span').textContent = state.second || 'none';
  for (const button of $('mode').children) button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode));
  $('blendBox').hidden = !state.second || state.mode !== 'after';
  $('blend').value = String(state.blend);
  $('compareRow').hidden = !(state.compare || state.second || state.withFile);
  $('with').querySelector('span').textContent = state.withFile ? fileName(state.withFile) : 'none';
  const beside = state.beside;
  $('same').hidden = !beside;
  $('withClip').hidden = !beside || state.same || !beside.own.size;
  if (beside) $('withClip').querySelector('span').textContent = besideClip() ? `${besideClip()}${besideClip() === state.first ? '' : ' (its own)'}` : '';
}

function showDistance() {
  const box = $('distance');
  const table = state.report?.distance;
  box.classList.remove('good');
  if (!state.first || !state.second) return say(box, '');
  if (!table) return say(box, 'pose gap: needs the rig check');
  const gap = (from, to) => table.gaps[table.rows.indexOf(from)]?.[table.columns.indexOf(to)];
  const hundredths = (value) => (value === undefined ? '?' : String(Math.round(value * 100)));
  const there = gap(state.first, state.second), back = gap(state.second, state.first);
  say(box, `pose gap: ${hundredths(there)} into ${state.second}, ${hundredths(back)} back`);
  box.classList.toggle('good', there !== undefined && there * 100 <= LEG_LIMIT);
}

function listSockets() {
  const select = $('socket');
  const nodes = [];
  const skeleton = state.root ? new Set(skeletonNodes(state.root).values()) : new Set();
  state.root?.traverse((node) => { if (node.name.startsWith('socket_') || skeleton.has(node)) nodes.push(node.name); });
  const sockets = nodes.filter((name) => name.startsWith('socket_'));
  select.replaceChildren(...[...sockets, ...nodes.filter((name) => !name.startsWith('socket_'))].map((name) => new Option(name, name)));
  if (!state.socket || !nodes.includes(state.socket)) state.socket = sockets[0] ?? 'RightHand';
  select.value = state.socket;
}

async function hangPart() {
  state.part?.scene.removeFromParent();
  state.part = null;
  const box = $('partSay');
  say(box, '');
  $('part').querySelector('span').textContent = state.partFile ? fileName(state.partFile) : 'none';
  $('partLine').textContent = state.partFile ? `${fileName(state.partFile)} on ${state.socket}` : 'none';
  if (!state.partFile || !state.root || !state.rigged) return;
  const url = MODELS[state.partFile];
  if (!url) return say(box, `no file ${state.partFile} in the content folder`, true);
  const holder = state.root.getObjectByName(state.socket);
  if (!holder) return say(box, `the model has no node ${state.socket}`, true);
  const gltf = await gltfLoader().loadAsync(url);
  holder.add(gltf.scene);
  const own = gltf.animations;
  state.part = { scene: gltf.scene, player: player(gltf.scene, own) };
  const shared = own.filter((clip) => state.clips.has(clip.name)).length;
  say(box, `${own.length} clips of its own, ${shared} named as the body's, played with them`);
  pose();
}

async function openBeside() {
  const asked = ++state.besideOpening;
  removeBeside();
  if (!state.withFile || !state.root) return showClips();
  const url = MODELS[state.withFile];
  if (!url) return showClips();
  const gltf = await gltfLoader().loadAsync(url);
  if (asked !== state.besideOpening || !state.root) return;
  const root = gltf.scene;
  root.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = true;
    if (node.isSkinnedMesh) node.frustumCulled = false;
  });
  const box = boxOf(root);
  const rigged = hasSkeleton(gltf.parser.json);
  state.beside = { root, raw: gltf.animations, own: new Map(), player: null, drawer: drawer(root), width: box.max.x - box.min.x, left: box.min.x, overlay: null };
  scene.add(root);
  if (rigged) state.beside.overlay = overlayOf(root, kindsOf(root, null), box.max.y - box.min.y);
  bindBeside();
  placeBodies();
  fitStage();
  frame();
  changed();
  await buildView();
}

const foldKey = (id) => `${id}:${state.clips.size ? 'clips' : 'still'}`;

function showSections() {
  const moving = state.clips.size > 0;
  $('rigBox').hidden = !state.rigged;
  $('partBox').hidden = !state.rigged;
  $('countsBox').hidden = !state.counts;
  $('partsBox').hidden = !state.root;
  $('time').hidden = !moving;
  $('clipsBox').hidden = !moving;
  drawSettings();
  const folds = kept('folds', {});
  for (const id of FOLDS) $(id).open = folds[foldKey(id)] ?? (id === 'rigBox' ? Boolean(state.checked && !state.checked.ok) : !moving && OPEN_WHEN_STILL.includes(id));
}

let selection = 0;
function changed() {
  const request = ++selection;
  if (portrait?.needs(state)) {
    // An ordinary source clip can open before any presentation code is
    // imported. Keep its last frame visible until the chosen pose is ready.
    const pending = portrait;
    showClips();
    state.shown = '';
    $('clock').textContent = `Loading ${pending.has(state.first) ? state.first : state.second}…`;
    pending.prepare(state.first, state.second).then(() => {
      if (pending === portrait && request === selection) changed();
    }, error => {
      if (pending !== portrait || request !== selection) return;
      console.error(error);
      portrait = null;
      bindClips();
      state.first = standingClip([...state.clips.keys()]);
      state.second = '';
      changed();
    });
    return;
  }
  if (portrait?.bake(state) && state.beside) bindBeside();
  state.time = Math.min(state.time, totalLength());
  placeBodies();
  state.drawer?.show(state.draw);
  showClips();
  showDistance();
  hangPart();
  pose();
  keepAddress();
  comparison.follows(state.first, portrait?.has(state.first) ? null : clipNamed(state.first) ?? null);
}

function labelChannels() {
  const has = new Set();
  state.root?.traverse((node) => {
    for (const material of [node.material].flat().filter(Boolean)) for (const [draw, slot] of Object.entries(CHANNEL_MAPS)) if (material[slot]) has.add(draw);
  });
  for (const option of viewControls.draw.options) option.textContent = `${DRAWS[option.value]}${CHANNEL_MAPS[option.value] && state.root && !has.has(option.value) ? ' (factor only)' : ''}`;
}

const folderOf = (url) => url.slice(0, url.lastIndexOf('/') + 1);

function showFile(name, path, words, bad = false) {
  const shownName = state.item?.title ?? modelName(name);
  $('name').querySelector('span').textContent = shownName;
  $('name').querySelector('small').textContent = state.item ? state.item.note ?? '' : path.split('/').at(-2) ?? '';
  $('name').title = words;
  $('name').classList.toggle('bad', bad);
  $('dropped').hidden = !state.dropped;
  $('filePath').textContent = words;
  $('filePath').classList.toggle('bad', bad);
  document.title = `${shownName} · ${shell.models} · Studio`;
  files.show(state.item?.id ?? path);
}

async function loaded(bytes, name, url) {
  if (/\.fbx$/i.test(name)) {
    const group = new FBXLoader().parse(bytes.buffer, folderOf(url));
    return { gltf: { scene: group, animations: group.animations }, counts: sceneCounts(group, bytes.byteLength), rigged: group.getObjectsByProperty('isBone', true).length > 0, glb: false };
  }
  const parts = glbParts(bytes);
  return { gltf: await gltfLoader().parseAsync(bytes.buffer, folderOf(url)), counts: countsOf(parts, bytes.byteLength), rigged: hasSkeleton(parts.json), glb: true };
}

function showPlaceholder(item) {
  $('placeholder').hidden = !item;
  app.classList.toggle('unmade', Boolean(item));
  if (!item) return;
  const picture = $('placeholder').querySelector('img');
  picture.hidden = !item.picture;
  for (const shape of $('placeholder').querySelectorAll('svg')) shape.style.display = !item.picture && shape.dataset.shape === (files.isFigure(item) ? 'figure' : 'thing') ? '' : 'none';
  if (item.picture) picture.src = projectUrl(item.picture);
  $('placeholder').querySelector('span').textContent = `${STATUS_TITLES[item.status]}: no model yet`;
}

function openPlanned(item) {
  if (item.file) return open(item.file);
  comparison.follow(item, '');
  state.opening += 1;
  clearModel();
  removeBeside();
  Object.assign(state, { item, file: '', dropped: null, ready: true });
  showFile(item.title, '', [item.note, item.group].filter(Boolean).join(' · '));
  showPlaceholder(item);
  showFacts();
  showSections();
  keepAddress();
}

async function open(path, dropped = null) {
  state.item = dropped ? null : plannedFor(path);
  comparison.follow(state.item, MODELS[path]);
  showPlaceholder(null);
  const asked = ++state.opening;
  clearModel();
  removeBeside();
  state.ready = false;
  state.dropped = dropped;
  state.file = dropped ? '' : path;
  const name = dropped?.name ?? fileName(path);
  const url = dropped ? '' : MODELS[path];
  if (!dropped && !url) {
    showFile(name || 'No file', '', `no file ${path} in the content folder`, true);
    showSections();
    state.ready = true;
    return;
  }
  showFile(name, dropped ? '' : path, dropped ? `dropped from ${dropped.size >= 1e6 ? `${(dropped.size / 1e6).toFixed(1)} MB` : `${Math.ceil(dropped.size / 1e3)} kB`}: opened here, nothing written to the project` : path);
  $('verdict').className = '';
  say($('verdict'), 'checking...');
  state.then = [];
  const candidate = !PICTURE && !ASKED.has('shot') ? presentationFor(state.item, renderer) : null;
  const asksFor = asked === 1 ? ASKED.get('pose') ?? ASKED.get('tab') : null;
  const firstPose = () => (candidate.has(state.first) ? state.first : (candidate.clips.find(({ name }) => name.toLowerCase() === asksFor) ?? candidate.clips[0]).name);
  const openingPose = candidate && (asked > 1 || !state.first || candidate.needs(state));
  if (openingPose) candidate.load().catch(() => {});
  const clipFile = state.item?.clips;
  const read = async () => {
    const body = async () => {
      const bytes = new Uint8Array(dropped ? await dropped.arrayBuffer() : await (await fetch(url)).arrayBuffer());
      return loaded(bytes, name, url);
    };
    const [data, motion] = await Promise.all([body(), clipFile && gltfLoader().loadAsync(projectUrl(clipFile))]);
    if (motion) {
      data.gltf.animations.push(...motion.animations);
      socketsFrom(motion.scene, data.gltf.scene);
    }
    return data;
  };
  let made;
  try {
    made = candidate ? await candidate.asset(read) : await read();
  } catch (error) {
    if (asked !== state.opening) return;
    showFile(name, '', `${name} could not be read: ${error.message}`, true);
    showSections();
    state.ready = true;
    return;
  }
  if (asked !== state.opening) return;
  const { counts, rigged, glb } = made;
  const gltf = candidate ? { ...made.gltf, scene: cloneRigged(made.gltf.scene) } : made.gltf;
  const preparing = openingPose ? candidate.prepare(firstPose(), state.second).then(() => candidate).catch(error => { console.error(error); return null; }) : candidate;
  Object.assign(state, { gltf, root: gltf.scene, counts, rigged, checking: rigged && !PICTURE });
  showFacts();
  const report = PICTURE ? null : rigged && glb ? await reportFor(path, dropped).catch((error) => ({ error: error.message })) : rigged ? { error: 'the rig check reads a .glb or a .vrm' } : null;
  if (asked !== state.opening) return;
  Object.assign(state, { report: report && !report.error ? report : null, checked: report, checking: false, lanes: lanesKept(report?.clips ?? []) });
  if (report) showCheck(report);
  showFacts();
  const kind = kindWords({ rigged, clips: gltf.animations.length });
  if (kind) $('filePath').textContent += ` · ${kind}`;
  state.root.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = true;
    if (node.isSkinnedMesh) node.frustumCulled = false;
  });
  const prepared = await preparing;
  if (asked !== state.opening) return;
  portrait = prepared;
  scene.add(state.root);
  state.drawer = drawer(state.root);
  bindClips();
  if (portrait && !(asked === 1 ? state.clips.has(state.first) : portrait.has(state.first))) state.first = firstPose();
  if (PICTURE || !state.clips.has(state.first)) state.first = standingClip([...state.clips.keys()]);
  if (!state.clips.has(state.second)) state.second = '';
  const box = boxOf(state.root);
  state.overlays = state.rigged ? [overlayOf(state.root, kindsOf(state.root, state.report), Math.max(0.1, box.max.y - box.min.y))] : [];
  placeBodies();
  // Exact skinned bounds visit every vertex. Reuse this measurement while
  // the loading pose is unchanged. Interactive framing measures afresh.
  const bounds = state.twin ? wholeBox() : box;
  fitStage(bounds);
  frame(bounds);
  listSockets();
  listNodes();
  showParts();
  showCounts();
  showSections();
  labelChannels();
  showView();
  changed();
  await buildView();
  if (asked !== state.opening) return;
  if (state.withFile) await openBeside();
  state.ready = true;
}

retractableList();
// A phone has room for only one drawer beside the model. Never persist
// automatic collapses as the user's desktop panel preferences.
function closeList() {
  if (!narrow.matches) return;
  document.body.classList.add('list-closed');
  $('listToggle').setAttribute('aria-expanded', 'false');
  $('listToggle').setAttribute('aria-label', 'Show the list');
  $('listToggle').title = 'Show the list';
}
closeList();
narrow.addEventListener('change', () => {
  closeList();
  showInspector(!narrow.matches && kept('inspector', true), false);
});
$('listToggle').addEventListener('click', () => {
  if (narrow.matches) showInspector(false, false);
});
$('panelToggle').addEventListener('click', closeList);
const planned = await readPlan();
const plannedFor = (file) => (planned ? plannedModels(planned).find((item) => item.file === file) ?? null : null);
document.title = `${shell.models} · Studio`;
const opened = (show) => (chosen) => {
  state.hidden.clear();
  state.picked = null;
  closeList();
  show(chosen);
};
const files = planned && !PICTURE
  ? await planList({ planned, onOpen: opened(openPlanned), onFail: (error) => say($('filePath'), error.message, true) })
  : await picker({ urls: MODELS, content: PLACES.content, people: PEOPLE, onOpen: opened((path) => open(path)) });
onVisit(({ searchParams, hash }) => {
  const item = planned && !PICTURE && !hash && searchParams.size === 1 && files.item(searchParams.get('item'));
  if (!item) return false;
  files.show(item.id);
  opened(openPlanned)(item);
  return true;
});
const clips = clipList({
  box: $('clips'), find: $('findClip'), count: $('clipCount'),
  onPick: playClip,
});

function playNow(name, then = []) {
  Object.assign(state, { first: name, then, time: 0, playing: true });
  changed();
}

function playClip(name) {
  comparison.toClip();
  portrait?.follow();
  const at = state.second || state.withFile || state.partFile ? null : portrait?.arrives(state.first);
  const move = at && portrait.between(at, name);
  if (state.playing && portrait?.travels(state.first) && (move || at === name)) {
    state.then = move ? [move, name] : [name];
    return;
  }
  playNow(move || name, move ? [name] : []);
}

function showKeys(open) {
  $('keys').hidden = !open;
  $('keysButton').setAttribute('aria-expanded', String(open));
}
$('keysButton').addEventListener('click', () => showKeys($('keys').hidden));
addEventListener('pointerdown', (event) => {
  if (!event.target.closest('.pop,#keysButton')) showKeys(false);
});
usualView.addEventListener('click', () => {
  Object.assign(state, USUAL_VIEW);
  showView();
  showParts();
  pose();
  keepAddress();
});
for (const id of FOLDS) $(id).querySelector('summary').addEventListener('click', () => setTimeout(() => keep('folds', { ...kept('folds', {}), [foldKey(id)]: $(id).open })));

function pressing(id, key, after = () => {}) {
  $(id).addEventListener('click', () => {
    state[key] = !state[key];
    after();
    showView();
    pose();
    keepAddress();
  });
}

function compareToDrawing() {
  if (!$('againstButton').hidden) comparison.turnOn(!comparison.wanted);
}
$('againstButton').addEventListener('click', compareToDrawing);
$('frame').addEventListener('click', () => frame());
pressing('inPlace', 'still', () => {
  if (!state.gltf) return;
  bindClips();
  placeBodies();
});
pressing('loop', 'loop');
pressing('boxes', 'boxes', () => comparison.repaint());
pressing('same', 'same', changed);
pressing('compare', 'compare', () => {
  keep('compare', state.compare);
  showClips();
});

function playOrPause() {
  if (!state.playing && state.time >= totalLength()) state.time = 0;
  state.playing = !state.playing;
  keepAddress();
}

function step(by) {
  const fps = fpsOf(state.first);
  state.playing = false;
  state.time = Math.min(totalLength(), Math.max(0, (Math.round(state.time * fps) + by) / fps));
  pose();
  keepAddress();
}

function nextClip(by) {
  const names = [...state.clips.keys()];
  if (!names.length) return;
  playClip(names[(names.indexOf(state.then.at(-1) ?? state.first) + by + names.length) % names.length]);
}

$('play').addEventListener('click', playOrPause);
$('back').addEventListener('click', () => step(-1));
$('next').addEventListener('click', () => step(1));
scrubbing(timeline, totalLength, (time) => {
  state.playing = false;
  state.time = time;
  pose();
  keepAddress();
}, LANE_GUTTER);
$('speed').addEventListener('change', (event) => {
  state.speed = Number(event.target.value);
  keepAddress();
});
chooser($('clip'), {
  placeholder: 'find a clip',
  items: () => [...state.clips.keys()].map((name) => ({ value: name, label: name, note: clipNote(name), on: name === state.first })),
  onPick: playClip,
});
chooser($('second'), {
  placeholder: 'find a clip',
  items: () => [{ value: '', label: 'none', on: !state.second }, ...[...state.clips.keys()].map((name) => ({ value: name, label: name, note: clipNote(name), on: name === state.second }))],
  onPick(name) {
    state.second = name;
    changed();
  },
});
const modelItems = (current) => [{ value: '', label: 'none', on: !current }, ...(files.choices?.().map((choice) => ({ ...choice, on: choice.value === current })) ?? Object.keys(MODELS).map((path) => ({ value: path, label: fileName(path), note: [path.slice(0, path.lastIndexOf('/')), kindWords(files.kindOf(path))].filter(Boolean).join(' · '), title: path, on: path === current })))];
chooser($('with'), {
  placeholder: 'find a file',
  items: () => modelItems(state.withFile),
  onPick(path) {
    state.withFile = path;
    state.withClip = '';
    changed();
    openBeside();
  },
});
chooser($('withClip'), {
  placeholder: 'find a clip',
  items: () => [...(state.beside?.own.values() ?? [])].map((clip) => ({ value: clip.name, label: clip.name, note: `${clip.duration.toFixed(2)} s`, on: clip.name === besideClip() })),
  onPick(name) {
    state.withClip = name;
    changed();
  },
});
chooser($('part'), {
  placeholder: 'find a file',
  items: () => modelItems(state.partFile),
  onPick(path) {
    state.partFile = path;
    changed();
  },
});
for (const button of $('mode').children) button.addEventListener('click', () => {
  state.mode = button.dataset.mode;
  changed();
});
$('blend').addEventListener('change', (event) => {
  state.blend = Math.max(0, Number(event.target.value) || 0);
  changed();
});
$('socket').addEventListener('change', (event) => {
  state.socket = event.target.value;
  changed();
});
const KEYS = {
  Space: playOrPause,
  KeyF: frame,
  KeyD: compareToDrawing,
  KeyT: () => {
    state.turntable = !state.turntable;
    showView();
  },
  KeyG: () => {
    state.grid = !state.grid;
    showView();
  },
  KeyB: () => {
    if (!$('boxes').hidden && !$('boxes').disabled) $('boxes').click();
  },
  ArrowLeft: () => step(-1),
  ArrowRight: () => step(1),
  ArrowUp: () => nextClip(-1),
  ArrowDown: () => nextClip(1),
  Slash: () => files.focus(),
  Question: () => showKeys($('keys').hidden),
};
const NOT_COMPARING = ['KeyT', 'KeyG'];
addEventListener('keydown', (event) => {
  if (event.key === 'Escape') showKeys(false);
  if (comparison.on && comparison.key(event)) return event.preventDefault();
  const key = event.key === '?' ? 'Question' : event.key === '/' ? 'Slash' : event.code === 'Slash' ? '' : event.code;
  if (event.target.closest?.('input,select,textarea,.chooser') || !KEYS[key] || event.ctrlKey || event.metaKey || event.altKey) return;
  if (comparison.on && NOT_COMPARING.includes(key)) return;
  event.preventDefault();
  KEYS[key]();
  keepAddress();
});

const stageBox = document.querySelector('.stage');
let dragDepth = 0;
addEventListener('dragenter', (event) => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  dragDepth += 1;
  stageBox.classList.add('dragging');
});
addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) stageBox.classList.remove('dragging');
});
addEventListener('dragover', (event) => event.preventDefault());
addEventListener('drop', (event) => {
  event.preventDefault();
  dragDepth = 0;
  stageBox.classList.remove('dragging');
  const file = [...event.dataTransfer.files].find((one) => OPENS.test(one.name));
  if (!file) return showFile('Not opened', '', 'a dropped file opens when it is a .glb, a .vrm or a .fbx', true);
  state.hidden.clear();
  state.picked = null;
  open('', file);
});

const pressed = new Vector2(), pointer = new Vector2(), ray = new Raycaster();
renderer.domElement.addEventListener('pointerdown', (event) => pressed.set(event.clientX, event.clientY));
renderer.domElement.addEventListener('pointerup', (event) => {
  if (!state.root || pressed.distanceTo(pointer.set(event.clientX, event.clientY)) > CLICK_PIXELS) return;
  const { left, top, width, height } = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(pointer.set(((event.clientX - left) / width) * 2 - 1, -((event.clientY - top) / height) * 2 + 1), camera);
  const hit = ray.intersectObject(state.root, true).find((one) => one.object.isMesh && one.object.visible);
  const found = hit ? state.nodes.findIndex(({ node }) => node === hit.object) : -1;
  state.picked = found >= 0 ? found : null;
  partsChanged();
});

function resize() {
  const { clientWidth: width, clientHeight: height } = view;
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  labels.setSize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  if (state.ready && !state.playing) portrait?.sample(state, camera, controls, camera.aspect);
}
new ResizeObserver(resize).observe(view);
resize();

async function buildView() {
  if (!comparison.on) await ahead.build(drawModel);
}

function drawModel() {
  if (!portrait?.render(state, renderer, scene, camera, arena)) renderer.render(scene, camera);
}

let last = performance.now();
renderer.setAnimationLoop((now) => {
  const seconds = Math.min(0.1, (now - last) / 1000);
  last = now;
  const length = totalLength();
  if (state.playing && length > 0 && !comparison.still && !portrait?.needs(state)) {
    state.time += seconds * state.speed * (state.then.length > 1 ? HURRY : 1);
    if (state.time > length) {
      if (state.then.length) playNow(state.then[0], state.then.slice(1));
      else if (state.loop) state.time %= length;
      else {
        state.time = length;
        state.playing = false;
        keepAddress();
      }
    }
    pose();
  }
  if (!comparison.still) drawStrip();
  if (ahead.building) return;
  if (comparison.on) {
    comparison.tick(state.time);
    if (state.ready && comparison.ready) countDrawnFrame();
    return;
  }
  if (state.turntable) controls.update(seconds);
  arena.on?.tick(now / 1000);
  drawModel();
  labels.render(scene, camera);
  if (state.ready) countDrawnFrame();
  if (PICTURE && state.ready && state.pictured !== state.opening) {
    state.pictured = state.opening;
    window.modelsFacts = { file: state.file, ...(!state.root && { error: $('filePath').textContent }) };
    window.modelsReady = (window.modelsReady ?? 0) + 1;
  }
});

const pictured = () => new URLSearchParams(location.hash.slice(1)).get('open') ?? '';

function firstCharacter() {
  return PEOPLE.map((id) => `${PLACES.content}/assets/${id}.glb`).find((path) => MODELS[path]) ?? Object.keys(MODELS)[0] ?? '';
}

addEventListener('hashchange', () => {
  if (PICTURE) return open(pictured());
  const { still, withFile } = state;
  Object.assign(state, wordsOf(new URLSearchParams(location.hash.slice(1))), { then: [] });
  showView();
  if (!state.root) return;
  if (state.still !== still) bindClips();
  if (!state.clips.has(state.first)) state.first = state.clips.keys().next().value ?? '';
  if (!state.clips.has(state.second)) state.second = '';
  listNodes();
  showParts();
  showCounts();
  changed();
  if (state.withFile !== withFile) openBeside();
});

showView();
if (!PICTURE) showArena(firstArena);
if (PICTURE) {
  document.body.classList.add('picture');
  state.file = pictured();
} else if (!MODELS[state.file] && !planned) state.file = firstCharacter();
const asked = planned && !PICTURE && (files.item(ASKED.get('item') ?? (state.file ? null : firstPortrait)) ?? (state.file ? null : files.first()));
if (ASKED.has('drawing') && !PICTURE) comparison.turnOn(true, ASKED.get('drawing') || 'clip', ASKED.has('fit'));
if (asked) openPlanned(asked);
else if (state.file) open(state.file);
else {
  showSections();
  showFile('No file', '', 'No glb in the content folder: drop one on the page.');
  state.ready = true;
}
