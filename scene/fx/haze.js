import * as THREE from 'three';
import { SUN_DIRECTION } from '../sunlight.js';

const head = `
  uniform mat4 haze_cameraWorld;
  uniform vec3 haze_eye, haze_sunDirection, haze_colour, haze_sunColour;
  uniform float haze_density, haze_falloff, haze_baseHeight, haze_maxAmount;
`;

const body = `
  vec3 world = (haze_cameraWorld * vec4(fx_viewPosition(vUv, fx_viewZ), 1.0)).xyz;
  vec3 ray = world - haze_eye;
  float distanceToPoint = length(ray);
  vec3 direction = ray / max(distanceToPoint, 1e-4);
  float k = 1.0 / haze_falloff;
  float rise = direction.y * distanceToPoint * k;
  float spread = abs(rise) > 1e-3 ? (1.0 - exp(-rise)) / rise : 1.0 - 0.5 * rise;
  float optical = haze_density * 0.001 * distanceToPoint * exp(-(haze_eye.y - haze_baseHeight) * k) * spread;
  float amount = min(1.0 - exp(-optical), haze_maxAmount) * (fx_depth >= 1.0 ? 0.0 : 1.0);
  float towardSun = pow(max(dot(direction, haze_sunDirection), 0.0), 8.0);
  c = mix(c, mix(haze_colour, haze_sunColour, towardSun * 0.7), amount);
`;

export default {
  create(_renderer, params) {
    const uniforms = {
      haze_cameraWorld: { value: new THREE.Matrix4() }, haze_eye: { value: new THREE.Vector3() }, haze_sunDirection: { value: SUN_DIRECTION.clone() },
      haze_colour: { value: new THREE.Color() }, haze_sunColour: { value: new THREE.Color() },
      haze_density: { value: 0 }, haze_falloff: { value: 1 }, haze_baseHeight: { value: 0 }, haze_maxAmount: { value: 1 },
    };
    function apply(p) {
      uniforms.haze_colour.value.set(p.colour).multiplyScalar(p.brightness);
      uniforms.haze_sunColour.value.set(p.sunColour).multiplyScalar(p.brightness);
      uniforms.haze_density.value = p.density;
      uniforms.haze_falloff.value = p.falloff;
      uniforms.haze_baseHeight.value = p.baseHeight;
      uniforms.haze_maxAmount.value = p.maxAmount;
    }
    apply(params);
    return {
      uniforms,
      glsl: { head, body },
      prepare({ camera }) {
        uniforms.haze_cameraWorld.value.copy(camera.matrixWorld);
        uniforms.haze_eye.value.setFromMatrixPosition(camera.matrixWorld);
      },
      setSize() {},
      update: apply,
      dispose() {},
    };
  },
};
