import { ACESFilmicToneMapping, CircleGeometry, Color, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, PCFShadowMap, Scene, SRGBColorSpace } from 'three';
import { CAMERA, NODE } from '../../engine/scene/address.js';
import { drawnAfter } from '../../engine/shared/shot.js';

export const SIDES = { front: 0, side: 90, back: 180, three: 35 };
export const FOV = 26;
export const MARGIN = 1.3;
export const BACKGROUND = '#b9c3cd';

export function dress(renderer) {
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  return renderer;
}

const ADDRESS = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const placed = ADDRESS && (ADDRESS.has(NODE) || ADDRESS.has(CAMERA)) ? import('../../engine/scene/addressed.js').then((module) => module.placeStage(ADDRESS)) : null;
if (placed) drawnAfter(placed);
const viewers = [];
let placedView = null;

function applyView(camera, controls) {
  camera.position.set(...placedView.position);
  if (controls) {
    controls.target.set(...placedView.target);
    controls.update();
  } else camera.lookAt(...placedView.target);
}

placed?.then((found) => {
  placedView = found?.view ?? null;
  if (placedView) for (const { camera, controls } of viewers) applyView(camera, controls);
}).catch((error) => console.error(`?${NODE}=${ADDRESS.get(NODE) ?? ''}: ${error.message}`));

export const placeReady = () => placed ?? Promise.resolve(null);

export function placeView(camera, controls = null) {
  if (!placed) return false;
  if (!viewers.some((viewer) => viewer.camera === camera)) viewers.push({ camera, controls });
  if (!placedView) return false;
  applyView(camera, controls);
  return true;
}

export function stage(shadow = 2048) {
  const scene = new Scene();
  scene.background = new Color(BACKGROUND);
  scene.add(new HemisphereLight('#e4ecf4', '#5c544c', 1.3));
  const sun = new DirectionalLight('#fff4e6', 2.6);
  sun.position.set(-2.5, 5, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadow, shadow);
  Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 3, bottom: -1, near: 0.5, far: 15 });
  scene.add(sun);
  const floor = new Mesh(new CircleGeometry(1.4, 64), new MeshStandardMaterial({ color: '#8d9289', roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  placed?.then((found) => {
    if (!found) return;
    scene.add(found.group.clone());
    floor.visible = false;
  }).catch(() => {});
  return scene;
}

export function frameOn(camera, height, degrees, room = MARGIN, { place = true } = {}) {
  if (place && placeView(camera)) return;
  const turn = (degrees * Math.PI) / 180;
  const reach = (height * room) / 2 / Math.tan((FOV * Math.PI) / 360) / Math.min(1, camera.aspect);
  camera.position.set(Math.sin(turn) * reach, height * 0.55, Math.cos(turn) * reach);
  camera.lookAt(0, height * 0.48, 0);
}
