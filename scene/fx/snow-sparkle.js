import { insertAfter } from '../../render/kit.js';

const ID = 'fx_snow_sparkle_';

export default {
  uses: ['world', 'worldWidth', 'hash3'],
  key: (params, facts = {}) => `${params.twoLevels ? '2' : '1'}${facts.indoors ? 'i' : ''}`,
  patch(shader, params, options = {}) {
    const P = (s) => s.replace(/P_/g, ID);
    for (const k of ['intensity', 'density', 'cell', 'cellPixels', 'dotSize', 'aperture', 'spread', 'whiteLow', 'whiteHigh', 'sideWeight', 'fadeStart', 'fadeEnd', 'shade']) {
      shader.uniforms[ID + k] = { value: params[k] };
    }
    const twoLevels = !!params.twoLevels;
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'common', P(`
${twoLevels ? '#define P_TWO_LEVELS' : ''}
uniform float P_intensity;
uniform float P_density;
uniform float P_cell;
uniform float P_cellPixels;
uniform float P_dotSize;
uniform float P_aperture;
uniform float P_spread;
uniform float P_whiteLow;
uniform float P_whiteHigh;
uniform float P_sideWeight;
uniform float P_fadeStart;
uniform float P_fadeEnd;
uniform float P_shade;
float P_level(vec3 wp, float cs, float lvl, vec3 n, vec3 h) {
  vec3 g = wp / cs;
  vec3 id = floor(g);
  vec3 r = fxHash33(id + lvl * 37.17);
  if (r.x > P_density) return 0.0;
  float size = P_dotSize * (0.55 + 0.9 * r.y);
  vec3 r2 = fxHash33(id * 1.37 + 11.3 + lvl);
  vec3 centre = id + 0.5 + (r2 - 0.5) * max(1.0 - 2.0 * size, 0.0);
  float d = length(g - centre);
  float shape = 1.0 - smoothstep(size * 0.35, size, d);
  if (shape <= 0.0) return 0.0;
  vec3 r3 = fxHash33(id * 2.11 + 5.7 + lvl) * 2.0 - 1.0;
  vec3 fn = normalize(n + P_spread * r3);
  float glint = smoothstep(1.0 - P_aperture, 1.0 - P_aperture * 0.15, dot(fn, h));
  return shape * glint * (0.6 + 0.8 * r.z);
}
`));
    if (options.indoors) {
      shader.vertexShader = insertAfter(insertAfter(shader.vertexShader, 'common', P('#ifndef INDOORS_ATTRIBUTE\n#define INDOORS_ATTRIBUTE\nattribute float indoors;\n#endif\nvarying float P_inside;')), 'begin_vertex', P('P_inside = indoors;'));
      shader.fragmentShader = insertAfter(shader.fragmentShader, 'common', P('#define P_INDOORS\nvarying float P_inside;'));
    }
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'lights_fragment_end', P(`
float P_glint = 0.0;
float P_maskV = 0.0;
#if NUM_DIR_LIGHTS > 0
{
  vec3 Lv = directionalLights[0].direction;
  vec3 nw = transformNormalByInverseViewMatrix(geometryNormal, viewMatrix);
  vec3 lw = transformDirectionByInverseViewMatrix(Lv, viewMatrix);
  vec3 vw = transformDirectionByInverseViewMatrix(geometryViewDir, viewMatrix);
  vec3 hw = normalize(lw + vw);
  float dotNL = saturate(dot(geometryNormal, Lv));
  float lumC = dot(directionalLights[0].color, vec3(0.2126, 0.7152, 0.0722));
  float expect = dot(material.diffuseContribution,vec3(0.2126, 0.7152, 0.0722)) * RECIPROCAL_PI * dotNL * lumC;
  float got = dot(reflectedLight.directDiffuse, vec3(0.2126, 0.7152, 0.0722));
  float sunlit = expect > 1e-5 ? clamp(got / expect, 0.0, 1.0) : 0.0;
  float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float sat = (max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b) - min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b)) / max(lum, 1e-3);
  float white = smoothstep(P_whiteLow, P_whiteHigh, lum) * (1.0 - smoothstep(0.12, 0.3, sat));
  float upw = mix(P_sideWeight, 1.0, smoothstep(0.25, 0.85, nw.y));
  P_maskV = white * upw;
  #ifdef P_INDOORS
    P_maskV *= 1.0 - step(0.5, P_inside);
  #endif
  float dist = length(vViewPosition);
  float fade = 1.0 - smoothstep(P_fadeStart, P_fadeEnd, dist);
  if (P_maskV * fade > 0.001) {
    float px = max(length(fxWorldWidth), 1e-5);
    float lod = log2(max(px * P_cellPixels / P_cell, 1.0));
    float l0 = floor(lod);
    float fl = lod - l0;
    float cs0 = P_cell * exp2(l0);
    float g = P_level(fxWorld, cs0, l0, nw, hw);
    #ifdef P_TWO_LEVELS
      float g1 = P_level(fxWorld, cs0 * 2.0, l0 + 1.0, nw, hw);
      g = mix(g, g1, fl);
    #else
      g *= 1.0 - fl * 0.5;
    #endif
    float light = mix(P_shade, 1.0, sunlit) * dotNL;
    P_glint = g * P_maskV * fade * light;
    reflectedLight.directSpecular += P_glint * P_intensity * directionalLights[0].color;
  }
}
#endif
`));
    if (options.show) {
      shader.fragmentShader = insertAfter(shader.fragmentShader, 'opaque_fragment', P(`
gl_FragColor = vec4(pow(vec3(P_maskV * 0.3) + vec3(1.0, 0.85, 0.3) * min(P_glint * 3.0, 1.0), vec3(2.2)), 1.0);
`));
    }
  }
};