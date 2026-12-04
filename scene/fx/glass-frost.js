import { Color } from 'three';
import { after } from '../../render/kit.js';
import { SUN_DIRECTION } from '../sunlight.js';

const ID = 'fx_glass_frost_';

const COMMON = (level) => `
uniform vec3 ${ID}colour;
uniform float ${ID}width;
uniform float ${ID}amount;
uniform float ${ID}feather;
uniform vec3 ${ID}haze;
uniform float ${ID}veil;
uniform float ${ID}grazing;
uniform vec3 ${ID}sun;
uniform float ${ID}glow;
#define ${ID}LEVEL ${level}`;

const FROST = `
float ${ID}soft = fwidth(glassEdge);
vec3 ${ID}through = glassWorldOf(-glassEye);
float ${ID}reach = ${ID}width;
#if ${ID}LEVEL > 1
float ${ID}fronds = fxGradientFbm(vec2(dot(glassAt, vec3(0.8, 0.35, -0.48)), dot(glassAt, vec3(-0.3, 0.9, 0.31))) / ${ID}feather, 4);
${ID}reach *= 0.35 + 1.5 * ${ID}fronds * ${ID}fronds;
#endif
float ${ID}band = glassPane * smoothstep(1.0 - ${ID}reach - ${ID}soft, 1.0 - ${ID}reach * 0.25, glassEdge) * ${ID}amount;
vec3 ${ID}behind = skyOf(${ID}through);
float ${ID}irradiance = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.3, 0.59, 0.11)) / max(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)), 0.02);
vec3 ${ID}lit = ${ID}colour * max(${ID}irradiance * 0.6, dot(${ID}behind, vec3(0.3, 0.59, 0.11)) * 0.85);
float ${ID}inside = glassFromOutside() ? 0.0 : 1.0;
float ${ID}mist = ${ID}inside * glassPane * mix(${ID}veil, ${ID}veil * ${ID}grazing, pow(1.0 - glassFacing, 2.0));
vec3 ${ID}mistLit = ${ID}haze * dot(${ID}behind, vec3(0.3, 0.59, 0.11));
#if ${ID}LEVEL > 1
${ID}mist *= 1.0 + 0.8 * smoothstep(0.4, 1.0, glassEdge);
${ID}mistLit += ${ID}haze * ${ID}glow * pow(max(dot(normalize(${ID}through), ${ID}sun), 0.0), 6.0);
#endif
gl_FragColor.rgb = mix(gl_FragColor.rgb, ${ID}mistLit, ${ID}mist);
gl_FragColor.a = mix(gl_FragColor.a, 1.0, ${ID}mist);
gl_FragColor.rgb = mix(gl_FragColor.rgb, ${ID}lit, ${ID}band);
gl_FragColor.a = mix(gl_FragColor.a, 1.0, ${ID}band * 0.9);`;

const MASK = `
gl_FragColor = vec4(${ID}band, ${ID}mist, 0.0, 1.0);`;

const DIM = `
gl_FragColor = vec4(vec3(dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11)) * 0.25), 1.0);`;

const frosts = (facts) => facts.roles?.includes('glass') && facts.paneEdge;

export default {
  uses: ['gradientNoise'],
  key: (params, facts) => (frosts(facts) ? `l${Math.round(params.level)}` : null),
  patch(shader, params, facts) {
    if (!frosts(facts)) {
      if (facts.show) shader.fragmentShader = shader.fragmentShader.replace(...after('opaque_fragment', DIM));
      return;
    }
    const U = shader.uniforms;
    U[`${ID}colour`] = { value: new Color(params.colour) };
    U[`${ID}width`] = { value: params.width };
    U[`${ID}amount`] = { value: params.amount };
    U[`${ID}feather`] = { value: params.feather };
    U[`${ID}haze`] = { value: new Color(params.hazeColour) };
    U[`${ID}veil`] = { value: params.veil };
    U[`${ID}grazing`] = { value: params.grazing };
    U[`${ID}sun`] = { value: SUN_DIRECTION.clone() };
    U[`${ID}glow`] = { value: params.glow };
    shader.fragmentShader = shader.fragmentShader
      .replace(...after('common', COMMON(Math.round(params.level))))
      .replace(...after('opaque_fragment', `${FROST}${facts.show ? MASK : ''}`));
  },
};
