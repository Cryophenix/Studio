import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { problem, progress } from '../shared/problems.js';
import { arrivedLate } from '../shared/shot.js';
import '../render/gpumemory.js';
import { flowWater, onWaterReady } from './water.js';
import { bindView, featuresReady, paramValues, provide } from '../render/registry.js';
import { bindFrame, compileFrame, drawFrame, materialsInSight, programsReady, uploadGeometry } from '../render/frame.js';
import { SUN_DIRECTION } from './sunlight.js';
import { compressTexturesFor } from '../models/textures.js';
import { drawn, switches } from '../render/switches.js';
import { paceFrames } from '../render/pace.js';

const FOV = 24;
const DEPTH = { near: 10, far: 9000 };
const SUN_DISTANCE = 1400;
const SHADOW_REACH = 150;
const SHADOW_MAP = switches.shadow;
const SHADOW_BIAS_TEXELS = { depth: 2.5, normal: 1.5 };
const POLL_MS = 10;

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

const nextTask = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
function texturesOf(renderer, material) {
  const uniforms = Object.values(renderer.properties.get(material).uniforms ?? {}).map((uniform) => uniform?.value);
  return [...Object.values(material), ...uniforms].flat().filter((texture) => texture?.isTexture && !texture.isRenderTargetTexture && texture.version > 0);
}

export function createView(host, origin = [0, 0], { fov = FOV, near = DEPTH.near, far = DEPTH.far, tags = 'tags', keep = false, alpha = true, drawing = null } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: drawn('smoothing'), alpha, preserveDrawingBuffer: keep, powerPreference: 'high-performance', reversedDepthBuffer: !drawing });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.shadowMap.enabled = drawn('shadows');
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = drawn('tone') ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
  renderer.toneMappingExposure = paramValues('tone').exposure;
  host.appendChild(renderer.domElement);
  compressTexturesFor(renderer);

  const overlay = tags ? new CSS2DRenderer() : null;
  if (overlay) {
    overlay.domElement.className = tags;
    host.appendChild(overlay.domElement);
  }

  const scene = new THREE.Scene();
  const skyLight = skyEnvironment(renderer);
  const camera = new THREE.PerspectiveCamera(fov, 1, near, far);
  bindFrame({ renderer, scene, camera });

  const sun = new THREE.DirectionalLight();
  sun.castShadow = drawn('shadows');
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  const roundLight = new THREE.HemisphereLight();

  let dirty = true;
  const invalidate = () => { dirty = true; };
  onWaterReady(() => {
    renderer.shadowMap.needsUpdate = true;
    invalidate();
  });

  const prepare = async (objects) => {
    const materials = compileFrame(objects);
    const textures = new Set([...materialsInSight(objects)].flatMap((material) => texturesOf(renderer, material)));
    for (const texture of textures) {
      if (renderer.properties.get(texture).__version === texture.version) continue;
      renderer.initTexture(texture);
      await nextTask();
    }
    await programsReady(materials, () => nextTask(POLL_MS));
    await uploadGeometry(objects, nextTask);
  };

  let wanted = 1, compiled = 0, preparing = null, fresh = null;
  const prepareAll = async () => {
    let version = wanted;
    try {
      await featuresReady();
      version = wanted;
      const objects = fresh;
      fresh = [];
      await prepare(objects);
    } catch (error) {
      problem('Preparing the picture failed', error);
    }
    progress('Drawing the picture');
    compiled = version;
    preparing = null;
    dirty = true;
  };
  const settle = () => (preparing ??= prepareAll());
  const restate = (objects = null) => {
    arrivedLate('restate');
    wanted += 1;
    fresh = objects && fresh ? [...fresh, ...objects] : null;
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  };
  const ready = async () => {
    while (compiled !== wanted) await settle();
  };

  provide('sky-light', (_, values) => {
    const update = ({ intensity }) => Object.assign(scene, { environment: skyLight, environmentIntensity: intensity });
    update(values);
    return { update, detach: () => { scene.environment = null; } };
  });
  provide('plain-sun', (_, values) => {
    const update = ({ intensity, colour }) => {
      sun.intensity = intensity;
      sun.color.set(colour);
    };
    update(values);
    scene.add(sun, sun.target);
    return { update, detach: () => scene.remove(sun, sun.target) };
  });
  provide('round-light', (_, values) => {
    const update = ({ sky, ground, intensity }) => {
      roundLight.color.set(sky);
      roundLight.groundColor.set(ground);
      roundLight.intensity = intensity;
    };
    update(values);
    scene.add(roundLight);
    return { update, detach: () => scene.remove(roundLight) };
  });
  bindView({ scene, renderer, camera, invalidate, restate });

  const root = new THREE.Group();
  root.position.set(-origin[0], 0, -origin[1]);
  scene.add(root);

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
  const lightRegion = (centre, radius) => {
    const reach = radius + SHADOW_REACH, texel = (2 * reach) / SHADOW_MAP;
    shine({ centre, direction: SUN_DIRECTION, distance: SUN_DISTANCE, reach, near: 10, far: SUN_DISTANCE * 2, bias: -(texel * SHADOW_BIAS_TEXELS.depth) / (SUN_DISTANCE * 2), normalBias: texel * SHADOW_BIAS_TEXELS.normal });
  };

  const toWorld = (x, y, h = 0) => new THREE.Vector3(x - origin[0], h, y - origin[1]);
  const toPlan = (v) => [v.x + origin[0], v.z + origin[1]];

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
  const sharpen = (ratio) => {
    renderer.setPixelRatio(ratio);
    resize();
  };

  const tagCamera = new THREE.PerspectiveCamera();
  const forwardDepthCamera = () => {
    tagCamera.copy(camera, false);
    tagCamera.matrixWorldAutoUpdate = false;
    tagCamera.updateProjectionMatrix();
    return tagCamera;
  };

  const takers = [];
  const draw = () => {
    if (!dirty) return false;
    if (compiled !== wanted) {
      settle();
      return false;
    }
    dirty = false;
    arrivedLate('frame');
    (drawing ?? drawFrame)();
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
  const run = (frame) => paceFrames((now) => {
    if (flowWater(now)) dirty = true;
    return frame(now);
  });

  const tag = (element, x, y, h) => {
    const object = new CSS2DObject(element);
    object.position.set(x, h, y);
    root.add(object);
    return object;
  };

  return { renderer, scene, camera, root, canvas: renderer.domElement, toWorld, toPlan, tag, invalidate, restate, ready, shine, lightRegion, sharpen, draw, snapshot, run, render: drawFrame, stale: () => dirty };
}

export function orbit(view, settings) {
  const controls = new OrbitControls(view.camera, view.canvas);
  Object.assign(controls, settings);
  controls.addEventListener('change', view.invalidate);
  return controls;
}

