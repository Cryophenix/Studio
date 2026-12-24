import { Color } from 'three';
import { after, patched } from '../render/kit.js';
import { patchMaterial } from './patching.js';

const SKY = { zenith: new Color(0.22, 0.44, 0.86), horizon: new Color(0.8, 0.88, 0.98), ground: new Color(0.5, 0.52, 0.56) };
export const PANE_ROUGHNESS = 0.05;
const GILT = { roughness: 0.27, metalness: 0.92, sky: 0.7, tint: [1.08, 0.82, 0.44] };
const PANE_TINT = [0.38, 0.49, 0.72];
export const SKY_TINT = [0.78, 0.88, 1.0];
export const REFLECTION = { facing: 0.28, grazing: 0.85 };
const SEEN_THROUGH = { facing: 0.16, grazing: 0.7 };

export const SKY_GLSL = `
uniform vec3 skyZenith;
uniform vec3 skyHorizon;
uniform vec3 skyGround;
vec3 skySeen(vec3 viewBounce) {
  vec3 bounce = (vec4(viewBounce, 0.0) * viewMatrix).xyz;
  return bounce.y > 0.0 ? mix(skyHorizon, skyZenith, sqrt(bounce.y)) : mix(skyHorizon, skyGround, sqrt(-bounce.y));
}
float paneShare(vec3 colour) {
  return smoothstep(0.04, 0.14, (colour.b - max(colour.r, colour.g * 0.8)) / max(colour.b, 1e-3));
}`;

export const skyUniforms = () => ({ skyZenith: { value: SKY.zenith }, skyHorizon: { value: SKY.horizon }, skyGround: { value: SKY.ground } });

const f = (x) => x.toFixed(3);

const PANES = `
#include <roughnessmap_fragment>
float glassPane = paneShare(diffuseColor.rgb);
roughnessFactor = mix(${f(GILT.roughness)}, ${f(PANE_ROUGHNESS)}, glassPane);
diffuseColor.rgb *= mix(vec3(${GILT.tint.map(f).join(', ')}), vec3(${PANE_TINT.map(f).join(', ')}), glassPane);`;

const FRAME = `
#include <metalnessmap_fragment>
metalnessFactor = mix(${f(GILT.metalness)}, 0.0, glassPane);`;

const REFLECTED = `
{
  vec3 glassEye = normalize(vViewPosition);
  float glassGrazing = pow(1.0 - clamp(dot(normal, glassEye), 0.0, 1.0), 2.0);
  float glassShare = glassPane * mix(${f(REFLECTION.facing)}, ${f(REFLECTION.grazing)}, glassGrazing);
  vec3 glassSky = skySeen(reflect(-glassEye, normal));
  outgoingLight += (glassSky * vec3(${SKY_TINT.map(f).join(', ')}) - totalDiffuse) * glassShare;
  outgoingLight += glassSky * diffuseColor.rgb * ${f(GILT.sky)} * (1.0 - glassPane);
  diffuseColor.a = mix(1.0, mix(${f(SEEN_THROUGH.facing)}, ${f(SEEN_THROUGH.grazing)}, glassGrazing), glassPane);
}
#include <opaque_fragment>`;

export const glaze = (material) => patchMaterial(material, 'glass', (shader) => {
  Object.assign(shader.uniforms, skyUniforms());
  shader.fragmentShader = patched(shader.fragmentShader,
    after('common', SKY_GLSL),
    ['#include <roughnessmap_fragment>', PANES],
    ['#include <metalnessmap_fragment>', FRAME],
    ['#include <opaque_fragment>', REFLECTED]);
});
