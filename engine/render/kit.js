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
