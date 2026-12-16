import { after, patched } from '../../render/kit.js';

const ID = 'fx_gold_leaf_';
const GILT_LAYERS = ['glass', 'clear', 'windows'];
const TRIM_LAYER = 'gilt';

const HEAD = `
uniform float ${ID}leaf;
uniform float ${ID}tilt;
uniform float ${ID}rough;
uniform float ${ID}roughSpread;
uniform float ${ID}toneSpread;
uniform float ${ID}seams;
uniform float ${ID}warm;
uniform float ${ID}contrast;
uniform float ${ID}keepPaint;
uniform float ${ID}vary;
uniform float ${ID}fade;
uniform vec3 ${ID}gold;
float ${ID}goldness(vec3 c) {
  float r = max(c.r, 1e-4);
  float warm = smoothstep(0.45, 0.7, (c.r - c.b) / r);
  float yellow = smoothstep(0.3, 0.45, c.g / r) * (1.0 - smoothstep(0.85, 0.97, c.g / r));
  return warm * yellow * smoothstep(0.04, 0.12, c.r);
}`;

const COLOUR = (mask, keep) => `
float ${ID}mask = ${mask};
vec3 ${ID}N = normalize(fxWorldNormal);
vec3 ${ID}T; vec3 ${ID}B;
vec2 ${ID}p;
{
  vec3 an = abs(${ID}N);
  bool level = an.y > an.x && an.y > an.z, across = an.x > an.z;
  ${ID}T = level || !across ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
  ${ID}p = level ? fxWorld.xz : across ? fxWorld.zy : fxWorld.xy;
  ${ID}T = normalize(${ID}T - ${ID}N * dot(${ID}T, ${ID}N));
  ${ID}B = cross(${ID}N, ${ID}T);
  ${ID}p /= ${ID}leaf;
}
float ${ID}row = floor(${ID}p.y);
vec2 ${ID}q = vec2(${ID}p.x + fxHash(vec2(${ID}row, 3.0)), ${ID}p.y);
vec2 ${ID}cell = floor(${ID}q);
vec2 ${ID}f = fract(${ID}q);
float ${ID}h1 = fxHash(${ID}cell + 0.5);
float ${ID}h2 = fxHash(${ID}cell + 7.5);
float ${ID}h3 = fxHash(${ID}cell + 13.5);
float ${ID}px = max(fwidth(${ID}q.x), fwidth(${ID}q.y));
float ${ID}v = ${ID}vary * mix(1.0, 1.0 - smoothstep(0.15, 0.5, ${ID}px), ${ID}fade);
float ${ID}edge;
{
  vec2 e = min(${ID}f, 1.0 - ${ID}f);
  float seam = 1.0 - smoothstep(0.0, 0.035 + ${ID}px, min(e.x, e.y));
  ${ID}edge = seam * (1.0 - smoothstep(0.2, 0.6, ${ID}px)) * ${ID}seams;
}
if (${ID}mask > 0.0) {
  float tone = 1.0 + (${ID}h1 - 0.5) * 2.0 * ${ID}toneSpread * ${ID}v;
  vec3 g = ${ID}gold * tone;
  g = mix(g, g * vec3(1.0, 0.93, 0.85), ${ID}h3 * 0.6 * ${ID}v);
  float paint = clamp(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / max(dot(${ID}gold, vec3(0.2126, 0.7152, 0.0722)) * 0.55, 1e-3), 0.35, 1.25);
  g *= mix(1.0, paint, ${keep});
  diffuseColor.rgb = mix(diffuseColor.rgb, g * (1.0 - 0.25 * ${ID}edge * ${ID}v), ${ID}mask);
  roughnessFactor = mix(roughnessFactor, clamp(${ID}rough * (1.0 + (${ID}h2 - 0.5) * 2.0 * ${ID}roughSpread * ${ID}v) + 0.25 * ${ID}edge * ${ID}v, 0.03, 1.0), ${ID}mask);
}`;

const NORMAL = `
if (${ID}mask > 0.0) {
  metalnessFactor = mix(metalnessFactor, 1.0, ${ID}mask);
  vec3 nW = transformNormalByInverseViewMatrix(normal, viewMatrix);
  vec2 tl = (vec2(${ID}h2, ${ID}h3) - 0.5) * 2.0 * ${ID}tilt * ${ID}v * ${ID}mask;
  tl *= 1.0 - smoothstep(0.15, 0.5, ${ID}px);
  nW = normalize(nW + ${ID}T * tl.x + ${ID}B * tl.y);
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`;

const LIGHT = `
vec3 ${ID}r = reflect(-normalize(cameraPosition - fxWorld), transformNormalByInverseViewMatrix(normal, viewMatrix));
float ${ID}rWidth = fwidth(${ID}r.y);
if (${ID}mask > 0.0) {
  vec3 r = ${ID}r;
  float lum = dot(reflectedLight.indirectSpecular, vec3(0.2126, 0.7152, 0.0722));
  vec3 hue = ${ID}gold / max(dot(${ID}gold, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
  float px = ${ID}rWidth + 0.01;
  float up = smoothstep(-0.02 - px, 0.04 + px, r.y);
  float sky = mix(1.45, 1.0, smoothstep(0.05, 0.6, r.y));
  float low = mix(0.62, 0.45, smoothstep(-0.05, -0.6, r.y));
  float shape = mix(mix(1.0, low, ${ID}contrast), mix(1.0, sky, ${ID}contrast), up);
  vec3 warmSpec = lum * shape * mix(hue * vec3(0.9, 0.6, 0.28), mix(hue, vec3(1.3, 1.12, 0.7), 0.18 * up), up);
  reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, warmSpec, ${ID}warm * ${ID}mask);
}`;

const MASK = `
{
  vec3 c = vec3(0.35 + 0.5 * ${ID}h1, 0.3 + 0.4 * ${ID}h2, 0.2 + 0.3 * ${ID}h3);
  vec3 dim = vec3(dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11)) * 0.25);
  gl_FragColor = vec4(mix(dim, mix(c, vec3(0.05), ${ID}edge), ${ID}mask), 1.0);
}`;

const DIM = `
gl_FragColor = vec4(vec3(dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11)) * 0.25), 1.0);`;

const UNGILDED_LOOKS = new Set(['bronze']);
function maskOf(params, { layer, model, look, gilt, region }) {
  if (layer === TRIM_LAYER) return 'trim';
  if (GILT_LAYERS.includes(layer)) return 'gilt';
  if (region) return region === 'gilt' ? 'region' : null;
  return model && params.models > 0 && gilt !== false && !UNGILDED_LOOKS.has(look) ? 'model' : null;
}
const MASKS = { trim: ['1.0', '0.0'], gilt: ['1.0 - glassPane', '0.0'], region: ['1.0', '0.0'], model: [`${ID}goldness(diffuseColor.rgb)`, `${ID}keepPaint`] };

export default {
  uses: ['world', 'worldNormal', 'valueNoise'],
  key: maskOf,
  patch(shader, params, options = {}) {
    const kind = maskOf(params, options);
    if (!kind) {
      if (options.show) shader.fragmentShader = patched(shader.fragmentShader, after('opaque_fragment', DIM));
      return;
    }
    const U = shader.uniforms;
    U[ID + 'leaf'] = { value: params.leafSize };
    U[ID + 'tilt'] = { value: params.tilt };
    U[ID + 'rough'] = { value: params.roughness };
    U[ID + 'roughSpread'] = { value: params.roughnessSpread };
    U[ID + 'toneSpread'] = { value: params.toneSpread };
    U[ID + 'seams'] = { value: params.seams };
    U[ID + 'warm'] = { value: params.warmReflection };
    U[ID + 'contrast'] = { value: params.contrast };
    U[ID + 'keepPaint'] = { value: params.keepPaint };
    U[ID + 'vary'] = { value: kind === 'gilt' || kind === 'trim' ? params.trimLeaves : params.modelLeaves };
    U[ID + 'fade'] = { value: params.fade };
    U[ID + 'gold'] = { value: { x: params.goldRed, y: params.goldGreen, z: params.goldBlue, isVector3: true } };
    shader.fragmentShader = patched(shader.fragmentShader,
      after('common', HEAD),
      after('roughnessmap_fragment', COLOUR(...MASKS[kind])),
      after('normal_fragment_maps', NORMAL),
      after('lights_fragment_end', LIGHT),
      after('opaque_fragment', options.show ? MASK : ''));
  },
};
