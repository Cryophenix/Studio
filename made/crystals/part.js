import { FramebufferTexture, Matrix4, Quaternion, Vector2, Vector3 } from 'three';
import { grow } from './grow.js';
import { crystalNumbers, makeCrystalMaterial, makeShadowMaterial, tintFor, toGeometry } from './look.js';
import recipes from './recipes.json';
import looks from './looks.json';

const UP = new Vector3(0, 1, 0);
const drawn = { value: null }, size = new Vector2();
let copiedIn = -1;

function copyDrawn(renderer) {
  const { frame } = renderer.info.render;
  if (frame === copiedIn || renderer.getRenderTarget()) return;
  copiedIn = frame;
  renderer.getDrawingBufferSize(size);
  if (drawn.value?.image.width !== size.x || drawn.value.image.height !== size.y) {
    drawn.value?.dispose();
    drawn.value = new FramebufferTexture(size.x, size.y);
  }
  renderer.copyFramebufferToTexture(drawn.value);
}

const materials = new Map();
function materialOf(lookName) {
  if (!materials.has(lookName)) materials.set(lookName, { surface: makeCrystalMaterial(looks.looks[lookName], { copy: drawn }), shadow: makeShadowMaterial(looks.looks[lookName]) });
  return materials.get(lookName);
}

const grownCache = new Map();
function grownOf(name, seed, tintName) {
  const key = `${name}|${seed}|${tintName ?? ''}`;
  if (grownCache.has(key)) return grownCache.get(key);
  const base = recipes[name];
  if (!base) throw new Error(`no crystal recipe ${name}`);
  const recipe = { ...base, name }, tint = tintFor(looks, tintName || recipe.tint);
  if (tint.frostTips !== undefined) recipe.frost = { ...recipe.frost, tips: tint.frostTips };
  const grown = grow({ ...recipe, tint }, seed);
  const numbers = crystalNumbers(looks.looks[tint.look ?? recipe.look], tint, grown.meta, { glow: recipe.glow, frost: recipe.frostBias !== undefined ? (tint.frost ?? 0) + recipe.frostBias : undefined });
  const made = { geometry: toGeometry(grown, numbers), meta: grown.meta, recipe: { ...recipe, look: tint.look ?? recipe.look } };
  grownCache.set(key, made);
  return made;
}

export function crystalPart({ recipe: name, seed, tint, at, turn = 0, height }) {
  const { geometry, meta, recipe } = grownOf(name, seed, tint), k = height / meta.height, { surface, shadow } = materialOf(recipe.look);
  const matrix = new Matrix4().compose(new Vector3(...at), new Quaternion().setFromAxisAngle(UP, (turn * Math.PI) / 180), new Vector3(k, k, k));
  return { geometry, levels: [geometry], material: surface, matrix, crystal: { shadow, before: copyDrawn } };
}
