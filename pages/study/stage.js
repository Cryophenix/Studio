import { GridHelper, Group, Plane, PerspectiveCamera, Quaternion, Raycaster, Scene, Vector2, Vector3, WebGLRenderer, HemisphereLight, DirectionalLight } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { defaultEntry, entries, motionsFor, targetFor } from '../../engine/figure/load.js';
import { stand } from '../../engine/figure/stand.js';
import { blend, compact, derived, joints, mirror, readPose, restPose, skeletonOf, writePose } from '../../engine/figure/pose.js';
import { HAND_SHAPES, handlesOf, move } from '../../engine/figure/handles.js';
import { relativeTo, fromRelative, turnOf, horizonOf } from '../../engine/figure/cameraFit.js';
import { CAMERA_TRACK, LENS, PARTS, cameraRounded, figurePlaces, fitShot, handTerms, howWords, isStageTrack, keyPlaces, lensOf, lensWords, oneSentence, pairOfKey, pointError, poseTrack, sceneAt, shotAt, shotsOf, usable } from './keys.js';
import { frameOf, timeOf } from './format.js';

const GHOST = 0.5;
const HIT = 9;
const RING = 0.17;
const RING_STEPS = 48;
const POLE_REACH = 0.14;
const DEG = Math.PI / 180;
const ENDS = ['LeftHand', 'RightHand', 'LeftFoot', 'RightFoot'];
const POLES = ['LeftElbow', 'RightElbow', 'LeftKnee', 'RightKnee'];
const TURNED = ['hips', 'chest', 'head', ...ENDS];
const BONES = [['Hips', 'Spine'], ['Spine', 'Spine1'], ['Spine1', 'Spine2'], ['Spine2', 'Neck'], ['Neck', 'Head'], ['Head', 'HeadTop_End'], ['Spine2', 'LeftShoulder'], ['LeftShoulder', 'LeftArm'], ['LeftArm', 'LeftForeArm'], ['LeftForeArm', 'LeftHand'], ['Spine2', 'RightShoulder'], ['RightShoulder', 'RightArm'], ['RightArm', 'RightForeArm'], ['RightForeArm', 'RightHand'], ['Hips', 'LeftUpLeg'], ['LeftUpLeg', 'LeftLeg'], ['LeftLeg', 'LeftFoot'], ['LeftFoot', 'LeftToeBase'], ['Hips', 'RightUpLeg'], ['RightUpLeg', 'RightLeg'], ['RightLeg', 'RightFoot'], ['RightFoot', 'RightToeBase']];
const MARKED = ['Head', 'LeftHand', 'RightHand', 'LeftForeArm', 'RightForeArm', 'LeftArm', 'RightArm', 'Hips', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'];
const HANDLE_NAMES = { hips: 'Hips', chest: 'Chest', head: 'Head', LeftHand: 'Left hand', RightHand: 'Right hand', LeftFoot: 'Left foot', RightFoot: 'Right foot', LeftElbow: 'Left elbow', RightElbow: 'Right elbow', LeftKnee: 'Left knee', RightKnee: 'Right knee' };
const COLOURS = { point: '#ffd678', worst: '#ff7a6b', handle: '#ffffff', chosen: '#ffd678', pinned: '#6cb6ff', pole: '#b9a6ff', joint: '#7fe0c4', ring: ['#ff7a6b', '#7fe08a', '#6cb6ff'] };

const pointName = (point) => (point.part === 'horizon' ? 'Horizon' : point.part === 'mark' ? `Ground ${point.name}` : `${point.part === 'feet' ? 'Feet' : point.part === 'head' ? 'Head' : point.part} ${point.figure}`);
const esc = (text) => String(text ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const v3 = (a) => new Vector3().fromArray(a);
const yawTurn = (degrees) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), degrees * DEG);
const round = (value, digits = 5) => Number(value.toFixed(digits));
const bare = ({ id, frame, kind, ...key }) => key;
const rounded = (value) => (Array.isArray(value) ? value.map(rounded) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)])) : typeof value === 'number' ? round(value) : value);

export function createStage({ host, viewer, video, tl, facts, study, live, api, name, take, say, seek, frameNow, onInspect, onAddress, readOnly, pictureRect }) {
  const W = facts.width || 1280, H = facts.height || 720, size = [W, H];
  const fps = facts.fps;
  const total = Math.max(1, facts.frames);
  const figures = (study.figures?.length ? study.figures : [{ id: 'A' }, { id: 'B' }]).map((figure) => ({ ...figure, entry: figure.entry ?? defaultEntry('entry') }));
  const state = { on: false, armed: null, chosen: null, drag: null, live: null, outlines: true, second: false, above: true, box: null, boxing: false, copied: null, problem: null, ready: false };

  const glass = document.createElement('div');
  glass.className = 'glass';
  glass.hidden = true;
  glass.innerHTML = '<canvas class="ghosts"></canvas><canvas class="marks"></canvas><div class="stage-say" hidden></div>';
  viewer.append(glass);
  const ghostCanvas = glass.querySelector('.ghosts'), marks = glass.querySelector('.marks'), sayBox = glass.querySelector('.stage-say');
  const secondBox = document.createElement('div');
  secondBox.className = 'second';
  secondBox.hidden = true;
  secondBox.innerHTML = '<canvas class="ghosts"></canvas><canvas class="marks"></canvas><span class="label">Second view: drag the empty space to orbit, the wheel to come closer; handles move here too, so depth can be set</span>';
  viewer.append(secondBox);
  const secondGhosts = secondBox.querySelector('.ghosts'), secondMarks = secondBox.querySelector('.marks');

  const scene = new Scene();
  scene.add(new HemisphereLight('#e4ecf4', '#5c544c', 1.6));
  const sun = new DirectionalLight('#fff4e6', 1.8);
  sun.position.set(-2, 5, 4);
  scene.add(sun);
  const grid = new GridHelper(12, 24, '#9fd4ff', '#6c8fb0');
  grid.material.transparent = true;
  grid.material.opacity = 0.55;
  scene.add(grid);
  const renderer = new WebGLRenderer({ canvas: ghostCanvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  const camera = new PerspectiveCamera(LENS, W / H, 0.05, 200);
  const secondRenderer = new WebGLRenderer({ canvas: secondGhosts, antialias: true, alpha: false });
  secondRenderer.setClearColor('#151a20', 1);
  const orbit = new PerspectiveCamera(40, 1, 0.05, 200);
  orbit.position.set(3.5, 2.2, 4.5);
  const controls = new OrbitControls(orbit, secondMarks);
  controls.target.set(0.6, 0.9, 0);
  controls.enabled = false;
  controls.addEventListener('change', () => drawSecond());

  let skeleton = null, top = 1.7, source = null;
  const loaded = load().catch((error) => {
    state.problem = `the figures do not load: ${error.message}`;
  });

  async function load() {
    for (const figure of figures) {
      const entry = entries[figure.entry];
      if (!entry) throw new Error(`no bench entry "${figure.entry}" for figure ${figure.id}`);
      const target = await targetFor(entry);
      source = source ?? (await motionsFor(target.body));
      const place = new Group();
      scene.add(place);
      const bench = stand(entry, target.root, source, place);
      for (const mesh of bench.meshes) {
        mesh.material = [mesh.material].flat().map((material) => Object.assign(material.clone(), { transparent: true, opacity: GHOST, depthWrite: true }));
        if (mesh.material.length === 1) mesh.material = mesh.material[0];
      }
      const hipsBone = bench.rig.map.get('Hips');
      Object.assign(figure, { place, bench, height: figure.height ?? Number(bench.height.toFixed(3)), hipsRest: hipsBone.position.clone() });
    }
    source.rested();
    skeleton = skeletonOf([...source.map.values()]);
    const d = derived(skeleton);
    top = d.restAt[d.index.get('HeadTop_End') ?? d.index.get('Head')].y;
    for (const figure of figures) figure.ratio = figure.hipsRest.y / source.rest.get('Hips').position.y;
    state.ready = true;
  }

  const scaleOf = (figure) => figure.height / top;
  const toWorld = (figure, place, p) => v3(p).multiplyScalar(scaleOf(figure)).applyQuaternion(yawTurn(place.facing ?? 0)).add(new Vector3(place.at[0], 0, place.at[1]));
  const toBody = (figure, place, w) => w.clone().sub(new Vector3(place.at[0], 0, place.at[1])).applyQuaternion(yawTurn(-(place.facing ?? 0))).divideScalar(scaleOf(figure));
  const turnToBody = (place, q) => yawTurn(-(place.facing ?? 0)).multiply(q).multiply(yawTurn(place.facing ?? 0));

  function data() {
    const { items } = tl.data();
    const shots = shotsOf(items, fps, total);
    const keyOf = (item) => {
      if (state.live?.id === item.id) return state.live.key;
      if (item.key) return item.key;
      if (item.track === CAMERA_TRACK) return { kind: 'camera', points: [], standing: {}, lens: null };
      const figure = figures.find((each) => poseTrack(each.id) === item.track);
      return figure && { kind: 'pose', figure: figure.id, pose: null };
    };
    const keys = items.filter((item) => isStageTrack(item.track)).map((item) => ({ id: item.id, frame: frameOf(item.from, fps), ...keyOf(item) })).filter((key) => key.kind);
    const cameras = keys.filter((key) => key.kind === 'camera'), poses = keys.filter((key) => key.kind === 'pose');
    return { items, shots, cameras, poses, stage: { cameras, poses } };
  }

  const selectedKey = (all = data()) => {
    const id = tl.selected.length === 1 ? tl.selected[0] : null;
    return [...all.cameras, ...all.poses].find((key) => key.id === id) ?? null;
  };

  function poseAt(figureId, frame, all) {
    const own = all.poses.filter((key) => key.figure === figureId && key.pose).sort((a, b) => a.frame - b.frame);
    const before = own.findLast((key) => key.frame <= frame), after = own.find((key) => key.frame > frame);
    if (!skeleton) return null;
    if (!before && !after) return restPose(skeleton);
    if (!before || !after || before.frame === frame) return (before ?? after).pose;
    return blend(skeleton, before.pose, after.pose, (frame - before.frame) / (after.frame - before.frame));
  }

  function lensFor(all, frame, without) {
    const shot = shotAt(all.shots, frame);
    const cameras = all.cameras.filter((key) => key.id !== without);
    return shot ? lensOf(all.shots, cameras, shot) : { fov: LENS, how: 'assumed', from: null };
  }

  const heightsNow = () => Object.fromEntries(figures.map((figure) => [figure.id, figure.height ?? 1.7]));

  function sceneNow(all, frame) {
    if (state.live?.camera && state.live.frame === frame) return { camera: state.live.camera, places: keyPlaces(state.live.key, figures), mode: 'live' };
    const chosen = selectedKey(all);
    if (chosen?.kind === 'camera' && chosen.frame === frame) {
      if (usable(chosen)) return { camera: chosen.camera, places: keyPlaces(chosen, figures), mode: 'key', world: chosen.world ?? chosen.id };
      if (chosen.fit || chosen.points?.length) return { camera: null, places: keyPlaces(chosen, figures), mode: null, loose: chosen };
    }
    return sceneAt(all.shots, all.cameras, figures, heightsNow(), frame);
  }

  function cameraNow(all, frame) {
    return sceneNow(all, frame)?.camera ?? null;
  }

  function placesNow(all, frame) {
    return figurePlaces(all.stage, figures, frame, all.shots, sceneNow(all, frame));
  }

  function posed(figure, pose, place) {
    source.rested();
    writePose(skeleton, pose, source.map);
    figure.bench.rig.follow();
    const hips = figure.bench.rig.map.get('Hips');
    const rest = source.rest.get('Hips').position;
    hips.position.x = figure.hipsRest.x + (pose.hips[0] - rest.x) * figure.ratio;
    hips.position.z = figure.hipsRest.z + (pose.hips[2] - rest.z) * figure.ratio;
    figure.place.position.set(place.at[0], 0, place.at[1]);
    figure.place.rotation.set(0, (place.facing ?? 0) * DEG, 0);
    figure.place.updateMatrixWorld(true);
  }

  const rect = () => ({ width: viewer.clientWidth || 1, height: viewer.clientHeight || 1 });

  function fitCanvas(canvas, width, height) {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    return ratio;
  }

  const views = {
    main: { kind: 'main', canvas: marks, camera: () => camera, width: () => rect().width, height: () => rect().height },
    second: { kind: 'second', canvas: secondMarks, camera: () => orbit, width: () => secondBox.clientWidth, height: () => secondBox.clientHeight },
  };

  function aimCamera(cam) {
    const pic = pictureRect(), box = rect();
    camera.fov = cam.fov;
    camera.aspect = W / H;
    camera.setViewOffset(pic.width, pic.height, -pic.left, -pic.top, box.width, box.height);
    camera.position.fromArray(cam.at);
    camera.quaternion.copy(turnOf(cam));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }

  function screenOf(view, world) {
    const cam = view.camera();
    const p = world.clone().project(cam);
    if (p.z > 1 || p.z < -1) return null;
    return [((p.x + 1) / 2) * view.width(), ((1 - p.y) / 2) * view.height()];
  }

  function rayOf(view, x, y) {
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2((x / view.width()) * 2 - 1, -(y / view.height()) * 2 + 1), view.camera());
    return ray.ray;
  }

  const takeToCss = (px) => {
    const pic = pictureRect();
    return [pic.left + (px[0] / W) * pic.width, pic.top + (px[1] / H) * pic.height];
  };
  const cssToTake = (x, y) => {
    const pic = pictureRect();
    return [((x - pic.left) / pic.width) * W, ((y - pic.top) / pic.height) * H];
  };

  function render() {
    if (!state.on) return;
    const all = data();
    const frame = frameNow();
    const box = rect();
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(box.width, box.height, false);
    const now = sceneNow(all, frame);
    const cam = now?.camera ?? null;
    const places = placesNow(all, frame);
    const chosenKey = selectedKey(all);
    if (state.ready) for (const figure of figures) {
      const editing = chosenKey?.kind === 'pose' && chosenKey.figure === figure.id && state.live?.id === chosenKey.id ? state.live.key.pose : null;
      posed(figure, editing ?? poseAt(figure.id, frame, all) ?? restPose(skeleton), places[figure.id]);
    }
    if (cam) {
      aimCamera(cam);
      ghostCanvas.hidden = false;
      const pic = pictureRect();
      const left = Math.max(0, pic.left), top = Math.max(0, pic.top);
      const right = Math.min(box.width, pic.left + pic.width), bottom = Math.min(box.height, pic.top + pic.height);
      renderer.setScissorTest(false);
      renderer.clear();
      renderer.setScissorTest(true);
      renderer.setScissor(left, box.height - bottom, Math.max(0, right - left), Math.max(0, bottom - top));
      renderer.render(scene, camera);
    } else ghostCanvas.hidden = true;
    const looseWords = now?.loose && `Camera key ${now.loose.id} here is not decided, so no ghosts are drawn: they would not be a check. ${oneSentence(now.loose)}`;
    const words = state.problem ?? (!state.ready ? 'loading the figures...' : looseWords ? looseWords : !cam ? `No camera at this frame yet. Select a camera key, or make one: ${live && !readOnly ? 'Camera key here, then Feet and Head of each figure, clicked on the picture' : 'run studio dev to make one'}.` : '');
    sayBox.hidden = !words;
    sayBox.textContent = words;
    drawMarks(all, frame, cam, places, chosenKey);
    drawSecond(all, frame);
    drawAbove(all, frame, cam, places);
  }

  function dot(g, [x, y], r, fill, stroke = '#0D0F12', square = false) {
    g.beginPath();
    if (square) g.rect(x - r, y - r, 2 * r, 2 * r);
    else g.arc(x, y, r, 0, 2 * Math.PI);
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = stroke;
    g.stroke();
  }

  function label(g, [x, y], text, colour = '#ffffff') {
    g.font = '600 11.5px Inter, system-ui, sans-serif';
    const w = g.measureText(text).width;
    g.fillStyle = 'rgba(13,15,18,.78)';
    g.fillRect(x + 8, y - 9, w + 8, 17);
    g.fillStyle = colour;
    g.fillText(text, x + 12, y + 3);
  }

  function skeletonLines(g, view, figure, place, pose, colour, width) {
    const at = joints(skeleton, pose);
    g.strokeStyle = colour;
    g.lineWidth = width;
    for (const [a, b] of BONES) {
      if (!at[a] || !at[b]) continue;
      const p = screenOf(view, toWorld(figure, place, at[a])), q = screenOf(view, toWorld(figure, place, at[b]));
      if (!p || !q) continue;
      g.beginPath();
      g.moveTo(...p);
      g.lineTo(...q);
      g.stroke();
    }
  }

  function handlePoints(figure, place, handles) {
    const out = [];
    const add = (name, body, kind) => out.push({ name, kind, world: toWorld(figure, place, body) });
    add('hips', handles.hips.at, 'hips');
    add('chest', handles.chest.at, 'turn');
    add('head', handles.head.at, 'turn');
    for (const end of ENDS) add(end, handles[end].at, 'end');
    for (const pole of POLES) add(pole, v3(handles[pole].at).addScaledVector(v3(handles[pole].toward), POLE_REACH / scaleOf(figure)).toArray(), 'pole');
    return out;
  }

  function ringsOf(figure, place, handles, name) {
    if (!TURNED.includes(name)) return [];
    const at = name === 'hips' ? handles.hips.at : handles[name].at;
    const centre = toWorld(figure, place, at);
    return [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)].map((axis, k) => {
      const a = Math.abs(axis.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
      const u = a.clone().cross(axis).normalize(), w = axis.clone().cross(u).normalize();
      const points = Array.from({ length: RING_STEPS + 1 }, (_, i) => {
        const t = (i / RING_STEPS) * 2 * Math.PI;
        return centre.clone().addScaledVector(u, Math.cos(t) * RING).addScaledVector(w, Math.sin(t) * RING);
      });
      return { axis, centre, points, colour: COLOURS.ring[k] };
    });
  }

  function editing(all) {
    const key = selectedKey(all);
    if (!key || key.kind !== 'pose' || !state.ready) return null;
    const figure = figures.find((each) => each.id === key.figure);
    if (!figure) return null;
    const live = state.live?.id === key.id ? state.live.key : key;
    const pose = live.pose ?? restPose(skeleton);
    const handles = live.handles ?? handlesOf(skeleton, pose);
    const places = placesNow(all, key.frame);
    return { key: live, id: key.id, frame: key.frame, figure, pose, handles, place: live.place ?? places[figure.id], short: state.live?.short ?? {} };
  }

  function drawPoseMarks(g, view, all, frame) {
    const edit = editing(all);
    if (!edit || edit.frame !== frame) return;
    const { figure, place, handles, pose } = edit;
    if (state.outlines) {
      const own = all.poses.filter((key) => key.figure === figure.id && key.pose && key.id !== edit.id).sort((a, b) => a.frame - b.frame);
      const before = own.findLast((key) => key.frame < edit.frame), after = own.find((key) => key.frame > edit.frame);
      const places = placesNow(all, frame);
      if (before) skeletonLines(g, view, figure, before.place ?? places[figure.id], before.pose, 'rgba(108,182,255,.75)', 1);
      if (after) skeletonLines(g, view, figure, after.place ?? places[figure.id], after.pose, 'rgba(255,133,115,.75)', 1);
    }
    skeletonLines(g, view, figure, place, pose, 'rgba(255,214,120,.55)', 1.5);
    const ground = screenOf(view, new Vector3(place.at[0], 0, place.at[1]));
    if (ground) {
      g.strokeStyle = 'rgba(255,214,120,.9)';
      g.setLineDash([4, 3]);
      g.beginPath();
      g.arc(...ground, 11, 0, 2 * Math.PI);
      g.stroke();
      g.setLineDash([]);
    }
    for (const handle of handlePoints(figure, place, handles)) {
      const p = screenOf(view, handle.world);
      if (!p) continue;
      const chosen = state.chosen === handle.name;
      if (handle.kind === 'pole') {
        const elbow = screenOf(view, toWorld(figure, place, handles[handle.name].at));
        if (elbow) {
          g.strokeStyle = COLOURS.pole;
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(...elbow);
          g.lineTo(...p);
          g.stroke();
        }
        dot(g, p, chosen ? 5 : 4, chosen ? COLOURS.chosen : COLOURS.pole);
        continue;
      }
      const pinned = handle.kind === 'end' && handles[handle.name].pinned;
      dot(g, p, handle.kind === 'hips' ? 8 : chosen ? 7 : 6, chosen ? COLOURS.chosen : pinned ? COLOURS.pinned : COLOURS.handle, '#0D0F12', pinned);
      const short = edit.short[handle.name];
      if (short && Math.abs(short) > 0.005) label(g, p, `short by ${Math.round(Math.abs(short) * 100)} cm`, COLOURS.worst);
    }
    for (const ring of ringsOf(figure, place, handles, state.chosen)) {
      g.strokeStyle = ring.colour;
      g.lineWidth = 2;
      g.beginPath();
      let started = false;
      for (const point of ring.points) {
        const p = screenOf(view, point);
        if (!p) {
          started = false;
          continue;
        }
        if (started) g.lineTo(...p);
        else g.moveTo(...p);
        started = true;
      }
      g.stroke();
    }
  }

  function drawMarks(all, frame, cam, places, chosenKey) {
    const box = rect();
    const ratio = fitCanvas(marks, box.width, box.height);
    const g = marks.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, box.width, box.height);
    if (state.box || state.boxing) {
      const b = state.box;
      if (b) {
        const [x0, y0] = takeToCss([b[0], b[1]]), [x1, y1] = takeToCss([b[2], b[3]]);
        g.strokeStyle = '#ffd678';
        g.setLineDash([6, 4]);
        g.strokeRect(x0, y0, x1 - x0, y1 - y0);
        g.setLineDash([]);
      }
    }
    if (chosenKey?.kind === 'camera' && chosenKey.frame === frame) {
      const key = state.live?.id === chosenKey.id ? state.live.key : chosenKey;
      const worst = key.fit?.worst;
      const line = cam && (key.points ?? []).some((point) => point.part === 'horizon') && horizonOf(cam, size);
      if (line) {
        g.strokeStyle = 'rgba(154,208,255,.9)';
        g.setLineDash([8, 5]);
        g.beginPath();
        g.moveTo(...takeToCss(line[0]));
        g.lineTo(...takeToCss(line[1]));
        g.stroke();
        g.setLineDash([]);
      }
      if (cam && state.ready) for (const figure of figures) {
        if (key.standing?.[figure.id] !== false) continue;
        const pose = poseAt(figure.id, frame, all);
        const at = joints(skeleton, pose);
        for (const joint of MARKED) {
          if (!at[joint]) continue;
          const p = screenOf(views.main, toWorld(figure, places[figure.id], at[joint]));
          if (p) dot(g, p, 3.5, COLOURS.joint);
        }
      }
      for (const [k, point] of (key.points ?? []).entries()) {
        const p = takeToCss(point.px);
        const error = pointError(key, figures, k);
        const unused = error === undefined;
        const bad = typeof error === 'number' && worst >= 1 && error === worst && !usable(key);
        dot(g, p, 6, unused ? '#5C6573' : bad ? COLOURS.worst : COLOURS.point);
        g.strokeStyle = '#0D0F12';
        g.beginPath();
        g.moveTo(p[0] - 10, p[1]);
        g.lineTo(p[0] + 10, p[1]);
        g.moveTo(p[0], p[1] - 10);
        g.lineTo(p[0], p[1] + 10);
        g.stroke();
        label(g, p, `${pointName(point)}${typeof error === 'number' ? `  ${error.toFixed(1)} px` : unused ? '  not used' : ''}`, bad ? COLOURS.worst : '#ffffff');
      }
    }
    if (cam) drawPoseMarks(g, views.main, all, frame);
  }

  function drawSecond(all = data(), frame = frameNow()) {
    if (!state.on || !state.second || secondBox.hidden) return;
    const width = secondBox.clientWidth, height = secondBox.clientHeight;
    if (!width || !height) return;
    secondRenderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    secondRenderer.setSize(width, height, false);
    orbit.aspect = width / height;
    orbit.updateProjectionMatrix();
    orbit.updateMatrixWorld(true);
    secondRenderer.render(scene, orbit);
    const ratio = fitCanvas(secondMarks, width, height);
    const g = secondMarks.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, width, height);
    const cam = cameraNow(all, frame);
    if (cam) {
      const p = screenOf(views.second, v3(cam.at));
      if (p) {
        dot(g, p, 6, '#9ad0ff');
        label(g, p, 'camera');
      }
    }
    drawPoseMarks(g, views.second, all, frame);
  }

  const above = document.createElement('canvas');
  above.className = 'above';
  above.title = 'The stage from above: the figures as discs with their facing, the camera as a wedge of its lens angle, its path over the shot with a dot per key: solid in the shot\'s world (keys tied together), dashed relative to the pair (keys not tied, each solved around the pair). Drag the camera or a figure to move it.';
  let aboveView = null;

  function drawAbove(all, frame, cam, places) {
    if (!state.on || !state.above || !above.isConnected) return;
    const width = above.clientWidth || 300, height = above.clientHeight || 220;
    const ratio = fitCanvas(above, width, height);
    const g = above.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = '#0F1216';
    g.fillRect(0, 0, width, height);
    const shot = shotAt(all.shots, frame);
    const now = sceneNow(all, frame);
    const heights = heightsNow();
    const pairNow = figures.length > 1 ? figures.slice(0, 2).map((figure) => ({ at: places[figure.id].at, height: heights[figure.id] })) : null;
    const runs = [];
    const placed = (other) => {
      if (!other?.camera) return null;
      if (now?.world && other.world === now.world) return { at: other.camera.at, solid: true };
      if (!pairNow || !other.paired) return null;
      const pair = figures.slice(0, 2).map((figure) => ({ at: other.places[figure.id].at, height: heights[figure.id] }));
      return { at: fromRelative(relativeTo(other.camera, ...pair), ...pairNow).at, solid: false };
    };
    if (shot) for (let f = shot.from; f < shot.to; f++) {
      const spot = placed(sceneAt(all.shots, all.cameras, figures, heights, f));
      if (!spot) continue;
      if (!runs.length || runs.at(-1).solid !== spot.solid) runs.push({ solid: spot.solid, points: [] });
      runs.at(-1).points.push(spot.at);
    }
    const pathPoints = runs.flatMap((run) => run.points);
    const keysInShot = shot ? all.cameras.filter((key) => key.frame >= shot.from && key.frame < shot.to && usable(key)).map((key) => placed({ camera: key.camera, places: keyPlaces(key, figures), world: key.world ?? key.id, paired: Boolean(pairOfKey(key, figures, heights)) })).filter(Boolean) : [];
    const spots = [...Object.values(places).map((place) => [place.at[0], 0, place.at[1]]), ...pathPoints, ...(cam ? [cam.at] : [])];
    const xs = spots.map((p) => p[0]), zs = spots.map((p) => p[2]);
    const span = Math.max(4, Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) * 1.25;
    const mid = [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...zs) + Math.min(...zs)) / 2];
    const scale = Math.min(width, height) / span;
    const toPx = (x, z) => [width / 2 + (x - mid[0]) * scale, height / 2 + (z - mid[1]) * scale];
    aboveView = { toPx, fromPx: (x, y) => [mid[0] + (x - width / 2) / scale, mid[1] + (y - height / 2) / scale], scale };
    g.strokeStyle = '#1E242C';
    g.lineWidth = 1;
    for (let m = Math.floor(mid[0] - span); m <= mid[0] + span; m++) {
      const [x] = toPx(m, 0);
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, height);
      g.stroke();
    }
    for (let m = Math.floor(mid[1] - span); m <= mid[1] + span; m++) {
      const [, y] = toPx(0, m);
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(width, y);
      g.stroke();
    }
    for (const run of runs) {
      if (run.points.length < 2) continue;
      g.strokeStyle = 'rgba(154,208,255,.8)';
      g.lineWidth = 1.5;
      g.setLineDash(run.solid ? [] : [5, 4]);
      g.beginPath();
      run.points.forEach((p, k) => (k ? g.lineTo(...toPx(p[0], p[2])) : g.moveTo(...toPx(p[0], p[2]))));
      g.stroke();
      g.setLineDash([]);
    }
    for (const key of keysInShot) dot(g, toPx(key.at[0], key.at[2]), 3.5, '#9ad0ff');
    figures.forEach((figure) => {
      const place = places[figure.id];
      const [x, y] = toPx(place.at[0], place.at[1]);
      g.beginPath();
      g.arc(x, y, 0.25 * scale, 0, 2 * Math.PI);
      g.fillStyle = figure.id === figures[0].id ? 'rgba(242,163,58,.5)' : 'rgba(224,112,60,.5)';
      g.fill();
      g.strokeStyle = '#E8ECF1';
      g.stroke();
      const f = (place.facing ?? 0) * DEG;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.sin(f) * 0.45 * scale, y + Math.cos(f) * 0.45 * scale);
      g.stroke();
      g.fillStyle = '#E8ECF1';
      g.font = '600 11px Inter, system-ui, sans-serif';
      g.fillText(figure.id, x - 3.5, y + 4);
    });
    if (cam) {
      const [x, y] = toPx(cam.at[0], cam.at[2]);
      const yaw = cam.yaw * DEG;
      const half = Math.atan(Math.tan((cam.fov * DEG) / 2) * (W / H));
      const reach = 1.2 * scale;
      g.beginPath();
      g.moveTo(x, y);
      for (const side of [-half, half]) g.lineTo(x - Math.sin(yaw + side) * reach, y - Math.cos(yaw + side) * reach);
      g.closePath();
      g.fillStyle = 'rgba(154,208,255,.25)';
      g.fill();
      g.strokeStyle = '#9ad0ff';
      g.stroke();
      dot(g, [x, y], 5, '#ffd678');
    }
    g.fillStyle = '#8B95A3';
    g.font = '11px Inter, system-ui, sans-serif';
    g.fillText(cam ? `camera ${cam.at[1].toFixed(2)} m high, lens ${cam.fov.toFixed(1)} deg${runs.some((run) => !run.solid) ? '; dashed: relative to the pair' : ''}` : 'no camera at this frame', 8, height - 8);
  }

  function hitPoint(key, x, y) {
    return (key.points ?? []).findIndex((point) => {
      const p = takeToCss(point.px);
      return Math.hypot(p[0] - x, p[1] - y) < HIT;
    });
  }

  function hitJoint(all, frame, x, y, key) {
    const places = placesNow(all, frame);
    for (const figure of figures) {
      if (key.standing?.[figure.id] !== false) continue;
      const at = joints(skeleton, poseAt(figure.id, frame, all));
      for (const joint of MARKED) {
        const p = at[joint] && screenOf(views.main, toWorld(figure, places[figure.id], at[joint]));
        if (p && Math.hypot(p[0] - x, p[1] - y) < HIT) return { figure: figure.id, part: joint };
      }
    }
    return null;
  }

  function hitHandle(view, edit, x, y) {
    for (const ring of ringsOf(edit.figure, edit.place, edit.handles, state.chosen)) {
      for (let i = 1; i < ring.points.length; i++) {
        const a = screenOf(view, ring.points[i - 1]), b = screenOf(view, ring.points[i]);
        if (!a || !b) continue;
        const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
        if (Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y) < 5) return { ring };
      }
    }
    let best = null;
    for (const handle of handlePoints(edit.figure, edit.place, edit.handles)) {
      const p = screenOf(view, handle.world);
      const d = p && Math.hypot(p[0] - x, p[1] - y);
      if (d < HIT && (!best || d < best.d)) best = { handle, d };
    }
    if (best) return { handle: best.handle };
    const ground = screenOf(view, new Vector3(edit.place.at[0], 0, edit.place.at[1]));
    if (ground && Math.hypot(ground[0] - x, ground[1] - y) < 14) return { ground: true };
    return null;
  }

  function keyItem(id) {
    return tl.item(id);
  }

  function commit(id, key, words) {
    tl.change(id, { key: rounded(key) });
    if (words) say(words);
  }

  function jointsOf(all) {
    return (figureId, frame) => {
      const figure = figures.find((each) => each.id === figureId);
      return Object.fromEntries(Object.entries(joints(skeleton, poseAt(figureId, frame, all))).map(([joint, p]) => [joint, p.map((v) => v * scaleOf(figure))]));
    };
  }

  function cameraKeysIn(items) {
    return items.filter((item) => item.key?.kind === 'camera').map((item) => ({ ...item.key, id: item.id, frame: frameOf(item.from, fps) }));
  }

  function fittedItems(items, shot, { findLens = false } = {}) {
    const shots = shotsOf(items, fps, total);
    const cameras = cameraKeysIn(items);
    const keys = cameras.filter((key) => key.frame >= shot.from && key.frame < shot.to);
    const all = { ...data(), items, shots };
    const answer = fitShot({ keys, figures, heights: heightsNow(), jointsOf: jointsOf(all), size, lens: lensOf(shots, cameras, shot), findLens });
    const byId = new Map(answer.keys.map(({ id, frame, kind, ...key }) => [id, key]));
    return { answer, items: items.map((item) => (byId.has(item.id) ? { ...item, key: rounded({ kind: 'camera', ...byId.get(item.id) }) } : item)) };
  }

  function refitTake(items, first, options) {
    const shots = shotsOf(items, fps, total);
    let answer = null;
    let next = items;
    if (first) ({ answer, items: next } = fittedItems(next, first, options));
    for (const shot of shots) {
      if (first && shot.from === first.from) continue;
      const cameras = cameraKeysIn(next);
      const lens = lensOf(shots, cameras, shot);
      if (cameras.some((key) => key.frame >= shot.from && key.frame < shot.to && !key.hand && key.points?.length && (key.lens?.fov !== lens.fov || key.lens?.how !== lens.how || !key.fit?.status))) next = fittedItems(next, shot).items;
    }
    return { answer, items: next };
  }

  function changeCamera(id, change, words) {
    const all = data();
    const item = keyItem(id);
    if (!item) return;
    const shot = shotAt(all.shots, frameOf(item.from, fps));
    tl.replaceItems('camera', (items) => refitTake(items.map((each) => (each.id === id ? { ...each, key: rounded({ kind: 'camera', ...change(each.key ?? {}) }) } : each)), shot).items);
    const key = data().cameras.find((each) => each.id === id);
    say(words ? `${words}. ${oneSentence(key)}` : oneSentence(key));
  }

  function setShotLens(fov, how) {
    const all = data();
    const shot = shotAt(all.shots, frameNow());
    tl.replaceItems('lens', (items) => refitTake(items.map((item) => {
      if (item.key?.kind !== 'camera' || item.key.hand) return item;
      const f = frameOf(item.from, fps);
      if (f < shot.from || f >= shot.to) return item;
      return { ...item, key: { ...item.key, lens: { fov: round(fov, 3), how } } };
    }), shot).items);
    say(`the lens of shot ${shot.n} is ${fov.toFixed(1)} degrees, set by hand; every key of the shot is fitted again`);
  }

  function findShotLens() {
    const all = data();
    const shot = shotAt(all.shots, frameNow());
    let found = null;
    tl.replaceItems('lens', (items) => {
      const { answer, items: next } = refitTake(items, shot, { findLens: true });
      found = answer?.lens;
      return next;
    });
    if (!found) return say(`shot ${shot.n} has no key with points to find the lens from`, true);
    say(found.how === 'found' ? `the lens of shot ${shot.n} is found over its keys: ${found.fov.toFixed(1)} degrees, to ${found.spread} degrees` : `the lens of shot ${shot.n} is not found (best ${found.fov.toFixed(1)} degrees, ${found.why}); the shot's lens is kept`, found.how !== 'found');
  }

  function handCamera(all, key) {
    const heights = heightsNow();
    const near = all.cameras.filter((each) => usable(each) && pairOfKey(each, figures, heights)).sort((a, b) => Math.abs(a.frame - key.frame) - Math.abs(b.frame - key.frame))[0];
    const pair = near ? pairOfKey(near, figures, heights) : [{ at: [0, 0], height: heights[figures[0].id] }, { at: [3, 0], height: heights[figures[1]?.id] ?? 1.7 }];
    const rel = near ? relativeTo(near.camera, ...pair) : { around: 150, distance: 8, height: 1.3, look: { height: 1, toward: 0.5, side: 0 }, fov: lensFor(all, key.frame, key.id).fov, roll: 0 };
    const gap = Math.hypot(pair[1].at[0] - pair[0].at[0], pair[1].at[1] - pair[0].at[1]);
    const placesOf = { [figures[0].id]: { at: [0, 0] }, ...(figures[1] ? { [figures[1].id]: { at: [round(gap, 4), 0] } } : {}) };
    const ends = [{ at: [0, 0], height: pair[0].height }, { at: [gap, 0], height: pair[1].height }];
    return { ...key, hand: rounded({ around: rel.around, distance: rel.distance, height: rel.height, look: rel.look, fov: rel.fov, roll: rel.roll ?? 0 }), figures: placesOf, camera: cameraRounded(fromRelative(rel, ...ends)), lens: { fov: round(rel.fov, 3), how: 'hand' } };
  }

  function ensureCameraKey(frame) {
    const all = data();
    const here = all.cameras.find((key) => key.frame === frame);
    if (here) return here.id;
    const id = tl.add({ track: CAMERA_TRACK, from: timeOf(frame, fps), label: 'camera', key: { kind: 'camera', points: [], standing: {}, lens: null } });
    return id;
  }

  function newPoseKey(figureId, frame, from = 'before') {
    const all = data();
    const pose = from === 'rest' ? restPose(skeleton) : poseAt(figureId, frame, all);
    const places = placesNow(all, frame);
    const key = { kind: 'pose', figure: figureId, pose: compact(skeleton, pose), handles: handlesOf(skeleton, pose), place: places[figureId], from: from === 'rest' ? 'rest' : 'the keys around it' };
    return tl.add({ track: poseTrack(figureId), from: timeOf(frame, fps), label: 'pose', key: rounded(key) });
  }

  function changePose(id, change, words) {
    const item = keyItem(id);
    if (!item) return;
    const figure = item.key?.figure ?? figures.find((each) => poseTrack(each.id) === item.track)?.id;
    const base = item.key?.pose ?? compact(skeleton, restPose(skeleton));
    const next = change({ pose: base, handles: item.key?.handles ?? handlesOf(skeleton, base), place: item.key?.place ?? placesNow(data(), frameOf(item.from, fps))[figure] });
    commit(id, { ...item.key, kind: 'pose', figure, ...next, pose: compact(skeleton, next.pose) }, words);
  }

  function poseFromClip(id, clipName, seconds) {
    const clip = source.clips.find((each) => each.name === clipName);
    if (!clip) return say(`no clip ${clipName}`, true);
    source.pose(clipName, Math.min(seconds, clip.duration));
    const pose = readPose(skeleton, source.map);
    source.rested();
    changePose(id, (key) => ({ ...key, pose, handles: handlesOf(skeleton, pose), from: `clip ${clipName} at ${seconds.toFixed(2)} s` }), `the pose of ${clipName} at ${seconds.toFixed(2)} s`);
  }

  async function liftFrame(id) {
    const item = keyItem(id);
    if (!item) return;
    const frame = frameOf(item.from, fps);
    if (frameNow() !== frame) return say('go to the pose key\'s frame first', true);
    const canvas = Object.assign(document.createElement('canvas'), { width: video.videoWidth, height: video.videoHeight });
    canvas.getContext('2d').drawImage(video, 0, 0);
    say('lifting this frame with SAM 3D Body: about half a minute');
    try {
      const answer = await api('/lift', { name, take, id, png: canvas.toDataURL('image/png'), box: state.box });
      const { gltfLoader } = await import('../../engine/shared/gltf.js');
      const { projectUrl, PLACES } = await import('../../engine/shared/project.js');
      const gltf = await gltfLoader().loadAsync(`${projectUrl(`${PLACES.studies}/${name}/${answer.file}`)}?${Date.now()}`);
      const pose = { hips: restPose(skeleton).hips, turns: {} };
      for (const track of gltf.animations[0].tracks) {
        const [named, property] = track.name.split('.');
        const bone = named.replace(/^mixamorig:?/, '');
        if (property === 'quaternion') pose.turns[bone] = Array.from(track.values.slice(0, 4));
        if (property === 'position' && bone === 'Hips') pose.hips = Array.from(track.values.slice(0, 3));
      }
      changePose(id, (key) => ({ ...key, pose, handles: handlesOf(skeleton, pose), from: `lift ${answer.file}`, ...(state.box ? { box: state.box.map(Math.round) } : {}) }), `lifted in ${answer.seconds} s`);
    } catch (error) {
      say(`the lift failed: ${error.message}`, true);
    }
  }

  function applyMove(edit, name, change, options = {}) {
    const result = move(skeleton, { pose: edit.pose, handles: edit.handles }, name, change, options);
    return { ...edit.key, pose: result.pose, handles: result.handles, short: result.short };
  }

  function pointerOf(view, event) {
    const box = view.canvas.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  }

  function startPoseDrag(view, event, x, y) {
    const all = data();
    const edit = editing(all);
    if (!edit || edit.frame !== frameNow()) return false;
    if (view.kind === 'main' && !cameraNow(all, edit.frame)) return false;
    const hit = hitHandle(view, edit, x, y);
    if (!hit) return false;
    if (hit.ring) {
      state.drag = { kind: 'ring', view, edit, ring: hit.ring, last: Math.atan2(y - screenOf(view, hit.ring.centre)[1], x - screenOf(view, hit.ring.centre)[0]) };
      return true;
    }
    if (hit.ground) {
      const at = rayOf(view, x, y).intersectPlane(new Plane(new Vector3(0, 1, 0), 0), new Vector3());
      if (!at) return false;
      state.drag = { kind: 'ground', view, edit, from: at, place: { ...edit.place, at: [...edit.place.at] } };
      return true;
    }
    const handle = hit.handle;
    if (event.altKey && handle.kind === 'end') {
      const next = applyMove(edit, handle.name, { pinned: !edit.handles[handle.name].pinned });
      commit(edit.id, next, `${HANDLE_NAMES[handle.name]} ${next.handles[handle.name].pinned ? 'pinned: it stays where it is' : 'free: it follows the body'}`);
      return true;
    }
    state.chosen = handle.name;
    onAddress();
    const normal = view.camera().getWorldDirection(new Vector3());
    state.drag = { kind: 'handle', view, edit, handle, plane: new Plane().setFromNormalAndCoplanarPoint(normal, handle.world), moved: false };
    render();
    onInspect();
    return true;
  }

  function movePoseDrag(x, y) {
    const drag = state.drag;
    const { edit, view } = drag;
    const ray = rayOf(view, x, y);
    let next = null;
    if (drag.kind === 'ring') {
      const c = screenOf(view, drag.ring.centre);
      const now = Math.atan2(y - c[1], x - c[0]);
      const step = ((now - drag.last + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
      drag.last = now;
      const toward = view.camera().position.clone().sub(drag.ring.centre);
      const sign = toward.dot(drag.ring.axis) > 0 ? -1 : 1;
      const turn = turnToBody(edit.place, new Quaternion().setFromAxisAngle(drag.ring.axis, sign * step));
      const current = state.live?.key ?? edit.key;
      const handles = current.handles ?? edit.handles;
      const name = state.chosen;
      const world = name === 'hips' ? handles.hips.turn : name === 'chest' ? handles.chest.world : name === 'head' ? handles.head.world : handles[name].turn;
      const turned = turn.multiply(new Quaternion().fromArray(world)).toArray();
      next = applyMove({ ...edit, pose: current.pose ?? edit.pose, handles }, name, { turn: turned }, { floor: state.floor });
    } else if (drag.kind === 'ground') {
      const at = ray.intersectPlane(new Plane(new Vector3(0, 1, 0), 0), new Vector3());
      if (!at) return;
      const place = { ...drag.place, at: [drag.place.at[0] + at.x - drag.from.x, drag.place.at[1] + at.z - drag.from.z] };
      next = { ...(state.live?.key ?? edit.key), place };
    } else {
      const at = ray.intersectPlane(drag.plane, new Vector3());
      if (!at) return;
      const body = toBody(edit.figure, edit.place, at);
      const name = drag.handle.name;
      const base = { ...edit };
      if (drag.handle.kind === 'pole') next = applyMove(base, name, { toward: body.sub(v3(edit.handles[name].at)).normalize().toArray() });
      else if (drag.handle.kind === 'turn') {
        const pivot = v3(name === 'chest' ? edit.handles.hips.at : edit.handles.chest.at);
        const was = v3(edit.handles[name].at).sub(pivot).normalize(), now = body.sub(pivot).normalize();
        const world = new Quaternion().setFromUnitVectors(was, now).multiply(new Quaternion().fromArray(edit.handles[name].world));
        next = applyMove(base, name, { turn: world.toArray() }, { floor: state.floor });
      } else next = applyMove(base, name, { at: body.toArray() }, { floor: state.floor });
    }
    drag.moved = true;
    state.live = { id: edit.id, key: next, short: next.short };
    render();
  }

  function endDrag() {
    const drag = state.drag;
    state.drag = null;
    if (!drag) return;
    if (drag.kind === 'point' || drag.kind === 'joint' || drag.kind === 'new') {
      if (!state.live) return;
      const { id, key } = state.live;
      state.live = null;
      changeCamera(id, () => bare(key));
      onInspect();
      return;
    }
    if (drag.kind === 'box') {
      state.boxing = false;
      say(state.box ? `box ${state.box.map(Math.round).join(', ')}: the next lift uses it` : '');
      onInspect();
      return;
    }
    if (drag.kind === 'camera' || drag.kind === 'figure') {
      if (!state.live) return;
      const { id, key } = state.live;
      state.live = null;
      commit(id, key, drag.kind === 'camera' ? 'the camera moved by hand' : 'the figure moved');
      onInspect();
      return;
    }
    if (!state.live) return render();
    const { id, key } = state.live;
    state.live = null;
    commit(id, stripShort(key));
    onInspect();
  }

  function cameraPointerDown(event, x, y) {
    const all = data();
    const frame = frameNow();
    const key = selectedKey(all);
    const ownKey = key?.kind === 'camera' && key.frame === frame ? key : null;
    if (state.armed) {
      const id = ownKey?.id ?? ensureCameraKey(frame);
      const base = data().cameras.find((each) => each.id === id);
      const px = cssToTake(x, y).map((v) => round(v, 1));
      if (state.armed.part === 'horizon') {
        state.live = { id, frame, key: { ...base, points: [...(base.points ?? []), { part: 'horizon', px }] } };
        state.drag = { kind: 'new' };
        state.armed = state.armed.left > 1 ? { part: 'horizon', left: state.armed.left - 1 } : null;
        return true;
      }
      const points = (base.points ?? []).filter((point) => !(point.figure === state.armed.figure && point.part === state.armed.part));
      points.push({ figure: state.armed.figure, part: state.armed.part, px });
      state.live = { id, frame, key: { ...base, points } };
      state.drag = { kind: 'new' };
      const order = figures.flatMap((figure) => PARTS.map((part) => ({ figure: figure.id, part })));
      const missing = order.find((each) => !points.some((point) => point.figure === each.figure && point.part === each.part) && !(each.part === 'head' && base.standing?.[each.figure] === false));
      state.armed = missing ?? null;
      return true;
    }
    if (!ownKey) return false;
    const n = hitPoint(ownKey, x, y);
    if (n >= 0) {
      if (event.altKey) {
        const points = ownKey.points.filter((_, k) => k !== n);
        changeCamera(ownKey.id, () => ({ ...bare(ownKey), points }), 'point removed');
        return true;
      }
      state.drag = { kind: 'point', n };
      state.live = { id: ownKey.id, frame, key: { ...ownKey } };
      return true;
    }
    const joint = cameraNow(all, frame) && hitJoint(all, frame, x, y, ownKey);
    if (joint) {
      state.drag = { kind: 'joint', joint };
      state.live = { id: ownKey.id, frame, key: { ...ownKey } };
      return true;
    }
    return false;
  }

  function cameraPointerMove(x, y) {
    const drag = state.drag;
    const key = state.live.key;
    const px = cssToTake(x, y).map((v) => round(v, 1));
    if (drag.kind === 'point') key.points = key.points.map((point, k) => (k === drag.n ? { ...point, px } : point));
    else if (drag.kind === 'joint') key.points = [...(key.points ?? []).filter((point) => !(point.figure === drag.joint.figure && point.part === drag.joint.part)), { ...drag.joint, px }];
    render();
  }

  marks.addEventListener('pointerdown', (event) => {
    if (!state.on || readOnly || event.button !== 0) return;
    const [x, y] = pointerOf(views.main, event);
    let taken = false;
    if (state.boxing) {
      const at = cssToTake(x, y);
      state.drag = { kind: 'box', from: at };
      state.box = [...at, ...at];
      taken = true;
    } else taken = cameraPointerDown(event, x, y) || startPoseDrag(views.main, event, x, y);
    if (!taken) return;
    marks.setPointerCapture(event.pointerId);
    event.preventDefault();
    render();
  });
  marks.addEventListener('pointermove', (event) => {
    const [x, y] = pointerOf(views.main, event);
    if (!state.drag) {
      marks.style.cursor = state.armed || state.boxing ? 'crosshair' : 'default';
      return;
    }
    if (state.drag.kind === 'box') {
      const at = cssToTake(x, y);
      const from = state.drag.from;
      state.box = [Math.min(from[0], at[0]), Math.min(from[1], at[1]), Math.max(from[0], at[0]), Math.max(from[1], at[1])];
      render();
    } else if (['point', 'joint', 'new'].includes(state.drag.kind)) {
      if (state.drag.kind !== 'new') cameraPointerMove(x, y);
    } else movePoseDrag(x, y);
  });
  marks.addEventListener('pointerup', endDrag);
  marks.addEventListener('pointercancel', endDrag);

  secondMarks.addEventListener('pointerdown', (event) => {
    if (!state.on || readOnly || event.button !== 0) return;
    const [x, y] = pointerOf(views.second, event);
    if (!startPoseDrag(views.second, event, x, y)) return;
    controls.enabled = false;
    secondMarks.setPointerCapture(event.pointerId);
    event.stopImmediatePropagation();
    event.preventDefault();
  }, { capture: true });
  secondMarks.addEventListener('pointermove', (event) => {
    if (!state.drag || state.drag.view !== views.second) return;
    const [x, y] = pointerOf(views.second, event);
    movePoseDrag(x, y);
  });
  secondMarks.addEventListener('pointerup', () => {
    if (state.drag?.view === views.second) endDrag();
    controls.enabled = state.second;
  });

  above.addEventListener('pointerdown', (event) => {
    if (!aboveView || readOnly) return;
    const box = above.getBoundingClientRect();
    const x = event.clientX - box.left, y = event.clientY - box.top;
    const all = data();
    const frame = frameNow();
    const cam = cameraNow(all, frame);
    const places = placesNow(all, frame);
    const cameraKey = all.cameras.filter((key) => key.camera && key.frame <= frame).at(-1) ?? all.cameras.find((key) => key.camera);
    if (cam && cameraKey) {
      const p = aboveView.toPx(cam.at[0], cam.at[2]);
      if (Math.hypot(p[0] - x, p[1] - y) < HIT) {
        state.drag = { kind: 'camera', key: all.cameras.find((key) => key.frame === frame) ?? cameraKey };
        above.setPointerCapture(event.pointerId);
        return;
      }
    }
    for (const figure of figures) {
      const p = aboveView.toPx(...places[figure.id].at);
      if (Math.hypot(p[0] - x, p[1] - y) < Math.max(HIT, 0.25 * aboveView.scale)) {
        state.drag = { kind: 'figure', figure, frame };
        above.setPointerCapture(event.pointerId);
        return;
      }
    }
  });
  above.addEventListener('pointermove', (event) => {
    const drag = state.drag;
    if (!drag || !['camera', 'figure'].includes(drag.kind)) return;
    const box = above.getBoundingClientRect();
    const [gx, gz] = aboveView.fromPx(event.clientX - box.left, event.clientY - box.top);
    const all = data();
    if (drag.kind === 'camera') {
      const key = drag.key;
      state.live = { id: key.id, frame: key.frame, key: { ...key, hand: true, camera: { ...key.camera, at: [round(gx, 4), key.camera.at[1], round(gz, 4)] } } };
    } else {
      const frame = drag.frame;
      const pose = all.poses.find((key) => key.figure === drag.figure.id && key.frame === frame);
      const place = { ...placesNow(all, frame)[drag.figure.id], at: [round(gx, 4), round(gz, 4)] };
      if (pose) state.live = { id: pose.id, frame, key: { ...pose, place } };
      else {
        const cameraKey = all.cameras.find((key) => key.frame === frame);
        if (!cameraKey) return say('make a camera key or a pose key at this frame to move a figure here', true);
        state.live = { id: cameraKey.id, frame, key: { ...cameraKey, figures: { ...cameraKey.figures, [drag.figure.id]: place } } };
      }
    }
    render();
  });
  above.addEventListener('pointerup', endDrag);

  function panel(box) {
    const all = data();
    const frame = frameNow();
    const key = selectedKey(all);
    const shot = shotAt(all.shots, frame);
    const off = readOnly ? ' disabled' : '';
    const parts = [];
    parts.push(`<h2>Stage <span class="pill" title="The shot of the playhead: a span of the Shots track">shot ${shot?.n ?? '-'}</span></h2>`);
    if (state.above) parts.push('<div class="above-slot"></div>');
    if (state.problem) parts.push(`<p class="bad">${esc(state.problem)}</p>`);
    if (!key) {
      parts.push(`<div class="hint">${readOnly ? 'Read only: run studio dev to make keys.' : 'Make a camera key to find the camera at this frame, or a pose key to pose a figure.'}</div>`);
      if (!readOnly) parts.push(`<div class="row"><button type="button" class="ghost" data-stage="cameraHere" title="A camera key at the playhead; then click the feet and head of each figure">Camera key here</button>${figures.map((figure) => `<button type="button" class="ghost" data-stage="poseHere" data-figure="${figure.id}" title="A pose key for figure ${figure.id} at the playhead, from the keys around it">Pose ${figure.id} here</button>`).join('')}</div>`);
    } else if (key.kind === 'camera') parts.push(cameraPanel(all, key, frame, off));
    else parts.push(posePanel(all, key, frame, off));
    box.innerHTML = parts.join('');
    const slot = box.querySelector('.above-slot');
    if (slot) slot.append(above);
    drawAbove(all, frame, cameraNow(all, frame), placesNow(all, frame));
  }

  function cameraPanel(all, key, frame, off) {
    const shot = shotAt(all.shots, key.frame);
    const lens = key.lens && ['found', 'set'].includes(key.lens.how) ? key.lens : lensFor(all, key.frame, key.id);
    const there = key.frame === frame;
    const status = key.hand ? 'hand' : key.fit?.status;
    const pills = { hand: 'by hand', measured: 'measured', held: 'held', loose: 'not decided' };
    const previous = all.cameras.filter((each) => each.frame < key.frame && each.frame >= (shot?.from ?? 0)).at(-1);
    const rows = [];
    rows.push(`<h2>Camera key ${esc(key.id)} <span class="pill">f${key.frame}</span>${pills[status] ? ` <span class="pill" title="${esc(howWords(key, figures))}">${pills[status]}</span>` : ''}</h2>`);
    if (!there) rows.push(`<div class="row"><button type="button" class="ghost" data-stage="goto">Go to its frame (f${key.frame})</button></div>`);
    rows.push(`<p class="${status === 'measured' || status === 'hand' ? 'good' : status === 'held' ? 'soft' : 'bad'}">${esc(oneSentence(key))}</p>`);
    if (key.fit?.how && !key.hand) rows.push(`<p class="soft">${esc(howWords(key, figures))}.</p>`);
    if (!key.hand) fitRows(rows, all, key, shot, lens, previous, off);
    if (key.camera && figures.length > 1) {
      const rel = relOf(key);
      const fixed = (value, field) => (Math.abs(value) < 0.005 ? 0 : value).toFixed(['around', 'fov', 'roll'].includes(field) ? 1 : 2);
      rows.push('<h2>By hand</h2>');
      rows.push(`<p class="soft">For frames the fit cannot decide: around the pair, as a fight camera is written. Judge it by the ghosts over the picture.</p>`);
      for (const [field, words, min, max, step, value, unit, title] of [['around', 'Orbit', -180, 180, 0.5, rel.around, '&deg;', 'Around the pair: 180 behind A on the line A-B, 90 square on, 0 behind B'], ['distance', 'Distance', 0.3, 30, 0.05, rel.distance, 'm', "From the pair's middle"], ['height', 'Height', 0.05, 15, 0.05, rel.height, 'm', "The camera's height over the ground"], ['look', 'Tilt', -2, 4, 0.02, rel.look.height, 'm', 'How high the camera looks, in metres at the pair'], ['toward', 'Looks at', -0.5, 1.5, 0.01, rel.look.toward, '', 'Where on the line A-B it looks: 0 at A, 1 at B'], ['fov', 'Lens', 5, 90, 0.1, rel.fov, '&deg;', "This key's lens angle"], ['roll', 'Roll', -45, 45, 0.5, rel.roll, '&deg;', 'The tilt of the horizon']]) {
        rows.push(`<div class="field"><span>${words}</span><div class="lens"><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-stage="hand" data-field="${field}" title="${title}"${off}><b>${fixed(Number(value), field)}${unit}</b></div></div>`);
      }
      if (key.hand && !readOnly && key.points?.length) rows.push('<div class="row"><button type="button" class="ghost" data-stage="backToFit" title="Drop the hand placement and use the fit of the points">Back to the fit</button></div>');
    } else if (!key.camera && figures.length > 1 && !readOnly) rows.push('<div class="row"><button type="button" class="ghost" data-stage="placeHand" title="A camera placed by hand, started from the nearest placed key: for a close-up, a cut-in or a leap the points cannot decide">Place by hand</button></div>');
    if (!readOnly) rows.push('<div class="row"><button type="button" class="ghost" data-stage="remove" title="Delete this camera key (Delete)">Delete key</button></div>');
    return rows.join('');
  }

  function fitRows(rows, all, key, shot, lens, previous, off) {
    rows.push(`<div class="parts">${figures.map((figure) => {
      const standing = key.standing?.[figure.id] !== false;
      const buttons = PARTS.filter((part) => part === 'feet' || standing).map((part) => {
        const armed = state.armed?.figure === figure.id && state.armed?.part === part;
        const has = (key.points ?? []).some((point) => point.figure === figure.id && point.part === part);
        return `<button type="button" class="ghost${has ? ' has' : ''}" data-stage="arm" data-figure="${figure.id}" data-part="${part}" aria-pressed="${armed}" title="${armed ? 'Armed: click the picture' : `Then click ${part === 'feet' ? `the middle of ${figure.id}'s feet, on the ground` : `the top of ${figure.id}'s head; a head a little off the vertical is fine`}`}"${off}>${part === 'feet' ? 'Feet' : 'Head'} ${figure.id}</button>`;
      }).join('');
      const tall = standing ? `<label title="${figure.id}'s height at this frame, as a share of its standing height: 0.8 for a crouch, so a low stance does not push it away">height <input type="number" class="tall" step="0.05" min="0.3" max="1.2" value="${key.stance?.[figure.id] ?? 1}" data-stage="stance" data-figure="${figure.id}"${off}></label>` : '';
      return `<div class="part-row">${buttons}${tall}<label title="In the air, lying, bent double: its head point is not used; drag the green joint dots of its pose onto the picture instead"><input type="checkbox" data-stage="standing" data-figure="${figure.id}"${standing ? '' : ' checked'}${off}> not standing</label></div>`;
    }).join('')}</div>`);
    const horizons = (key.points ?? []).filter((point) => point.part === 'horizon').length;
    rows.push(`<div class="row"><button type="button" class="ghost${horizons ? ' has' : ''}" data-stage="armHorizon" aria-pressed="${state.armed?.part === 'horizon'}" title="Then click two points on the horizon, where flat ground meets the sky far away: they give the camera's height and roll"${off}>Horizon${horizons ? ` (${horizons})` : ''}</button></div>`);
    if (key.points?.length) rows.push(`<table class="errors">${key.points.map((point, k) => {
      const error = pointError(key, figures, k);
      const worst = typeof error === 'number' && error >= 1 && error === key.fit?.worst && !usable(key);
      return `<tr class="${worst ? 'worst' : ''}"><td>${esc(pointName(point))}</td><td>${point.px.map((v) => v.toFixed(0)).join(', ')}</td><td>${error === undefined ? 'not used' : typeof error === 'number' ? `${error.toFixed(1)} px` : '-'}</td><td><button type="button" class="icon" data-stage="dropPoint" data-n="${k}" title="Remove this point"${off}>x</button></td></tr>`;
    }).join('')}</table>`);
    if (previous && !key.hand) {
      const still = key.still ?? [];
      const box = (word, words, title) => `<label title="${title}"><input type="checkbox" data-stage="still" data-word="${word}"${still.includes(word) ? ' checked' : ''}${off}> ${words}</label>`;
      rows.push(`<div class="field"><span>Since f${previous.frame}</span><div class="row">${box('camera', 'camera still', `The camera has not moved since key ${previous.id}: the two keys are fitted together in one world, with one lens`)}${box('pan', 'turns in place', `The camera only turned since key ${previous.id}; tie a figure too`)}${figures.map((figure) => box(figure.id, `${figure.id} still`, `${figure.id} has not moved since key ${previous.id}`)).join('')}</div></div>`);
    }
    rows.push(`<div class="field"><span>Lens</span><div class="lens"><input type="range" min="10" max="90" step="0.1" value="${lens.fov}" data-stage="lens" title="The lens angle of the whole shot, top to bottom; the ghosts move as it changes"${off}><b>${lens.fov.toFixed(1)}&deg;</b></div></div>`);
    rows.push(`<p class="soft">Lens of shot ${shot?.n}: ${esc(lensWords(lens))}.</p>`);
    if (!readOnly && !key.hand && key.points?.length) rows.push(`<div class="row"><button type="button" class="ghost" data-stage="findLens" title="Frees the lens over every key of the shot fitted together. Upright figures under a level camera never decide it; a camera that turns in place past two fixed points, or a figure's joints from its pose, can">Find the lens over the shot</button></div>`);
    rows.push(`<div class="field hold"><span>Height</span><div class="row"><label title="Hold the camera's height over the ground: the key then says it is held, not measured"><input type="checkbox" data-stage="hold"${key.hold?.height ? ' checked' : ''}${off}> hold the camera at</label><input type="number" step="0.05" min="0.05" value="${key.hold?.height ?? key.camera?.at?.[1]?.toFixed(2) ?? 1.6}" data-stage="holdHeight" title="Metres over the ground"${off}><small>m</small></div></div>`);
  }

  function relOf(key) {
    const [a, b] = pairOf(key);
    const read = relativeTo(key.camera, a, b, size);
    const given = handTerms(key);
    return given ? { ...read, ...given, look: { ...read.look, ...given.look } } : read;
  }

  function pairOf(key) {
    const placeOf = (figure, k) => key.figures?.[figure.id]?.at ?? (k ? [1.5, 0] : [0, 0]);
    const a = { at: placeOf(figures[0], 0), height: figures[0].height ?? 1.7 };
    const b = figures[1] ? { at: placeOf(figures[1], 1), height: figures[1].height ?? 1.7 } : { at: [a.at[0] + 1, a.at[1]], height: a.height };
    return [a, b];
  }

  function posePanel(all, key, frame, off) {
    const edit = editing(all);
    const handles = edit?.handles;
    const rows = [];
    rows.push(`<h2>Pose ${esc(key.figure)} <span class="pill">f${key.frame}</span> <span class="pill">${esc(key.id)}</span></h2>`);
    if (key.frame !== frame) rows.push(`<div class="row"><button type="button" class="ghost" data-stage="goto">Go to its frame (f${key.frame})</button></div>`);
    if (!cameraNow(all, key.frame)) rows.push('<p class="bad">No camera at this frame: the handles show in the second view only until a camera key is made.</p>');
    rows.push(`<p class="soft">${key.from ? `Started from ${esc(key.from)}.` : 'Start it from:'}</p>`);
    const clips = source?.clips ?? [];
    rows.push(`<div class="row"><button type="button" class="ghost" data-stage="fromBefore" title="The pose of the keys around this frame"${off}>Keys around</button><button type="button" class="ghost" data-stage="fromRest" title="The figure at rest"${off}>Rest</button>${live ? `<button type="button" class="ghost" data-stage="box" aria-pressed="${state.boxing}" title="Drag a box around the figure on the picture: the lift looks inside it"${off}>Box</button><button type="button" class="ghost" data-stage="lift" title="SAM 3D Body lifts the pose from this frame (about half a minute; needs study { sam, python, lock, tools } in the project config)"${off}>Lift this frame</button>` : ''}</div>`);
    rows.push(`<div class="field"><span>Clip</span><div class="clip"><select data-stage="clip"${off}>${clips.map((clip) => `<option>${esc(clip.name)}</option>`).join('')}</select><input type="number" step="0.01" min="0" value="0" data-stage="clipAt" title="Seconds into the clip"${off}><button type="button" class="ghost" data-stage="fromClip"${off}>Use</button></div></div>`);
    rows.push(`<div class="field"><span>Handle</span><select data-stage="choose" title="The handle chosen: drag it on the picture or in the second view; its rings turn it">${['', ...Object.keys(HANDLE_NAMES)].map((each) => `<option value="${each}"${state.chosen === each || (!state.chosen && !each) ? ' selected' : ''}>${each ? HANDLE_NAMES[each] : 'none'}</option>`).join('')}</select></div>`);
    if (handles) {
      rows.push(`<div class="pins">${ENDS.map((end) => `<button type="button" class="ghost" data-stage="pin" data-end="${end}" aria-pressed="${handles[end].pinned}" title="${handles[end].pinned ? 'Pinned: it stays where it is when the body moves (Alt+click its dot)' : 'Free: it follows the body (Alt+click its dot to pin it)'}"${off}>${HANDLE_NAMES[end]} ${handles[end].pinned ? 'pinned' : 'free'}</button>`).join('')}</div>`);
      for (const hand of ['LeftHand', 'RightHand']) rows.push(`<div class="field"><span>${hand === 'LeftHand' ? 'Left' : 'Right'}</span><div class="row">${['keep', ...Object.keys(HAND_SHAPES)].map((shape) => `<button type="button" class="ghost" data-stage="shape" data-hand="${hand}" data-shape="${shape}" aria-pressed="${(handles[hand].shape ?? 'keep') === shape}" title="${shape === 'keep' ? 'The fingers as the pose has them' : `A ${shape} hand`}"${off}>${shape}</button>`).join('')}</div></div>`);
      const shorts = Object.entries(edit.short ?? {}).filter(([, value]) => Math.abs(value) > 0.005);
      if (shorts.length) rows.push(`<p class="bad">${shorts.map(([end, value]) => `${HANDLE_NAMES[end]} cannot reach: short by ${Math.round(Math.abs(value) * 100)} cm`).join('; ')}</p>`);
    }
    rows.push(`<div class="field"><span>Stands</span><div class="pair"><input type="number" step="0.05" value="${(edit?.place.at[0] ?? 0).toFixed(2)}" data-stage="placeX" title="x, metres"${off}><small>x</small><input type="number" step="0.05" value="${(edit?.place.at[1] ?? 0).toFixed(2)}" data-stage="placeZ" title="z, metres"${off}><small>z</small></div></div>`);
    rows.push(`<div class="field"><span>Faces</span><div class="lens"><input type="range" min="-180" max="180" step="1" value="${edit?.place.facing ?? 0}" data-stage="facing" title="Which way the figure faces, turned about the vertical"${off}><b>${Math.round(edit?.place.facing ?? 0)}&deg;</b></div></div>`);
    rows.push(`<div class="row"><button type="button" class="ghost" data-stage="copy" title="Copy this pose">Copy pose</button><button type="button" class="ghost" data-stage="paste" title="Paste the copied pose on this key"${state.copied && !readOnly ? '' : ' disabled'}>Paste here</button>${figures.length > 1 ? `<button type="button" class="ghost" data-stage="pasteOther" title="Paste the copied pose on the other figure at this frame"${state.copied && !readOnly ? '' : ' disabled'}>Paste on ${figures.find((each) => each.id !== key.figure)?.id}</button>` : ''}<button type="button" class="ghost" data-stage="mirror" title="Left and right swapped"${off}>Mirror</button></div>`);
    rows.push(`<div class="row"><label title="The keys before (blue) and after (red) as thin lines"><input type="checkbox" data-stage="outlines"${state.outlines ? ' checked' : ''}> Keys around</label><label title="A second view beside the picture that orbits freely, to set depth"><input type="checkbox" data-stage="second"${state.second ? ' checked' : ''}> Second view</label><label title="Keep feet above the ground"><input type="checkbox" data-stage="floor"${state.floor ? ' checked' : ''}${off}> Floor</label></div>`);
    if (live && !readOnly) rows.push(`<div class="row"><button type="button" class="ghost" data-stage="savePoses" title="Writes ${esc(key.figure)}'s pose keys for the motion tools: poses.json, poses.glb, track.json (as studio study pose save)">Save ${esc(key.figure)}'s poses for the motion tools</button><button type="button" class="ghost" data-stage="remove" title="Delete this pose key (Delete)">Delete key</button></div>`);
    return rows.join('');
  }

  function act(button) {
    const what = button.dataset.stage;
    const all = data();
    const key = selectedKey(all);
    const frame = frameNow();
    if (what === 'cameraHere') {
      ensureCameraKey(frame);
      state.armed = { figure: figures[0].id, part: 'feet' };
      say(`camera key at f${frame}: click the middle of ${figures[0].id}'s feet on the ground`);
    } else if (what === 'poseHere') newPoseKey(button.dataset.figure, frame);
    else if (what === 'goto' && key) seek(key.frame);
    else if (what === 'arm') {
      if (key?.frame !== frame) seek(key.frame);
      const wanted = { figure: button.dataset.figure, part: button.dataset.part };
      state.armed = state.armed?.figure === wanted.figure && state.armed?.part === wanted.part ? null : wanted;
      if (state.armed) say(`click ${wanted.part === 'feet' ? `the middle of ${wanted.figure}'s feet, on the ground` : `the top of ${wanted.figure}'s head`}`);
    } else if (what === 'armHorizon' && key) {
      if (key.frame !== frame) seek(key.frame);
      state.armed = state.armed?.part === 'horizon' ? null : { part: 'horizon', left: 2 };
      if (state.armed) say('click two points on the horizon, where flat ground meets the sky far away');
    } else if (what === 'dropPoint' && key) {
      const points = key.points.filter((_, k) => k !== Number(button.dataset.n));
      changeCamera(key.id, () => ({ ...bare(key), points }), 'point removed');
    } else if (what === 'findLens') findShotLens();
    else if (what === 'placeHand' && key) changeCamera(key.id, () => bare(handCamera(all, key)), 'placed by hand from the nearest key: move the sliders until the ghosts stand on the figures');
    else if (what === 'backToFit' && key) {
      const rest = bare(key);
      delete rest.hand;
      delete rest.camera;
      changeCamera(key.id, () => ({ ...rest, lens: null }), 'back to the fit');
    } else if (what === 'remove') tl.remove([key.id]);
    else if (what === 'fromBefore' && key) changePose(key.id, (k) => {
      const pose = poseAt(key.figure, key.frame, { ...all, poses: all.poses.filter((each) => each.id !== key.id) });
      return { ...k, pose, handles: handlesOf(skeleton, pose), from: 'the keys around it' };
    }, 'from the keys around it');
    else if (what === 'fromRest' && key) changePose(key.id, (k) => ({ ...k, pose: restPose(skeleton), handles: handlesOf(skeleton, restPose(skeleton)), from: 'rest' }), 'at rest');
    else if (what === 'fromClip' && key) poseFromClip(key.id, host.querySelector('[data-stage="clip"]').value, Number(host.querySelector('[data-stage="clipAt"]').value) || 0);
    else if (what === 'box') {
      state.boxing = !state.boxing;
      say(state.boxing ? 'drag a box around the figure on the picture' : '');
    } else if (what === 'lift' && key) liftFrame(key.id);
    else if (what === 'pin' && key) {
      const edit = editing(all);
      const end = button.dataset.end;
      commit(key.id, stripShort(applyMove(edit, end, { pinned: !edit.handles[end].pinned })), `${HANDLE_NAMES[end]} ${edit.handles[end].pinned ? 'free' : 'pinned'}`);
    } else if (what === 'shape' && key) {
      const edit = editing(all);
      const shape = button.dataset.shape === 'keep' ? null : button.dataset.shape;
      commit(key.id, stripShort(applyMove(edit, button.dataset.hand, { shape })), `${HANDLE_NAMES[button.dataset.hand]}: ${shape ?? 'fingers kept'}`);
    } else if (what === 'copy' && key) {
      state.copied = { pose: key.pose, handles: key.handles, from: key.figure };
      say('pose copied: Paste puts it on a key');
    } else if (what === 'paste' && key && state.copied) changePose(key.id, (k) => ({ ...k, pose: state.copied.pose, handles: state.copied.handles, from: `a copy of ${state.copied.from}` }), 'pasted');
    else if (what === 'pasteOther' && key && state.copied) {
      const other = figures.find((each) => each.id !== key.figure);
      const there = all.poses.find((each) => each.figure === other.id && each.frame === key.frame);
      const id = there?.id ?? newPoseKey(other.id, key.frame);
      changePose(id, (k) => ({ ...k, pose: state.copied.pose, handles: state.copied.handles, from: `a copy of ${state.copied.from}` }), `pasted on ${other.id}`);
    } else if (what === 'mirror' && key) changePose(key.id, (k) => {
      const pose = mirror(skeleton, k.pose);
      return { ...k, pose, handles: handlesOf(skeleton, pose), from: `${key.from ?? 'a pose'}, mirrored` };
    }, 'mirrored');
    else if (what === 'savePoses' && key) api('/poses', { name, take, figure: key.figure }).then((answer) => say(`wrote ${answer.written.join(', ')}${answer.note ? `; ${answer.note}` : ''}${answer.build ? `; the clip: ${answer.build}` : ''}`), (error) => say(error.message, true));
    onInspect();
    render();
  }

  function stripShort(key) {
    const kept = { ...key };
    delete kept.short;
    return kept;
  }

  function input(field, final) {
    const what = field.dataset.stage;
    const all = data();
    const key = selectedKey(all);
    if (!key) return;
    if (what === 'lens') {
      const fov = Number(field.value);
      field.nextElementSibling.innerHTML = `${fov.toFixed(1)}&deg;`;
      if (final) return setShotLens(fov, 'set');
      if (key.camera) {
        state.live = { id: key.id, frame: key.frame, key, camera: { ...key.camera, fov } };
        render();
      }
    } else if (what === 'hand') {
      const rel = relOf(key);
      const value = Number(field.value);
      const next = { ...rel, look: { ...rel.look } };
      if (field.dataset.field === 'look') next.look.height = value;
      else if (field.dataset.field === 'toward') next.look.toward = value;
      else next[field.dataset.field] = value;
      const [a, b] = pairOf(key);
      const placed = { ...key, hand: rounded({ around: next.around, distance: next.distance, height: next.height, look: next.look, fov: next.fov, roll: next.roll }), figures: { [figures[0].id]: { at: a.at }, [figures[1].id]: { at: b.at } }, camera: cameraRounded(fromRelative(next, a, b)), lens: { fov: round(next.fov, 3), how: 'hand' } };
      field.nextElementSibling.textContent = value.toFixed(['around', 'fov', 'roll'].includes(field.dataset.field) ? 1 : 2);
      if (final) {
        state.live = null;
        changeCamera(key.id, () => bare(placed), 'the camera placed by hand');
        onInspect();
      } else {
        state.live = { id: key.id, frame: key.frame, key: placed, camera: placed.camera };
        render();
      }
    } else if (final && what === 'standing') {
      const standing = { ...(key.standing ?? {}), [field.dataset.figure]: !field.checked };
      changeCamera(key.id, () => ({ ...bare(key), standing }), field.checked ? `${field.dataset.figure} not standing: drag the green dots of its joints onto the picture` : `${field.dataset.figure} standing`);
      onInspect();
    } else if (final && what === 'stance') {
      const share = Number(field.value);
      const stance = { ...(key.stance ?? {}) };
      if (!(share > 0) || Math.abs(share - 1) < 1e-6) delete stance[field.dataset.figure];
      else stance[field.dataset.figure] = round(share, 3);
      const rest = bare(key);
      delete rest.stance;
      changeCamera(key.id, () => ({ ...rest, ...(Object.keys(stance).length ? { stance } : {}) }), `${field.dataset.figure} is ${stance[field.dataset.figure] ?? 1} of its standing height here`);
      onInspect();
    } else if (final && what === 'still') {
      const words = new Set(key.still ?? []);
      if (field.checked) words.add(field.dataset.word);
      else words.delete(field.dataset.word);
      const rest = bare(key);
      delete rest.still;
      changeCamera(key.id, () => ({ ...rest, ...(words.size ? { still: [...words] } : {}) }), words.size ? `still since the key before: ${[...words].join(', ')}` : 'not tied to the key before');
      onInspect();
    } else if (final && (what === 'hold' || what === 'holdHeight')) {
      const box = field.closest('.field');
      const on = box.querySelector('[data-stage="hold"]').checked, height = Number(box.querySelector('[data-stage="holdHeight"]').value);
      const rest = bare(key);
      delete rest.hold;
      changeCamera(key.id, () => (on && height > 0 ? { ...rest, hold: { height } } : rest), on ? `the camera held ${height} m high` : 'the camera height is free');
      onInspect();
    } else if (what === 'choose') {
      state.chosen = field.value || null;
      onAddress();
      render();
    } else if (['outlines', 'second', 'floor'].includes(what)) {
      state[what] = field.checked;
      if (what === 'second') showSecond();
      onAddress();
      render();
    } else if (['placeX', 'placeZ', 'facing'].includes(what) && key.kind === 'pose') {
      const edit = editing(all);
      const place = { ...edit.place, at: [...edit.place.at] };
      if (what === 'placeX') place.at[0] = Number(field.value);
      if (what === 'placeZ') place.at[1] = Number(field.value);
      if (what === 'facing') {
        place.facing = Number(field.value);
        field.nextElementSibling.innerHTML = `${Math.round(place.facing)}&deg;`;
      }
      if (final) {
        state.live = null;
        commit(key.id, stripShort({ ...edit.key, place }), 'the figure moved');
      } else {
        state.live = { id: key.id, frame: key.frame, key: { ...edit.key, place } };
        render();
      }
    }
  }

  host.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-stage]');
    if (button && !button.disabled) act(button);
  });
  host.addEventListener('input', (event) => {
    if (event.target.dataset.stage && event.target.type === 'range') input(event.target, false);
  });
  host.addEventListener('change', (event) => {
    if (event.target.dataset.stage) input(event.target, true);
  });

  function showSecond() {
    secondBox.hidden = !(state.on && state.second);
    viewer.classList.toggle('with-second', !secondBox.hidden);
    controls.enabled = !secondBox.hidden;
    const edit = editing(data());
    if (edit) {
      const hips = toWorld(edit.figure, edit.place, edit.handles.hips.at);
      controls.target.copy(hips);
      controls.update();
    }
    requestAnimationFrame(render);
  }

  new ResizeObserver(() => render()).observe(viewer);

  return {
    get on() {
      return state.on;
    },
    get chosen() {
      return state.chosen;
    },
    get second() {
      return state.second;
    },
    get above() {
      return state.above;
    },
    loaded,
    setOn(on) {
      state.on = on;
      glass.hidden = !on;
      if (!on) state.armed = null;
      showSecond();
      render();
    },
    configure({ chosen, second, above: showAbove }) {
      if (chosen !== undefined) state.chosen = chosen;
      if (second !== undefined) state.second = second;
      if (showAbove !== undefined) state.above = showAbove;
      showSecond();
    },
    owns: (item) => Boolean(item && isStageTrack(item.track)),
    panel,
    render,
    escape() {
      state.armed = null;
      state.boxing = false;
      state.chosen = null;
      render();
    },
    stageOf() {
      return figures.map((figure) => ({ id: figure.id, entry: figure.entry, height: figure.height ?? null }));
    },
    defaults(items) {
      return items.map((item) => {
        if (!isStageTrack(item.track) || item.key) return item;
        if (item.track === CAMERA_TRACK) return { ...item, key: { kind: 'camera', points: [], standing: {}, lens: null } };
        const figure = figures.find((each) => poseTrack(each.id) === item.track);
        if (!figure || !skeleton) return item;
        const pose = restPose(skeleton);
        return { ...item, key: rounded({ kind: 'pose', figure: figure.id, pose: compact(skeleton, pose), handles: handlesOf(skeleton, pose), from: 'rest' }) };
      });
    },
    ready: () => state.ready || Boolean(state.problem),
  };
}
