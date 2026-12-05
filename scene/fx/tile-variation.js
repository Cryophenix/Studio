import { insertAfter } from '../../render/kit.js';

const ID = 'fx_tile_variation_';
const NAMES = ['cell', 'tone', 'warmth', 'shine', 'polished', 'mottle', 'wear', 'wearScale', 'walls', 'fadeStart', 'fadeEnd', 'drift', 'driftSize'];

const HEAD = `
${NAMES.map((name) => `uniform float P_${name};`).join('\n')}
vec3 P_hash = vec3(0.5);
float P_weight = 0.0;
float P_worn = 0.0;
`;

const COLOUR = `
{
  vec3 n = normalize(fxWorldNormal);
  vec3 an = abs(n);
  bool level = an.y >= max(an.x, an.z);
  vec2 p = level ? fxWorld.xz : (an.x > an.z ? fxWorld.zy : fxWorld.xy);
  P_weight = level ? 1.0 : P_walls;
  P_hash = P_SLAB;
  float mottle = (fxValueNoise(p * 3.0 / P_cell) - 0.5) * (1.0 - smoothstep(P_fadeStart, P_fadeEnd, length(vViewPosition)));
  float big = (fxValueNoise(p / P_driftSize + 3.0) - 0.5) * P_drift;
  P_worn = smoothstep(0.55, 0.85, fxValueNoise(fxWorld.xz / P_wearScale)) * P_wear * P_weight;
  float tone = 1.0 + ((P_hash.x - 0.5) * 2.0 * P_tone + mottle * 2.0 * P_mottle + big * 2.0) * P_weight;
  float warm = ((P_hash.y - 0.5) * 2.0 + big) * P_warmth * P_weight;
  diffuseColor.rgb *= tone * vec3(1.0 + warm, 1.0, 1.0 - warm) * (1.0 - 0.08 * P_worn);
}
`;

const ROUGH = `
roughnessFactor = clamp(roughnessFactor * (1.0 + (P_hash.z < P_polished ? -P_shine : (P_hash.y - 0.5) * P_shine) * P_weight) - 0.15 * P_worn, 0.04, 1.0);
`;

const SHOW = 'gl_FragColor = vec4(pow(P_hash * P_weight * (1.0 - 0.5 * P_worn), vec3(2.2)), 1.0);';

const SEED_VERTEX_HEAD = `
attribute float slabSeed;
varying float P_seed;
`;
const SEED_VERTEX = 'P_seed = slabSeed;';
const SLAB = { grid: 'fxHash32(floor(p / P_cell) + 17.0)', seed: 'fxHash32(vec2(floor(P_seed + 0.5), 17.0))', blocks: 'fxHash32(fxSlotBlock + 17.0)' };
const slabOf = (facts) => (facts.slabSeed ? 'seed' : facts.blocks ? 'blocks' : 'grid');

export default {
  uses: ['world', 'worldNormal', 'valueNoise', 'hash3'],
  key: (params, facts = {}) => (slabOf(facts) === 'grid' ? '' : slabOf(facts)),
  patch(shader, params, options = {}) {
    const P = (code) => code.replace(/P_/g, ID);
    for (const name of NAMES) shader.uniforms[ID + name] = { value: params[name] };
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'common', P(HEAD));
    if (options.slabSeed) {
      shader.vertexShader = insertAfter(shader.vertexShader, 'common', P(SEED_VERTEX_HEAD));
      shader.vertexShader = insertAfter(shader.vertexShader, 'begin_vertex', P(SEED_VERTEX));
      shader.fragmentShader = insertAfter(shader.fragmentShader, 'common', P('varying float P_seed;\n'));
    }
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'color_fragment', P(COLOUR.replace('P_SLAB', SLAB[slabOf(options)])));
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'roughnessmap_fragment', P(ROUGH));
    if (options.show) shader.fragmentShader = insertAfter(shader.fragmentShader, 'opaque_fragment', P(SHOW));
  },
};
