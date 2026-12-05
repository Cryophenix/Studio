import * as THREE from 'three';
import { screenPass } from '../framechain.js';

const prefilterShader = `
  uniform sampler2D tInput;
  uniform vec2 texel;
  uniform float threshold, knee, most;
  varying vec2 vUv;
  vec3 tap(vec2 o) { return texture2D(tInput, vUv + o * texel).rgb; }
  void main() {
    vec3 c = (tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.25;
    if (!(c.r == c.r && c.g == c.g && c.b == c.b)) c = vec3(0.0);
    c = min(c, vec3(most));
    float brightness = max(c.r, max(c.g, c.b));
    float soft = clamp(brightness - threshold + knee, 0.0, 2.0 * knee);
    soft = soft * soft / (4.0 * knee + 1e-4);
    float weight = max(soft, brightness - threshold) / max(brightness, 1e-4);
    c *= weight;
    c /= 1.0 + max(c.r, max(c.g, c.b)) * 0.05;
    gl_FragColor = vec4(c, 1.0);
  }`;

const downShader = `
  uniform sampler2D tInput;
  uniform vec2 texel;
  varying vec2 vUv;
  vec3 tap(vec2 o) { return texture2D(tInput, vUv + o * texel).rgb; }
  void main() {
    vec3 c = tap(vec2(0.0)) * 0.125;
    c += (tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.125;
    c += (tap(vec2(-2.0, 0.0)) + tap(vec2(2.0, 0.0)) + tap(vec2(0.0, -2.0)) + tap(vec2(0.0, 2.0))) * 0.0625;
    c += (tap(vec2(-2.0, -2.0)) + tap(vec2(2.0, -2.0)) + tap(vec2(-2.0, 2.0)) + tap(vec2(2.0, 2.0))) * 0.03125;
    gl_FragColor = vec4(c, 1.0);
  }`;

const upShader = `
  uniform sampler2D tInput, tLower;
  uniform vec2 texel;
  uniform float spread;
  varying vec2 vUv;
  vec3 tap(vec2 o) { return texture2D(tLower, vUv + o * texel).rgb; }
  void main() {
    vec3 c = tap(vec2(0.0)) * 4.0;
    c += (tap(vec2(-1.0, 0.0)) + tap(vec2(1.0, 0.0)) + tap(vec2(0.0, -1.0)) + tap(vec2(0.0, 1.0))) * 2.0;
    c += tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
    c /= 16.0;
    gl_FragColor = vec4(texture2D(tInput, vUv).rgb + c * spread, 1.0);
  }`;

const head = `
  uniform sampler2D glow_map;
  uniform vec3 glow_tint;
  uniform float glow_intensity;
`;

const body = 'c += texture2D(glow_map, vUv).rgb * glow_tint * glow_intensity;';

export default {
  create(_renderer, params) {
    let current = { ...params };
    const prefilter = screenPass(prefilterShader, { tInput: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 1 }, knee: { value: 0.5 }, most: { value: 64 } });
    const down = screenPass(downShader, { tInput: { value: null }, texel: { value: new THREE.Vector2() } });
    const up = screenPass(upShader, { tInput: { value: null }, tLower: { value: null }, texel: { value: new THREE.Vector2() }, spread: { value: 1 } });
    const uniforms = { glow_map: { value: null }, glow_tint: { value: new THREE.Color() }, glow_intensity: { value: 1 } };
    const options = { type: THREE.HalfFloatType, depthBuffer: false };
    const downTargets = Array.from({ length: 7 }, () => new THREE.WebGLRenderTarget(1, 1, options));
    const upTargets = Array.from({ length: 7 }, () => new THREE.WebGLRenderTarget(1, 1, options));
    let width = 1, height = 1;
    function resize() {
      let w = width, h = height;
      for (let i = 0; i < 7; i++) {
        w = Math.max(1, Math.round(w / 2)); h = Math.max(1, Math.round(h / 2));
        downTargets[i].setSize(w, h);
        upTargets[i].setSize(w, h);
      }
    }
    function apply(p) {
      current = { ...p };
      prefilter.uniforms.threshold.value = p.threshold;
      prefilter.uniforms.knee.value = p.knee;
      prefilter.uniforms.most.value = p.most;
      up.uniforms.spread.value = 0.35 + p.spread * 0.9;
      uniforms.glow_tint.value.set(p.warmth);
      uniforms.glow_intensity.value = p.intensity;
    }
    apply(params);
    return {
      uniforms,
      glsl: { head, body },
      prepare(frame) {
        const levels = Math.round(current.levels);
        prefilter.uniforms.tInput.value = frame.colour;
        prefilter.uniforms.texel.value.set(1 / width, 1 / height);
        prefilter.draw(frame, downTargets[0]);
        for (let i = 1; i < levels; i++) {
          down.uniforms.tInput.value = downTargets[i - 1].texture;
          down.uniforms.texel.value.set(1 / downTargets[i - 1].width, 1 / downTargets[i - 1].height);
          down.draw(frame, downTargets[i]);
        }
        let lower = downTargets[levels - 1];
        for (let i = levels - 2; i >= 0; i--) {
          up.uniforms.tInput.value = downTargets[i].texture;
          up.uniforms.tLower.value = lower.texture;
          up.uniforms.texel.value.set(1 / lower.width, 1 / lower.height);
          up.draw(frame, upTargets[i]);
          lower = upTargets[i];
        }
        uniforms.glow_map.value = lower.texture;
      },
      setSize(w, h) { width = w; height = h; resize(); },
      update: apply,
      dispose() {
        for (const p of [prefilter, down, up]) p.dispose();
        for (const t of [...downTargets, ...upTargets]) t.dispose();
      },
    };
  },
};
