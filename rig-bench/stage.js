import { ACESFilmicToneMapping, CircleGeometry, Color, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, PCFSoftShadowMap, Scene, SRGBColorSpace } from 'three';

export const SIDES = { front: 0, side: 90, back: 180, three: 35 };
export const FOV = 26;
export const MARGIN = 1.3;
export const BACKGROUND = '#b9c3cd';

export function dress(renderer) {
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  return renderer;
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
  return scene;
}

export function frameOn(camera, height, degrees, room = MARGIN) {
  const turn = (degrees * Math.PI) / 180;
  const reach = (height * room) / 2 / Math.tan((FOV * Math.PI) / 360) / Math.min(1, camera.aspect);
  camera.position.set(Math.sin(turn) * reach, height * 0.55, Math.cos(turn) * reach);
  camera.lookAt(0, height * 0.48, 0);
}
