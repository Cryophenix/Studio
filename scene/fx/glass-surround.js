import { Color } from 'three';
import { after } from '../../render/kit.js';
import { SUN_DIRECTION } from '../sunlight.js';
import { GLASS_PROBES } from '../glassprobes.js';

const ID = 'fx_glass_surround_';

const PROBES = `
uniform samplerCube glassProbeA;
uniform samplerCube glassProbeB;
uniform vec4 glassProbeAtA;
uniform vec4 glassProbeAtB;
uniform vec2 glassProbeOn;
uniform float ${ID}proxy;
vec3 ${ID}probe(samplerCube cube, vec4 at, vec3 from, vec3 d) {
  vec3 o = from - at.xyz;
  float r = at.w * ${ID}proxy + 12.0;
  float b = dot(o, d), c = dot(o, o) - r * r;
  return texture(cube, o + d * (-b + sqrt(max(b * b - c, 0.0)))).rgb;
}`;

const COMMON = (level) => `
#define GLASS_AROUND
uniform vec3 ${ID}stone;
uniform vec3 ${ID}facade;
uniform vec3 ${ID}window;
uniform vec3 ${ID}roof;
uniform vec3 ${ID}sun;
uniform float ${ID}light;
uniform float ${ID}shade;
uniform float ${ID}height;
uniform float ${ID}haze;
${level > 1 ? PROBES : ''}
float ${ID}hash(float x) { return fract(sin(x * 91.3458) * 47453.5453); }
vec3 ${ID}ring(vec3 d, vec3 at, vec3 sky) {
  vec2 seat = floor(at.xz / 40.0);
  float seed = fract(sin(dot(seat, vec2(12.9898, 78.233))) * 43758.5453);
  float around = (atan(d.x, -d.z) / 6.2831853 + 0.5) * 13.0 + seed * 7.0;
  float block = floor(around);
  float top = ${ID}height * (0.35 + 0.9 * ${ID}hash(block + seed * 13.0));
  vec3 facing = normalize(vec3(-d.x, 0.0, -d.z) + 1e-5);
  float sunlit = ${ID}shade + ${ID}light * max(dot(facing, ${ID}sun), 0.0);
  float bay = fract(around * (3.0 + floor(${ID}hash(block * 3.1) * 4.0)));
  float storey = fract(d.y / max(top, 1e-3) * (2.0 + floor(${ID}hash(block * 5.7) * 3.0)));
  float opening = step(0.3, bay) * step(bay, 0.7) * step(0.22, storey) * step(storey, 0.78);
  vec3 wall = mix(${ID}facade, ${ID}window, opening) * sunlit;
  wall = mix(wall, ${ID}roof * sunlit, step(top * 0.9, d.y));
  vec3 ground = ${ID}stone * (${ID}shade + ${ID}light * max(${ID}sun.y, 0.0)) * (0.82 + 0.18 * step(0.5, fract(at.x * 0.37 + d.x * 3.0)));
  vec3 near = d.y < -0.015 ? ground : wall;
  vec3 seen = mix(near, sky, ${ID}haze * (1.0 - smoothstep(0.0, 0.5, abs(d.y))));
  return d.y < top ? seen : sky;
}
vec3 glassAround(vec3 d, vec3 at, vec3 sky) {
  vec3 ring = ${ID}ring(d, at, sky);
#if ${level} > 1
  vec3 a = ${ID}probe(glassProbeA, glassProbeAtA, at, d);
  vec3 b = ${ID}probe(glassProbeB, glassProbeAtB, at, d);
  float da = glassProbeOn.x > 0.5 ? length(at - glassProbeAtA.xyz) / glassProbeAtA.w : 1e9;
  float db = glassProbeOn.y > 0.5 ? length(at - glassProbeAtB.xyz) / glassProbeAtB.w : 1e9;
  vec3 caught = da <= db ? a : b;
  float trusted = (1.0 - smoothstep(1.6, 2.4, min(da, db))) * smoothstep(-0.06, 0.04, d.y);
  return mix(ring, caught, trusted);
#else
  return ring;
#endif
}`;

const MASK = `
gl_FragColor = vec4(glassAround(glassBounce, glassAt, vec3(0.0)) * glassPane, 1.0);`;

const DIM = `
gl_FragColor = vec4(vec3(dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11)) * 0.25), 1.0);`;

const reflects = (facts) => facts.roles?.includes('glass');
const levelOf = (params) => (params.level > 1.5 ? 2 : 1);

export default {
  uses: [],
  key: (params, facts) => (reflects(facts) ? `l${levelOf(params)}` : null),
  patch(shader, params, facts) {
    if (!reflects(facts)) {
      if (facts.show) shader.fragmentShader = shader.fragmentShader.replace(...after('opaque_fragment', DIM));
      return;
    }
    const U = shader.uniforms, level = levelOf(params);
    U[`${ID}stone`] = { value: new Color(params.stone) };
    U[`${ID}facade`] = { value: new Color(params.facade) };
    U[`${ID}window`] = { value: new Color(params.window) };
    U[`${ID}roof`] = { value: new Color(params.roof) };
    U[`${ID}sun`] = { value: SUN_DIRECTION.clone() };
    U[`${ID}light`] = { value: params.light };
    U[`${ID}shade`] = { value: params.shade };
    U[`${ID}height`] = { value: params.height };
    U[`${ID}haze`] = { value: params.haze };
    if (level > 1) {
      Object.assign(U, GLASS_PROBES);
      U[`${ID}proxy`] = { value: params.proxy };
    }
    shader.fragmentShader = shader.fragmentShader
      .replace(...after('common', COMMON(level)))
      .replace(...after('opaque_fragment', facts.show ? MASK : ''));
  },
};
