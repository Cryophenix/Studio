import { LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import { after } from '../../render/kit.js';

const ID = 'fx_gilt_';
const HERE = import.meta.url;
const MATERIALS = new URL('../../api/props/file/materials/', HERE);
const SET = 'gilt';
const GILT_LAYERS = ['glass', 'clear', 'windows'];

let MAPS = null;

async function mapOf(file, colorSpace) {
  const response = await fetch(new URL(file, MATERIALS));
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
  const texture = new Texture(await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }));
  Object.assign(texture, { colorSpace, flipY: false, wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true });
  return texture;
}

async function mapsOf() {
  const note = await (await fetch(new URL(`${SET}.json`, MATERIALS))).json();
  const [colour, normal, orm] = await Promise.all([mapOf(`${SET}.png`, SRGBColorSpace), mapOf(note.normal, NoColorSpace), mapOf(note.orm, NoColorSpace)]);
  return { colour, normal, orm };
}

const HEAD = `
uniform sampler2D ${ID}colour;
uniform sampler2D ${ID}normal;
uniform sampler2D ${ID}orm;
uniform float ${ID}tile;
uniform float ${ID}bump;
vec3 ${ID}weights;
vec2 ${ID}x;
vec2 ${ID}y;
vec2 ${ID}z;
vec2 ${ID}tx;
vec2 ${ID}ty;
vec2 ${ID}tz;
vec4 ${ID}sample(sampler2D map) {
  return texture2D(map, ${ID}x) * ${ID}weights.x + texture2D(map, ${ID}y) * ${ID}weights.y + texture2D(map, ${ID}z) * ${ID}weights.z;
}`;

const COLOUR = `
float ${ID}mask = 1.0 - glassPane;
vec4 ${ID}rom = vec4(0.0);
{
  vec3 n = abs(normalize(cross(dFdx(fxWorld), dFdy(fxWorld))));
  n = n * n * n * n;
  ${ID}weights = n / max(n.x + n.y + n.z, 1e-4);
  vec3 p = fxWorld / ${ID}tile;
  ${ID}x = p.zy;
  ${ID}y = p.xz;
  ${ID}z = p.xy;
}
vec3 ${ID}seen = ${ID}sample(${ID}colour).rgb;
vec4 ${ID}romSeen = ${ID}sample(${ID}orm);
${ID}tx = texture2D(${ID}normal, ${ID}x).xy * 2.0 - 1.0;
${ID}ty = texture2D(${ID}normal, ${ID}y).xy * 2.0 - 1.0;
${ID}tz = texture2D(${ID}normal, ${ID}z).xy * 2.0 - 1.0;
if (${ID}mask > 0.0) {
  diffuseColor.rgb = mix(diffuseColor.rgb, ${ID}seen, ${ID}mask);
  ${ID}rom = ${ID}romSeen;
  roughnessFactor = mix(roughnessFactor, clamp(${ID}rom.g, 0.04, 1.0), ${ID}mask);
}`;

const NORMAL = `
if (${ID}mask > 0.0) {
  metalnessFactor = mix(metalnessFactor, ${ID}rom.b, ${ID}mask);
  vec2 tx = ${ID}tx, ty = ${ID}ty, tz = ${ID}tz;
  vec3 tilt = vec3(0.0, tx.y, tx.x) * ${ID}weights.x + vec3(ty.x, 0.0, ty.y) * ${ID}weights.y + vec3(tz.x, tz.y, 0.0) * ${ID}weights.z;
  vec3 nW = normalize(inverseTransformDirection(normal, viewMatrix) + tilt * ${ID}bump * ${ID}mask);
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`;

const MASK = `
gl_FragColor = vec4(mix(vec3(dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11)) * 0.25), gl_FragColor.rgb, ${ID}mask), 1.0);`;

const DIM = `
gl_FragColor = vec4(vec3(dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11)) * 0.25), 1.0);`;

const giltOf = ({ layer }) => (GILT_LAYERS.includes(layer) ? 'gilt' : null);

export default {
  uses: ['world'],
  async load() {
    MAPS = await mapsOf();
  },
  key: (params, facts) => giltOf(facts),
  patch(shader, params, facts) {
    if (!giltOf(facts)) {
      if (facts.show) shader.fragmentShader = shader.fragmentShader.replace(...after('opaque_fragment', DIM));
      return;
    }
    const U = shader.uniforms;
    U[ID + 'colour'] = { value: MAPS.colour };
    U[ID + 'normal'] = { value: MAPS.normal };
    U[ID + 'orm'] = { value: MAPS.orm };
    U[ID + 'tile'] = { value: params.tile };
    U[ID + 'bump'] = { value: params.bump };
    shader.fragmentShader = shader.fragmentShader
      .replace(...after('common', HEAD))
      .replace(...after('roughnessmap_fragment', COLOUR))
      .replace(...after('normal_fragment_maps', NORMAL))
      .replace(...after('opaque_fragment', facts.show ? MASK : ''));
  },
};
