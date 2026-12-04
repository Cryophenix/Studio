import * as THREE from 'three';
import { SUN_DIRECTION } from '../sunlight.js';
import { drawn } from '../../render/switches.js';

const MARGIN = 0.1;
const SUN_DISTANCE = 1400;
const ACROSS = new THREE.Vector3(0, 1, 0).cross(SUN_DIRECTION).normalize();
const UP_THE_MAP = SUN_DIRECTION.clone().cross(ACROSS);
const ENVIRONMENT = ['zenith', 'horizon', 'ground', 'sunColour', 'sunInSky'];

function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      zenith: { value: new THREE.Color() },
      horizon: { value: new THREE.Color() },
      ground: { value: new THREE.Color() },
      sunColour: { value: new THREE.Color() },
      sunDirection: { value: new THREE.Vector3() },
      sunInSky: { value: 1 },
    },
    vertexShader: 'varying vec3 vDirection; void main() { vDirection = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 zenith, horizon, ground, sunColour, sunDirection;
      uniform float sunInSky;
      varying vec3 vDirection;
      void main() {
        vec3 d = normalize(vDirection);
        float up = max(d.y, 0.0);
        vec3 sky = mix(horizon, zenith, pow(up, 0.55));
        vec3 below = mix(horizon, ground, smoothstep(0.0, 0.12, -d.y));
        vec3 c = d.y >= 0.0 ? sky : below;
        float s = max(dot(d, sunDirection), 0.0);
        c += sunColour * sunInSky * (pow(s, 900.0) * 6.0 + pow(s, 60.0) * 0.35 + pow(s, 6.0) * 0.06);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

export default {
  attach({ scene, renderer, frame }, params) {
    const saved = {
      environment: scene.environment,
      environmentIntensity: scene.environmentIntensity,
      exposure: renderer.toneMappingExposure,
      shadowEnabled: renderer.shadowMap.enabled,
      shadowType: renderer.shadowMap.type,
      shadowAuto: renderer.shadowMap.autoUpdate,
    };
    renderer.shadowMap.enabled = drawn('shadows');
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;

    const sun = new THREE.DirectionalLight(0xffffff, 1);
    sun.name = 'fx-sun';
    sun.castShadow = drawn('shadows');
    scene.add(sun, sun.target);

    const skyLook = skyMaterial();
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), skyLook));
    const pmrem = new THREE.PMREMGenerator(renderer);
    let lightMap = null;
    let current = { ...params };
    let placed = null;
    let lit = '';

    function apply(p) {
      if (p.shadowReach !== current.shadowReach || p.shadowMap !== current.shadowMap) placed = null;
      current = { ...p };
      sun.color.set(p.sunColour);
      sun.intensity = p.sunIntensity;
      if (sun.shadow.mapSize.x !== p.shadowMap) {
        sun.shadow.mapSize.set(p.shadowMap, p.shadowMap);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
      scene.environmentIntensity = p.skyIntensity;
      renderer.toneMappingExposure = p.exposure;
      const sky = JSON.stringify(ENVIRONMENT.map((name) => p[name]));
      if (sky === lit) return;
      lit = sky;
      skyLook.uniforms.zenith.value.set(p.zenith);
      skyLook.uniforms.horizon.value.set(p.horizon);
      skyLook.uniforms.ground.value.set(p.ground);
      skyLook.uniforms.sunColour.value.set(p.sunColour);
      skyLook.uniforms.sunDirection.value.copy(SUN_DIRECTION);
      skyLook.uniforms.sunInSky.value = p.sunInSky;
      lightMap?.dispose();
      lightMap = pmrem.fromScene(envScene, 0, 0.1, 100);
      scene.environment = lightMap.texture;
    }

    const centre = new THREE.Vector3();
    function follow({ camera }) {
      const eye = camera.position;
      const reach = (155 + Math.max(0, eye.y) * 2.9) * current.shadowReach;
      if (placed && placed.centre.distanceTo(eye) <= placed.reach * MARGIN && reach <= placed.reach && reach * (1 + MARGIN) >= placed.reach) return;
      const half = reach * (1 + MARGIN), texel = (2 * half) / current.shadowMap;
      const snap = (axis) => (Math.round(eye.dot(axis) / texel) * texel - eye.dot(axis));
      centre.copy(eye).addScaledVector(ACROSS, snap(ACROSS)).addScaledVector(UP_THE_MAP, snap(UP_THE_MAP));
      placed = { centre: eye.clone(), reach };
      sun.target.position.copy(centre);
      sun.position.copy(centre).addScaledVector(SUN_DIRECTION, SUN_DISTANCE);
      sun.updateMatrixWorld();
      sun.target.updateMatrixWorld();
      Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 10, far: SUN_DISTANCE * 2 });
      sun.shadow.camera.updateProjectionMatrix();
      sun.shadow.bias = -(texel * 2.5) / 2790;
      sun.shadow.normalBias = texel * 1.5;
      renderer.shadowMap.needsUpdate = true;
    }

    const forget = () => { placed = null; };
    apply(params);
    const shadows = frame.plug('shadows', { before: follow, jumped: forget });
    return {
      update: apply,
      detach() {
        shadows.unplug();
        scene.remove(sun, sun.target);
        sun.shadow.map?.dispose();
        sun.dispose();
        lightMap?.dispose();
        pmrem.dispose();
        skyLook.dispose();
        scene.environment = saved.environment;
        scene.environmentIntensity = saved.environmentIntensity;
        renderer.toneMappingExposure = saved.exposure;
        Object.assign(renderer.shadowMap, { enabled: saved.shadowEnabled, type: saved.shadowType, autoUpdate: saved.shadowAuto });
      },
    };
  },
};
