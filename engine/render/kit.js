import * as THREE from 'three';
import { NOISE_SIZE, noiseOf } from './noise.js';
import { drain, inSlices } from '../shared/slices.js';

export const after = (chunk, code) => [`#include <${chunk}>`, `#include <${chunk}>${code}`];

export function patched(source, ...swaps) {
  return swaps.reduce((text, [target, replacement]) => {
    if (!text.includes(target)) throw new Error(`shader patch: "${target}" is not in the shader; three.js changed this chunk`);
    return text.replace(target, replacement);
  }, source);
}

export const insertAfter = (src, chunk, code) => patched(src, after(chunk, `\n${code}`));

export const forEachLight = (name, code) => after('lights_physical_pars_fragment', `
void ${name}(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);${code}
}
#undef RE_Direct
#define RE_Direct ${name}`);

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const CELL_HASH = /* glsl */ `
#ifndef CELL_HASH
#define CELL_HASH
float cellHash(vec3 cell) {
  uvec3 v = uvec3(ivec3(cell))*1664525u + 1013904223u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  v ^= v >> 16u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  // the top 24 bits: every value a float holds exactly, in [0, 1)
  return float(v.x >> 8u)*(1.0/16777216.0);
}
float cellHash(vec2 cell) { return cellHash(vec3(cell, 0.0)); }
#endif`;

export function hash2(ix, iy, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function noise1(x, seed) {
  const i = Math.floor(x), f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash2(i, 0, seed) * (1 - u) + hash2(i + 1, 0, seed) * u;
}

export function noise2(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
}

export function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function paramValue(p) {
  return typeof p === 'object' && p !== null ? p.value : p;
}

export function computeNormals(pos, idx) {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return n;
}

const noises = new Map();

export async function makeNoise(seed) {
  if (!noises.has(seed)) noises.set(seed, await inSlices(noiseOf(seed)));
}

export function noiseTexture(seed) {
  if (!noises.has(seed)) noises.set(seed, drain(noiseOf(seed)));
  const texture = new THREE.DataTexture(noises.get(seed), NOISE_SIZE, NOISE_SIZE, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
