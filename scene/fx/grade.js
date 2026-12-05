import * as THREE from 'three';
import PROJECT_TABLE from 'virtual:studio-urls/{effects}/grade/table.png';
import { identityTable } from './grade/table.js';

const head = `
  uniform sampler2D grade_tableMap;
  uniform float grade_table, grade_contrast, grade_pivot, grade_saturation, grade_blue, grade_gold, grade_shadowAmount, grade_highlightAmount, grade_whitePoint, grade_lift;
  uniform vec3 grade_shadowTint, grade_highlightTint;

  vec3 grade_slice(vec2 rg, float s) {
    vec2 tile = vec2(mod(s, 8.0), floor(s / 8.0));
    vec2 inside = (rg * 31.0 + 0.5) / 32.0;
    return texture2D(grade_tableMap, (tile + inside) / vec2(8.0, 4.0)).rgb;
  }

  vec3 grade_fromTable(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    float b = c.b * 31.0, s0 = floor(b), s1 = min(s0 + 1.0, 31.0);
    return mix(grade_slice(c.rg, s0), grade_slice(c.rg, s1), b - s0);
  }

  float grade_luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

  float grade_shoulder(float x, float start, float top) {
    return x < start ? x : start + (top - start) * (1.0 - exp(-(x - start) / (top - start)));
  }

  vec3 grade_byHand(vec3 c) {
    float l = grade_luma(c);
    c = mix(vec3(l), c, grade_saturation);
    float blueness = clamp((c.b - max(c.r, c.g)) * 4.0, 0.0, 1.0);
    vec3 deeperBlue = mix(vec3(grade_luma(c)), c, 1.45) * vec3(0.92, 0.97, 1.03);
    c = mix(c, deeperBlue, grade_blue * blueness);
    float goldness = clamp((c.r - c.b) * 3.0, 0.0, 1.0) * clamp((c.g - c.b) * 3.0, 0.0, 1.0);
    vec3 deeperGold = mix(vec3(grade_luma(c)), c, 1.4) * vec3(1.03, 0.99, 0.9);
    c = mix(c, deeperGold, grade_gold * goldness);
    l = grade_luma(c);
    float shadowWeight = 1.0 - smoothstep(0.05, 0.65, l);
    c *= mix(vec3(1.0), grade_shadowTint / max(grade_luma(grade_shadowTint), 1e-3), shadowWeight * grade_shadowAmount);
    float highlightWeight = smoothstep(0.45, 0.95, l);
    c *= mix(vec3(1.0), grade_highlightTint / max(grade_luma(grade_highlightTint), 1e-3), highlightWeight * grade_highlightAmount);
    c = grade_pivot + (c - grade_pivot) * grade_contrast;
    c = vec3(grade_shoulder(c.r, 0.8, grade_whitePoint), grade_shoulder(c.g, 0.8, grade_whitePoint), grade_shoulder(c.b, 0.8, grade_whitePoint));
    c = grade_lift + c * (1.0 - grade_lift);
    return clamp(c, 0.0, 1.0);
  }

  vec3 grade_apply(vec3 c) {
    return grade_table <= 0.0 ? grade_byHand(c) : grade_table >= 1.0 ? grade_fromTable(c) : mix(grade_byHand(c), grade_fromTable(c), grade_table);
  }`;

let tableImage = null;

function tableOf() {
  const identity = identityTable();
  const texture = tableImage ? new THREE.Texture(tableImage) : new THREE.DataTexture(identity.pixels, identity.width, identity.height);
  Object.assign(texture, { flipY: false, colorSpace: THREE.NoColorSpace, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, needsUpdate: true });
  return texture;
}

const PARAMS = ['table', 'contrast', 'pivot', 'saturation', 'blue', 'gold', 'shadowAmount', 'highlightAmount', 'whitePoint', 'lift'];

export default {
  async load() {
    const own = Object.values(PROJECT_TABLE)[0];
    tableImage = own ? await new THREE.ImageLoader().loadAsync(own) : null;
  },
  create(_renderer, params) {
    const tableTexture = tableOf();
    const uniforms = {
      grade_tableMap: { value: tableTexture },
      ...Object.fromEntries(PARAMS.map((name) => [`grade_${name}`, { value: 0 }])),
      grade_shadowTint: { value: new THREE.Vector3() }, grade_highlightTint: { value: new THREE.Vector3() },
    };
    const colour = new THREE.Color();
    function apply(p) {
      for (const name of PARAMS) uniforms[`grade_${name}`].value = p[name];
      colour.setStyle(p.shadowTint, THREE.NoColorSpace);
      uniforms.grade_shadowTint.value.set(colour.r, colour.g, colour.b);
      colour.setStyle(p.highlightTint, THREE.NoColorSpace);
      uniforms.grade_highlightTint.value.set(colour.r, colour.g, colour.b);
    }
    apply(params);
    return {
      uniforms,
      glsl: { head, body: 'c = grade_apply(c);' },
      setSize() {},
      update: apply,
      dispose() { tableTexture.dispose(); },
    };
  },
};
