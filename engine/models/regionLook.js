import { Color, DoubleSide, MeshStandardMaterial, NoColorSpace, SRGBColorSpace, Vector2, Vector3, Vector4 } from 'three';
import { describeSurface, patchMaterial } from '../scene/surfacechain.js';
import { problem } from '../shared/problems.js';
import { cutOf, vertexMean } from './laying.js';
import { drawn } from '../render/switches.js';
import { TILE as PIECE_TILE } from '../../made/pieces/surface.js';
import { FINISHES, REGION_WORDS, drawnColour, glowFor, rgbOf, setFor, slideFor, toLinear } from './regionWords.js';
import { lookMaterial } from './looks.js';
import { glaze } from '../scene/glass.js';
import { CELL_HASH, after, forEachLight, patched } from '../render/kit.js';

const HERE = import.meta.url;
const MATERIALS = new URL('../../api/props/file/materials/', HERE);
const LEAST_MEAN = 1e-3;
const BUMP = 0.6;
const ID = 'region_';
const WOOD = { rings: 260, streaks: 160, pores: 900 };
const SATIN = { lobe: 2.0, tightness: 7, rim: 0.45, sky: 0.35 };
const WATERED = { rate: 150, waver: 0.05, depth: 0.14 };
const DAMASK = { repeat: 0.16, ground: 0.3, threadMetal: 0.65 };
const VELVET = { body: 0.72, lift: 1.9, rim: 2.2, sky: 0.3 };
const CRUSHED = { broad: 9, close: 26, depth: 0.26 };
const LEAF = { squares: 11, around: 1.9 };
const WEAVE = { row: 0.026, stake: 0.05, gap: 0.28 };
const COPY_SPAN = 4;

const divisorOf = (picture) => (picture ? new Vector3(...picture.mean.map((v) => Math.max(v, LEAST_MEAN))) : new Vector3(1, 1, 1));

const tileOf = (wide, { width, height }) => new Vector2(wide, (wide * height) / width);

const sets = new Map();
function setOf(name) {
  if (!sets.has(name)) {
    sets.set(name, (async () => {
      const [{ materialPicture }, note] = await Promise.all([import('./textures.js'), fetch(new URL(`${name}.json`, MATERIALS)).then((response) => response.json())]);
      const [colour, normal, orm, relief] = await Promise.all([materialPicture(`${name}.png`, SRGBColorSpace), ...[note.normal, note.orm, note.relief].map((file) => (file ? materialPicture(file, NoColorSpace) : null))]);
      return {
        tile: tileOf(note.tile || 1, colour.texture.image), veins: note.veins ?? 1, slide: note.slide,
        colour: colour.texture, mean: divisorOf(colour),
        normal: normal && normal.texture,
        orm: orm && orm.texture, ormMean: divisorOf(orm),
        relief: relief && relief.texture,
      };
    })().catch((error) => {
      problem('Materials did not load, a flat colour is drawn instead', new Error(`${name}: ${error.message ?? error}`));
      return null;
    }));
  }
  return sets.get(name);
}

const VERTEX_HEAD = `
varying vec3 ${ID}at;
varying vec3 ${ID}facing;`;
const VERTEX_BODY = `
{
  vec4 placed = vec4(transformed, 1.0);
  vec3 turned = objectNormal;
#ifdef USE_INSTANCING
  placed = instanceMatrix * placed;
  turned = mat3(instanceMatrix) * turned;
#endif
  ${ID}at = (modelMatrix * placed).xyz;
  ${ID}facing = mat3(modelMatrix) * turned;
}`;

const FRAGMENT_HEAD = `
uniform sampler2D ${ID}colour;
uniform sampler2D ${ID}normal;
uniform sampler2D ${ID}orm;
uniform vec3 ${ID}mean;
uniform vec3 ${ID}ormMean;
uniform vec2 ${ID}tile;
uniform float ${ID}bump;
uniform float ${ID}veins;
varying vec3 ${ID}at;
varying vec3 ${ID}facing;
vec3 ${ID}weights;
vec4 ${ID}sample(sampler2D map) {
  vec3 p = ${ID}at;
  return texture2D(map, p.zy / ${ID}tile) * ${ID}weights.x + texture2D(map, p.xz / ${ID}tile) * ${ID}weights.y + texture2D(map, p.xy / ${ID}tile) * ${ID}weights.z;
}`;

const COLOUR = `
{
  vec3 n = abs(normalize(${ID}facing));
  n = n * n * n * n;
  ${ID}weights = n / max(n.x + n.y + n.z, 1e-4);
  vec3 seen = ${ID}sample(${ID}colour).rgb / ${ID}mean;
  diffuseColor.rgb *= pow(min(seen, vec3(1.0)), vec3(${ID}veins)) * max(seen, vec3(1.0));
}`;

const ROUGHNESS = `
{
  vec3 rom = ${ID}sample(${ID}orm).rgb;
  roughnessFactor = clamp(roughnessFactor * rom.g / ${ID}ormMean.g, 0.04, 1.0);
}`;

const NORMAL = `
{
  vec3 p = ${ID}at;
  vec2 tx = texture2D(${ID}normal, p.zy / ${ID}tile).xy * 2.0 - 1.0, ty = texture2D(${ID}normal, p.xz / ${ID}tile).xy * 2.0 - 1.0, tz = texture2D(${ID}normal, p.xy / ${ID}tile).xy * 2.0 - 1.0;
  // green points up the picture, v runs down it: the slope along v is -green, whichever way the face looks
  vec3 tilt = vec3(0.0, -tx.y, tx.x) * ${ID}weights.x + vec3(ty.x, 0.0, -ty.y) * ${ID}weights.y + vec3(tz.x, -tz.y, 0.0) * ${ID}weights.z;
  vec3 nW = normalize(transformNormalByInverseViewMatrix(normal, viewMatrix) + tilt * ${ID}bump);
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`;

// every vertex of a copy hashes the same place, rounded to the millimetre, so the shift is one constant over the copy and from frame to frame
const COPY_HEAD = `
${CELL_HASH}
mat4 ${ID}placed() {
#ifdef USE_INSTANCING
  return modelMatrix * instanceMatrix;
#else
  return modelMatrix;
#endif
}
vec2 ${ID}shift(mat4 placed) {
  vec3 spot = floor(placed[3].xyz * 1000.0 + 0.5);
  return vec2(cellHash(spot), cellHash(spot + 7919.0));
}`;

const UV_HEAD = `
#ifndef REGION_UV
#define REGION_UV
varying vec2 ${ID}uv;
#endif`;

const copyUv = (grown, ways = 'vec2(1.0)') => `
{
  mat4 placed = ${ID}placed();
  ${ID}uv = uv * ${grown} + ${ID}shift(placed) * ${ways} * ${COPY_SPAN.toFixed(1)};
}`;
const PROP_UV = copyUv('pow(abs(determinant(mat3(placed))), 1.0 / 3.0)');
const ALONG_UV = copyUv('1.0', 'vec2(1.0, 0.0)');
const FIXED_UV = `
${ID}uv = uv;`;
// a piece runs u across its width and v up its height, in tiles: the copy's own stretch is taken out of both
const PIECE_GROWN = 'vec2(length(placed[0].xyz), length(placed[1].xyz))';
const PIECE_UV = copyUv(`${PIECE_GROWN} * ${PIECE_TILE.toFixed(1)}`);

const tiltBy = (dx, dy, tilt) => `
{
  vec3 eyeDx = dFdx(-vViewPosition), eyeDy = dFdy(-vViewPosition);
  vec3 acrossT = cross(eyeDy, normal), acrossB = cross(normal, eyeDx);
  vec3 t = acrossT * ${dx}.x + acrossB * ${dy}.x, b = acrossT * ${dx}.y + acrossB * ${dy}.y;
  float most = max(dot(t, t), dot(b, b));
  vec2 tilt = ${tilt}.xy * 2.0 - 1.0;
  // green points up the picture, v runs down it: the slope along v is -green
  if (most > 0.0) normal = normalize(normal + (t * tilt.x - b * tilt.y) * inversesqrt(most) * ${ID}bump);
}`;

const LAID_HEAD = `${UV_HEAD}
uniform sampler2D ${ID}colour;
uniform sampler2D ${ID}normal;
uniform sampler2D ${ID}orm;
uniform vec3 ${ID}mean;
uniform vec3 ${ID}ormMean;
uniform vec2 ${ID}tile;
uniform float ${ID}bump;
uniform float ${ID}veins;
vec2 ${ID}spot = vec2(0.0);
vec3 ${ID}rom = vec3(1.0);`;

const LAID_COLOUR = `
{
  ${ID}spot = ${ID}uv / ${ID}tile;
  vec3 seen = texture2D(${ID}colour, ${ID}spot).rgb / ${ID}mean;
  diffuseColor.rgb *= pow(min(seen, vec3(1.0)), vec3(${ID}veins)) * max(seen, vec3(1.0));
}`;

const LAID_ROUGHNESS = `
${ID}rom = texture2D(${ID}orm, ${ID}spot).rgb;
roughnessFactor = clamp(roughnessFactor * ${ID}rom.g / ${ID}ormMean.g, 0.04, 1.0);`;

const LAID_NORMAL = `
{
  vec2 metresDx = dFdx(${ID}uv), metresDy = dFdy(${ID}uv);${tiltBy('metresDx', 'metresDy', `texture2D(${ID}normal, ${ID}spot)`)}
}`;

const LAID_OPEN = `
reflectedLight.indirectDiffuse *= ${ID}rom.r;`;

const setUniforms = (set) => Object.fromEntries(Object.entries({ colour: set.colour, normal: set.normal, orm: set.orm, mean: set.mean, ormMean: set.ormMean, tile: set.tile, bump: BUMP, veins: set.veins }).map(([name, value]) => [`${ID}${name}`, { value }]));

const LAYINGS = { both: PROP_UV, along: ALONG_UV, none: FIXED_UV, piece: PIECE_UV };

export function coordinated(material, laying) {
  patchMaterial(material, 'coordinates', (shader) => {
    shader.vertexShader = patched(shader.vertexShader, after('common', UV_HEAD + COPY_HEAD), after('begin_vertex', LAYINGS[laying]));
  }, `coordinates|${laying}`);
}

export function laidOver(material, set) {
  patchMaterial(material, 'regions', (shader) => {
    Object.assign(shader.uniforms, setUniforms(set));
    let fragment = patched(shader.fragmentShader, after('common', LAID_HEAD), after('color_fragment', LAID_COLOUR));
    if (set.orm) fragment = patched(fragment, after('roughnessmap_fragment', LAID_ROUGHNESS), after('aomap_fragment', LAID_OPEN));
    if (set.normal) fragment = patched(fragment, after('normal_fragment_maps', LAID_NORMAL));
    shader.fragmentShader = fragment;
  }, `laid|${set.normal ? 1 : 0}|${set.orm ? 1 : 0}`);
}

function textured(material, set) {
  const key = `regions|${set.normal ? 1 : 0}|${set.orm ? 1 : 0}`;
  patchMaterial(material, 'regions', (shader) => {
    Object.assign(shader.uniforms, setUniforms(set));
    shader.vertexShader = patched(shader.vertexShader, after('common', VERTEX_HEAD), after('begin_vertex', VERTEX_BODY));
    let fragment = patched(shader.fragmentShader, after('common', FRAGMENT_HEAD), after('color_fragment', COLOUR));
    if (set.orm) fragment = patched(fragment, after('roughnessmap_fragment', ROUGHNESS));
    if (set.normal) fragment = patched(fragment, after('normal_fragment_maps', NORMAL));
    shader.fragmentShader = fragment;
  }, key);
}

const GRAIN_VERTEX = [`
attribute vec3 _grain;
varying vec3 ${ID}grain;`, `
${ID}grain = _grain;`];

const GRAIN_HEAD = `
varying vec3 ${ID}grain;
float ${ID}late;
float ${ID}hash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float ${ID}noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(${ID}hash(i), ${ID}hash(i + vec3(1, 0, 0)), f.x), mix(${ID}hash(i + vec3(0, 1, 0)), ${ID}hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(${ID}hash(i + vec3(0, 0, 1)), ${ID}hash(i + vec3(1, 0, 1)), f.x), mix(${ID}hash(i + vec3(0, 1, 1)), ${ID}hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float ${ID}fine(float value, float rate) {
  return mix(value, 0.5, clamp(fwidth(rate) * 1.2 - 0.2, 0.0, 1.0));
}`;

const EVEN_HEAD = `
const vec3 ${ID}grain = vec3(0.0);
float ${ID}hash(vec3 p) { return 0.5; }
float ${ID}noise(vec3 p) { return 0.5; }
float ${ID}fine(float value, float rate) { return 0.5; }`;

const WOOD_COLOUR = `
{
  vec3 g = ${ID}grain;
  float warp = ${ID}noise(g * vec3(1.6, 11.0, 11.0)) * 0.8 + ${ID}noise(g * vec3(0.35, 2.6, 2.6)) * 2.2;
  float rate = length(g.yz) * ${WOOD.rings.toFixed(1)} + warp;
  float ring = fract(rate);
  float late = smoothstep(0.55, 0.88, ring) * (1.0 - smoothstep(0.93, 1.0, ring));
  late = mix(late, 0.24, clamp(fwidth(rate) * 1.4 - 0.15, 0.0, 1.0));
  float streak = ${ID}fine(${ID}noise(vec3(g.x * 2.5, g.y * ${WOOD.streaks.toFixed(1)}, g.z * ${WOOD.streaks.toFixed(1)})), g.y * ${WOOD.streaks.toFixed(1)});
  float pores = ${ID}fine(${ID}noise(vec3(g.x * 60.0, g.y * ${WOOD.pores.toFixed(1)}, g.z * ${WOOD.pores.toFixed(1)})), g.y * ${WOOD.pores.toFixed(1)});
  float figure = ${ID}noise(g * vec3(0.7, 5.0, 5.0));
  ${ID}late = late;
  diffuseColor.rgb *= (0.92 + 0.16 * figure) * mix(1.13, 0.6, late) * mix(0.9, 1.08, streak) * mix(0.94, 1.03, pores);
}`;

const WOOD_ROUGHNESS = `
roughnessFactor = clamp(roughnessFactor * mix(0.92, 1.25, ${ID}late), 0.04, 1.0);`;

const MOTTLE_COLOUR = `
{
  vec3 g = ${ID}grain;
  float broad = ${ID}noise(g * 9.0), close = ${ID}fine(${ID}noise(g * 70.0), g.x * 70.0);
  ${ID}late = broad;
  diffuseColor.rgb *= 0.95 + 0.1 * broad + 0.05 * (close - 0.5);
}`;

const MOTTLE_ROUGHNESS = `
roughnessFactor = clamp(roughnessFactor * mix(0.85, 1.15, ${ID}late), 0.04, 1.0);`;

const glslColour = (hex) => `vec3(${rgbOf(hex).map((v) => toLinear(v / 255).toFixed(4)).join(', ')})`;

const FINISH_HEAD = `
float ${ID}motif(vec2 p) {
  vec2 c = p / ${DAMASK.repeat.toFixed(3)};
  c.x += step(1.0, mod(floor(c.y), 2.0)) * 0.5;
  float w = fwidth(c.x) + fwidth(c.y);
  vec2 q = fract(c) - 0.5, a = abs(q);
  float r = length(q * vec2(1.0, 0.85)), petals = 0.12 + 0.035 * cos(atan(q.y, q.x) * 6.0);
  float flower = smoothstep(petals + w, petals - w, r) * (1.0 - smoothstep(0.055 + w, 0.055 - w, r) + smoothstep(0.03 + w, 0.03 - w, r));
  float ty = clamp((a.y - 0.15) / 0.27, 0.0, 1.0), wy = 0.05 * sin(3.14159 * ty) * step(0.15, a.y) * step(a.y, 0.42);
  float tx = clamp((a.x - 0.15) / 0.2, 0.0, 1.0), wx = 0.035 * sin(3.14159 * tx) * step(0.15, a.x) * step(a.x, 0.35);
  float leaves = max(smoothstep(wy + w, wy - w, abs(a.x - 0.06 * sin(3.14159 * ty))), smoothstep(wx + w, wx - w, abs(a.y - 0.05 * sin(3.14159 * tx))));
  float frame = smoothstep(0.016 + w, 0.016 - w, abs(a.x + a.y - 0.47 + 0.05 * sin(a.y * 12.566)));
  return mix(clamp(max(max(flower, leaves), frame), 0.0, 1.0), 0.08, smoothstep(0.15, 0.5, w));
}
`;

const WEAVE_HEAD = `
float ${ID}weaver(vec2 p) {
  float row = p.y / ${WEAVE.row.toFixed(3)}, t = fract(row);
  float s = fract(p.x / ${WEAVE.stake.toFixed(3)} + 0.5 * mod(floor(row), 2.0));
  float roundness = sqrt(max(0.0, 1.0 - (2.0 * t - 1.0) * (2.0 * t - 1.0)));
  float bulge = 0.45 + 0.55 * sin(3.14159 * s);
  float w = fwidth(row) + fwidth(p.x / ${WEAVE.stake.toFixed(3)});
  return mix(pow(roundness, 0.6) * bulge, 0.62, smoothstep(0.2, 0.6, w));
}
`;

const SHEEN_HEAD = `
vec3 ${ID}sheen;
float ${ID}rim;`;

const FINISH_LIGHT = `
  float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  vec3 lighter = diffuseColor.rgb * 1.5 + 0.03 * max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));`;

const SATIN_SHEEN = (amount) => `
  ${ID}sheen = lighter * (${amount});
  ${ID}rim = ${SATIN.rim.toFixed(2)} * pow(1.0 - facing, 3.0);`;

const PILE_SHEEN = (amount) => `
  ${ID}sheen = lighter * ${VELVET.lift.toFixed(2)} * (${amount}) + 0.02;
  ${ID}rim = pow(1.0 - facing, ${VELVET.rim.toFixed(1)});`;

const LIT = `
  float lit = saturate(dot(geometryNormal, directLight.direction));`;

const SKY_SHEEN = (share) => `
reflectedLight.indirectDiffuse += ${ID}sheen * ${ID}rim * (irradiance + iblIrradiance) * RECIPROCAL_PI * ${share.toFixed(2)};`;

const SATIN_LIGHT = {
  direct: `${LIT}
  float halfway = saturate(dot(geometryNormal, normalize(directLight.direction + geometryViewDir)));
  reflectedLight.directSpecular += ${ID}sheen * directLight.color * RECIPROCAL_PI * (${SATIN.lobe.toFixed(2)} * pow(halfway, ${SATIN.tightness.toFixed(1)}) * lit + ${ID}rim * ${(1 + SATIN.sky).toFixed(2)} * sqrt(lit));`,
  sky: SKY_SHEEN(SATIN.sky),
};

const PILE_LIGHT = {
  direct: `${LIT}
  reflectedLight.directSpecular += ${ID}sheen * directLight.color * RECIPROCAL_PI * ${ID}rim * sqrt(lit);`,
  sky: SKY_SHEEN(VELVET.sky),
};

const LEAF_LIGHT = {
  sky: `
#if !defined(USE_ENVMAP) && NUM_HEMI_LIGHTS > 0
{
  vec3 bounce = (vec4(reflect(-geometryViewDir, geometryNormal), 0.0) * viewMatrix).xyz;
  vec3 around = mix(hemisphereLights[0].groundColor * 0.3, hemisphereLights[0].skyColor, smoothstep(-0.1, 0.7, bounce.y));
  reflectedLight.indirectSpecular += diffuseColor.rgb * around * RECIPROCAL_PI * ${LEAF.around.toFixed(2)} * mix(1.0, 0.6, roughnessFactor);
}
#endif`,
};

const FINISH_LIGHTS = { satin: SATIN_LIGHT, watered: SATIN_LIGHT, damask: SATIN_LIGHT, velvet: PILE_LIGHT, crushed: PILE_LIGHT, leaf: LEAF_LIGHT };

const FINISH_FRAGMENTS = {
  satin: () => `
{
  vec3 g = ${ID}grain;
  ${FINISH_LIGHT}
  float thread = ${ID}fine(${ID}noise(vec3(g.x * 900.0, g.y * 900.0, g.z * 30.0)), g.x * 900.0);
  diffuseColor.rgb *= 0.7 + 0.07 * thread;
  ${SATIN_SHEEN('1.0')}
}`,
  watered: () => `
{
  vec3 g = ${ID}grain;
  ${FINISH_LIGHT}
  float thread = ${ID}fine(${ID}noise(vec3(g.x * 900.0, g.y * 900.0, g.z * 30.0)), g.x * 900.0);
  float wave = (g.x + g.z + ${WATERED.waver.toFixed(3)} * sin(g.y * 37.0 + g.x * 11.0) + ${WATERED.waver.toFixed(3)} * ${ID}noise(g * 23.0)) * ${WATERED.rate.toFixed(1)};
  float watered = ${ID}fine(0.5 + 0.5 * sin(wave), wave);
  diffuseColor.rgb *= (0.7 + 0.07 * thread) * (1.0 - ${WATERED.depth.toFixed(2)} * 0.5 + ${WATERED.depth.toFixed(2)} * watered);
  ${SATIN_SHEEN('(0.75 + 0.5 * watered)')}
}`,
  damask: (figure, masked) => `
{
  float figured = ${masked ? `${ID}rom.b` : `${ID}motif(vec2(${ID}uv.x, -${ID}uv.y))`};
  ${figure ? `diffuseColor.rgb = mix(diffuseColor.rgb, ${glslColour(figure)}, figured);
  metalnessFactor = mix(metalnessFactor, ${DAMASK.threadMetal.toFixed(2)}, figured);` : `diffuseColor.rgb *= mix(0.8, 1.06, figured);`}
  roughnessFactor = mix(roughnessFactor * 1.3, roughnessFactor * 0.6, figured);
  ${FINISH_LIGHT}
  ${SATIN_SHEEN(`mix(${DAMASK.ground.toFixed(2)}, 1.0, figured)`)}
}`,
  velvet: () => `
{
  vec3 g = ${ID}grain;
  ${FINISH_LIGHT}
  float pile = ${ID}fine(${ID}noise(g * 420.0), g.x * 420.0);
  diffuseColor.rgb *= ${VELVET.body.toFixed(2)} + 0.08 * pile;
  ${PILE_SHEEN('1.0')}
}`,
  crushed: () => `
{
  vec3 g = ${ID}grain;
  ${FINISH_LIGHT}
  float pile = ${ID}fine(${ID}noise(g * 420.0), g.x * 420.0);
  float crush = ${ID}noise(g * ${CRUSHED.broad.toFixed(1)}) * 0.6 + ${ID}noise(g * ${CRUSHED.close.toFixed(1)}) * 0.4;
  diffuseColor.rgb *= (${VELVET.body.toFixed(2)} + 0.08 * pile) * (1.0 - ${CRUSHED.depth.toFixed(2)} * 0.5 + ${CRUSHED.depth.toFixed(2)} * crush);
  ${PILE_SHEEN('0.6 + 0.8 * crush')}
}`,
  weave: (figure, masked) => masked ? '' : `
{
  float woven = ${ID}weaver(${ID}uv.yx);
  diffuseColor.rgb *= mix(${WEAVE.gap.toFixed(2)}, 1.18, woven);
  roughnessFactor = clamp(roughnessFactor * mix(1.2, 0.85, woven), 0.04, 1.0);
}`,
  leaf: () => `
{
  vec3 g = ${ID}grain;
  float tone = ${ID}hash(floor(g * ${LEAF.squares.toFixed(1)})), rub = ${ID}noise(g * 70.0), burnish = ${ID}noise(g * 9.0);
  diffuseColor.rgb *= (0.95 + 0.08 * tone) * mix(0.93, 1.05, burnish);
  metalnessFactor = 1.0;
  roughnessFactor = clamp(roughnessFactor * mix(0.7, 1.5, rub * rub) * mix(1.15, 0.85, burnish), 0.06, 1.0);
}`,
};

const FIGURE_HEADS = { damask: UV_HEAD + FINISH_HEAD, weave: UV_HEAD + WEAVE_HEAD };

function grained(material, word, { finish, figure, noisy, masked }) {
  const wood = word === 'wood', kind = finish ?? (wood ? 'wood' : 'mottle');
  patchMaterial(material, 'grain', (shader) => {
    if (noisy) shader.vertexShader = patched(shader.vertexShader, after('common', GRAIN_VERTEX[0]), after('begin_vertex', GRAIN_VERTEX[1]));
    const light = FINISH_LIGHTS[finish];
    let fragment = patched(shader.fragmentShader, after('common', (noisy ? GRAIN_HEAD : EVEN_HEAD) + (light?.direct ? SHEEN_HEAD : '') + (masked ? '' : FIGURE_HEADS[finish] ?? '')));
    if (light?.direct) fragment = patched(fragment, forEachLight(`${ID}direct`, light.direct));
    if (light) fragment = patched(fragment, after('lights_fragment_end', light.sky));
    if (finish) fragment = patched(fragment, after('emissivemap_fragment', FINISH_FRAGMENTS[finish](figure, masked)));
    else fragment = patched(fragment, after('color_fragment', wood ? WOOD_COLOUR : MOTTLE_COLOUR), after('roughnessmap_fragment', wood ? WOOD_ROUGHNESS : MOTTLE_ROUGHNESS));
    shader.fragmentShader = fragment;
  }, `grain|${kind}|${figure ?? ''}|${noisy ? 'noise' : 'even'}|${masked ? 'masked' : ''}`);
}

const OCCLUDED_VERTEX = [`
attribute float _occlusion;
varying float ${ID}occlusion;`, `
${ID}occlusion = _occlusion;`];
const OCCLUDED_FRAGMENT = [`
varying float ${ID}occlusion;
// light that leaves a hollow after bouncing in it, by the hollow's own colour: the fit of Jimenez et al. 2016, "Practical Realtime Strategies for Accurate Indirect Occlusion"
vec3 ${ID}bounced(float open, vec3 colour) {
  return max(vec3(open), ((open * (2.0404 * colour - 0.3324) + (0.6417 - 4.7951 * colour)) * open + (2.7552 * colour + 0.6903)) * open);
}`, `
roughnessFactor = min(roughnessFactor + 0.3 * clamp((1.0 - ${ID}occlusion) * 1.4, 0.0, 1.0), 1.0);
#include <lights_physical_fragment>`, `
reflectedLight.indirectDiffuse *= ${ID}bounced(${ID}occlusion, diffuseColor.rgb);
reflectedLight.indirectSpecular *= ${ID}bounced(mix(0.2, 1.0, smoothstep(0.15, 0.85, ${ID}occlusion)), mix(vec3(0.04), diffuseColor.rgb, metalnessFactor));`];

function occluded(material) {
  patchMaterial(material, 'occlusion', (shader) => {
    shader.vertexShader = patched(shader.vertexShader, after('common', OCCLUDED_VERTEX[0]), after('begin_vertex', OCCLUDED_VERTEX[1]));
    shader.fragmentShader = patched(shader.fragmentShader,
      after('common', OCCLUDED_FRAGMENT[0]),
      ['#include <lights_physical_fragment>', OCCLUDED_FRAGMENT[1]],
      after('aomap_fragment', OCCLUDED_FRAGMENT[2]));
  });
}

const GLASS_HEAD = `
vec3 ${ID}glass = vec3(1.0);`;
const GLASS_TINT = `
${ID}glass = diffuseColor.rgb / max(diffuse, vec3(${LEAST_MEAN}));`;

function glowing(material, { tinted, shaped }) {
  if (!tinted && !shaped) return;
  const share = [...(tinted ? [`${ID}glass`] : []), ...(shaped ? [`${ID}occlusion`] : [])].join(' * ');
  patchMaterial(material, 'glow', (shader) => {
    if (shaped) shader.vertexShader = patched(shader.vertexShader, after('common', OCCLUDED_VERTEX[0]), after('begin_vertex', OCCLUDED_VERTEX[1]));
    shader.fragmentShader = patched(shader.fragmentShader,
      after('common', `${shaped ? `
varying float ${ID}occlusion;` : ''}${tinted ? GLASS_HEAD : ''}`),
      after('color_fragment', tinted ? GLASS_TINT : ''),
      after('emissivemap_fragment', `
totalEmissiveRadiance += emissive * (${share} - 1.0);`));
  }, `glow|${tinted ? 'tinted' : ''}|${shaped ? 'shaped' : ''}`);
}

function lit(material, { glow, clear }) {
  if (glow) Object.assign(material, { emissive: new Color(glow[0], glow[1], glow[2]), emissiveIntensity: glow[3] });
  if (clear) {
    Object.assign(material, { transparent: true, depthWrite: false, side: DoubleSide });
    glaze(material, { clear: true });
  }
}

const LAY_VERTEX = {
  uv: [`
varying vec2 ${ID}uv;`, `
${ID}uv = uv;`],
  cut: [`
attribute vec4 regionCut;
attribute float regionTurn;
varying vec4 ${ID}cut;
varying float ${ID}turn;
varying vec2 ${ID}plan;`, `
${ID}cut = regionCut;
${ID}turn = regionTurn;
${ID}plan = transformed.xz;`],
};

const layHead = ({ uv, cut, relief }) => `
uniform sampler2D ${ID}colour;
uniform sampler2D ${ID}normal;
uniform sampler2D ${ID}orm;
uniform vec3 ${ID}mean;
uniform vec3 ${ID}ormMean;
uniform vec2 ${ID}tile;
uniform float ${ID}bump;
uniform float ${ID}salt;
varying vec3 ${ID}at;
varying vec3 ${ID}facing;${uv ? LAY_VERTEX.uv[0] : ''}${cut ? `
uniform vec4 ${ID}grid;
varying vec4 ${ID}cut;
varying float ${ID}turn;
varying vec2 ${ID}plan;` : ''}${relief ? `
uniform sampler2D ${ID}relief;
#define fxSlotRelief ${ID}relief` : ''}
#define fxSlotColour ${ID}colour
#define fxSlotTile ${ID}tile
vec2 fxSlotUv = vec2(0.0);
vec2 fxSlotUvDx = vec2(0.0);
vec2 fxSlotUvDy = vec2(0.0);${cut ? `
vec2 fxSlotBlock = vec2(0.0);` : ''}
vec4 fxSlotSample(sampler2D picture, vec2 at) { return textureGrad(picture, at, fxSlotUvDx, fxSlotUvDy); }
float ${ID}hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
${CELL_HASH}`;

const LAY_CUT = `
  float turn = floor(${ID}turn + 0.5);
  vec2 planDx = dFdx(${ID}plan), planDy = dFdy(${ID}plan);
  vec2 cells = vec2(${ID}grid.y, ${ID}grid.x);
  float keep = 1.0 - 2.0 * ${ID}grid.w;
  if (turn > 0.5) {
    mat2 quarter = turn < 1.5 ? mat2(1.0, 0.0, 0.0, 1.0) : turn < 2.5 ? mat2(0.0, 1.0, -1.0, 0.0) : turn < 3.5 ? mat2(-1.0, 0.0, 0.0, -1.0) : mat2(0.0, -1.0, 1.0, 0.0);
    at = (quarter * ${ID}plan - ${ID}cut.xy) / ${ID}tile + ${ID}cut.zw;
    fxSlotBlock = floor(${ID}cut.zw * 4096.0 + 0.5);
    dx = quarter * planDx / ${ID}tile;
    dy = quarter * planDy / ${ID}tile;
  } else {
    float row = floor(at.y * cells.y);
    float shift = mod(row, 2.0) * ${ID}grid.z;
    float column = floor(at.x * cells.x - shift);
    vec2 inside = vec2(at.x * cells.x - shift - column, at.y * cells.y - row);
    vec2 pick = floor(vec2(${ID}hash(vec2(column, row) + ${ID}salt), ${ID}hash(vec2(row, column) + ${ID}salt + 7.0)) * cells);
    fxSlotBlock = vec2(column, row);
    at = (vec2(pick.x + mod(pick.y, 2.0) * ${ID}grid.z, pick.y) + ${ID}grid.w + inside * keep) / cells;
    dx *= keep;
    dy *= keep;
  }`;

const LAY_SHUFFLE = `
  float band = floor(at.y);
  float bandShift = cellHash(vec2(band, ${ID}salt));
  float side = 1.0 - 2.0 * step(0.5, fract(bandShift * 7.13));
  at.x = at.x * side + bandShift;
  dx.x *= side;
  dy.x *= side;`;

const layColour = ({ uv, cut, shuffle }) => `
{
  vec3 n = abs(normalize(${ID}facing));
  vec2 across = ${uv ? `${ID}uv` : `n.x >= max(n.y, n.z) ? vec2(${ID}at.z, -${ID}at.y) : n.y >= n.z ? ${ID}at.xz : vec2(${ID}at.x, -${ID}at.y)`};
  vec2 at = across / ${ID}tile;
  vec2 dx = dFdx(at), dy = dFdy(at);${shuffle ? LAY_SHUFFLE : ''}${cut ? LAY_CUT : ''}
  fxSlotUv = at;
  fxSlotUvDx = dx;
  fxSlotUvDy = dy;
  diffuseColor.rgb *= fxSlotSample(${ID}colour, fxSlotUv).rgb / ${ID}mean;
}`;

const LAY_ROUGHNESS = `
roughnessFactor = clamp(roughnessFactor * fxSlotSample(${ID}orm, fxSlotUv).g / ${ID}ormMean.g, 0.04, 1.0);`;

const LAY_NORMAL = tiltBy(`(fxSlotUvDx * ${ID}tile)`, `(fxSlotUvDy * ${ID}tile)`, `fxSlotSample(${ID}normal, fxSlotUv)`);

const isLaid = (chosen, set) => Boolean(chosen.map === 'uv' || chosen.shuffle || chosen.cut || set.relief);

const chosenTile = ({ tile }, chosen) => (chosen.tile ? new Vector2(chosen.tile, (chosen.tile * tile.y) / tile.x) : tile);

export function layPatch(set, chosen, salt) {
  const shape = { uv: chosen.map === 'uv', cut: Boolean(chosen.cut), shuffle: Boolean(chosen.shuffle), relief: Boolean(set.relief), normal: Boolean(set.normal), orm: Boolean(set.orm) };
  const cut = chosen.cut && cutOf(chosen.cut);
  const uniforms = {
    [`${ID}colour`]: set.colour, [`${ID}normal`]: set.normal, [`${ID}orm`]: set.orm, [`${ID}relief`]: set.relief,
    [`${ID}mean`]: set.mean, [`${ID}ormMean`]: set.ormMean, [`${ID}tile`]: chosenTile(set, chosen), [`${ID}bump`]: BUMP, [`${ID}salt`]: salt,
    ...(cut && { [`${ID}grid`]: new Vector4(cut.rows, cut.columns, cut.stagger, cut.margin) }),
  };
  const key = `slot|${Object.entries(shape).filter(([, on]) => on).map(([name]) => name).join(',')}`;
  const patch = (shader) => {
    Object.assign(shader.uniforms, Object.fromEntries(Object.entries(uniforms).map(([name, value]) => [name, { value }])));
    shader.vertexShader = patched(shader.vertexShader,
      after('common', VERTEX_HEAD + (shape.uv ? LAY_VERTEX.uv[0] : '') + (shape.cut ? LAY_VERTEX.cut[0] : '')),
      after('begin_vertex', VERTEX_BODY + (shape.uv ? LAY_VERTEX.uv[1] : '') + (shape.cut ? LAY_VERTEX.cut[1] : '')));
    let fragment = patched(shader.fragmentShader, after('common', layHead(shape)), after('color_fragment', layColour(shape)));
    if (shape.orm) fragment = patched(fragment, after('roughnessmap_fragment', LAY_ROUGHNESS));
    if (shape.normal) fragment = patched(fragment, after('normal_fragment_maps', LAY_NORMAL));
    shader.fragmentShader = fragment;
  };
  return { key, uniforms, facts: { ...(shape.relief && { relief: true }), ...(shape.cut && { blocks: true }) }, patch };
}

const slotted = new WeakSet();

export async function setTile(chosen) {
  const set = await setOf(chosen.set);
  return set && chosenTile(set, chosen);
}

export async function slotMaterial(material, chosen, { salt = 0, colours = [], flat = false, piece = false } = {}) {
  if (slotted.has(material)) return;
  slotted.add(material);
  const set = await setOf(chosen.set);
  if (!set) return;
  material.map = null;
  if (chosen.colour === 'own') {
    const mean = (material.vertexColors && vertexMean(colours)) || [1, 1, 1];
    material.color.setRGB(set.mean.x / mean[0], set.mean.y / mean[1], set.mean.z / mean[2]);
  } else if (chosen.colour !== 'mesh') {
    material.vertexColors = false;
    material.color.setRGB(set.mean.x, set.mean.y, set.mean.z);
  }
  const plain = { ...set, tile: chosenTile(set, chosen), veins: 1 };
  if (flat || isLaid(chosen, set)) {
    const laid = layPatch(set, chosen, salt);
    describeSurface(material, laid.facts);
    patchMaterial(material, 'regions', laid.patch, laid.key);
  } else if (piece) {
    coordinated(material, 'piece');
    laidOver(material, plain);
  } else textured(material, plain);
  material.needsUpdate = true;
}

const made = new Map();

export function regionMaterial(region) {
  const word = REGION_WORDS[region.material] ? region.material : 'paint', { roughness, metalness, look } = REGION_WORDS[word];
  const finish = FINISHES[region.finish] ? region.finish : null, own = finish ? FINISHES[finish] : {}, figure = finish === 'damask' ? region.figure ?? null : null;
  const { set, chosen } = region.chosen === undefined ? setFor(region, {}, () => true) : region, laid = Boolean(region.laid);
  const colour = (!chosen && own.colour) || drawnColour({ material: word, colour: region.colour, set: chosen, finish }), shaded = Boolean(region.occluded), ownLight = Boolean(region.ownLight), grain = Boolean(region.grained), ownGlow = glowFor(region);
  const rough = region.roughness ?? own.roughness ?? roughness, key = `${word}|${colour.join(',')}|${shaded}|${ownLight}|${grain}|${rough}|${finish}|${figure}|${set}|${chosen}|${laid}|${region.slide}|${ownGlow}`;
  if (!made.has(key)) {
    made.set(key, (async () => {
      const material = new MeshStandardMaterial({ name: `region ${word}`, color: new Color().setRGB(...colour.map((v) => v / 255), SRGBColorSpace), roughness: rough, metalness: own.metalness ?? metalness });
      material.userData.region = { material: word, colour: region.colour ?? null, ...(region.roughness !== undefined && { roughness: rough }), ...(grain && { grained: true }), ...(finish && { finish }), ...(figure && { figure }), ...(shaded && { occluded: true }), ...(ownLight && { ownLight: true }), set, chosen, ...(laid && { laid: true }), ...(region.slide && { slide: region.slide }), ...(ownGlow && { glow: region.glow }) };
      const loaded = set && drawn('textures') ? await setOf(set) : null, masked = Boolean(chosen && loaded?.orm);
      if (ownGlow) glowing(material, { tinted: Boolean(loaded), shaped: shaded });
      if (laid) coordinated(material, slideFor(region, loaded?.slide));
      if (loaded) (laid ? laidOver : textured)(material, loaded);
      if (drawn('textures') && (grain || own.figured || (finish && chosen))) grained(material, word, { finish, figure, noisy: grain, masked });
      lit(material, { ...REGION_WORDS[word], ...(ownGlow && { glow: ownGlow }) });
      if (shaded && !ownGlow) occluded(material);
      if (look && drawn('looks')) lookMaterial(material, look);
      describeSurface(material, { model: true, region: word, ...(look && { look }), ...(ownLight && { ownLight: true }) });
      return material;
    })());
  }
  return made.get(key);
}

const PIECE_UVS = { USE_MAP: 'vMapUv', USE_ROUGHNESSMAP: 'vRoughnessMapUv', USE_METALNESSMAP: 'vMetalnessMapUv', USE_AOMAP: 'vAoMapUv', USE_NORMALMAP: 'vNormalMapUv' };
const PIECE_COPY = `
{
  mat4 placed = ${ID}placed();
  vec2 grown = ${PIECE_GROWN}, shift = ${ID}shift(placed);${Object.entries(PIECE_UVS).map(([on, at]) => `
#ifdef ${on}
  ${at} = ${at} * grown + shift;
#endif`).join('')}
}`;
const PIECE_VEINS = `
{
  vec3 seen = sampledDiffuseColor.rgb / ${ID}pieceMean;
  diffuseColor.rgb *= pow(min(seen, vec3(1.0)), vec3(${ID}pieceVeins - 1.0));
}`;

// a piece's texture coordinates are metres over PIECE_TILE: its GLB says so in its generator, "... pieces", which the levels keep before their comma
export const isPiece = (json) => /\bpieces$/.test((json.asset?.generator ?? '').split(',')[0]);

export async function pieceMaterial(material) {
  if (!material.map || !drawn('textures')) return;
  const set = material.name === 'Marble' ? await setOf(REGION_WORDS.marble.set) : null, veined = Boolean(set && set.veins !== 1);
  patchMaterial(material, 'piece', (shader) => {
    shader.vertexShader = patched(shader.vertexShader, after('common', COPY_HEAD), after('uv_vertex', PIECE_COPY));
    if (!veined) return;
    Object.assign(shader.uniforms, { [`${ID}pieceMean`]: { value: set.mean }, [`${ID}pieceVeins`]: { value: set.veins } });
    shader.fragmentShader = patched(shader.fragmentShader,
      after('common', `
uniform vec3 ${ID}pieceMean;
uniform float ${ID}pieceVeins;`),
      after('map_fragment', PIECE_VEINS));
  }, `piece|${veined ? 'veined' : ''}`);
}
