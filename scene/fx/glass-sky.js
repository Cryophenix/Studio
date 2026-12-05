import { after, patched } from '../../render/kit.js';
import { SKY_MAP, SKY_MAP_GLSL } from '../skymap.js';

const READERS = ['glass', 'panes', 'look'];

const COMMON = `
#define SKY_MAPPED
${SKY_MAP_GLSL}
vec3 skyOf(vec3 worldDirection) { return skyMapped(worldDirection, skyFlat(worldDirection)); }`;

const MASK = `
gl_FragColor = vec4(glassSky * glassPane, 1.0);`;

const DIM = `
gl_FragColor = vec4(vec3(dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11)) * 0.25), 1.0);`;

const reads = (facts) => facts.roles?.some((role) => READERS.includes(role));

export default {
  uses: [],
  key: (params, facts) => (reads(facts) ? 'sky' : null),
  patch(shader, params, facts) {
    if (!reads(facts)) {
      if (facts.show) shader.fragmentShader = patched(shader.fragmentShader, after('opaque_fragment', DIM));
      return;
    }
    Object.assign(shader.uniforms, SKY_MAP);
    shader.fragmentShader = patched(shader.fragmentShader, after('common', COMMON));
    if (facts.show) shader.fragmentShader = patched(shader.fragmentShader, after('opaque_fragment', facts.roles.includes('glass') ? MASK : DIM));
  },
};
