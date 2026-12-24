import { insertAfter } from '../../engine/render/kit.js';

const SURFACE_CHUNKS = ['common', 'begin_vertex', 'worldpos_vertex', 'color_fragment', 'roughnessmap_fragment', 'normal_fragment_maps', 'emissivemap_fragment', 'aomap_fragment', 'lights_fragment_end', 'opaque_fragment'];

const VALUE_NOISE = `
float fxHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float fxHash1(float x) { return fract(sin(x * 91.3458) * 47453.5453); }
float fxValueNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(fxHash(i), fxHash(i + vec2(1.0, 0.0)), u.x), mix(fxHash(i + vec2(0.0, 1.0)), fxHash(i + vec2(1.0, 1.0)), u.x), u.y);
}`;

const GRADIENT_NOISE = `
vec2 fxHash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float fxGradientNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(fxHash22(i) * 2.0 - 1.0, f);
  float b = dot(fxHash22(i + vec2(1.0, 0.0)) * 2.0 - 1.0, f - vec2(1.0, 0.0));
  float c = dot(fxHash22(i + vec2(0.0, 1.0)) * 2.0 - 1.0, f - vec2(0.0, 1.0));
  float d = dot(fxHash22(i + vec2(1.0, 1.0)) * 2.0 - 1.0, f - vec2(1.0, 1.0));
  return clamp(0.5 + 0.9 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y), 0.0, 1.0);
}
float fxGradientFbm(vec2 p, int octaves) {
  float a = 0.5;
  float s = 0.0;
  float t = 0.0;
  for (int i = 0; i < octaves; i++) {
    s += a * fxGradientNoise(p);
    t += a;
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.31;
    a *= 0.5;
  }
  return s / t;
}
float fxUnresolved(float scale, float px) {
  return smoothstep(0.35, 1.1, px / scale);
}`;

const HASH3 = `
vec3 fxHash32(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yzz) * p3.zyx);
}
vec3 fxHash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}`;

const PRELUDE = {
  world: {
    vertex: { common: 'varying vec3 fxWorld;', worldpos_vertex: '{\n  vec4 fxAt = vec4(transformed, 1.0);\n  #ifdef USE_INSTANCING\n    fxAt = instanceMatrix * fxAt;\n  #endif\n  fxWorld = (modelMatrix * fxAt).xyz;\n}' },
    fragment: { common: 'varying vec3 fxWorld;' },
  },
  worldNormal: {
    vertex: { common: 'varying vec3 fxWorldNormal;', worldpos_vertex: '{\n  vec3 fxUp = objectNormal;\n  #ifdef USE_INSTANCING\n    fxUp = mat3(instanceMatrix) * fxUp;\n  #endif\n  fxWorldNormal = normalize(mat3(modelMatrix) * fxUp);\n}' },
    fragment: { common: 'varying vec3 fxWorldNormal;' },
  },
  worldNormalRaw: {
    vertex: { common: 'varying vec3 fxWorldNormalRaw;', worldpos_vertex: '{\n  vec3 fxUp = objectNormal;\n  #ifdef USE_INSTANCING\n    fxUp = mat3(instanceMatrix) * fxUp;\n  #endif\n  fxWorldNormalRaw = mat3(modelMatrix) * fxUp;\n}' },
    fragment: { common: 'varying vec3 fxWorldNormalRaw;' },
  },
  worldWidth: { needs: ['world'], fragment: { common: 'vec3 fxWorldWidth = vec3(0.0);', color_fragment: 'fxWorldWidth = fwidth(fxWorld);' } },
  faceNormal: { fragment: { common: 'vec3 fxFaceNormal = vec3(0.0, 1.0, 0.0);', normal_fragment_maps: 'fxFaceNormal = transformNormalByInverseViewMatrix(nonPerturbedNormal, viewMatrix);' } },
  shadedNormal: { fragment: { common: '#define fxShadedNormal() transformNormalByInverseViewMatrix(normal, viewMatrix)' } },
  valueNoise: { fragment: { common: VALUE_NOISE } },
  gradientNoise: { fragment: { common: GRADIENT_NOISE } },
  hash3: { fragment: { common: HASH3 } },
};

const EVERY_CHUNK = SURFACE_CHUNKS.map((chunk) => `#include <${chunk}>`).join('\n');
const chains = new Map();
let effects = [];

function preludeOf(names) {
  const wanted = new Set();
  const want = (name) => {
    if (wanted.has(name)) return;
    for (const need of PRELUDE[name].needs ?? []) want(need);
    wanted.add(name);
  };
  names.forEach(want);
  return [...wanted].map((name) => PRELUDE[name]);
}

function addPrelude(shader, names) {
  const pieces = preludeOf(names).reverse();
  for (const stage of ['vertex', 'fragment']) {
    const key = `${stage}Shader`;
    for (const piece of pieces) for (const [chunk, text] of Object.entries(piece[stage] ?? {})) shader[key] = insertAfter(shader[key], chunk, text);
  }
}

function partsOf({ facts }) {
  const parts = [];
  for (const effect of effects) {
    if (effect.applies && !effect.applies.test(facts.layer)) continue;
    const key = effect.key(facts);
    if (key !== null) parts.push({ effect, key, acts: true });
    else if (effect.show) parts.push({ effect, key: 'dim', acts: false });
  }
  return parts;
}

const keyOf = (chain) => partsOf(chain).map(({ effect, key }) => `fx:${effect.id}:${key}:${effect.show ? 1 : 0}`).join('|');

function keepUniforms(chain, shader) {
  const kept = chain.uniforms;
  if (kept) for (const name of Object.keys(kept)) if (!(name in shader.uniforms)) shader.uniforms[name] = kept[name];
  chain.uniforms = shader.uniforms;
}

function runChain(chain, shader) {
  const { facts } = chain, parts = partsOf(chain);
  for (const { effect } of parts) effect.patch(shader, { ...facts, show: effect.show });
  addPrelude(shader, parts.filter(({ acts }) => acts).flatMap(({ effect }) => effect.uses));
  keepUniforms(chain, shader);
}

function refresh(chain) {
  if (!chain.uniforms) return;
  const { facts } = chain;
  for (const { effect, acts } of partsOf(chain)) {
    if (!acts) continue;
    const fresh = { uniforms: {}, defines: {}, vertexShader: EVERY_CHUNK, fragmentShader: EVERY_CHUNK };
    effect.patch(fresh, { ...facts, show: effect.show });
    for (const [name, uniform] of Object.entries(fresh.uniforms)) {
      const held = chain.uniforms[name];
      if (held && Object.getOwnPropertyDescriptor(held, 'value')?.writable) held.value = uniform.value;
    }
  }
}

function showing(material, chain) {
  const show = effects.some((effect) => effect.show);
  if (show && !chain.unshown) {
    chain.unshown = { toneMapped: material.toneMapped, fog: material.fog };
    Object.assign(material, { toneMapped: false, fog: false });
    return true;
  }
  if (!show && chain.unshown) {
    Object.assign(material, chain.unshown);
    chain.unshown = null;
    return true;
  }
  return false;
}

export function chainSurface(material, layer) {
  if (!material.isMeshStandardMaterial || chains.has(material)) return;
  const chain = { facts: { layer }, unshown: null, key: null, uniforms: null };
  chains.set(material, chain);
  material.onBeforeCompile = (shader) => runChain(chain, shader);
  material.customProgramCacheKey = () => (chain.key = keyOf(chain));
  showing(material, chain);
}

export function useSurfaceEffects(list) {
  effects = [...list].sort((a, b) => a.order - b.order);
  for (const [material, chain] of chains) {
    const shown = showing(material, chain);
    if (shown || (chain.key !== null && keyOf(chain) !== chain.key)) material.needsUpdate = true;
    refresh(chain);
  }
}
