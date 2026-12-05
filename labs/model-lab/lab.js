import '../../engine/shared/bench.css';
import { Box3, BufferAttribute, BufferGeometry, Color, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, OctahedronGeometry, PerspectiveCamera, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { gltfLoader, skeletonNodes } from '../../engine/shared/gltf.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { clone as cloneRigged } from 'three/addons/utils/SkeletonUtils.js';
import MODELS from 'virtual:studio-urls/{content}/**/*.glb';
import CATALOGUE from 'virtual:studio-files/{content}/catalogue/*.json';
import { PLACES } from '../../engine/shared/project.js';
import { countDrawnFrame } from '../../engine/shared/shot.js';
import { reportFor } from './ask.js';
import { retractablePanel } from '../../engine/shared/panel.js';
import { fadeWeight, inPlace, player } from '../../engine/shared/player.js';
import { drawTimeline, marksOnTimeline, scrubbing } from '../../engine/shared/timeline.js';
import { dress, placeView, stage } from '../rig-bench/stage.js';

const KIND_COLOURS = { body: '#5b8fe0', extra: '#e0802c', socket: '#3fbf73', helper: '#a46ee0' };
const FOV = 30;
const SIDE_GAP = 1.15;
const LEG_LIMIT = 5;
const DROPPED = 'dropped';

const $ = (id) => document.getElementById(id);
const view = $('view'), labelsBox = $('labels'), timeline = $('timeline');
const say = (box, text, bad = false) => {
  box.textContent = text;
  box.classList.toggle('bad', bad);
};

const renderer = dress(new WebGLRenderer({ antialias: true }));
renderer.setPixelRatio(devicePixelRatio);
view.prepend(renderer.domElement);
const labels = new CSS2DRenderer({ element: labelsBox });
const scene = stage();
const camera = new PerspectiveCamera(FOV, 1, 0.02, 200);
const controls = new OrbitControls(camera, renderer.domElement);
retractablePanel();

const hash = new URLSearchParams(location.hash.slice(1));
const query = new URLSearchParams(location.search);
const state = {
  file: query.get('file') ?? '', gltf: null, root: null, twin: null, report: null, clips: new Map(), raw: [],
  first: hash.get('clip') ?? '', second: hash.get('second') ?? '', mode: hash.get('mode') ?? 'after', blend: Number(hash.get('blend') ?? 0.25),
  time: Number(hash.get('at') ?? 0), playing: !hash.has('paused'), speed: Number(hash.get('speed') ?? 1), loop: hash.get('loop') !== 'off',
  skeleton: hash.get('skeleton') !== 'off', names: hash.has('names'), mesh: hash.get('mesh') !== 'off', still: hash.get('travel') !== 'on',
  partFile: hash.get('part') ?? '', socket: hash.get('on') ?? '', part: null, players: [], overlays: [], ready: false,
};

function keepAddress() {
  const words = new URLSearchParams();
  if (state.first) words.set('clip', state.first);
  if (state.second) words.set('second', state.second);
  if (state.second) words.set('mode', state.mode);
  if (state.second && state.mode === 'after') words.set('blend', String(state.blend));
  if (state.partFile) words.set('part', state.partFile);
  if (state.partFile && state.socket) words.set('on', state.socket);
  if (!state.playing) {
    words.set('paused', '');
    words.set('at', state.time.toFixed(3));
  }
  if (state.speed !== 1) words.set('speed', String(state.speed));
  if (!state.loop) words.set('loop', 'off');
  if (!state.skeleton) words.set('skeleton', 'off');
  if (state.names) words.set('names', '');
  if (!state.mesh) words.set('mesh', 'off');
  if (!state.still) words.set('travel', 'on');
  const query = new URLSearchParams(location.search);
  if (state.file && !state.file.startsWith(DROPPED)) query.set('file', state.file);
  else query.delete('file');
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

function totalLength() {
  if (!state.first) return 0;
  if (!state.second) return lengthOf(state.first);
  if (state.mode === 'side') return Math.max(lengthOf(state.first), lengthOf(state.second));
  return sequenceStart() + lengthOf(state.second);
}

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
  const { main, twin } = layersAt(state.time);
  state.players[0]?.pose(main);
  if (state.twin) state.players[1]?.pose(twin);
  if (state.part) state.part.player.pose(main.filter((layer) => state.part.player.has(layer.clip)));
  for (const overlay of state.overlays) overlay.update();
}

function marksTicks() {
  if (!state.first) return { ticks: [], bars: [] };
  const first = marksOnTimeline(marksOf(state.first), { until: state.second && state.mode === 'after' ? lengthOf(state.first) : Infinity });
  if (!state.second || state.mode === 'side') return first;
  const second = marksOnTimeline(marksOf(state.second), { offset: sequenceStart() });
  return { ticks: [...first.ticks, ...second.ticks], bars: [...first.bars, ...second.bars] };
}

function drawStrip() {
  const length = totalLength();
  const spans = !state.first ? [] : state.second && state.mode === 'after'
    ? [{ from: 0, to: lengthOf(state.first), label: state.first, colour: '#3b4a63' }, { from: sequenceStart(), to: length, label: state.second, colour: '#4f6a46' }]
    : [{ from: 0, to: lengthOf(state.first), label: state.first, colour: '#3b4a63' }];
  drawTimeline(timeline, { length, now: state.time, spans, ...marksTicks() });
  $('scrub').max = String(length || 1);
  $('scrub').value = String(state.time);
  $('clock').textContent = `${state.time.toFixed(2)} / ${length.toFixed(2)} s`;
  $('play').textContent = state.playing ? 'Pause' : 'Play';
}

function frame(root, height) {
  if (placeView(camera, controls)) return;
  const box = new Box3().setFromObject(root, true);
  const centre = box.getCenter(new Vector3());
  const width = Math.max(box.max.x - box.min.x, height);
  const reach = (Math.max(height, width) * 1.25) / 2 / Math.tan((FOV * Math.PI) / 360) / Math.min(1, camera.aspect);
  camera.position.set(centre.x + reach * 0.35, centre.y + height * 0.1, centre.z + reach);
  controls.target.copy(centre);
  controls.update();
}

function clearModel() {
  for (const overlay of state.overlays) overlay.remove();
  for (const root of [state.root, state.twin]) if (root) scene.remove(root);
  state.part?.scene.removeFromParent();
  Object.assign(state, { root: null, twin: null, part: null, players: [], overlays: [], gltf: null, report: null, clips: new Map() });
}

function clipsOf(gltf) {
  state.raw = gltf.animations;
  state.clips = new Map(gltf.animations.map((clip) => [clip.name, state.still ? inPlace(clip) : clip]));
}

function placeTwin() {
  if (state.twin) {
    scene.remove(state.twin);
    state.overlays[1]?.remove();
    state.overlays.length = 1;
    state.players.length = 1;
    state.twin = null;
  }
  if (!state.root || !state.second || state.mode !== 'side') return;
  const box = new Box3().setFromObject(state.root, true);
  state.twin = cloneRigged(state.root);
  state.twin.traverse((node) => { if (node.isCSS2DObject) node.removeFromParent(); });
  state.twin.position.x = (box.max.x - box.min.x) * SIDE_GAP + 0.4;
  scene.add(state.twin);
  state.players[1] = player(state.twin, [...state.clips.values()]);
  state.overlays[1] = overlayOf(state.twin, kindsOf(state.twin, state.report), box.max.y - box.min.y);
}

function showCheck(report) {
  const box = $('check');
  box.replaceChildren();
  const line = (text, style) => box.append(Object.assign(document.createElement('div'), { textContent: text, className: style ?? '' }));
  if (report.ok) {
    const { facts } = report;
    line(`On the Studio skeleton: ${facts.height} m, ${facts.bones} body bones, ${facts.clips} clips.`, 'good');
    line(`Extra bones (${facts.extras.length}): ${facts.extras.join(', ') || 'none'}`);
    line(`Sockets (${facts.sockets.length}): ${facts.sockets.join(', ') || 'none'}`);
    line(`Helper nodes (${facts.helpers.length}): ${facts.helpers.join(', ') || 'none'}`);
  } else {
    line('Not on the Studio skeleton.', 'bad');
    for (const fault of report.faults.slice(0, 10)) line(fault);
    if (report.fit) {
      const table = document.createElement('table');
      table.innerHTML = '<tr><th>map</th><th>found</th><th>body</th><th>required</th><th>refused</th><th>faults</th></tr>';
      for (const one of report.fit.families) {
        const row = table.insertRow();
        for (const value of [one.family, one.detected && one.generator ? 'yes' : 'no', one.body, `${one.required}/20`, one.refused, one.faults]) row.insertCell().textContent = value;
      }
      box.append(table);
      line(report.intake ? 'Convert it once:' : 'No map finds the body: not a humanoid rig.');
      if (report.intake) box.append(Object.assign(document.createElement('code'), { textContent: report.intake }));
    }
  }
  if (report.parts?.length) line(`Parts written beside it: ${report.parts.join(', ')}`);
}

function listClips() {
  const list = $('clips');
  list.replaceChildren(...[...state.clips.keys()].map((name) => {
    const item = document.createElement('li');
    const marks = marksOf(name);
    const main = marks?.strikes?.find((strike) => strike.main);
    item.append(name, Object.assign(document.createElement('small'), { textContent: `${lengthOf(name).toFixed(2)} s${marks?.loop ? ' loops' : ''}${main ? ` · ${main.limb} ${main.contact.at.toFixed(2)} s` : ''}` }));
    item.classList.toggle('on', name === state.first);
    item.addEventListener('click', () => {
      state.first = name;
      state.time = 0;
      changed();
    });
    return item;
  }));
  const second = $('second');
  second.replaceChildren(new Option('none', ''), ...[...state.clips.keys()].map((name) => new Option(name, name)));
  second.value = state.second;
}

function showDistance() {
  const box = $('distance');
  const table = state.report?.distance;
  if (!state.first || !state.second || !table) return say(box, state.second && !table ? 'The distance needs the rig check.' : '');
  const gap = (from, to) => table.gaps[table.rows.indexOf(from)]?.[table.columns.indexOf(to)];
  const there = gap(state.first, state.second), back = gap(state.second, state.first);
  const words = (value) => (value === undefined ? 'unknown' : `${Math.round(value * 100)} hundredths of a leg${value * 100 <= LEG_LIMIT ? ', joins without a blend' : ''}`);
  say(box, `clips distance, last pose to first pose:\n${state.first} to ${state.second}: ${words(there)}\n${state.second} to ${state.first}: ${words(back)}`);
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
  if (!state.partFile || !state.root) return;
  const url = MODELS[state.partFile];
  if (!url) return say(box, `no file ${state.partFile} in the content folder`, true);
  const holder = state.root.getObjectByName(state.socket);
  if (!holder) return say(box, `the model has no node ${state.socket}`, true);
  const gltf = await gltfLoader().loadAsync(url);
  holder.add(gltf.scene);
  const own = gltf.animations;
  state.part = { scene: gltf.scene, player: player(gltf.scene, own) };
  const shared = own.filter((clip) => state.clips.has(clip.name)).length;
  say(box, `${state.partFile} on ${state.socket}: ${own.length} clips of its own, ${shared} named as the body's, played with them`);
  pose();
}

function changed() {
  state.time = Math.min(state.time, totalLength());
  placeTwin();
  listClips();
  showDistance();
  hangPart();
  pose();
  keepAddress();
}

async function open(path, dropped = null) {
  clearModel();
  state.ready = false;
  state.file = dropped ? `${DROPPED}/${dropped.name}` : path;
  for (const item of $('models').children) item.classList.toggle('on', item.dataset.path === path);
  const url = dropped ? URL.createObjectURL(dropped) : MODELS[path];
  if (!url) return say($('check'), `no file ${path} in the content folder`, true);
  say($('check'), 'Checking...');
  const [gltf, report] = await Promise.all([gltfLoader().loadAsync(url), reportFor(path, dropped).catch((error) => ({ error: error.message }))]);
  state.gltf = gltf;
  state.root = gltf.scene;
  state.report = report.error ? null : report;
  if (report.error) say($('check'), report.error, true);
  else showCheck(report);
  state.root.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = true;
    if (node.isSkinnedMesh) node.frustumCulled = false;
  });
  scene.add(state.root);
  clipsOf(gltf);
  if (!state.clips.has(state.first)) state.first = state.clips.keys().next().value ?? '';
  if (!state.clips.has(state.second)) state.second = '';
  const box = new Box3().setFromObject(state.root, true);
  const height = Math.max(0.1, box.max.y - box.min.y);
  state.players = [player(state.root, [...state.clips.values()])];
  state.overlays = [overlayOf(state.root, kindsOf(state.root, state.report), height)];
  frame(state.root, height);
  listSockets();
  changed();
  state.ready = true;
}

function listModels() {
  const words = $('find').value.toLowerCase();
  $('models').replaceChildren(...Object.keys(MODELS).filter((path) => path.toLowerCase().includes(words)).map((path) => {
    const item = Object.assign(document.createElement('li'), { textContent: path.split('/').pop() });
    item.dataset.path = path;
    item.title = path;
    item.classList.toggle('on', path === state.file);
    item.addEventListener('click', () => {
      state.file = path;
      keepAddress();
      open(path);
    });
    return item;
  }));
  $('part').replaceChildren(new Option('none', ''), ...Object.keys(MODELS).map((path) => new Option(path.split('/').pop(), path)));
  $('part').value = state.partFile;
}

function toggle(id, key, after = () => {}) {
  const button = $(id);
  button.setAttribute('aria-pressed', String(state[key]));
  button.addEventListener('click', () => {
    state[key] = !state[key];
    button.setAttribute('aria-pressed', String(state[key]));
    after();
    pose();
    keepAddress();
  });
}

toggle('showSkeleton', 'skeleton');
toggle('showNames', 'names');
toggle('showMesh', 'mesh', () => state.root?.traverse((node) => { if (node.isMesh) node.visible = state.mesh; }));
toggle('inPlace', 'still', () => {
  if (!state.gltf) return;
  clipsOf(state.gltf);
  state.players[0] = player(state.root, [...state.clips.values()]);
  placeTwin();
});
toggle('loop', 'loop');
$('play').addEventListener('click', () => {
  state.playing = !state.playing;
  keepAddress();
});
$('scrub').addEventListener('input', (event) => {
  state.playing = false;
  state.time = Number(event.target.value);
  pose();
  keepAddress();
});
scrubbing(timeline, totalLength, (time) => {
  state.playing = false;
  state.time = time;
  pose();
  keepAddress();
});
$('speed').value = String(state.speed);
$('speed').addEventListener('change', (event) => {
  state.speed = Number(event.target.value);
  keepAddress();
});
$('second').addEventListener('change', (event) => {
  state.second = event.target.value;
  changed();
});
$('mode').value = state.mode;
$('mode').addEventListener('change', (event) => {
  state.mode = event.target.value;
  changed();
});
$('blend').value = String(state.blend);
$('blend').addEventListener('change', (event) => {
  state.blend = Math.max(0, Number(event.target.value) || 0);
  changed();
});
$('part').addEventListener('change', (event) => {
  state.partFile = event.target.value;
  changed();
});
$('socket').addEventListener('change', (event) => {
  state.socket = event.target.value;
  changed();
});
$('find').addEventListener('input', listModels);
addEventListener('keydown', (event) => {
  if (event.target.closest?.('input,select,textarea') || event.code !== 'Space') return;
  event.preventDefault();
  state.playing = !state.playing;
  keepAddress();
});
addEventListener('dragover', (event) => event.preventDefault());
addEventListener('drop', (event) => {
  event.preventDefault();
  const file = [...event.dataTransfer.files].find((one) => /\.glb$/i.test(one.name));
  if (file) open('', file);
});

function resize() {
  const { clientWidth: width, clientHeight: height } = view;
  renderer.setSize(width, height, false);
  labels.setSize(width, height);
  camera.aspect = width / Math.max(1, height);
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(view);
resize();

let last = performance.now();
renderer.setAnimationLoop((now) => {
  const step = Math.min(0.1, (now - last) / 1000) * state.speed;
  last = now;
  const length = totalLength();
  if (state.playing && length > 0) {
    state.time += step;
    if (state.time > length) {
      if (state.loop) state.time %= length;
      else {
        state.time = length;
        state.playing = false;
        keepAddress();
      }
    }
    pose();
  }
  drawStrip();
  renderer.render(scene, camera);
  labels.render(scene, camera);
  if (state.ready) countDrawnFrame();
});

function firstCharacter() {
  const people = Object.entries(CATALOGUE).filter(([, asset]) => asset.status === 'model' && /^(people|nature\/animal)(\/|$)/.test(asset.family ?? '')).map(([path]) => `${PLACES.content}/assets/${path.split('/').pop().replace(/\.json$/, '.glb')}`);
  return people.find((path) => MODELS[path]) ?? Object.keys(MODELS)[0] ?? '';
}

addEventListener('hashchange', () => {
  const asked = new URLSearchParams(location.hash.slice(1));
  state.playing = !asked.has('paused');
  if (asked.has('at')) state.time = Math.min(Number(asked.get('at')), totalLength());
  pose();
});

if (!MODELS[state.file]) state.file = firstCharacter();
listModels();
if (state.file) open(state.file);
else {
  say($('check'), 'No glb in the content folder: drop one on the page.');
  state.ready = true;
}
