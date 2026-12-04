import { Color } from 'three';
import note from './snow-roof.json';
import { insertAfter } from '../../render/kit.js';

const ID = 'fx_snow_roof_';
const NUMS = ['cover', 'eaveWidth', 'bandRagged', 'courses', 'coursePeriod', 'courseOffset', 'courseLine', 'dashLength', 'dashDensity', 'cavity', 'cavityLow', 'steepFalloff', 'frosting', 'snowRoughness'];
const SKIPPED_ROLES = ['look', 'glass', 'panes', 'water'];
const BARE_LAYERS = ['glass', 'panes', 'clear', 'windows', 'water', 'crowd'];
const DIM = 'gl_FragColor = vec4(0.06, 0.06, 0.06, 1.0);';
const skipped = ({ layer, roles = [] }) => roles.some((role) => SKIPPED_ROLES.includes(role)) || BARE_LAYERS.includes(layer) || Boolean(layer?.startsWith('fx:'));
const SEAMED = /lead|zinc/;
const roofSlots = ({ surfaces = {} }, seamed = false) => Object.entries(surfaces).filter(([name]) => /roof/.test(name) && !/glass/.test(name) && (!seamed || SEAMED.test(name))).map(([, { slot }]) => slot);
const slotTest = (slots) => (slots.length ? slots.map((slot) => `abs(vSurfaceSlot - ${slot.toFixed(1)}) < 0.5`).join(' || ') : 'false');

const MASK = `
float P_mask = 0.0;
#ifndef USE_INSTANCING
{
  vec3 gN = fxFaceNormal;
  vec3 pN = fxShadedNormal();
  float lie = smoothstep(0.15, 0.4, gN.y);
  #ifdef P_ROOF_ONLY
    if (!P_ROOF_ONLY) lie = 0.0;
  #endif
  bool fromEave = false;
  vec2 P_eaveUv = vec2(0.0);
  #ifdef P_ROOF_UV
    if (dot(abs(dFdx(vSurfaceUv)) + abs(dFdy(vSurfaceUv)), vec2(1.0)) > 0.0) {
      P_eaveUv = vSurfaceUv;
      fromEave = true;
    }
  #endif
  if (!fromEave) lie *= 1.0 - smoothstep(0.95, 0.985, gN.y);
  else lie *= 1.0 - smoothstep(0.996, 0.999, gN.y);
  if (lie > 0.0) {
    float steep = 1.0 - P_steepFalloff * (1.0 - smoothstep(0.55, 0.95, gN.y));
    vec2 hdir = normalize(vec2(-gN.z, gN.x) + vec2(1e-5, 0.0));
    float along = dot(fxWorld.xz, hdir);
    vec2 dn = normalize(gN.xz + vec2(0.0, 1e-5));
    float s = -dot(fxWorld.xz, dn) / max(gN.y, 0.2);
    if (fromEave) {
      s = P_eaveUv.y;
      along = P_eaveUv.x;
    }
    float px = max(length(fxWorldWidth), 1e-4);
    float rag = fxGradientFbm(vec2(along / 0.3, s / 1.1), P_OCTAVES) * 2.0 - 1.0;
    float rag2 = fxGradientNoise(vec2(along / 0.12, s / 0.1)) * 2.0 - 1.0;
    float edgeN = rag + 0.35 * rag2 * (1.0 - fxUnresolved(0.12, px));
    float bands = 0.0;
    if (fromEave) {
      float ew = P_eaveWidth * (1.0 + P_bandRagged * edgeN);
      float soft = max(0.06, px * 1.5);
      bands = 1.0 - smoothstep(ew - soft, ew + soft, s);
    }
    float period = P_coursePeriod;
    float sc = (s - P_courseOffset) / period;
    float below = 1.0 - fract(sc);
    float lineW = P_courseLine * (1.0 + 0.6 * rag2);
    float pxs = px / period;
    float lineEff = max(lineW, pxs * 1.2);
    float line = (1.0 - smoothstep(lineEff * 0.4, lineEff, below)) * clamp(lineW / lineEff, 0.0, 1.0);
    float slate = floor(sc + 0.5);
    float dashN = fxGradientNoise(vec2(along / P_dashLength + slate * 3.7, slate * 1.3));
    float dash = smoothstep(1.0 - P_dashDensity - 0.08, 1.0 - P_dashDensity + 0.12, dashN);
    dash = mix(dash, P_dashDensity, fxUnresolved(P_dashLength, px));
    float patchy = 0.6 + 0.8 * fxGradientFbm(vec2(along / 2.5, s / 1.6), P_OCTAVES);
    float courses = P_courses * line * dash * patchy;
    #ifdef P_SEAMED
      if (P_SEAMED) courses = 0.0;
    #endif
    float cav = P_cavity * smoothstep(P_cavityLow, P_cavityLow * 3.0, 1.0 - dot(pN, gN)) * dash;
    float frost = P_frosting * (0.6 + 0.4 * patchy);
    float c = clamp(max(bands, courses + cav) + frost, 0.0, 1.0) * P_cover * steep * lie;
    P_mask = c;
    diffuseColor.rgb = mix(diffuseColor.rgb, P_snowColor, c);
    roughnessFactor = mix(roughnessFactor, P_snowRoughness, c);
    normal = normalize(mix(normal, nonPerturbedNormal, smoothstep(0.2, 0.8, c)));
  }
}
#endif`;

const P = (s) => s.replace(/P_/g, ID);

function variant(params, facts) {
  const roofs = roofSlots(facts), baked = Boolean(facts.layer);
  if (skipped(facts) || facts.model || (baked && !roofs.length)) return null;
  return { quality: params.quality ? 1 : 0, eaves: facts.roles.includes('surfaces'), roofs: baked ? roofs : null, seamed: baked ? roofSlots(facts, true) : [] };
}

export default {
  uses: ['world', 'worldWidth', 'faceNormal', 'shadedNormal', 'gradientNoise'],
  key(params, facts) {
    const kind = variant(params, facts);
    return kind && `q${kind.quality}${kind.eaves ? 'e' : ''}${kind.roofs ? `r${kind.roofs.join(',')}` : ''}${kind.seamed.length ? `s${kind.seamed.join(',')}` : ''}`;
  },
  patch(shader, params, facts) {
    const kind = variant(params, facts);
    if (!kind) {
      if (facts.show) shader.fragmentShader = insertAfter(shader.fragmentShader, 'opaque_fragment', DIM);
      return;
    }
    for (const name of NUMS) shader.uniforms[ID + name] = { value: params[name] };
    shader.uniforms[ID + 'snowColor'] = { value: new Color(note.color) };
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'common', P(`
#define P_OCTAVES ${kind.quality ? 4 : 2}
${kind.eaves ? '#define P_ROOF_UV' : ''}
${kind.roofs ? `#define P_ROOF_ONLY (${slotTest(kind.roofs)})` : ''}
${kind.seamed.length ? `#define P_SEAMED (${slotTest(kind.seamed)})` : ''}
${NUMS.map((name) => `uniform float P_${name};`).join('\n')}
uniform vec3 P_snowColor;
`));
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'normal_fragment_maps', P(MASK));
    if (facts.show) shader.fragmentShader = insertAfter(shader.fragmentShader, 'opaque_fragment', P('gl_FragColor = vec4(pow(vec3(P_mask), vec3(2.2)), 1.0);'));
  },
};
