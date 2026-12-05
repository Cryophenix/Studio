import { Color } from 'three';
import note from './frost-walls.json';
import { insertAfter } from '../../render/kit.js';

const ID = 'fx_frost_walls_';
const NUMS = ['amount', 'coat', 'baseHeight', 'baseAmount', 'streaks', 'streakLength', 'cavity', 'cavityLow', 'grain', 'opacity', 'roughness', 'farLift', 'farStart', 'farEnd'];
const SKIPPED_ROLES = ['look', 'glass', 'panes', 'water'];
const BARE_LAYERS = ['glass', 'panes', 'clear', 'windows', 'water', 'crowd'];
const DIM = 'gl_FragColor = vec4(0.06, 0.06, 0.06, 1.0);';
const STONE_REGIONS = ['marble', 'stone', 'plaster', 'lapis'];
const skipped = ({ layer, region, living, roles = [] }) => Boolean(living) || roles.some((role) => SKIPPED_ROLES.includes(role)) || BARE_LAYERS.includes(layer) || Boolean(layer?.startsWith('fx:')) || Boolean(region && !STONE_REGIONS.includes(region));

const PATTERN = `
float P_pattern(vec2 q, float dB, float px) {
  float n1 = fxGradientFbm(q / vec2(0.9, 0.6), P_OCTAVES);
  float n2 = fxGradientNoise(q / vec2(0.25, 0.18) + 5.3);
  float base = P_baseAmount * exp(-pow(max(dB, 0.0) / (P_baseHeight * (0.35 + 1.3 * n1)), 1.5));
  float colS = fxGradientNoise(vec2(q.x / 0.05, 0.5)) * fxGradientNoise(vec2(q.x / 0.14 + 2.0, 1.5));
  float lenS = P_streakLength * (0.25 + 1.5 * fxGradientNoise(vec2(q.x / 0.23, 7.0)));
  float hang = 0.4 * exp(-max(dB, 0.0) / (lenS * 0.5));
  float kS = fxUnresolved(0.05, px);
  float fine = fxGradientNoise(q / P_grain);
  #ifdef P_HQ
    float streak = P_streaks * hang * mix(smoothstep(0.2, 0.45, colS) * (0.6 + 0.4 * fxGradientNoise(q / vec2(0.04, 0.5))), 0.25, kS);
    float fine2 = fxGradientNoise(q / (P_grain * 2.7) + 3.3);
  #else
    float streak = P_streaks * hang * mix(smoothstep(0.2, 0.45, colS), 0.25, kS);
    float fine2 = fine;
  #endif
  float crystal = mix(smoothstep(0.35, 0.75, 0.6 * fine + 0.4 * fine2), 0.5, fxUnresolved(P_grain, px));
  float bloom = clamp(base, 0.0, 1.2);
  float coat = P_coat * smoothstep(0.3, 0.75, n1) * (0.4 + 0.9 * crystal);
  return bloom * (0.35 + 0.9 * crystal) * (0.6 + 0.8 * n2) + streak + coat;
}
`;

const MASK = `
float P_mask = 0.0;
{
  vec3 gN = fxFaceNormal;
  vec3 pN = fxShadedNormal();
  float side = (1.0 - smoothstep(0.35, 0.6, abs(gN.y))) * smoothstep(0.12, 0.2, roughnessFactor) * (1.0 - step(0.5, metalnessFactor));
  #ifdef P_INDOORS
    side *= 1.0 - step(0.5, P_inside);
  #endif
  if (side > 0.0) {
    float px = max(length(fxWorldWidth), 1e-4);
    float dB = fxWorld.y - P_floor;
    float wx = gN.z * gN.z;
    float wz = gN.x * gN.x;
    float f = 0.0;
    if (wx > 0.02) f += wx * P_pattern(vec2(fxWorld.x, fxWorld.y), dB, px);
    if (wz > 0.02) f += wz * P_pattern(vec2(fxWorld.z + 31.7, fxWorld.y), dB, px);
    f /= max(wx + wz, 1e-3);
    float cav = P_cavity * smoothstep(P_cavityLow, P_cavityLow * 3.0, 1.0 - dot(pN, gN));
    float far = 1.0 + P_farLift * smoothstep(P_farStart, P_farEnd, length(vViewPosition));
    f = clamp(P_amount * far * (f + cav * 0.6), 0.0, 1.0) * side;
    P_mask = f;
    diffuseColor.rgb = mix(diffuseColor.rgb, P_frostColor, f * P_opacity);
    roughnessFactor = mix(roughnessFactor, P_roughness, f * P_opacity);
    normal = normalize(mix(normal, nonPerturbedNormal, f * 0.5));
  }
}`;

const P = (s) => s.replace(/P_/g, ID);

export default {
  uses: ['world', 'worldWidth', 'faceNormal', 'shadedNormal', 'gradientNoise'],
  key: (params, facts) => (skipped(facts) ? null : `q${params.quality ? 1 : 0}${facts.indoors ? 'i' : ''}`),
  patch(shader, params, options) {
    const { show } = options;
    if (skipped(options)) {
      if (show) shader.fragmentShader = insertAfter(shader.fragmentShader, 'opaque_fragment', DIM);
      return;
    }
    for (const name of NUMS) shader.uniforms[ID + name] = { value: params[name] };
    if (options.place?.ground !== undefined) shader.uniforms[ID + 'floor'] = { value: options.place.ground };
    shader.uniforms[ID + 'frostColor'] = { value: new Color(note.color) };
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'common', P(`
${params.quality ? '#define P_HQ' : ''}
#define P_OCTAVES ${params.quality ? 3 : 1}
${NUMS.map((name) => `uniform float P_${name};`).join('\n')}
uniform vec3 P_frostColor;
uniform float P_floor;
${PATTERN}`));
    if (options.indoors) {
      shader.vertexShader = insertAfter(insertAfter(shader.vertexShader, 'common', P('#ifndef INDOORS_ATTRIBUTE\n#define INDOORS_ATTRIBUTE\nattribute float indoors;\n#endif\nvarying float P_inside;')), 'begin_vertex', P('P_inside = indoors;'));
      shader.fragmentShader = insertAfter(shader.fragmentShader, 'common', P('#define P_INDOORS\nvarying float P_inside;'));
    }
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'normal_fragment_maps', P(MASK));
    if (show) shader.fragmentShader = insertAfter(shader.fragmentShader, 'opaque_fragment', P('gl_FragColor = vec4(pow(vec3(P_mask), vec3(2.2)), 1.0);'));
  },
};
