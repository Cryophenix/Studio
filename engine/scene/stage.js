import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { arrivedLate } from '../shared/shot.js';
import '../render/gpumemory.js';
import { paceFrames } from '../render/pace.js';

const FOV = 24;
const DEPTH = { near: 10, far: 9000 };

function skyEnvironment(renderer) {
  const geometry = new THREE.SphereGeometry(10, 32, 16);
  const position = geometry.attributes.position;
  const colours = new Float32Array(position.count * 3);
  const zenith = new THREE.Color(0.5, 0.68, 1.0), horizon = new THREE.Color(0.95, 0.97, 1.0), ground = new THREE.Color(0.62, 0.6, 0.57);
  const c = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const h = position.getY(i) / 10;
    if (h >= 0) c.copy(horizon).lerp(zenith, Math.pow(h, 0.6)); else c.copy(horizon).lerp(ground, Math.min(1, -h * 4));
    c.toArray(colours, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  const sky = new THREE.Scene();
  sky.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(sky).texture;
  pmrem.dispose();
  geometry.dispose();
  return texture;
}

export function createView(host, { light, shadow, fov = FOV, near = DEPTH.near, far = DEPTH.far, tags = null, keep = false, drawing = null, framing = null }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: keep, powerPreference: 'high-performance', reversedDepthBuffer: !drawing });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = light.exposure;
  host.appendChild(renderer.domElement);

  const overlay = tags ? new CSS2DRenderer() : null;
  if (overlay) {
    overlay.domElement.className = tags;
    host.appendChild(overlay.domElement);
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, near, far);
  const sun = new THREE.DirectionalLight(light.sun.colour, light.sun.intensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadow, shadow);
  scene.add(sun, sun.target);
  if (light.round) scene.add(new THREE.HemisphereLight(light.round.sky, light.round.ground, light.round.intensity));
  if (light.sky) Object.assign(scene, { environment: skyEnvironment(renderer), environmentIntensity: light.sky });

  let dirty = true, wanted = 1, compiled = 0, preparing = null;
  const invalidate = () => { dirty = true; };
  const restate = () => {
    arrivedLate('restate');
    wanted += 1;
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  };
  const frame = framing?.({ renderer, scene, camera, invalidate, restate });

  const settle = () => {
    if (preparing) return;
    const version = wanted;
    preparing = renderer.compileAsync(scene, camera).catch((error) => console.error(error)).then(() => {
      compiled = version;
      preparing = null;
      dirty = true;
    });
  };

  const shine = ({ centre, direction, distance, reach, near: from, far: to, bias, normalBias }) => {
    sun.shadow.bias = bias;
    sun.shadow.normalBias = normalBias;
    sun.target.position.copy(centre);
    sun.position.copy(centre).addScaledVector(direction, distance);
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: from, far: to });
    sun.shadow.camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  };

  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    overlay?.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    invalidate();
  };
  new ResizeObserver(resize).observe(host);
  resize();

  const tagCamera = new THREE.PerspectiveCamera();
  const forwardDepthCamera = () => {
    tagCamera.copy(camera, false);
    tagCamera.matrixWorldAutoUpdate = false;
    tagCamera.updateProjectionMatrix();
    return tagCamera;
  };

  const takers = [];
  const drawScene = drawing ?? frame?.draw ?? (() => renderer.render(scene, camera));
  const draw = () => {
    if (!dirty) return false;
    if (compiled !== wanted) {
      settle();
      return false;
    }
    dirty = false;
    arrivedLate('frame');
    drawScene();
    overlay?.render(scene, forwardDepthCamera());
    for (const take of takers.splice(0)) take();
    return true;
  };
  const snapshot = () => new Promise((resolve) => {
    takers.push(() => {
      const copy = document.createElement('canvas');
      copy.width = renderer.domElement.width;
      copy.height = renderer.domElement.height;
      copy.getContext('2d').drawImage(renderer.domElement, 0, 0);
      resolve(copy);
    });
    invalidate();
  });

  return { renderer, scene, camera, canvas: renderer.domElement, invalidate, restate, shine, draw, snapshot, run: paceFrames, stale: () => dirty };
}

export function orbit(view, settings) {
  const controls = new OrbitControls(view.camera, view.canvas);
  Object.assign(controls, settings);
  controls.addEventListener('change', view.invalidate);
  return controls;
}
