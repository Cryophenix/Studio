import { FINISHES } from './format.js';
import { CELL_TEXELS, MATERIAL_TEXELS, MESH_TEXELS, PIECE_TEXELS } from './store.js';
import { TABLE_WIDTH } from './gl.js';
import { TURNS } from './light.js';
import { mirrorGlsl } from './mirrors.js';

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
precision highp sampler2D;
precision highp sampler3D;
precision highp sampler2DArray;
precision highp sampler2DShadow;
`;

const TABLES = (multi) => `
uniform usampler2D uDraws, uOrder;
uniform sampler2D uMeshes, uPieces;
uniform int uFirst;
${multi ? '' : 'uniform int uDraw;\n#define gl_DrawID uDraw'}
ivec2 spot(int k) { return ivec2(k % ${TABLE_WIDTH}, k / ${TABLE_WIDTH}); }
uvec2 drawn() { return texelFetch(uDraws, spot(uFirst + gl_DrawID), 0).xy; }`;

const PLACED = `
  uvec2 draw = drawn();
  int mesh = int(draw.x) * ${MESH_TEXELS}, piece = int(texelFetch(uOrder, spot(int(draw.y) + gl_InstanceID), 0).x) * ${PIECE_TEXELS};
  vec4 from = texelFetch(uMeshes, spot(mesh), 0), grain = texelFetch(uMeshes, spot(mesh + 1), 0);
  vec4 stands = texelFetch(uPieces, spot(piece), 0), grown = texelFetch(uPieces, spot(piece + 1), 0);
  float turned = -mod(stands.w, 4096.0) * ${(Math.PI * 2 / 4096).toFixed(10)}, c = cos(turned), s = sin(turned);
  vec3 local = (from.xyz + vec3(aPlace.xyz) * grain.xyz) * grown.xyz;
  vec3 world = vec3(local.x * c + local.z * s, local.y, local.z * c - local.x * s) + stands.xyz;`;

const multiDraw = (multi) => (multi ? '#extension GL_ANGLE_multi_draw : require\n' : '');
const headed = (multi) => HEAD.replace('\n', `\n${multiDraw(multi)}`);

export const surfaceVertex = ({ multi, normals }) => `${headed(multi)}
layout(location = 0) in uvec4 aPlace;
layout(location = 1) in vec2 aFacing;
layout(location = 2) in float aOpen;
layout(location = 3) in vec2 aLay;
layout(location = 4) in vec4 aColour;
${TABLES(multi)}
uniform sampler2D uMeans, uCells;
uniform mat4 uView;
uniform vec3 uLightSize;
out vec3 vWorld, vNormal, vLight;
out vec4 vTint;
out vec2 vLay;
flat out vec4 fSet, fGlow, fFigure, fMean, fWays;
flat out float fRoom;
flat out vec4 fMirror, fHigh;
flat out vec3 fEye;
void main() {
${PLACED}
  gl_Position = uView * vec4(world, 1.0);
  vWorld = world;
  vec3 n = vec3(aFacing, 1.0 - abs(aFacing.x) - abs(aFacing.y));
  float under = max(-n.z, 0.0);
  n.x += n.x >= 0.0 ? -under : under;
  n.y += n.y >= 0.0 ? -under : under;
  n /= grown.xyz;
  vNormal = normalize(vec3(n.x * c + n.z * s, n.y, n.z * c - n.x * s));
  int row = int(aPlace.w) * ${MATERIAL_TEXELS};
  vec4 paint = texelFetch(uMeans, spot(row), 0);
  fSet = texelFetch(uMeans, spot(row + 1), 0);
  fGlow = texelFetch(uMeans, spot(row + 2), 0);
  fFigure = texelFetch(uMeans, spot(row + 3), 0);
  fMean = texelFetch(uMeans, spot(row + 4), 0);
  fWays = texelFetch(uMeans, spot(row + 5), 0);
  vec3 tint = vec3(mod(grown.w, 256.0), mod(floor(grown.w / 256.0), 256.0), floor(grown.w / 65536.0)) / 255.0;
  vTint = vec4(paint.rgb * tint * pow(aColour.rgb, vec3(2.2)), aOpen);
  vec4 lay = texelFetch(uMeshes, spot(mesh + 2), 0);
  vec2 metres = lay.xy + aLay * vec2(from.w, grain.w);
  if (fWays.y > 0.0) {
    float even = pow(abs(grown.x * grown.y * grown.z), 1.0 / 3.0);
    vec2 slid = fract(sin(vec2(dot(stands.xyz, vec3(12.9898, 78.233, 37.719)), dot(stands.xyz, vec3(39.346, 11.135, 83.155)))) * 43758.5453) * 4.0;
    metres = metres * even + (fWays.y > 1.0 ? slid : vec2(slid.x, 0.0));
  }
  vLay = metres * fSet.yz;
  fFigure.w += 64.0 * floor(paint.a * 255.0 + 0.5);
  int cell = int(floor(stands.w / 4096.0)) * ${CELL_TEXELS};
  vec4 low = texelFetch(uCells, spot(cell), 0), per = texelFetch(uCells, spot(cell + 1), 0), held = texelFetch(uCells, spot(cell + 2), 0);
  vec3 size = vec3(mod(held.w, 128.0), mod(floor(held.w / 128.0), 128.0), floor(held.w / 16384.0));
  vLight = (held.xyz + clamp((world - low.xyz) * per.xyz + vNormal * 0.6, vec3(0.5), size - 0.5)) / uLightSize;
  fRoom = low.w;
  fMirror = texelFetch(uCells, spot(cell + 3), 0);
  fHigh = texelFetch(uCells, spot(cell + 4), 0);
  fEye = texelFetch(uCells, spot(cell + 5), 0).xyz;
}`;

const finishIs = (name) => `finish == ${FINISHES.indexOf(name)}`;

export const SKY_GLSL = `
vec3 skyFlat(vec3 d) {
  float up = d.y;
  vec3 sky = mix(vec3(0.6, 0.86, 1.3), vec3(0.2, 0.38, 0.95), pow(max(up, 0.0), 0.45));
  vec3 land = vec3(0.62, 0.7, 0.82);
  return mix(sky, land, smoothstep(0.02, -0.12, up));
}`;

export const SHADOW_GLSL = (soft) => `
uniform sampler2DShadow uFar;
uniform mat4 uFarSun;
uniform float uFarTexel;
uniform vec2 uKinds;
float lit(sampler2DShadow map, vec3 at, float texel) {
  ${soft ? `if (uKinds.y < 0.5) return texture(map, at);
  vec2 a = vec2(0.5, 1.5) * texel;
  return 0.25 * (texture(map, vec3(at.xy + vec2(-a.x, -a.y), at.z)) + texture(map, vec3(at.xy + vec2(a.y, -a.x), at.z)) + texture(map, vec3(at.xy + vec2(a.x, a.y), at.z)) + texture(map, vec3(at.xy + vec2(-a.y, a.x), at.z)));` : 'return texture(map, at);'}
}
float sunlit(vec3 world, vec3 n) {
  vec3 far = (uFarSun * vec4(world + n * 0.06, 1.0)).xyz * 0.5 + 0.5;
  if (any(lessThan(far, vec3(0.0))) || any(greaterThan(far, vec3(1.0)))) return 1.0;
  return lit(uFar, far, uFarTexel);
}`;

export const HAZE_GLSL = `
uniform vec4 uHaze, uHazeSun;
vec3 hazed(vec3 colour, vec3 world) {
  vec3 ray = world - uEye;
  float far = length(ray), rise = ray.y / 180.0, spread = abs(rise) > 1e-3 ? (1.0 - exp(-rise)) / rise : 1.0;
  float amount = min(1.0 - exp(-uHaze.w * far * exp(-uEye.y / 180.0) * spread), 0.55);
  return mix(colour, mix(uHaze.rgb, uHazeSun.rgb, pow(max(dot(ray / max(far, 1e-3), uSunWay), 0.0), 8.0) * 0.7), amount);
}`;

export const LIGHT_GLSL = `
uniform sampler3D uLight, uWay;
`;

export const surfaceFragment = ({ normals, soft, cut = false, glass = false, water = false, mirrors }) => `${HEAD}
in vec3 vWorld, vNormal, vLight;
in vec4 vTint;
in vec2 vLay;
flat in vec4 fSet, fGlow, fFigure, fMean, fWays;
flat in float fRoom;
flat in vec4 fMirror, fHigh;
flat in vec3 fEye;
uniform sampler2DArray uColour, uColourWide, uOrm, uOrmWide;
${normals ? 'uniform sampler2DArray uBump, uBumpWide;' : ''}
uniform vec3 uEye, uSunWay, uSun;
${water ? 'uniform float uTime;' : ''}
out vec4 colour;
${SKY_GLSL}${SHADOW_GLSL(soft)}${HAZE_GLSL}${LIGHT_GLSL}${mirrorGlsl(mirrors)}
void main() {
  int finish = int(mod(fFigure.w, 64.0));
  vec3 paint = vTint.rgb, n = normalize(vNormal), eye = normalize(uEye - vWorld), rom = vec3(1.0);
  ${cut || glass ? 'if (!gl_FrontFacing) n = -n;' : ''}
  float rough = floor(fFigure.w / 64.0) / 255.0, metal = fGlow.w, alpha = fWays.w;
  vec2 lay = vLay, dx = dFdx(vLay), dy = dFdy(vLay);
  if (fSet.x >= 0.0) {
    if (fWays.z > 0.0) {
      float band = floor(lay.y), shift = fract(sin(band * 12.9898 + fWays.z * 4.1414) * 43758.5453), side = fract(shift * 7.13) > 0.5 ? -1.0 : 1.0;
      lay.x = lay.x * side + shift;
      dx.x *= side;
      dy.x *= side;
    }
    float layer = mod(fSet.x, 256.0);
    bool wide = fSet.x >= 256.0;
    vec4 seen = wide ? textureGrad(uColourWide, vec3(lay, layer), dx, dy) : textureGrad(uColour, vec3(lay, layer), dx, dy);
    ${cut ? `float texels = max(dot(dx, dx), dot(dy, dy)) * 262144.0;
    if (seen.a * (1.0 + 0.2 * max(0.0, log2(max(texels, 1.0)))) < 0.5) discard;
` : ''}vec3 share = seen.rgb * fMean.rgb;
    paint *= pow(min(share, vec3(1.0)), vec3(fSet.w)) * max(share, vec3(1.0));
    if (fMean.w > 0.0) {
      rom = (wide ? textureGrad(uOrmWide, vec3(lay, layer), dx, dy) : textureGrad(uOrm, vec3(lay, layer), dx, dy)).rgb;
      rough *= rom.g * fMean.w;
    }
    ${normals ? `if (fWays.x * uKinds.x > 0.0) {
      vec2 tilt = (wide ? textureGrad(uBumpWide, vec3(lay, layer), dx, dy) : textureGrad(uBump, vec3(lay, layer), dx, dy)).xy * 2.0 - 1.0;
      vec3 wx = dFdx(vWorld), wy = dFdy(vWorld), a = cross(wy, n), b = cross(n, wx);
      vec3 t = a * dx.x + b * dy.x, v = a * dx.y + b * dy.y;
      float most = max(dot(t, t), dot(v, v));
      if (most > 0.0) n = normalize(n + (t * tilt.x - v * tilt.y) * inversesqrt(most) * fWays.x);
    }` : ''}
  }
  ${water ? `bool flat_ = abs(n.y) > 0.9;
  vec2 at = vWorld.xz;
  float calm = 1.0 / (1.0 + length(uEye - vWorld) * 0.15);
  vec2 wave = (cos(dot(at, vec2(1.7, 2.9)) + uTime * 1.3) * vec2(1.7, 2.9) + cos(dot(at, vec2(-3.9, 2.3)) + uTime * 1.7) * vec2(-3.9, 2.3) * 0.6 + cos(dot(at, vec2(5.3, 7.1)) - uTime * 2.3) * vec2(5.3, 7.1) * 0.35 + cos(dot(at, vec2(-11.0, 8.3)) + uTime * 3.1) * vec2(-11.0, 8.3) * 0.2) * 0.008 * calm;
  float fall = flat_ ? 0.0 : 0.35 + 0.65 * smoothstep(-0.2, 0.9, sin(at.x * 23.0 + sin(at.y * 17.0) * 2.0 + sin(vWorld.y * 3.0 + uTime * 9.0)) * sin(vWorld.y * 5.0 + uTime * 14.0 + at.x * 9.0));
  if (flat_) n = normalize(n + vec3(wave.x, 0.0, wave.y));
  paint = flat_ ? vec3(0.06, 0.17, 0.2) : mix(vec3(0.16, 0.36, 0.4), vec3(0.95, 0.98, 1.0), fall);
  rough = flat_ ? 0.06 : 0.4;` : ''}
  ${cut || glass || water ? '' : `if (${finishIs('water')}) {
    paint = vec3(0.06, 0.17, 0.2);
    rough = 0.06;
  }`}
  float facing = clamp(abs(dot(n, eye)), 0.0, 1.0), rim = 0.0;
  vec3 sheen = vec3(0.0);
  if (finish > 0) {
    vec3 lighter = paint * 1.5 + 0.03 * max(paint.r, max(paint.g, paint.b));
    if (${finishIs('velvet')} || ${finishIs('crushed')}) {
      paint *= 0.76;
      sheen = lighter * 1.9;
      rim = pow(1.0 - facing, 2.2);
    } else if (${finishIs('satin')} || ${finishIs('watered')}) {
      paint *= 0.74;
      sheen = lighter;
      rim = 0.45 * pow(1.0 - facing, 3.0);
    } else if (${finishIs('damask')}) {
      if (dot(fFigure.rgb, vec3(1.0)) > 0.0) {
        paint = mix(paint, fFigure.rgb, rom.b);
        metal = mix(metal, 0.65, rom.b);
      } else paint *= mix(0.8, 1.06, rom.b);
      rough *= mix(1.3, 0.6, rom.b);
      sheen = lighter * mix(0.3, 1.0, rom.b);
      rim = 0.45 * pow(1.0 - facing, 3.0);
    }
  }
  rough = clamp(rough + 0.3 * clamp((1.0 - vTint.a) * 1.4, 0.0, 1.0), 0.05, 1.0);
  vec3 bounce = reflect(-eye, n);
  float toward = dot(n, uSunWay), sun = 0.0;
  ${cut ? 'toward = max(toward, 0.35 + 0.3 * toward);' : ''}
  if (toward > 0.0) sun = sunlit(vWorld, normalize(vNormal));
  vec3 mean = texture(uLight, vLight).rgb;
  vec4 way = texture(uWay, vLight);
  vec3 from = (way.xyz * 255.0 - ${TURNS.toFixed(1)}) / 127.0;
  vec3 sky = mean * mix(1.0, 4.0 * max(dot(n, from) * 0.85 + 0.15, 0.0), way.w);
  float open = vTint.a * (fMean.w > 0.0 ? rom.r : 1.0);
  vec3 body = paint * (1.0 - metal), base = mix(vec3(0.04), paint, metal);
  vec3 out_ = body * (sky * open + uSun * max(toward, 0.0) * sun);
  out_ += sheen * rim * (sky * 0.35 + uSun * sun * sqrt(max(toward, 0.0)));
  // the split sum of Karis 2014, "Physically Based Shading on Mobile"
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a004 = min(r.x * r.x, exp2(-9.28 * facing)) * r.x + r.y;
  vec2 ab = vec2(-1.04, 1.04) * a004 + r.zw;
  vec3 gloss = base * ab.x + ab.y;
  float glare = dot(mean, vec3(0.33));
  vec3 around = skyFlat(mix(bounce, n, rough * rough));
  if (fMirror.w > 0.0) around = mirrored(normalize(mix(bounce, n, rough * rough * rough * rough)), rough);
  else around = fRoom > 0.0 ? mean * (0.35 + 1.1 * smoothstep(-0.5, 0.9, bounce.y) + way.w * 2.0 * pow(max(dot(bounce, from), 0.0), 4.0)) : around * min(1.0, glare * 1.7);
  out_ += gloss * around * mix(0.35, 1.0, smoothstep(0.15, 0.85, open));
  if (sun > 0.0 && toward > 0.0) {
    vec3 h = normalize(eye + uSunWay);
    float nh = max(dot(n, h), 0.0), lh = max(dot(uSunWay, h), 0.1), a2 = rough * rough * rough * rough, d = nh * nh * (a2 - 1.0) + 1.0;
    out_ += uSun * toward * sun * min(a2 / (d * d * lh * lh * (rough * 4.0 + 2.0)), 40.0) * base;
  }
  out_ += fGlow.rgb;
  float most = max(paint.r, max(paint.g, paint.b));
  if (${finishIs('amber')}) out_ += pow(paint / max(most, 1e-3), vec3(2.0)) * smoothstep(0.15, 0.5, (most - min(paint.r, min(paint.g, paint.b))) / max(most, 1e-3)) * smoothstep(0.06, 0.25, most) * (1.0 - metal) * 1.6;
  if (${finishIs('blossom')}) out_ += paint * 0.28 * smoothstep(0.55, 0.85, most);
  if (${finishIs('ice')} || ${finishIs('crystal')}) out_ += (paint * vec3(0.27, 0.37, 0.45) + skyFlat(bounce) * mix(0.1, 0.5, pow(1.0 - facing, 2.0))) * min(1.0, glare * 1.7);
  if (${finishIs('rooms')}) out_ = mix(vec3(0.05, 0.045, 0.05) + 0.12 * vec3(1.0, 0.6, 0.28) * smoothstep(0.7, 1.0, fract(sin(dot(floor(vWorld / 3.1), vec3(12.9, 78.2, 37.7))) * 43758.5)), skyFlat(bounce), mix(0.25, 0.9, pow(1.0 - facing, 2.0)));
  ${cut || glass || water ? '' : `if (${finishIs('clear')} || ${finishIs('street')}) {
    vec3 above = skyFlat(bounce);
    out_ = mix(paint * sky * 0.6, mix(above, vec3(dot(above, vec3(0.33))), 0.6), mix(0.2, 0.7, pow(1.0 - facing, 2.0)));
    if (${finishIs('street')}) out_ *= vec3(0.4, 0.5, 0.76);
  }`}
  ${water ? 'float solid = flat_ ? mix(0.86, 1.0, pow(1.0 - facing, 3.0)) : mix(0.4, 0.95, fall);' : ''}
  ${glass ? `float edge = pow(1.0 - facing, 2.0), solid = mix(0.12, 0.6, edge);
  if (${finishIs('crystal')}) solid = mix(0.82, 1.0, edge);
  else {
  out_ = mix(paint * sky, skyFlat(bounce) * vec3(0.78, 0.88, 1.0), mix(0.28, 0.85, edge));
  if (gl_FrontFacing && ${finishIs('street')}) {
    solid = mix(0.7, 0.92, edge);
    out_ *= vec3(0.4, 0.5, 0.76);
  } else if (gl_FrontFacing) solid = ${finishIs('clear')} ? mix(0.45, 0.9, edge) : mix(0.88, 1.0, edge);
  if (sun > 0.0 && toward > 0.0) out_ += uSun * pow(max(dot(bounce, uSunWay), 0.0), 900.0) * 30.0;
  }` : ''}
  colour = vec4(hazed(out_, vWorld), ${glass || water ? 'solid' : '1.0'});
}`;

export const depthVertex = ({ multi, cut }) => `${headed(multi)}
layout(location = 0) in uvec4 aPlace;
${cut ? 'layout(location = 3) in vec2 aLay;\nuniform sampler2D uMeans;\nout vec2 vLay;\nflat out float fSet;' : ''}
${TABLES(multi)}
uniform mat4 uView;
void main() {
${PLACED}
  gl_Position = uView * vec4(world, 1.0);
  ${cut ? `vec4 set = texelFetch(uMeans, spot(int(aPlace.w) * ${MATERIAL_TEXELS} + 1), 0);
  fSet = set.x;
  vLay = (texelFetch(uMeshes, spot(mesh + 2), 0).xy + aLay * vec2(from.w, grain.w)) * set.yz;` : ''}
}`;

export const depthFragment = ({ cut }) => `${HEAD}
${cut ? 'in vec2 vLay;\nflat in float fSet;\nuniform sampler2DArray uColour, uColourWide;' : ''}
void main() {
  ${cut ? 'if (fSet >= 0.0 && (fSet >= 256.0 ? texture(uColourWide, vec3(vLay, fSet - 256.0)).a : texture(uColour, vec3(vLay, fSet)).a) < 0.4) discard;' : ''}
}`;
