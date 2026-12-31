import { Box3, Vector3 } from 'three';
import { createStudio } from '../props/studio.js';
import { EYE, cameraTree, camerasOf, nodeAt, ringOf } from '../../engine/shared/cameras.js';
import { fetchSceneFile, loadPlace } from '../../engine/scene/loader.js';
import { CAMERA, NODE } from '../../engine/scene/address.js';
import { VIEWS, openAddressedPlace } from '../../engine/scene/addressed.js';
import { isolationOf, nameOf as placeName, placeAt, readAsync } from '../../engine/scene/nodes.js';
import { countDrawnFrame, drawnWaitsSettled, jumpedForShot, startDrawing } from '../../engine/shared/shot.js';
import { addressPart, featuresReady, fromAddress as featuresFrom, onFeaturesChange, reloadWanted } from '../../engine/render/registry.js';
import { drawn, profileInHash, reloadNeeded } from '../../engine/render/switches.js';
import { jumped } from '../../engine/render/frame.js';
import { graphicsMemory } from '../../engine/render/gpumemory.js';
import { createCameraMode } from './cameramode.js';
import { effectSettings } from './fxsettings.js';
import { guardFrames } from './guard.js';
import { offerNotes } from './notes.js';
import { createMeters } from './meters.js';
import { createInspector } from './inspector.js';
import { offerStates } from './states.js';
import PLACES from 'virtual:studio-places';
import * as TERRAIN from 'virtual:studio-terrain';
import { standingFrom } from './onfoot.js';

const $ = (id) => document.getElementById(id);
const DEG = 180 / Math.PI;
const ADDRESS_SETTLES_MS = 400;
const BATCH = 'batch';

const { tell, step, ready } = window.trouble;
const asked = new URLSearchParams(location.search);
const shot = asked.has('shot');
if (shot) document.body.classList.add('shot');
await step('Reading the tree');
const { scene, path: nodePath } = await openAddressedPlace(asked, { anyScene: true });
const sceneId = scene.id;
const perf = asked.has('perf') ? await import('./perf.js') : null;

function opening(path, camera = null) {
  const query = new URLSearchParams(location.search);
  query.set(NODE, path);
  if (camera) query.set(CAMERA, camera);
  else query.delete(CAMERA);
  location.assign(`${location.pathname}?${query}`);
  return new Promise(() => {});
}

const wanted = await readAsync(isolationOf(scene, nodePath), fetchSceneFile);

const manual = [];
let cameraActive = () => false, addressTimer = 0, ownHash = location.hash, guard = null, meters = null, placed = false, paused = false;
const terrain = Boolean(scene.root.written.terrain);
const ownMap = terrain ? TERRAIN.ownDrawing?.(scene.root.written) ?? null : null;

function writeAddress() {
  if (location.hash !== ownHash || !studio.walking()) return;
  const flags = [profileInHash(), addressPart()].filter(Boolean).join('&');
  history.replaceState(null, '', `#${studio.standing()}${flags ? `&${flags}` : ''}`);
  ownHash = location.hash;
}

function moved() {
  const { at } = studio.eye();
  const here = placeAt(scene.root, at);
  $('where').textContent = [placeName(scene.root), here && here !== scene.root && placeName(here)].filter(Boolean).join(' · ');
  clearTimeout(addressTimer);
  addressTimer = setTimeout(writeAddress, ADDRESS_SETTLES_MS);
}

await step('Starting the drawing');
const studio = createStudio($('view'), {
  walkButton: $('walk'),
  onMoved: moved,
  touched: () => { for (const leave of manual) leave(); },
  arrowsTaken: () => cameraActive(),
  drawsItself: Boolean(ownMap),
  frame: {
    busy: () => paused || !placed || perf?.busy(),
    before: (drawing) => {
      guard?.begin(drawing);
      meters?.before();
    },
    after: (drew, elapsedMs) => {
      guard?.end(drew, { elapsedMs, settled: true });
      meters?.after(drew, elapsedMs);
    },
  },
});
if (!shot && !perf) meters = createMeters(studio);

const pause = (on) => {
  paused = on;
  studio.invalidate();
};
guard = guardFrames(studio.renderer, { off: navigator.webdriver || shot || Boolean(perf), pause, tell });
studio.renderer.domElement.addEventListener('webglcontextlost', () => {
  paused = true;
  tell('The graphics card stopped drawing this page', `The browser lost the graphics card's context, most often because its memory is full: about ${Math.round(graphicsMemory(studio.renderer.getContext()).totalMB)} MB were in use here. Close other programs, open a smaller part, or a lighter look.`, [['Reload the page', () => location.reload()]]);
});
studio.renderer.debug.onShaderError = (gl, program, ...shaders) => {
  const why = [gl.getProgramInfoLog(program), ...shaders.map((one) => gl.getShaderInfoLog(one))].map((text) => text?.trim()).filter(Boolean).join(' ');
  console.error('a material does not compile', why);
  tell('A material does not compile, what wears it is not drawn', why);
};

let settling = 0;
async function settle() {
  const mine = ++settling;
  placed = true;
  jumpedForShot();
  jumped();
  await featuresReady();
  do {
    await drawnWaitsSettled();
    await studio.nextFrame();
    studio.renderer.shadowMap.needsUpdate = true;
    await studio.nextFrame();
    if (mine !== settling) return;
  } while (!countDrawnFrame());
  await perf?.afterFrame();
}

const standAt = (standing) => studio.walkFrom(standing).then(settle);
const standAtView = ({ at: [x, y], z, yaw, pitch, lens = null }) => standAt({ x, y, level: z - EYE, heading: yaw / DEG, pitch: pitch / DEG, lens });

await step(terrain ? 'Building the map' : `Loading ${placeName(wanted.node)}, ${wanted.places.length} places and ${wanted.props.length} props`);
const loaded = await loadPlace(scene, nodePath, { build: !terrain, batch: asked.has(BATCH) });
for (const text of scene.problems) tell('Files of the tree are wrong, their places are missing', text);
await step('Setting the stage');
const map = ownMap && await ownMap(studio.renderer);
const diorama = map ? map.ground.diorama : terrain ? await TERRAIN.loadDiorama(loaded.place, { invalidate: studio.invalidate }) : null;
if (diorama && !map) loaded.root.add(diorama.group);
const meshes = [loaded.root];
const [gx0, gy0, gx1, gy1] = scene.root.written.box ?? loaded.place.box;
if (diorama) studio.stage(meshes, diorama.box, { sun: diorama.sun.direction, floor: diorama.box.min.y, grid: false });
else studio.stage(meshes, new Box3(new Vector3(gx0, 0, gy0), new Vector3(gx1, 1, gy1)), { ownShadows: true, grid: drawn('ground') });
window.place = { path: nodePath, nodes: loaded.isolation.nodes.length, props: loaded.isolation.props.length, assets: loaded.isolation.assets, files: loaded.isolation.files, geometry: loaded.geometry };
const mapWords = () => (map ? String(new URLSearchParams([...new URLSearchParams(location.search)].filter(([word]) => map.words.includes(word)))) : '');
async function setMap(words) {
  await map.set(words);
  await studio.walkOver(map.walkable());
}
if (map) {
  studio.drawWith(map);
  await setMap(mapWords());
  window.studioMap = { set: (words) => setMap(words).then(() => void settle()), facts: map.facts };
  offerStates(map.states ?? [], $('states'), { show: () => setMap(mapWords()) });
} else if (diorama) TERRAIN.showMapLayers(diorama, asked);
if (diorama) window.diorama = diorama;

const tree = cameraTree({ scenes: { [sceneId]: scene }, files: { [sceneId]: VIEWS[sceneId] ?? [] } });
const top = nodeAt(tree, sceneId);
const placesBelow = (found) => found.children.flatMap((child) => [child, ...placesBelow(child)]);
const plans = Promise.resolve(placesBelow(top).filter((found) => found.box).map((found) => ({ room: found, floor: found.floor, top: Infinity, rings: [ringOf(found.box)] })));
const loadedPlaces = new Set(loaded.isolation.places.map((place) => place.path));
const viewCamera = (camera) => (loadedPlaces.has(camera.node.path) ? standAtView(camera) : opening(camera.node.path, camera.path));
const cameras = createCameraMode(tree, top, { standAtView: viewCamera, steering: { onManual: (leave) => manual.push(leave) }, plans, here: nodeAt(tree, nodePath) ?? top });
cameraActive = cameras.active;

effectSettings($('meters'), meters);
const seen = { camera: studio.camera, root: studio.content, toPlan: (point) => [point.x, point.z], snapshot: studio.snapshot };
if (!shot) {
  offerNotes(seen, { letGo: studio.letGo, writeAddress, standing: studio.standing }, $('where'));
  createInspector(studio, $('inspector'), { root: loaded.root, propsPage: (id) => `../props/?id=${encodeURIComponent(id)}` });
  $('copyLook').addEventListener('click', async () => {
    const profile = profileInHash().split('=')[1];
    const command = [`node ${PLACES.studio}bin/studio.mjs look ${studio.standing()}`, `--scene ${nodePath}`, ...(nodePath.includes('/') ? ['--isolate'] : []), ...(profile ? [`--profile ${profile}`] : []), ...(mapWords() ? [`--map "${mapWords()}"`] : [])].join(' ');
    await navigator.clipboard.writeText(command);
    $('copyLook').textContent = 'Copied';
    setTimeout(() => { $('copyLook').textContent = 'Copy look'; }, 1200);
  });
}
const drawnMeshes = [];
loaded.root.traverse((object) => { if (object.isMesh) drawnMeshes.push(object); });
perf?.attach({ view: studio.view, models: drawnMeshes });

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
  if (!asked.has('camera')) return standAtView(camerasOf(nodeAt(tree, nodePath) ?? top)[0]);
  return settle();
}

window.addEventListener('hashchange', () => (reloadNeeded() ? location.reload() : fromAddress()));
import.meta.hot?.on('studio:baked', ({ remade, failed }) => (failed
  ? tell('The bake of the changed models failed', failed)
  : tell('Models changed since this page opened', `${remade.length} were made again: ${remade.slice(0, 8).join(', ')}`, [['Reload to see them', () => location.reload()]])));
await step('Finding the ground to walk on, then the first picture');
startDrawing();
await fromAddress();
ready();
