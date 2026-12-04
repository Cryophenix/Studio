import { Color } from 'three';
import { after } from '../../render/kit.js';
import { SUN_DIRECTION } from '../sunlight.js';

const ID = 'fx_glass_glint_';

const COMMON = (level) => `
uniform vec3 ${ID}sun;
uniform vec3 ${ID}colour;
uniform float ${ID}sharp;
uniform float ${ID}soft;
uniform float ${ID}sheen;
uniform float ${ID}sparkle;
uniform float ${ID}grain;
#define ${ID}LEVEL ${level}`;

const GLINT = `
float ${ID}toward = max(dot(glassBounce, ${ID}sun), 0.0);
float ${ID}mask = pow(${ID}toward, ${ID}sharp) + ${ID}sheen * pow(${ID}toward, ${ID}soft);
#if ${ID}LEVEL > 1
{
  vec3 ${ID}cell = floor(glassAt / ${ID}grain);
  float ${ID}seed = fxHash(${ID}cell.xz + ${ID}cell.y * vec2(7.13, 3.71));
  float ${ID}lobe = pow(${ID}toward, ${ID}soft * 0.35);
  ${ID}mask += ${ID}sparkle * step(0.985, ${ID}seed) * ${ID}lobe * (0.5 + 0.5 * fract(${ID}seed * 97.0));
}
#endif
${ID}mask *= glassPane * (0.35 + glassShare);
gl_FragColor.rgb += ${ID}colour * ${ID}mask / max(gl_FragColor.a, 0.04);`;

const MASK = `
gl_FragColor = vec4(vec3(min(${ID}mask, 1.0)), 1.0);`;

const DIM = `
gl_FragColor = vec4(vec3(dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11)) * 0.25), 1.0);`;

const glints = (facts) => facts.roles?.includes('glass');

export default {
  uses: ['valueNoise'],
  key: (params, facts) => (glints(facts) ? `l${Math.round(params.level)}` : null),
  patch(shader, params, facts) {
    if (!glints(facts)) {
      if (facts.show) shader.fragmentShader = shader.fragmentShader.replace(...after('opaque_fragment', DIM));
      return;
    }
    const U = shader.uniforms;
    U[`${ID}sun`] = { value: SUN_DIRECTION.clone() };
    U[`${ID}colour`] = { value: new Color(params.colour).multiplyScalar(params.strength) };
    U[`${ID}sharp`] = { value: params.sharp };
    U[`${ID}soft`] = { value: params.soft };
    U[`${ID}sheen`] = { value: params.sheen };
    U[`${ID}sparkle`] = { value: params.sparkle };
    U[`${ID}grain`] = { value: params.grain };
    shader.fragmentShader = shader.fragmentShader
      .replace(...after('common', COMMON(Math.round(params.level))))
      .replace(...after('opaque_fragment', `${GLINT}${facts.show ? MASK : ''}`));
  },
};
