import { after } from '../../render/kit.js';

const ID = 'fx_pane_tilt_';

const VERTEX_COMMON = `
attribute vec2 paneTilt;
varying vec2 ${ID}tilt;`;

const VERTEX_BEGIN = `
${ID}tilt = paneTilt;`;

const COMMON = (level) => `
varying vec2 ${ID}tilt;
uniform float ${ID}angle;
uniform float ${ID}pillow;
#define ${ID}LEVEL ${level}`;

const NORMAL = `
{
  vec3 ${ID}up = abs(normal.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 ${ID}across = normalize(cross(${ID}up, normal));
  vec3 ${ID}along = cross(normal, ${ID}across);
  vec2 ${ID}by = ${ID}tilt * ${ID}angle;
  vec3 ${ID}tilted = normal + ${ID}across * ${ID}by.x + ${ID}along * ${ID}by.y;
  #if ${ID}LEVEL > 1
  vec3 ${ID}dx = dFdx(vViewPosition), ${ID}dy = dFdy(vViewPosition);
  float ${ID}ex = dFdx(glassEdge), ${ID}ey = dFdy(glassEdge);
  vec3 ${ID}face = normalize(cross(${ID}dx, ${ID}dy));
  float ${ID}det = dot(${ID}dx, cross(${ID}dy, ${ID}face));
  vec3 ${ID}out = (cross(${ID}dy, ${ID}face) * ${ID}ex + cross(${ID}face, ${ID}dx) * ${ID}ey) / (abs(${ID}det) > 1e-12 ? ${ID}det : 1e-12);
  float ${ID}outLength = length(${ID}out);
  ${ID}out = ${ID}outLength > 1e-4 ? ${ID}out / ${ID}outLength : vec3(0.0);
  ${ID}tilted -= ${ID}out * ${ID}pillow * glassEdge * glassEdge;
  #endif
  normal = mix(normal, normalize(${ID}tilted), glassPane);
}`;

const MASK = `
gl_FragColor = vec4(normal * 0.5 + 0.5, 1.0);`;

const DIM = `
gl_FragColor = vec4(vec3(dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11)) * 0.25), 1.0);`;

const tilts = (facts) => facts.roles?.includes('glass') && facts.paneTilt;
const levelOf = (params, facts) => (params.level > 1.5 && facts.paneEdge ? 2 : 1);

export default {
  uses: [],
  key: (params, facts) => (tilts(facts) ? `l${levelOf(params, facts)}` : null),
  patch(shader, params, facts) {
    if (!tilts(facts)) {
      if (facts.show) shader.fragmentShader = shader.fragmentShader.replace(...after('opaque_fragment', DIM));
      return;
    }
    shader.uniforms[`${ID}angle`] = { value: Math.tan((params.angle * Math.PI) / 180) };
    shader.uniforms[`${ID}pillow`] = { value: Math.tan((params.pillow * Math.PI) / 180) };
    shader.vertexShader = shader.vertexShader.replace(...after('common', VERTEX_COMMON)).replace(...after('begin_vertex', VERTEX_BEGIN));
    shader.fragmentShader = shader.fragmentShader
      .replace(...after('common', COMMON(levelOf(params, facts))))
      .replace(...after('normal_fragment_maps', NORMAL))
      .replace(...after('opaque_fragment', facts.show ? MASK : ''));
  },
};
