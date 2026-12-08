import '../../engine/shared/bench.css';
import { AxesHelper, Box3, BoxHelper, BufferAttribute, BufferGeometry, Color, GridHelper, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, OctahedronGeometry, PerspectiveCamera, Raycaster, Vector2, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { gltfLoader, skeletonNodes } from '../../engine/shared/gltf.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { clone as cloneRigged } from 'three/addons/utils/SkeletonUtils.js';
import MODELS from 'virtual:studio-urls/{content}/**/*.glb';
import CATALOGUE from 'virtual:studio-files/{content}/catalogue/*.json';
import { PLACES } from '../../engine/shared/project.js';
import { countDrawnFrame } from '../../engine/shared/shot.js';
import { reportFor } from './ask.js';
import { countRows, countsOf, glbParts, hasSkeleton, textureRows } from './counts.js';
import { BACKGROUNDS, DRAWS, LIGHTS, drawer, lighting } from './draw.js';
import { retractablePanel } from '../../engine/shared/panel.js';
import { fadeWeight, inPlace, player } from '../../engine/shared/player.js';
import { drawTimeline, marksOnTimeline, scrubbing } from '../../engine/shared/timeline.js';
import { dress, placeView, stage } from '../../engine/figure/stage.js';

const KIND_COLOURS = { body: '#5b8fe0', extra: '#e0802c', socket: '#3fbf73', helper: '#a46ee0' };
const PICKED = '#f2a33a';
const FOV = 30;
const SIDE_GAP = 1.15;
const LEG_LIMIT = 5;
const DROPPED = 'dropped';
const CLICK_PIXELS = 4;
const TURN_SPEED = 2;
const CHANNEL_MAPS = { base: 'map', normal: 'normalMap', roughness: 'roughnessMap', metalness: 'metalnessMap', occlusion: 'aoMap', emissive: 'emissiveMap' };

const $ = (id) => document.getElementById(id);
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

const renderer = dress(new WebGLRenderer({ antialias: true }));
renderer.setPixelRatio(devicePixelRatio);
view.prepend(renderer.domElement);
const labels = new CSS2DRenderer({ element: labelsBox });
const scene = stage();
const sun = scene.children.find((node) => node.isDirectionalLight), floor = scene.children.find((node) => node.isMesh);
const sunAt = sun.position.clone(), shadowBox = { ...sun.shadow.camera };
const light = lighting(renderer, scene);
const camera = new PerspectiveCamera(FOV, 1, 0.02, 200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.autoRotateSpeed = TURN_SPEED;
retractablePanel();

function wordsOf(hash) {
  const listed = (word) => (hash.get(word) ?? '').split('.').filter(Boolean).map(Number);
  return {
    first: hash.get('clip') ?? '', second: hash.get('second') ?? '', mode: hash.get('mode') ?? 'after', blend: Number(hash.get('blend') ?? 0.25),
    time: Number(hash.get('at') ?? 0), playing: !hash.has('paused'), speed: Number(hash.get('speed') ?? 1), loop: hash.get('loop') !== 'off',
    skeleton: hash.get('skeleton') !== 'off', names: hash.has('names'), mesh: hash.get('mesh') !== 'off', still: hash.get('travel') !== 'on',
    partFile: hash.get('part') ?? '', socket: hash.get('on') ?? '',
    draw: DRAWS[hash.get('draw')] ? hash.get('draw') : 'shaded', light: LIGHTS[hash.get('light')] ? hash.get('light') : 'stage', background: BACKGROUNDS[hash.get('bg')] ? hash.get('bg') : 'grey',
    grid: hash.has('grid'), axes: hash.has('axes'), turntable: hash.has('turn'), hidden: new Set(listed('hide')), picked: hash.has('pick') ? Number(hash.get('pick')) : null,
  };
}

const state = {
  file: new URLSearchParams(location.search).get('file') ?? '', gltf: null, root: null, twin: null, report: null, counts: null, rigged: false, clips: new Map(), raw: [],
  part: null, players: [], overlays: [], ready: false, ...wordsOf(new URLSearchParams(location.hash.slice(1))),
  nodes: [], drawer: null, helpers: { grid: null, axes: null, box: null }, factsOpen: false,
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
  if (state.draw !== 'shaded') words.set('draw', state.draw);
  if (state.light !== 'stage') words.set('light', state.light);
  if (state.background !== 'grey') words.set('bg', state.background);
  if (state.grid) words.set('grid', '');
  if (state.axes) words.set('axes', '');
  if (state.turntable) words.set('turn', '');
  if (state.hidden.size) words.set('hide', [...state.hidden].sort((a, b) => a - b).join('.'));
  if (state.picked !== null) words.set('pick', String(state.picked));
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
  if (!state.clips.size) return;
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

const boxOf = (root) => new Box3().setFromObject(root, true);

function frame() {
  if (!state.root || placeView(camera, controls)) return;
  const box = boxOf(state.root);
  const size = box.getSize(new Vector3()), centre = box.getCenter(new Vector3());
  const height = Math.max(0.1, size.y), across = Math.max(size.x, size.z, height);
  const reach = (across * 1.5) / 2 / Math.tan((FOV * Math.PI) / 360) / Math.min(1, camera.aspect);
  camera.position.set(centre.x + reach * 0.35, centre.y + height * 0.1, centre.z + reach);
  camera.near = Math.max(0.005, reach / 200);
  camera.far = Math.max(200, reach * 20);
  camera.updateProjectionMatrix();
  controls.target.copy(centre);
  controls.update();
}

function fitStage(box) {
  const size = box.getSize(new Vector3());
  const reach = Math.max(1, Math.max(size.x, size.y, size.z) / 2);
  floor.scale.setScalar(reach);
  sun.position.copy(sunAt).multiplyScalar(reach);
  Object.assign(sun.shadow.camera, { left: shadowBox.left * reach, right: shadowBox.right * reach, top: shadowBox.top * reach, bottom: shadowBox.bottom * reach, near: shadowBox.near, far: shadowBox.far * reach });
  sun.shadow.camera.updateProjectionMatrix();
  for (const helper of [state.helpers.grid, state.helpers.axes]) helper?.removeFromParent();
  const across = Math.max(2, Math.ceil(Math.max(size.x, size.z) * 2));
  state.helpers.grid = new GridHelper(across, across, '#4b5563', '#6b7380');
  state.helpers.grid.position.y = 0.001;
  state.helpers.axes = new AxesHelper(Math.max(0.5, Math.max(size.x, size.y, size.z) * 0.6));
  state.helpers.axes.renderOrder = 9;
  scene.add(state.helpers.grid, state.helpers.axes);
}

function showView() {
  scene.background = new Color(BACKGROUNDS[state.background]);
  light(state.light);
  state.drawer?.show(state.draw);
  if (state.helpers.grid) state.helpers.grid.visible = state.grid;
  if (state.helpers.axes) state.helpers.axes.visible = state.axes;
  controls.autoRotate = state.turntable;
  for (const key of ['grid', 'axes', 'turntable']) $(key).setAttribute('aria-pressed', String(state[key]));
  $('draw').value = state.draw;
  $('light').value = state.light;
  $('background').value = state.background;
}

function clearModel() {
  for (const overlay of state.overlays) overlay.remove();
  for (const root of [state.root, state.twin]) if (root) scene.remove(root);
  state.part?.scene.removeFromParent();
  state.helpers.box?.removeFromParent();
  state.drawer?.dispose();
  Object.assign(state, { root: null, twin: null, part: null, players: [], overlays: [], gltf: null, report: null, counts: null, rigged: false, clips: new Map(), nodes: [], drawer: null });
  state.helpers.box = null;
}

function clipsOf(gltf) {
  state.raw = gltf.animations;
  state.clips = new Map(gltf.animations.map((clip) => [clip.name, state.still ? inPlace(clip) : clip]));
}

function placeTwin() {
  if (state.twin) {
    scene.remove(state.twin);
    state.overlays[1]?.remove();
    state.overlays.length = Math.min(state.overlays.length, 1);
    state.players.length = 1;
    state.twin = null;
  }
  if (!state.root || !state.second || state.mode !== 'side') return;
  const box = boxOf(state.root);
  state.twin = cloneRigged(state.root);
  state.twin.traverse((node) => { if (node.isCSS2DObject) node.removeFromParent(); });
  state.twin.position.x = (box.max.x - box.min.x) * SIDE_GAP + 0.4;
  scene.add(state.twin);
  state.players[1] = player(state.twin, [...state.clips.values()]);
  if (state.rigged) state.overlays[1] = overlayOf(state.twin, kindsOf(state.twin, state.report), box.max.y - box.min.y);
}

function showCheck(report) {
  const box = $('check');
  box.replaceChildren();
  const line = (text, style) => box.append(element('div', { textContent: text, className: style ?? '' }));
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
      if (report.intake) box.append(element('code', { textContent: report.intake }));
    }
  }
  if (report.parts?.length) line(`Parts written beside it: ${report.parts.join(', ')}`);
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

const nameOf = (node) => node.name || `(${node.type.toLowerCase()})`;

function showFacts() {
  const card = $('facts');
  card.hidden = !state.counts;
  if (!state.counts) return;
  const counted = countRows(state.counts);
  const value = (name) => counted.find(([word]) => word === name)[1];
  const rows = element('dl');
  for (const [name, said] of counted) rows.append(element('dt', { textContent: name }), element('dd', { textContent: said }));
  const textures = textureRows(state.counts);
  const parts = [element('details', { open: state.factsOpen, ontoggle: (event) => { state.factsOpen = event.target.open; } }, element('summary', { textContent: `${value('triangles')} triangles · ${value('draws')} draws · ${value('file')}`, title: 'What the model costs; studio rig report prints the same' }), rows)];
  if (textures.length) {
    const list = element('dl');
    for (const [uses, size, name] of textures) list.append(element('dt', { textContent: uses, title: name }), element('dd', { textContent: size }));
    parts.push(element('details', {}, element('summary', { textContent: `Textures (${textures.length})` }), list));
  }
  const picked = state.nodes[state.picked];
  if (picked) parts.push(element('div', { className: 'picked', textContent: `${nameOf(picked.node)}: ${trianglesUnder(picked.node).toLocaleString('en-US')} triangles` }));
  card.replaceChildren(...parts);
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
  $('partCount').textContent = String(nodes.length);
  $('nodes').replaceChildren(...nodes.map(({ node, depth }, index) => {
    const hide = element('button', { type: 'button', textContent: state.hidden.has(index) ? 'Show' : 'Hide' });
    const item = element('li', { title: `${nameOf(node)}: ${trianglesUnder(node).toLocaleString('en-US')} triangles` }, element('span', { textContent: nameOf(node) }), hide);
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
  showFacts();
  keepAddress();
}

function listClips() {
  const list = $('clips');
  list.replaceChildren(...[...state.clips.keys()].map((name) => {
    const item = document.createElement('li');
    const marks = marksOf(name);
    const main = marks?.strikes?.find((strike) => strike.main);
    item.append(name, element('small', { textContent: `${lengthOf(name).toFixed(2)} s${marks?.loop ? ' loops' : ''}${main ? ` · ${main.limb} ${main.contact.at.toFixed(2)} s` : ''}` }));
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
  say(box, `${state.partFile} on ${state.socket}: ${own.length} clips of its own, ${shared} named as the body's, played with them`);
  pose();
}

function showSections() {
  const clips = state.clips.size > 0;
  $('rigBox').hidden = !state.rigged;
  $('partBox').hidden = !state.rigged;
  $('clipsBox').hidden = !clips;
  $('secondBox').hidden = !clips;
  $('clipBar').hidden = !clips;
  $('partsBox').hidden = !state.root;
}

function changed() {
  state.time = Math.min(state.time, totalLength());
  placeTwin();
  state.drawer?.show(state.draw);
  listClips();
  showDistance();
  hangPart();
  pose();
  keepAddress();
}

function labelChannels() {
  const has = new Set();
  state.root?.traverse((node) => {
    for (const material of [node.material].flat().filter(Boolean)) for (const [draw, slot] of Object.entries(CHANNEL_MAPS)) if (material[slot]) has.add(draw);
  });
  for (const option of $('draw').options) option.textContent = `${DRAWS[option.value]}${CHANNEL_MAPS[option.value] && state.root && !has.has(option.value) ? ' (factor only)' : ''}`;
}

const folderOf = (url) => url.slice(0, url.lastIndexOf('/') + 1);

async function open(path, dropped = null) {
  clearModel();
  state.ready = false;
  state.file = dropped ? `${DROPPED}/${dropped.name}` : path;
  for (const item of $('models').children) item.classList.toggle('on', item.dataset.path === path);
  const url = dropped ? '' : MODELS[path];
  $('name').textContent = (dropped?.name ?? path).split('/').pop();
  if (!dropped && !url) {
    showSections();
    showFacts();
    state.ready = true;
    return say($('name'), `no file ${path} in the content folder`, true);
  }
  const bytes = new Uint8Array(dropped ? await dropped.arrayBuffer() : await (await fetch(url)).arrayBuffer());
  const parts = glbParts(bytes);
  state.counts = countsOf(parts, bytes.byteLength);
  state.rigged = hasSkeleton(parts.json);
  say($('check'), 'Checking...');
  const [gltf, report] = await Promise.all([
    gltfLoader().parseAsync(bytes.buffer, folderOf(url)),
    state.rigged ? reportFor(path, dropped).catch((error) => ({ error: error.message })) : null,
  ]);
  state.gltf = gltf;
  state.root = gltf.scene;
  state.report = report && !report.error ? report : null;
  if (report?.error) say($('check'), report.error, true);
  else if (report) showCheck(report);
  state.root.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = true;
    if (node.isSkinnedMesh) node.frustumCulled = false;
  });
  scene.add(state.root);
  state.drawer = drawer(state.root);
  clipsOf(gltf);
  if (!state.clips.has(state.first)) state.first = state.clips.keys().next().value ?? '';
  if (!state.clips.has(state.second)) state.second = '';
  const box = boxOf(state.root);
  const height = Math.max(0.1, box.max.y - box.min.y);
  state.players = [player(state.root, [...state.clips.values()])];
  state.overlays = state.rigged ? [overlayOf(state.root, kindsOf(state.root, state.report), height)] : [];
  fitStage(box);
  frame();
  listSockets();
  listNodes();
  showParts();
  showFacts();
  showSections();
  labelChannels();
  showView();
  changed();
  state.ready = true;
}

function listModels() {
  const words = $('find').value.toLowerCase();
  $('models').replaceChildren(...Object.keys(MODELS).filter((path) => path.toLowerCase().includes(words)).map((path) => {
    const item = element('li', { textContent: path.split('/').pop(), title: path });
    item.dataset.path = path;
    item.classList.toggle('on', path === state.file);
    item.addEventListener('click', () => {
      state.file = path;
      state.hidden.clear();
      state.picked = null;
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

const CHOICES = { draw: DRAWS, light: LIGHTS, background: Object.fromEntries(Object.keys(BACKGROUNDS).map((name) => [name, name[0].toUpperCase() + name.slice(1)])) };
for (const [id, words] of Object.entries(CHOICES)) {
  $(id).replaceChildren(...Object.entries(words).map(([value, text]) => new Option(text, value)));
  $(id).addEventListener('change', (event) => {
    state[id] = event.target.value;
    showView();
    keepAddress();
  });
}
toggle('grid', 'grid', showView);
toggle('axes', 'axes', showView);
toggle('turntable', 'turntable', showView);
$('frame').addEventListener('click', frame);
toggle('showSkeleton', 'skeleton');
toggle('showNames', 'names');
toggle('showMesh', 'mesh', showParts);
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

const KEYS = {
  Space: () => { state.playing = !state.playing; },
  KeyF: frame,
  KeyT: () => {
    state.turntable = !state.turntable;
    showView();
  },
  KeyG: () => {
    state.grid = !state.grid;
    showView();
  },
};
addEventListener('keydown', (event) => {
  if (event.target.closest?.('input,select,textarea') || !KEYS[event.code] || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  KEYS[event.code]();
  keepAddress();
});
addEventListener('dragover', (event) => event.preventDefault());
addEventListener('drop', (event) => {
  event.preventDefault();
  const file = [...event.dataTransfer.files].find((one) => /\.glb$/i.test(one.name));
  if (!file) return;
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
  renderer.setSize(width, height, false);
  labels.setSize(width, height);
  camera.aspect = width / Math.max(1, height);
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(view);
resize();

let last = performance.now();
renderer.setAnimationLoop((now) => {
  const seconds = Math.min(0.1, (now - last) / 1000);
  last = now;
  const length = totalLength();
  if (state.playing && length > 0) {
    state.time += seconds * state.speed;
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
  if (state.turntable) controls.update(seconds);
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
  const still = state.still;
  Object.assign(state, wordsOf(new URLSearchParams(location.hash.slice(1))));
  if (!state.root) return showView();
  if (state.still !== still) {
    clipsOf(state.gltf);
    state.players[0] = player(state.root, [...state.clips.values()]);
  }
  if (!state.clips.has(state.first)) state.first = state.clips.keys().next().value ?? '';
  if (!state.clips.has(state.second)) state.second = '';
  for (const [id, key] of [['showSkeleton', 'skeleton'], ['showNames', 'names'], ['showMesh', 'mesh'], ['inPlace', 'still'], ['loop', 'loop']]) $(id).setAttribute('aria-pressed', String(state[key]));
  listNodes();
  showParts();
  showFacts();
  showView();
  changed();
});

showView();
if (!MODELS[state.file]) state.file = firstCharacter();
listModels();
if (state.file) open(state.file);
else {
  showSections();
  $('name').textContent = 'No glb in the content folder: drop one on the page.';
  state.ready = true;
}
