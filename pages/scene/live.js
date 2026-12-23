import { Box3, Vector3 } from 'three';
import { createStudio } from '../props/studio.js';
import { EYE, cameraTree, camerasOf, nodeAt, ringOf } from '../../engine/shared/cameras.js';
import { loadPlace } from '../../engine/scene/loader.js';
import { CAMERA, NODE } from '../../engine/scene/address.js';
import { VIEWS, openAddressedPlace } from '../../engine/scene/addressed.js';
import { nameOf as placeName, placeAt } from '../../engine/scene/nodes.js';
import { ARRIVALS, arrived, countArrivalsOf } from '../../engine/shared/arrival.js';
import { countDrawnFrame, drawnWaitsSettled, jumpedForShot, startDrawing } from '../../engine/shared/shot.js';
import { addressPart, featuresReady, fromAddress as featuresFrom, onFeaturesChange, reloadWanted } from '../../engine/render/registry.js';
import { guardLimits } from '../../engine/render/guard.js';
import { addressWithProfile, currentProfile, drawn, profileInHash, profiles, reloadNeeded } from '../../engine/render/switches.js';
import { jumped } from '../../engine/render/frame.js';
import { createCameraMode } from './cameramode.js';
import { effectSettings } from './fxsettings.js';
import { guardFrames } from './guard.js';
import { offerNotes } from './notes.js';
import { createMeters } from './meters.js';
import { createInspector } from './inspector.js';
import PLACES from 'virtual:studio-places';
import * as TERRAIN from 'virtual:studio-terrain';
import { standingFrom } from './onfoot.js';

const $ = (id) => document.getElementById(id);
const DEG = 180 / Math.PI;
const ADDRESS_SETTLES_MS = 400;
const BATCH = 'batch';

const asked = new URLSearchParams(location.search);
const { scene, path: nodePath } = await openAddressedPlace(asked, { anyScene: true });
const sceneId = scene.id;
const shot = asked.has('shot');
if (shot) document.body.classList.add('shot');
const perf = asked.has('perf') ? await import('./perf.js') : null;

const manual = [];
let cameraActive = () => false, addressTimer = 0, ownHash = location.hash, guard = null, meters = null;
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

const studio = createStudio($('view'), {
  walkButton: $('walk'),
  onMoved: moved,
  touched: () => { for (const leave of manual) leave(); },
  arrowsTaken: () => cameraActive(),
  drawsItself: Boolean(ownMap),
  frame: {
    busy: () => perf?.busy(),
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
countArrivalsOf({ gl: studio.renderer.getContext(), programs: () => studio.renderer.info.programs.length });
if (!shot && !perf) meters = createMeters(studio);

const labelOf = (name) => profiles().find((profile) => profile.name === name)?.label ?? name;
const lighterThan = (name) => {
  const at = guardLimits.ladder.indexOf(name), next = at < 0 ? guardLimits.offLadder : guardLimits.ladder[at + 1];
  return next ? { label: labelOf(next), address: addressWithProfile(next) } : null;
};
guard = guardFrames(studio.renderer.getContext(), $('guard'), { off: navigator.webdriver || shot || Boolean(perf), label: labelOf(currentProfile()), lighter: lighterThan(currentProfile()), where: 'Effects' });

let settling = 0;
async function settle() {
  const mine = ++settling;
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
  for (const name of ARRIVALS) await arrived(name, { drawn: true });
  await perf?.afterFrame();
}

const standAt = (standing) => studio.walkFrom(standing).then(settle);
const standAtView = ({ at: [x, y], z, yaw, pitch, lens = null }) => standAt({ x, y, level: z - EYE, heading: yaw / DEG, pitch: pitch / DEG, lens });

$('status').textContent = terrain ? 'Building the map' : `Loading ${nodePath}`;
const loaded = await loadPlace(scene, nodePath, { build: !terrain, batch: asked.has(BATCH) });
const map = ownMap && await ownMap(studio.renderer);
const diorama = map ? map.ground.diorama : terrain ? await TERRAIN.loadDiorama(loaded.place, { invalidate: studio.invalidate }) : null;
if (diorama && !map) loaded.root.add(diorama.group);
const meshes = [loaded.root];
const [gx0, gy0, gx1, gy1] = scene.root.written.box ?? loaded.place.box;
if (diorama) studio.stage(meshes, diorama.box, { sun: diorama.sun.direction, floor: diorama.box.min.y, grid: false, walkable: map?.walkable() ?? [] });
else studio.stage(meshes, new Box3(new Vector3(gx0, 0, gy0), new Vector3(gx1, 1, gy1)), { ownShadows: true, grid: drawn('ground') });
window.place = { path: nodePath, nodes: loaded.isolation.nodes.length, props: loaded.isolation.props.length, assets: loaded.isolation.assets, files: loaded.isolation.files, geometry: loaded.geometry };
if (map) {
  studio.drawWith(map);
  await map.set(String(new URLSearchParams([...asked].filter(([word]) => map.words.includes(word)))));
  window.studioMap = { set: (words) => map.set(words).then(() => void settle()), facts: map.facts };
} else if (diorama) TERRAIN.showMapLayers(diorama, asked);
if (diorama) window.diorama = diorama;
$('status').textContent = '';

const tree = cameraTree({ scenes: { [sceneId]: scene }, files: { [sceneId]: VIEWS[sceneId] ?? [] } });
const top = nodeAt(tree, sceneId);
const placesBelow = (found) => found.children.flatMap((child) => [child, ...placesBelow(child)]);
const plans = Promise.resolve(placesBelow(top).filter((found) => found.box).map((found) => ({ room: found, floor: found.floor, top: Infinity, rings: [ringOf(found.box)] })));
const loadedPlaces = new Set(loaded.isolation.places.map((place) => place.path));
function reopenAt(camera) {
  const query = new URLSearchParams(location.search);
  query.set(NODE, camera.node.path);
  query.set(CAMERA, camera.path);
  location.assign(`${location.pathname}?${query}`);
  return new Promise(() => {});
}
const viewCamera = (camera) => (loadedPlaces.has(camera.node.path) ? standAtView(camera) : reopenAt(camera));
const cameras = createCameraMode(tree, top, { standAtView: viewCamera, steering: { onManual: (leave) => manual.push(leave) }, plans, here: nodeAt(tree, nodePath) ?? top });
cameraActive = cameras.active;

effectSettings($('meters'), meters);
const seen = { camera: studio.camera, root: studio.content, toPlan: (point) => [point.x, point.z], snapshot: studio.snapshot };
if (!shot) {
  offerNotes(seen, { letGo: studio.letGo, writeAddress, standing: studio.standing }, $('where'));
  createInspector(studio, $('inspector'), { root: loaded.root, propsPage: (id) => `../props/?id=${encodeURIComponent(id)}` });
  $('copyLook').addEventListener('click', async () => {
    const profile = profileInHash().split('=')[1];
    const command = [`node ${PLACES.studio}bin/studio.mjs look ${studio.standing()}`, `--scene ${nodePath}`, ...(nodePath.includes('/') ? ['--isolate'] : []), ...(profile ? [`--profile ${profile}`] : [])].join(' ');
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
import.meta.hot?.on('studio:baked', () => location.reload());
startDrawing();
fromAddress();
