import { Box3, Vector3 } from 'three';
import { createStudio } from '../props/studio.js';
import { modelMeshes } from '../models/placing.js';
import { EYE, cameraTree, camerasOf, firstScene, nodeAt, ringOf } from '../shared/cameras.js';
import { countDrawnFrame, drawnWaitsSettled, jumpedForShot, startDrawing } from '../shared/shot.js';
import { addressPart, featuresReady, fromAddress as featuresFrom, onFeaturesChange, reloadWanted } from '../render/registry.js';
import { profileInHash, reloadNeeded } from '../render/switches.js';
import { jumped } from '../render/frame.js';
import { createCameraMode } from './cameramode.js';
import { createEffectsPanel } from './fxpanel.js';
import { guardFrames } from './guard.js';
import { offerNotes } from './notes.js';
import { loadDiorama, showMapLayers } from 'virtual:studio-terrain';
import SCENE_FILES from 'virtual:studio-files/{content}/scenes/*.json';
import VIEW_FILES from 'virtual:studio-files/{content}/views/*.json';
import { standingFrom } from './onfoot.js';

const $ = (id) => document.getElementById(id);
const DEG = 180 / Math.PI;
const ADDRESS_SETTLES_MS = 400;
const nameOf = (file) => file.split('/').pop().slice(0, -'.json'.length);
const byName = (files) => Object.fromEntries(Object.entries(files).map(([file, json]) => [nameOf(file), json]));

const SCENES = byName(SCENE_FILES);
const VIEWS = byName(VIEW_FILES);

const asked = new URLSearchParams(location.search);
const sceneId = asked.get('scene') ?? firstScene(Object.keys(SCENES));
const scene = SCENES[sceneId];
if (!scene) throw new Error(`no scene "${sceneId}" in the content's scenes: ${Object.keys(SCENES).join(', ')}`);
const shot = asked.has('shot');
if (shot) document.body.classList.add('shot');
const perf = asked.has('perf') ? await import('./perf.js') : null;

const manual = [];
let cameraActive = () => false, addressTimer = 0, ownHash = location.hash, guard = null;

function areaAt(x, y) {
  return (scene.areas ?? []).find(({ box: [x0, y0, x1, y1] }) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
}

function writeAddress() {
  if (location.hash !== ownHash || !studio.walking()) return;
  const flags = [profileInHash(), addressPart()].filter(Boolean).join('&');
  history.replaceState(null, '', `#${studio.standing()}${flags ? `&${flags}` : ''}`);
  ownHash = location.hash;
}

function moved() {
  const { at: [x, y] } = studio.eye();
  $('where').textContent = [scene.name, areaAt(x, y)?.name].filter(Boolean).join(' · ');
  clearTimeout(addressTimer);
  addressTimer = setTimeout(writeAddress, ADDRESS_SETTLES_MS);
}

const studio = createStudio($('view'), {
  walkButton: $('walk'),
  onMoved: moved,
  touched: () => { for (const leave of manual) leave(); },
  arrowsTaken: () => cameraActive(),
  frame: { busy: () => perf?.busy(), before: (drawing) => guard?.begin(drawing), after: (drew, elapsedMs) => guard?.end(drew, { elapsedMs, settled: true }) },
});

guard = guardFrames(studio.renderer, $('guard'), { off: navigator.webdriver || shot || Boolean(perf) });

let settling = 0;
async function settle() {
  const mine = ++settling;
  jumpedForShot();
  jumped();
  await featuresReady();
  do {
    await drawnWaitsSettled();
    await studio.nextFrame();
    await studio.nextFrame();
    if (mine !== settling) return;
  } while (!countDrawnFrame());
  await perf?.afterFrame();
}

const standAt = (standing) => studio.walkFrom(standing).then(settle);
const standAtView = ({ at: [x, y], z, yaw, pitch }) => standAt({ x, y, level: z - EYE, heading: yaw / DEG, pitch: pitch / DEG });

function placements() {
  const byAsset = new Map();
  for (const { asset, at: [x, y], level = 0, turn = 0 } of scene.props ?? []) {
    if (!byAsset.has(asset)) byAsset.set(asset, []);
    byAsset.get(asset).push({ at: [x, y, level], turn: turn / DEG, scale: [1, 1, 1] });
  }
  return [...byAsset].map(([id, placed]) => ({ id, placements: placed }));
}

$('status').textContent = scene.terrain ? 'Building the map' : `Loading ${scene.props?.length ?? 0} props`;
const diorama = scene.terrain ? await loadDiorama(scene, { invalidate: studio.invalidate }) : null;
const meshes = diorama ? [diorama.group] : await modelMeshes(placements());
const [gx0, gy0, gx1, gy1] = scene.ground.box;
if (diorama) studio.stage(meshes, diorama.box, { sun: diorama.sun.direction, floor: diorama.box.min.y, grid: false });
else studio.stage(meshes, new Box3(new Vector3(gx0, 0, gy0), new Vector3(gx1, 1, gy1)));
if (diorama) {
  showMapLayers(diorama, asked);
  window.diorama = diorama;
}
$('status').textContent = '';

const tree = cameraTree({ scenes: SCENES, files: VIEWS });
const top = nodeAt(tree, sceneId);
const plans = Promise.resolve(top.children.filter((child) => child.kind === 'area').map((area) => ({ room: area, floor: 0, top: Infinity, rings: [ringOf(area.box)] })));
const cameras = createCameraMode(tree, top, { standAtView, steering: { onManual: (leave) => manual.push(leave) }, plans });
cameraActive = cameras.active;

createEffectsPanel($('fx'), $('effects'));
const seen = { camera: studio.camera, root: studio.content, toPlan: (point) => [point.x, point.z], snapshot: studio.snapshot };
if (!shot) offerNotes(seen, { letGo: studio.letGo, writeAddress, standing: studio.standing }, $('where'));
perf?.attach({ view: studio.view, models: meshes });

onFeaturesChange(() => {
  if (!reloadWanted()) return;
  writeAddress();
  location.reload();
});

function fromAddress() {
  ownHash = location.hash;
  featuresFrom();
  const standing = standingFrom(location.hash.slice(1).split('&')[0]);
  if (standing) return standAt(standing);
  if (!asked.has('camera')) return standAtView(camerasOf(top)[0]);
  return settle();
}

window.addEventListener('hashchange', () => (reloadNeeded() ? location.reload() : fromAddress()));
import.meta.hot?.on('studio:baked', () => location.reload());
startDrawing();
fromAddress();
