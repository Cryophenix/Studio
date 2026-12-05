import { Color, Vector4 } from 'three';
import { insertAfter } from '../../engine/render/kit.js';

const ID = 'fx_doorway_tint_';
let doors = [];

const head = (count) => `
uniform vec4 ${ID}doors[${count}];
uniform vec3 ${ID}colour;
uniform float ${ID}reach;
uniform float ${ID}strength;
float ${ID}near = 0.0;`;

const COLOUR = (count) => `
for (int i = 0; i < ${count}; i++) {
  vec4 door = ${ID}doors[i];
  float across = max(length(fxWorld.xz - door.xy) - door.z * 0.5, 0.0);
  float above = max(fxWorld.y - door.w, 0.0);
  ${ID}near = max(${ID}near, 1.0 - smoothstep(0.0, ${ID}reach, length(vec2(across, above))));
}
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * ${ID}colour * 2.0, ${ID}near * ${ID}strength);`;

const SHOW = `gl_FragColor = vec4(vec3(${ID}near), 1.0);`;

export default {
  uses: ['world'],
  load(params, { data }) {
    doors = data('doorways').flatMap(({ value }) => value);
  },
  key: () => (doors.length ? `doors${doors.length}` : null),
  patch(shader, params, options = {}) {
    if (!doors.length) return;
    shader.uniforms[`${ID}doors`] = { value: doors.map(({ at: [x, y], width, height }) => new Vector4(x, y, width, height)) };
    shader.uniforms[`${ID}colour`] = { value: new Color(params.colour) };
    shader.uniforms[`${ID}reach`] = { value: params.reach };
    shader.uniforms[`${ID}strength`] = { value: params.strength };
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'common', head(doors.length));
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'color_fragment', COLOUR(doors.length));
    if (options.show) shader.fragmentShader = insertAfter(shader.fragmentShader, 'opaque_fragment', SHOW);
  },
};
