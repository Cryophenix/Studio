import { Euler, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, Plane, Quaternion, Raycaster, SphereGeometry, Vector2, Vector3, WebGLRenderer } from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { gltfLoader, skeletonNodes } from '../../engine/shared/gltf.js';
import { defaultEntry, entries, targetFor } from '../../labs/rig-bench/load.js';
import { motionSource } from '../../labs/rig-bench/follow.js';
import { MARGIN, SIDES, dress, frameOn, placeReady, stage } from '../../labs/rig-bench/stage.js';
import { stand } from '../../labs/rig-bench/stand.js';
import { countDrawnFrame } from '../../engine/shared/shot.js';
import { PLACES, projectUrl } from '../../engine/shared/project.js';
import BODY_FILES from 'virtual:studio-urls/{content}/kit/motions/body-female.glb';

const API = '/api/posing';
const BODY = Object.values(BODY_FILES)[0];
const GHOST = 0.55;
const DEGREES = 180 / Math.PI;

const view = document.getElementById('view');
const video = view.querySelector('video');
const boxView = document.getElementById('box');
const scrub = document.getElementById('scrub');
const clock = document.getElementById('clock');
const sayBox = document.getElementById('say');
const say = (text, bad = false) => {
  sayBox.textContent = text;
  sayBox.title = text;
  sayBox.classList.toggle('bad', bad);
};
const loader = gltfLoader();

const moveName = new URLSearchParams(location.search).get('move');
const listing = await fetch(`${API}/moves`).catch(() => null);
const live = Boolean(listing?.ok && listing.headers.get('Content-Type')?.includes('json'));
const fileOf = (path) => (live ? `${API}/move/${moveName}/${path}` : projectUrl(`${PLACES.moves}/${moveName}/${path}`));

async function readOnly() {
  const moveFile = await fetch(fileOf('move.json'));
  if (!moveFile.ok) throw new Error(`no move "${moveName}"`);
  const marksFile = await fetch(fileOf('marks.json'));
  const marks = marksFile.ok ? await marksFile.json() : null;
  const take = new URLSearchParams(location.search).get('take') ?? marks?.take;
  const lifted = [];
  for (const mark of marks?.marks ?? []) if ((await fetch(fileOf(`lifts/${mark.n}.glb`), { method: 'HEAD' })).ok) lifted.push(mark.n);
  return { name: moveName, move: await moveFile.json(), takes: take ? [take] : [], marks, lifted };
}

async function api(path, payload) {
  if (!live) throw new Error('read only: lifting and saving need the posing API of studio dev');
  const response = await fetch(`${API}${path}`, payload ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : undefined);
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error ?? response.statusText);
  return answer;
}

const found = live ? (await listing.json()).find((each) => each.name === moveName) : await readOnly();
if (!found) throw new Error(`no move "${moveName}"`);
const move = found.move;
const fps = move.fps ?? 24;
const lifted = new Set(found.lifted);
const camera = new PerspectiveCamera(26, 4 / 3, 0.05, 50);
const view3d = move.camera ?? {};

const renderer = dress(new WebGLRenderer({ antialias: true, alpha: true, reversedDepthBuffer: true }));
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0x000000, 0);
view.append(renderer.domElement);
const scene = stage();
scene.background = null;
scene.remove(scene.children.find((each) => each.isMesh));

const body = await loader.loadAsync(BODY);
const skeleton = body.scene;
const bones = [...skeletonNodes(skeleton).values()];
const bone = Object.fromEntries(bones.map((each) => [each.name, each]));
const names = bones.map((each) => each.name);
const parentOf = (name) => (bone[name].parent && bone[name].parent.name in bone ? bone[name].parent.name : null);
skeleton.updateMatrixWorld(true);
const restLocal = Object.fromEntries(names.map((name) => [name, bone[name].quaternion.clone()]));
const restHips = bone.Hips.position.clone();
const armature = bone.Hips.parent.getWorldQuaternion(new Quaternion());
const source = motionSource(skeleton, []);

const entryId = move.entry ?? defaultEntry('entry');
if (!entries[entryId]) throw new Error(`no bench entry "${entryId}"`);
const target = await targetFor(entries[entryId]);
const bench = stand(entries[entryId], target.root, source, scene);
const holder = target.root.parent;
const standsAt = holder.position.clone();
for (const mesh of bench.meshes) {
  mesh.material = [mesh.material].flat().map((material) => Object.assign(material.clone(), { transparent: true, opacity: GHOST, depthWrite: true }));
  if (mesh.material.length === 1) mesh.material = mesh.material[0];
}

const joints = new Map();
const ball = new SphereGeometry(bench.height * 0.014, 12, 8);
for (const [name, each] of bench.rig.map) {
  if (!(name in bone)) continue;
  const dot = new Mesh(ball, new MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true }));
  dot.renderOrder = 10;
  dot.userData = { name, bone: each };
  scene.add(dot);
  joints.set(name, dot);
}

const proxy = new Object3D();
scene.add(proxy);
const handle = new TransformControls(camera, renderer.domElement);
handle.setMode('rotate');
handle.setSpace('world');
handle.setSize(0.7);
scene.add(handle.getHelper());

const state = { marks: [], take: found.marks?.take ?? found.takes[0], box: null, chosen: null, shown: true, boxing: false, last: new Quaternion(), asked: null };
for (const saved of found.marks?.marks ?? []) {
  const fixQ = Object.fromEntries(Object.entries(saved.fix ?? {}).map(([name, [x, y, z]]) => [name, new Quaternion().setFromEuler(new Euler(x / DEGREES, y / DEGREES, z / DEGREES, 'XYZ'))]));
  state.marks.push({ n: saved.n, at: saved.at, box: saved.box ?? null, root: saved.root ?? [0, 0], fixQ });
}
state.box = state.marks.findLast((mark) => mark.box)?.box ?? null;

const poses = new Map();
async function liftedPose(n) {
  if (!poses.has(n)) {
    poses.set(n, loader.loadAsync(`${fileOf(`lifts/${n}.glb`)}?${Date.now()}`).then((gltf) => {
      const local = Object.fromEntries(names.map((name) => [name, restLocal[name].clone()]));
      const hips = restHips.clone();
      for (const track of gltf.animations[0].tracks) {
        const [name, property] = track.name.split('.');
        if (!(name in local)) continue;
        if (property === 'quaternion') local[name].fromArray(track.values, 0);
        if (property === 'position' && name === 'Hips') hips.fromArray(track.values, 0);
      }
      return { local, hips };
    }));
  }
  return poses.get(n);
}

function kitWorld(local) {
  const world = {};
  for (const name of names) world[name] = (parentOf(name) ? world[parentOf(name)].clone() : new Quaternion()).multiply(local[name]);
  return world;
}

const frameAt = (seconds) => Math.floor(seconds * fps + 1e-6);
const markAt = (seconds) => state.marks.find((mark) => frameAt(mark.at) === frameAt(seconds));
const current = () => markAt(video.currentTime);

async function showPose() {
  const mark = current();
  const visible = Boolean(mark && lifted.has(mark.n) && state.shown);
  holder.visible = visible;
  for (const dot of joints.values()) dot.visible = visible;
  if (!visible) {
    handle.detach();
    return drawn();
  }
  const { local: lifting, hips } = await liftedPose(mark.n);
  if (mark !== current()) return;
  const local = Object.fromEntries(names.map((name) => [name, lifting[name].clone()]));
  for (const name of names) {
    const fix = mark.fixQ[name];
    if (!fix) continue;
    const parent = parentOf(name) ? kitWorld(local)[parentOf(name)] : new Quaternion();
    local[name] = parent.clone().invert().multiply(fix).multiply(parent).multiply(local[name]);
  }
  for (const name of names) bone[name].quaternion.copy(local[name]);
  bone.Hips.position.copy(hips);
  skeleton.updateMatrixWorld(true);
  bench.rig.follow();
  holder.position.set(standsAt.x + mark.root[0], standsAt.y, standsAt.z + mark.root[1]);
  holder.updateMatrixWorld(true);
  for (const [name, dot] of joints) {
    dot.userData.bone.getWorldPosition(dot.position);
    dot.material.color.set(name === state.chosen ? '#ffd678' : mark.fixQ[name] ? '#7ab8ff' : '#ffffff');
  }
  if (state.chosen && !handle.dragging) {
    const chosen = joints.get(state.chosen).userData.bone;
    chosen.getWorldPosition(proxy.position);
    chosen.getWorldQuaternion(proxy.quaternion);
    state.last.copy(proxy.quaternion);
    handle.attach(proxy);
  }
  drawn();
}

function drawn() {
  draw();
  const arrived = !state.asked || frameAt(video.currentTime) === frameAt(state.asked.at);
  if (video.readyState >= 2 && !video.seeking && arrived) countDrawnFrame();
}

function fromAddress() {
  const asked = new URLSearchParams(location.hash.slice(1));
  const mark = [...state.marks].sort((a, b) => a.at - b.at)[Number(asked.get('mark')) - 1] ?? null;
  state.asked = mark;
  state.chosen = joints.has(asked.get('joint')) ? asked.get('joint') : null;
  state.shown = asked.get('pose') !== 'off';
  if (mark) seek(mark.at);
  else showPose();
}

function fit() {
  const width = view.clientWidth, height = view.clientHeight;
  const aspect = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 4 / 3;
  const w = Math.min(width, height * aspect), h = w / aspect;
  const left = (width - w) / 2, top = (height - h) / 2;
  for (const each of [video, renderer.domElement]) Object.assign(each.style, { left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${h}px` });
  renderer.setSize(w, h, false);
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  frameOn(camera, bench.height, SIDES[view3d.side ?? 'three'] ?? Number(view3d.side), view3d.room ?? MARGIN, { place: false });
  if (view3d.centre) {
    const [x, z, y = 0] = view3d.centre;
    camera.position.add(new Vector3(x, y, z));
    camera.lookAt(x, bench.height * 0.48 + y, z);
  }
  showBox();
  draw();
}

function draw() {
  renderer.render(scene, camera);
}

const shown = () => video.getBoundingClientRect();
const toVideo = (event) => {
  const box = shown();
  return [((event.clientX - box.left) / box.width) * video.videoWidth, ((event.clientY - box.top) / box.height) * video.videoHeight];
};

function showBox() {
  const box = current()?.box ?? state.box;
  boxView.style.display = box ? 'block' : 'none';
  if (!box) return;
  const on = shown(), place = view.getBoundingClientRect();
  const sx = on.width / video.videoWidth, sy = on.height / video.videoHeight;
  Object.assign(boxView.style, { left: `${on.left - place.left + box[0] * sx}px`, top: `${on.top - place.top + box[1] * sy}px`, width: `${(box[2] - box[0]) * sx}px`, height: `${(box[3] - box[1]) * sy}px` });
}

function bar() {
  const takes = document.getElementById('takes');
  takes.replaceChildren(...found.takes.map((take) => {
    const button = Object.assign(document.createElement('button'), { textContent: take.replace(/\.mp4$/, ''), className: take === state.take ? 'on' : '' });
    button.addEventListener('click', () => openTake(take));
    return button;
  }));
  const marks = document.getElementById('marks');
  const here = current();
  marks.replaceChildren(...[...state.marks].sort((a, b) => a.at - b.at).map((mark, i) => {
    const button = Object.assign(document.createElement('button'), { textContent: `${i + 1} · ${mark.at.toFixed(2)} s`, title: `mark ${mark.n}` });
    button.className = [mark === here ? 'on' : '', lifted.has(mark.n) ? 'lifted' : '', Object.keys(mark.fixQ).length ? 'fixed' : ''].join(' ');
    button.addEventListener('click', () => seek(mark.at));
    return button;
  }));
  const tools = document.getElementById('tools');
  const tool = (words, act, on = false) => {
    const button = Object.assign(document.createElement('button'), { textContent: words, className: on ? 'on' : '' });
    button.addEventListener('click', act);
    return button;
  };
  tools.replaceChildren(
    tool('mark (M)', markHere),
    tool('lift (L)', () => liftMarks([current()].filter(Boolean))),
    tool('lift all', () => liftMarks(state.marks.filter((mark) => !lifted.has(mark.n)))),
    tool('box (B)', () => { state.boxing = !state.boxing; bar(); }, state.boxing),
    tool('pose (O)', () => { state.shown = !state.shown; bar(); showPose(); }, state.shown),
    tool('save (S)', saveMarks),
  );
  scrub.max = (video.duration || 0).toFixed(3);
  scrub.value = video.currentTime;
  clock.textContent = `${video.currentTime.toFixed(2)} s · frame ${frameAt(video.currentTime)} / ${frameAt(video.duration || 0)}`;
}

function seek(seconds) {
  video.pause();
  video.currentTime = Math.max(0, Math.min((frameAt(seconds) + 0.5) / fps, (video.duration || 0) - 0.5 / fps));
}

function openTake(take) {
  state.take = take;
  video.src = fileOf(`takes/${encodeURIComponent(take)}`);
  bar();
}

function markHere() {
  if (current()) return say('this frame is already marked');
  const mark = { n: Math.max(0, ...state.marks.map((each) => each.n)) + 1, at: (frameAt(video.currentTime) + 0.5) / fps, box: state.box, root: [0, 0], fixQ: {} };
  state.marks.push(mark);
  say(`mark ${mark.n} at ${mark.at.toFixed(3)} s: L lifts it`);
  bar();
  showPose();
}

function dropMark() {
  const mark = current();
  if (!mark) return;
  state.marks.splice(state.marks.indexOf(mark), 1);
  state.chosen = null;
  say(`mark ${mark.n} dropped (its lift stays in lifts/ until a new mark takes its number)`);
  bar();
  showPose();
}

function framePicture() {
  const canvas = Object.assign(document.createElement('canvas'), { width: video.videoWidth, height: video.videoHeight });
  canvas.getContext('2d').drawImage(video, 0, 0);
  return canvas.toDataURL('image/png');
}

const seeked = () => new Promise((done) => video.addEventListener('seeked', done, { once: true }));

async function liftMarks(marks) {
  if (!marks.length) return say('no mark to lift here');
  try {
    for (const [i, mark] of marks.entries()) {
      if (frameAt(video.currentTime) !== frameAt(mark.at)) {
        const arrived = seeked();
        seek(mark.at);
        await arrived;
      }
      mark.box = mark.box ?? state.box;
      say(`lifting mark ${mark.n} (${i + 1} of ${marks.length}), about half a minute each`);
      const answer = await api('/lift', { move: moveName, n: mark.n, png: framePicture(), box: mark.box });
      lifted.add(mark.n);
      poses.delete(mark.n);
      say(`mark ${mark.n} lifted in ${answer.seconds} s`);
      bar();
      await showPose();
    }
    await saveMarks();
  } catch (error) {
    say(String(error.message ?? error), true);
  }
}

async function saveMarks() {
  const marks = state.marks.map((mark) => ({
    n: mark.n,
    at: Number(mark.at.toFixed(4)),
    box: mark.box,
    root: mark.root.map((v) => Number(v.toFixed(3))),
    fix: Object.fromEntries(names.filter((name) => mark.fixQ[name]).map((name) => [name, new Euler().setFromQuaternion(mark.fixQ[name], 'XYZ').toArray().slice(0, 3).map((v) => Number((v * DEGREES).toFixed(2)))])),
  }));
  try {
    say('saving');
    const answer = await api('/save', { move: moveName, take: state.take, marks });
    say(`saved: ${answer.written.join(', ')}${answer.note ? ` (${answer.note})` : ''}${answer.build ? `; the clip: ${answer.build}, then ${answer.bench}` : ''}`);
  } catch (error) {
    say(String(error.message ?? error), true);
  }
}

handle.addEventListener('objectChange', () => {
  const mark = current();
  if (!mark || !state.chosen) return;
  const step = proxy.quaternion.clone().multiply(state.last.clone().invert());
  state.last.copy(proxy.quaternion);
  const kitStep = armature.clone().invert().multiply(step).multiply(armature);
  mark.fixQ[state.chosen] = kitStep.multiply(mark.fixQ[state.chosen] ?? new Quaternion());
  showPose();
});
handle.addEventListener('dragging-changed', (event) => {
  if (!event.value) bar();
});
handle.addEventListener('change', draw);

const pointer = new Vector2();
const ray = new Raycaster();
const floor = new Plane(new Vector3(0, 1, 0), 0);
let drag = null;

function aimFrom(name, mark) {
  const pivotName = parentOf(name);
  if (!pivotName || !joints.has(pivotName)) return null;
  const pivot = joints.get(pivotName).position.clone();
  const end = joints.get(name).position.clone();
  return {
    kind: 'aim',
    mark,
    bone: pivotName,
    pivot,
    arm: end.clone().sub(pivot).normalize(),
    plane: new Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new Vector3()), end),
    base: mark.fixQ[pivotName]?.clone() ?? new Quaternion(),
    moved: false,
  };
}

function aim(event) {
  const box = renderer.domElement.getBoundingClientRect();
  pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1);
  ray.setFromCamera(pointer, camera);
}

view.addEventListener('pointerdown', (event) => {
  if (handle.dragging || handle.axis) return;
  const mark = current();
  if (state.boxing) {
    drag = { kind: 'box', from: toVideo(event) };
  } else if (event.altKey && mark && lifted.has(mark.n)) {
    aim(event);
    const at = ray.ray.intersectPlane(floor, new Vector3());
    if (at) drag = { kind: 'stand', from: at, root: [...mark.root], mark };
  } else if (mark && lifted.has(mark.n)) {
    aim(event);
    const hit = ray.intersectObjects([...joints.values()].filter((dot) => dot.visible))[0];
    state.chosen = hit?.object.userData.name ?? null;
    if (!state.chosen) handle.detach();
    say(state.chosen ? `${state.chosen}: drag it to swing the bone above it, or turn it with the rings; R undoes it` : '');
    showPose();
    drag = state.chosen && aimFrom(state.chosen, mark);
    if (!drag) return;
  } else return;
  view.setPointerCapture(event.pointerId);
});

view.addEventListener('pointermove', (event) => {
  if (!drag) return;
  if (drag.kind === 'box') {
    const [x, y] = toVideo(event);
    state.box = [Math.min(drag.from[0], x), Math.min(drag.from[1], y), Math.max(drag.from[0], x), Math.max(drag.from[1], y)];
    const mark = current();
    if (mark) mark.box = state.box;
    showBox();
  } else if (drag.kind === 'aim') {
    aim(event);
    const at = ray.ray.intersectPlane(drag.plane, new Vector3());
    if (!at) return;
    const step = new Quaternion().setFromUnitVectors(drag.arm, at.sub(drag.pivot).normalize());
    drag.mark.fixQ[drag.bone] = armature.clone().invert().multiply(step).multiply(armature).multiply(drag.base);
    drag.moved = true;
    showPose();
  } else {
    aim(event);
    const at = ray.ray.intersectPlane(floor, new Vector3());
    if (!at) return;
    drag.mark.root = [drag.root[0] + at.x - drag.from.x, drag.root[1] + at.z - drag.from.z];
    showPose();
  }
});

view.addEventListener('pointerup', () => {
  if (drag?.kind === 'box') {
    state.boxing = false;
    say(`box ${state.box.map(Math.round).join(', ')}: the next lifts use it`);
    bar();
  }
  if (drag?.kind === 'aim' && drag.moved) {
    state.chosen = drag.bone;
    say(`${drag.bone} swung: turn it further with the rings, R undoes it`);
    showPose();
    bar();
  }
  drag = null;
});

addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement && event.key !== ' ') return;
  const key = event.key.toLowerCase();
  if (key === ',') seek(video.currentTime - 1 / fps);
  else if (key === '.') seek(video.currentTime + 1 / fps);
  else if (key === ' ') video.paused ? video.play() : video.pause();
  else if (key === 'm') markHere();
  else if (key === 'delete' || key === 'backspace') dropMark();
  else if (key === 'l') liftMarks([current()].filter(Boolean));
  else if (key === 'b') { state.boxing = !state.boxing; bar(); }
  else if (key === 'o') { state.shown = !state.shown; bar(); showPose(); }
  else if (key === 's') saveMarks();
  else if (key === 'r' && state.chosen && current()) { delete current().fixQ[state.chosen]; showPose(); bar(); }
  else if (key === 'escape') { state.chosen = null; handle.detach(); showPose(); }
  else return;
  event.preventDefault();
});

scrub.addEventListener('input', () => seek(Number(scrub.value)));
video.addEventListener('loadedmetadata', () => { fit(); bar(); fromAddress(); });
video.addEventListener('loadeddata', showPose);
addEventListener('hashchange', fromAddress);
video.addEventListener('seeked', () => { bar(); showPose(); });
video.addEventListener('timeupdate', bar);
video.addEventListener('pause', showPose);
video.addEventListener('play', () => { holder.visible = false; for (const dot of joints.values()) dot.visible = false; handle.detach(); draw(); });
new ResizeObserver(fit).observe(view);
placeReady().catch(() => null).then(drawn);

if (!state.take) say(`no take yet: put the videos in ${PLACES.moves}/${moveName}/takes/`, true);
else {
  openTake(state.take);
  if (!state.marks.length) say('no mark yet, so nothing to lift: M marks this frame, L lifts it (SAM 3D Body, an outside install named by posing in the project config)');
}
bar();
