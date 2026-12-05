import { Material } from 'three';
import { insertAfter } from '../render/kit.js';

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

const chains = new WeakMap();
const described = new WeakMap();
const reaches = new WeakMap();
const chained = new Set();
const watched = new WeakSet();
let effects = [];
let sceneChanged = true;

const include = (chunk) => `#include <${chunk}>`;
const EVERY_SLOT = SURFACE_CHUNKS.map(include).join('\n');
const slotOf = (chunk) => `FX_SLOT_${chunk}`;
const heldOf = (chunk) => `FX_HELD_${chunk}`;

function eachStage(shader, change) {
  shader.vertexShader = change(shader.vertexShader);
  shader.fragmentShader = change(shader.fragmentShader);
}

function openSlots(shader) {
  eachStage(shader, (code) => SURFACE_CHUNKS.reduce((text, chunk) => text.replace(include(chunk), `${include(chunk)}\n${slotOf(chunk)}`), code));
}

function turnToSlots(shader) {
  eachStage(shader, (code) => SURFACE_CHUNKS.reduce((text, chunk) => text.split(include(chunk)).join(heldOf(chunk)).split(slotOf(chunk)).join(include(chunk)), code));
}

function closeSlots(shader) {
  eachStage(shader, (code) => SURFACE_CHUNKS.reduce((text, chunk) => text.split(include(chunk)).join('').split(heldOf(chunk)).join(include(chunk)), code));
}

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

const surfaceName = (facts) => facts.layer ?? (facts.model ? 'model' : 'massing');
const factsOf = (chain) => ({ ...chain.host(), roles: chain.patches.map(({ role }) => role) });

function partsOf(chain) {
  const facts = factsOf(chain), name = surfaceName(facts), parts = [];
  if (facts.painted) return { facts, parts };
  for (const effect of effects) {
    if (effect.applies && !effect.applies.test(name)) continue;
    if (effect.slots && !effect.slots.includes(facts.slot)) continue;
    const key = effect.key(facts);
    if (key !== null) parts.push({ effect, key, acts: true });
    else if (effect.show) parts.push({ effect, key: 'dim', acts: false });
  }
  return { facts, parts };
}

const keyOf = (chain) => [...chain.patches.map(({ key }) => key), ...partsOf(chain).parts.map(({ effect, key }) => `fx:${effect.id}:${key}:${effect.show ? 1 : 0}${effect.stamp === undefined ? '' : `:${effect.stamp}`}`)].join('|');

function keepUniforms(chain, shader) {
  const kept = chain.uniforms;
  if (kept) for (const name of Object.keys(kept)) if (!(name in shader.uniforms)) shader.uniforms[name] = kept[name];
  chain.uniforms = shader.uniforms;
}

function runChain(chain, shader, renderer) {
  const { facts, parts } = partsOf(chain);
  if (!parts.length) {
    for (const { patch } of chain.patches) patch(shader, renderer);
  } else {
    openSlots(shader);
    for (const { patch } of chain.patches) patch(shader, renderer);
    turnToSlots(shader);
    for (const { effect } of parts) effect.patch(shader, { ...facts, show: effect.show });
    addPrelude(shader, parts.filter(({ acts }) => acts).flatMap(({ effect }) => effect.uses));
    closeSlots(shader);
  }
  keepUniforms(chain, shader);
}

function refresh(chain) {
  if (!chain.uniforms) return;
  const { facts, parts } = partsOf(chain);
  for (const { effect, acts } of parts) {
    if (!acts) continue;
    const fresh = { uniforms: {}, defines: {}, vertexShader: EVERY_SLOT, fragmentShader: EVERY_SLOT };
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

function forget(event) {
  chained.delete(event.target);
}

function chainOf(material) {
  let chain = chains.get(material);
  if (chain) return chain;
  chain = { patches: [], unshown: null, key: null, uniforms: null, host: () => ({ ...described.get(material), reach: reaches.get(material) }) };
  chains.set(material, chain);
  chained.add(material);
  material.addEventListener('dispose', forget);
  material.onBeforeCompile = (shader, renderer) => runChain(chain, shader, renderer);
  material.customProgramCacheKey = () => (chain.key = keyOf(chain));
  if (effects.length) showing(material, chain);
  return chain;
}

export function describeSurface(material, facts) {
  described.set(material, { ...described.get(material), ...facts });
  return material;
}

export function patchMaterial(material, role, patch, key = role) {
  const { patches } = chainOf(material);
  const at = patches.findIndex((own) => own.role === role);
  if (at < 0) patches.push({ role, key, patch });
  else patches[at] = { role, key, patch };
  return material;
}

const chainable = (material) => material.isMeshStandardMaterial && (chains.has(material) || material.onBeforeCompile === Material.prototype.onBeforeCompile);

function sceneMoved() {
  sceneChanged = true;
}

function watch(object) {
  if (watched.has(object)) return;
  watched.add(object);
  object.addEventListener('childadded', sceneMoved);
}

const fixedMesh = (object) => object.isMesh && !object.isInstancedMesh && !object.isSkinnedMesh && !object.morphTargetInfluences;

function widenReach(material, object) {
  if (!described.get(material)?.place) return false;
  const held = reaches.get(material);
  if (held === null) return false;
  if (!fixedMesh(object)) {
    reaches.set(material, null);
    return true;
  }
  if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
  object.updateWorldMatrix(true, false);
  const box = object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld);
  if (held?.containsBox(box)) return false;
  reaches.set(material, held ? held.union(box) : box);
  return true;
}

export function chainScene(scene) {
  if (!effects.length || !sceneChanged) return;
  sceneChanged = false;
  const widened = new Set();
  scene.traverse((object) => {
    if (!object.material || object.children.length) watch(object);
    if (!object.material) return;
    for (const material of [object.material].flat()) {
      if (widenReach(material, object)) widened.add(material);
      if (chains.has(material) || !chainable(material)) continue;
      chainOf(material);
      material.needsUpdate = true;
    }
  });
  for (const material of widened) if (chains.has(material)) refresh(chains.get(material));
}

export function useSurfaceEffects(list) {
  effects = [...list].sort((a, b) => a.order - b.order);
  for (const material of chained) {
    const chain = chains.get(material);
    const shown = showing(material, chain);
    if (shown || (chain.key !== null && keyOf(chain) !== chain.key)) material.needsUpdate = true;
    refresh(chain);
  }
}
