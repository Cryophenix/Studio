import { insertAfter } from '../../render/kit.js';

const ID = 'fx_relief_depth_';
const NAMES = ['depth', 'nearSteps', 'farSteps', 'fadeStart', 'fadeEnd'];

const HEAD = `
${NAMES.map((name) => `uniform float P_${name};`).join('\n')}
float P_amount = 0.0;
float P_moved = 0.0;
float P_height(vec2 at) { return fxSlotSample(fxSlotRelief, at).r; }`;

const COLOUR = `
{
  vec3 eyeDx = dFdx(-vViewPosition), eyeDy = dFdy(-vViewPosition);
  vec3 face = normalize(cross(eyeDx, eyeDy));
  vec3 toEye = normalize(vViewPosition);
  vec3 c1 = cross(eyeDy, face), c2 = cross(face, eyeDx);
  float det = dot(eyeDx, c1);
  float facing = dot(toEye, face);
  P_amount = 1.0 - smoothstep(P_fadeStart, P_fadeEnd, length(vViewPosition));
  if (P_amount > 0.0 && abs(det) > 1e-12 && facing > 0.0) {
    vec3 gu = (c1 * fxSlotUvDx.x + c2 * fxSlotUvDy.x) / det, gv = (c1 * fxSlotUvDx.y + c2 * fxSlotUvDy.y) / det;
    float steps = floor(mix(P_farSteps, P_nearSteps, facing));
    float layer = 1.0 / steps;
    vec2 start = fxSlotUv, at = start;
    vec2 stride = -vec2(dot(gu, toEye), dot(gv, toEye)) / max(facing, 0.12) * P_depth * P_amount * layer;
    float sunk = 0.0, below = 1.0 - P_height(at);
    for (int i = 0; i < 48; i++) {
      if (float(i) >= steps || sunk >= below) break;
      at += stride;
      below = 1.0 - P_height(at);
      sunk += layer;
    }
    vec2 before = at - stride;
    float after = below - sunk, earlier = (1.0 - P_height(before)) - (sunk - layer);
    at = mix(at, before, clamp(after / (after - earlier + 1e-6), 0.0, 1.0));
    vec3 here = fxSlotSample(fxSlotColour, start).rgb, there = fxSlotSample(fxSlotColour, at).rgb;
    diffuseColor.rgb *= there / max(here, vec3(0.02));
    P_moved = length(at - start) / max(length(fxSlotUvDx) + length(fxSlotUvDy), 1e-6);
    fxSlotUv = at;
  }
}`;

const SHOW = 'gl_FragColor = vec4(vec3(P_height(fxSlotUv)) * P_amount, 1.0) + vec4(clamp(P_moved * 0.1, 0.0, 1.0), 0.0, 0.0, 0.0);';

export default {
  uses: [],
  key: (params, facts = {}) => (facts.relief ? 'relief' : null),
  patch(shader, params, options = {}) {
    if (!options.relief) return;
    const P = (code) => code.replace(/P_/g, ID);
    for (const name of NAMES) shader.uniforms[ID + name] = { value: params[name] };
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'common', P(HEAD));
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'color_fragment', P(COLOUR));
    if (options.show) shader.fragmentShader = insertAfter(shader.fragmentShader, 'opaque_fragment', P(SHOW));
  },
};
