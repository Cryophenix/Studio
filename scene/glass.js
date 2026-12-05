import { Color } from 'three';
import { patchMaterial } from './surfacechain.js';
import { drawn } from '../render/switches.js';
import { after, patched } from '../render/kit.js';

const SKY = { zenith: new Color(0.22, 0.44, 0.86), horizon: new Color(0.8, 0.88, 0.98), ground: new Color(0.5, 0.52, 0.56) };
export const PANE_ROUGHNESS = 0.05;
const GILT = { roughness: 0.27, metalness: 0.92, sky: 0.7, tint: [1.08, 0.82, 0.44] };
const PANE_TINT = [0.38, 0.49, 0.72];
export const SKY_TINT = [0.78, 0.88, 1.0];
export const REFLECTION = { facing: 0.28, grazing: 0.85 };
const SEEN_THROUGH = { facing: 0.16, grazing: 0.7 };
const FROM_BELOW = 0.92;
const FROM_STREET = { facing: 0.7, grazing: 0.92, shade: [0.4, 0.5, 0.76] };
const FROM_OUTSIDE = { facing: 0.9, grazing: 1.0 };
const DEPTH = { from: 0.78, shade: [0.6, 0.74, 0.76], solid: 0.72, stone: [0.8, 0.81, 0.84], band: 0.32, reach: 0.5, outside: { facing: 0.45, grazing: 0.9 }, body: { clear: 0.7, inside: [0.03, 0.05, 0.09] } };

export const SKY_GLSL = `
uniform vec3 skyZenith;
uniform vec3 skyHorizon;
uniform vec3 skyGround;
vec3 skyFlat(vec3 bounce) {
  return bounce.y > 0.0 ? mix(skyHorizon, skyZenith, sqrt(bounce.y)) : mix(skyHorizon, skyGround, sqrt(-bounce.y));
}
vec3 skyOf(vec3 worldDirection);
vec3 skySeen(vec3 viewBounce) {
  return skyOf((vec4(viewBounce, 0.0) * viewMatrix).xyz);
}
float paneShare(vec3 colour) {
  return smoothstep(0.04, 0.14, (colour.b - max(colour.r, colour.g * 0.8)) / max(colour.b, 1e-3));
}`;

export const SKY_END = `
#ifndef SKY_MAPPED
vec3 skyOf(vec3 worldDirection) { return skyFlat(worldDirection); }
#endif`;

const GLASS_END = `
#ifndef GLASS_AROUND
vec3 glassAround(vec3 worldBounce, vec3 worldAt, vec3 sky) { return sky; }
#endif`;

const FACING_GLSL = `
vec3 glassAround(vec3 worldBounce, vec3 worldAt, vec3 sky);
vec3 glassWorldOf(vec3 viewVector) { return (vec4(viewVector, 0.0) * viewMatrix).xyz; }
bool glassFromOutside() {
  #ifdef FLIP_SIDED
  return !gl_FrontFacing;
  #else
  return gl_FrontFacing;
  #endif
}`;

export const skyUniforms = () => ({ skyZenith: { value: SKY.zenith }, skyHorizon: { value: SKY.horizon }, skyGround: { value: SKY.ground } });

const f = (x) => x.toFixed(3);

const FRAGMENT_PANES = `
#include <roughnessmap_fragment>
#ifdef GLASS_WHOLE
float glassPane = 1.0;
#else
float glassPane = paneShare(diffuseColor.rgb);
#endif
roughnessFactor = mix(${f(GILT.roughness)}, ${f(PANE_ROUGHNESS)}, glassPane);
diffuseColor.rgb *= mix(vec3(${GILT.tint.map(f).join(', ')}), vec3(${PANE_TINT.map(f).join(', ')}), glassPane);`;

const FRAGMENT_GILT = `
#include <metalnessmap_fragment>
metalnessFactor = mix(${f(GILT.metalness)}, 0.0, glassPane);`;

const v3 = (a) => `vec3(${a.map(f).join(', ')})`;

const depthReflection = (thick) => (thick ? `
float glassRim = glassPane * smoothstep(${f(DEPTH.from)}, 1.0, glassEdge);
#ifndef GLASS_AROUND
glassSky = mix(glassSky, ${v3(DEPTH.stone)}, ${f(DEPTH.reach)} * (1.0 - smoothstep(-0.05, ${f(DEPTH.band)}, glassBounce.y)));
#endif` : '');

const skyFragment = (roofed, thick) => `
vec3 glassEye = normalize(vViewPosition);
float glassFacing = clamp(dot(normal, glassEye), 0.0, 1.0);
float glassShare = glassPane * mix(${f(REFLECTION.facing)}, ${f(REFLECTION.grazing)}, pow(1.0 - glassFacing, 2.0));
vec3 glassBounce = normalize(glassWorldOf(reflect(-glassEye, normal)));
vec3 glassAt = cameraPosition - glassWorldOf(vViewPosition);
vec3 glassSky = glassAround(glassBounce, glassAt, skyOf(glassBounce));${depthReflection(thick)}
float glassSolid = 1.0;
{${thick ? `
  if (glassFromOutside()) outgoingLight += (${v3(DEPTH.body.inside)} - totalDiffuse) * glassPane * ${f(DEPTH.body.clear)} * (1.0 - glassShare);` : ''}
  outgoingLight += (glassSky * vec3(${SKY_TINT.map(f).join(', ')}) - totalDiffuse) * glassShare;
  outgoingLight += glassSky * diffuseColor.rgb * ${f(GILT.sky)} * (1.0 - glassPane);
  #ifndef GLASS_CLEAR
  if (!glassFromOutside()) outgoingLight = mix(outgoingLight, skySeen(-glassEye) * vec3(${SKY_TINT.map(f).join(', ')}), glassPane * ${f(FROM_BELOW)});
  #endif
  #ifdef GLASS_CLEAR
  glassSolid = mix(${f(SEEN_THROUGH.facing)}, ${f(SEEN_THROUGH.grazing)}, pow(1.0 - glassFacing, 2.0));
  #ifdef GLASS_STREET
  if (glassFromOutside()) {
    glassSolid = mix(${f(FROM_STREET.facing)}, ${f(FROM_STREET.grazing)}, pow(1.0 - glassFacing, 2.0));
    outgoingLight *= mix(vec3(1.0), vec3(${FROM_STREET.shade.map(f).join(', ')}), glassPane);
  }
  #endif
${roofed ? `  if (glassFromOutside() && glassRoofed > 0.5) glassSolid = mix(${f(FROM_OUTSIDE.facing)}, ${f(FROM_OUTSIDE.grazing)}, pow(1.0 - glassFacing, 2.0));
` : ''}${thick ? `  if (glassFromOutside()) glassSolid = max(glassSolid, mix(${f(DEPTH.outside.facing)}, ${f(DEPTH.outside.grazing)}, pow(1.0 - glassFacing, 2.0)));
  glassSolid = mix(glassSolid, max(glassSolid, ${f(DEPTH.solid)}), glassRim);
` : ''}  diffuseColor.a = mix(1.0, glassSolid, glassPane);
  #endif${thick ? `
  outgoingLight *= mix(vec3(1.0), ${v3(DEPTH.shade)}, glassRim);` : ''}
}
#include <opaque_fragment>`;

const carried = (shader, name, varying) => {
  shader.vertexShader = patched(shader.vertexShader,
    after('common', `\nattribute float ${name};\nvarying float ${varying};`),
    after('begin_vertex', `\n${varying} = ${name};`));
};

const patchWith = (roofed, edged, thick) => (shader) => {
  Object.assign(shader.uniforms, skyUniforms());
  if (roofed) carried(shader, 'roofed', 'glassRoofed');
  if (edged) carried(shader, 'paneEdge', 'glassEdge');
  shader.fragmentShader = patched(shader.fragmentShader,
    after('common', `${SKY_GLSL}${FACING_GLSL}${roofed ? '\nvarying float glassRoofed;' : ''}${edged ? '\nvarying float glassEdge;' : ''}`),
    ['#include <roughnessmap_fragment>', FRAGMENT_PANES],
    ['#include <metalnessmap_fragment>', FRAGMENT_GILT],
    ['#include <opaque_fragment>', skyFragment(roofed, thick)]) + SKY_END + GLASS_END;
};

export function glaze(material, { clear = false, street = false, roofed = false, edged = false, whole = false } = {}) {
  if (!drawn('glass')) return material;
  const thick = edged && drawn('glass-depth');
  patchMaterial(material, 'glass', patchWith(roofed, edged, thick), `glass|${clear}|${street}${roofed ? '|roofed' : ''}${edged ? '|edged' : ''}${thick ? '|thick' : ''}${whole ? '|whole' : ''}`);
  if (clear) material.defines = { ...material.defines, GLASS_CLEAR: '' };
  if (street) material.defines = { ...material.defines, GLASS_STREET: '' };
  if (whole) material.defines = { ...material.defines, GLASS_WHOLE: '' };
  return material;
}
