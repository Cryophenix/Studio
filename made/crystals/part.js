import { Matrix4, Quaternion, Vector3 } from 'three';
import { grow } from './grow.js';
import { crystalNumbers, makeCrystalMaterial, makeShadowMaterial, tintFor, toGeometry } from './look.js';
import recipes from './recipes.json';
import looks from './looks.json';
import { switches } from '../../engine/render/switches.js';
import { pictureCopy, plugsFor } from '../../engine/render/frame.js';

const UP = new Vector3(0, 1, 0);
const materials = new Map();
export function materialOf(lookName, level) {
  const key = `${lookName}|${level}`;
  if (!materials.has(key)) materials.set(key, { surface: makeCrystalMaterial(looks.looks[lookName], { copy: level === 'full' && pictureCopy }), shadow: makeShadowMaterial(looks.looks[lookName]) });
  return materials.get(key);
}

const grownCache = new Map();
export function grownOf(name, seed, tintName) {
  const key = `${name}|${seed}|${tintName ?? ''}`;
  if (grownCache.has(key)) return grownCache.get(key);
  const base = recipes[name];
  if (!base) throw new Error(`no crystal recipe ${name}`);
  const recipe = { ...base, name }, tint = tintFor(looks, tintName || recipe.tint);
  if (tint.frostTips !== undefined) recipe.frost = { ...recipe.frost, tips: tint.frostTips };
  const grown = grow({ ...recipe, tint }, seed);
  const numbers = crystalNumbers(looks.looks[tint.look ?? recipe.look], tint, grown.meta, { glow: recipe.glow, frost: recipe.frostBias !== undefined ? (tint.frost ?? 0) + recipe.frostBias : undefined });
  const made = { geometry: toGeometry(grown, numbers), meta: grown.meta, recipe: { ...recipe, look: tint.look ?? recipe.look }, tint };
  grownCache.set(key, made);
  return made;
}

let gilt, paper, ribbon;
export function crystalPart({ recipe: name, seed, tint, at, turn = 0, height }, level = switches.crystal) {
  const { geometry, meta, recipe } = grownOf(name, seed, tint), k = height / meta.height, { surface, shadow } = materialOf(recipe.look, level);
  const matrix = new Matrix4().compose(new Vector3(...at), new Quaternion().setFromAxisAngle(UP, (turn * Math.PI) / 180), new Vector3(k, k, k));
  return { geometry, levels: [geometry], material: surface, matrix, crystal: { shadow, seeThrough: level === 'full' ? seenThrough : null } };
}

export function seenThrough(meshes) {
  if (meshes.length) plugsFor('crystals').plug('see-through', { drawn: meshes, readsCopy: true });
}

