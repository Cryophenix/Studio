import { after } from '../../render/kit.js';

const HEAD = `
uniform float fx_debug_normals_strength;`;

const SEEN = `
vec3 fx_debug_normals_world = normalize((vec4(normal, 0.0) * viewMatrix).xyz) * 0.5 + 0.5;`;

const TINT = `
gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 2.0 * fx_debug_normals_world, fx_debug_normals_strength);`;

const MASK = `
gl_FragColor = vec4(fx_debug_normals_world, 1.0);`;

export default {
  patch(shader, params, { show }) {
    shader.uniforms.fx_debug_normals_strength = { value: params.strength };
    shader.fragmentShader = shader.fragmentShader
      .replace(...after('common', HEAD))
      .replace(...after('normal_fragment_maps', SEEN))
      .replace(...after('opaque_fragment', show ? MASK : TINT));
  },
  key: () => '',
};
