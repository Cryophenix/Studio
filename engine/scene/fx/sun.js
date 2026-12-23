import * as THREE from 'three';
import { SUN_DIRECTION } from '../sunlight.js';
import { drawn } from '../../render/switches.js';
import { NearSun, sizeShadow } from '../../render/sunshadow.js';

const FAR = { margin: 0.1, depth: 2.5, normal: 1.5 };
const NEAR = { margin: 0.25, depth: 1, normal: 1 };
const SUN_DISTANCE = 1400;
const FROM_SUN = 10;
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
        c += sunColour * sunInSky * (pow(s, 60.0) * 0.35 + pow(s, 6.0) * 0.06);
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
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;

    const sun = new THREE.DirectionalLight(0xffffff, 1);
    sun.name = 'fx-sun';
    sun.castShadow = drawn('shadows');
    scene.add(sun, sun.target);
    const nearSun = new NearSun();
    nearSun.name = 'fx-sun-near';
    nearSun.castShadow = true;
    if (drawn('shadows')) scene.add(nearSun, nearSun.target);

    const skyLook = skyMaterial();
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), skyLook));
    const pmrem = new THREE.PMREMGenerator(renderer);
    let lightMap = null;
    let current = { ...params };
    let farBox = null, nearBox = null;
    let lit = '';

    function apply(p) {
      if (drawn('shadows')) {
        const reversed = renderer.capabilities.reversedDepthBuffer;
        if (sizeShadow(sun, p.shadowMap, reversed) || p.shadowReach !== current.shadowReach) farBox = null;
        if (sizeShadow(nearSun, p.nearMap, reversed) || p.nearReach !== current.nearReach) nearBox = null;
      }
      current = { ...p };
      sun.color.set(p.sunColour);
      sun.intensity = p.sunIntensity;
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

    const centre = new THREE.Vector3(), moved = new THREE.Vector3();
    function place(light, eye, half, behind, offsets) {
      const texel = (2 * half) / light.shadow.mapSize.x, far = SUN_DISTANCE + behind;
      const snap = (axis) => (Math.round(eye.dot(axis) / texel) * texel - eye.dot(axis));
      centre.copy(eye).addScaledVector(ACROSS, snap(ACROSS)).addScaledVector(UP_THE_MAP, snap(UP_THE_MAP));
      light.target.position.copy(centre);
      light.position.copy(centre).addScaledVector(SUN_DIRECTION, SUN_DISTANCE);
      light.updateMatrixWorld();
      light.target.updateMatrixWorld();
      Object.assign(light.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: FROM_SUN, far });
      light.shadow.camera.updateProjectionMatrix();
      light.shadow.bias = -(texel * offsets.depth) / (far - FROM_SUN);
      light.shadow.normalBias = texel * offsets.normal;
      return eye.clone();
    }

    function followFar(eye) {
      const reach = (155 + Math.max(0, eye.y) * 2.9) * current.shadowReach;
      if (farBox && farBox.centre.distanceTo(eye) <= farBox.reach * FAR.margin && reach <= farBox.reach && reach * (1 + FAR.margin) >= farBox.reach) return false;
      farBox = { centre: place(sun, eye, reach * (1 + FAR.margin), SUN_DISTANCE, FAR), reach };
      return true;
    }

    function followNear(eye) {
      const reach = current.nearReach, half = reach * (1 + NEAR.margin);
      nearSun.reachFrom(eye, reach);
      if (nearBox && moved.copy(eye).sub(nearBox).length() <= reach * NEAR.margin) return false;
      nearBox = place(nearSun, eye, half, half, NEAR);
      return true;
    }

    function follow({ camera }) {
      const asked = renderer.shadowMap.needsUpdate, farMoved = followFar(camera.position), nearMoved = followNear(camera.position);
      sun.shadow.autoUpdate = asked || farMoved;
      nearSun.shadow.autoUpdate = asked || nearMoved;
      renderer.shadowMap.needsUpdate = asked || farMoved || nearMoved;
    }

    const forget = () => { farBox = nearBox = null; };
    apply(params);
    const shadows = frame.plug('shadows', { before: follow, jumped: forget });
    return {
      update: apply,
      detach() {
        shadows.unplug();
        scene.remove(sun, sun.target, nearSun, nearSun.target);
        sun.dispose();
        nearSun.dispose();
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
