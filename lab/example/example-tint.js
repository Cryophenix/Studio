const ID = 'fx_example_tint_';
const after = (code, chunk, added) => code.replace(`#include <${chunk}>`, `#include <${chunk}>\n${added}`);

export default {
  uses: ['worldNormal'],
  key: () => '',
  patch(shader, params, options = {}) {
    shader.uniforms[`${ID}colour`] = { value: [0, 0, 0].map((_, i) => parseInt(params.colour.slice(1 + i * 2, 3 + i * 2), 16) / 255) };
    shader.uniforms[`${ID}strength`] = { value: params.strength };
    shader.uniforms[`${ID}facing`] = { value: params.facing };
    shader.fragmentShader = after(shader.fragmentShader, 'common', `uniform vec3 ${ID}colour;\nuniform float ${ID}strength;\nuniform float ${ID}facing;\nfloat ${ID}mask = 0.0;`);
    shader.fragmentShader = after(shader.fragmentShader, 'color_fragment', `${ID}mask = smoothstep(${ID}facing, 1.0, normalize(fxWorldNormal).y) * ${ID}strength;\ndiffuseColor.rgb = mix(diffuseColor.rgb, ${ID}colour, ${ID}mask);`);
    if (options.show) shader.fragmentShader = after(shader.fragmentShader, 'opaque_fragment', `gl_FragColor = vec4(vec3(${ID}mask), 1.0);`);
  },
};
