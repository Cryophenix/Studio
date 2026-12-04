import { patchMaterial } from './surfacechain.js';
import { drawn } from '../render/switches.js';
import { SKY_END, SKY_GLSL, SKY_TINT, PANE_ROUGHNESS, skyUniforms } from './glass.js';

const ROOM = { half: 2.25, floor: -1.1, ceiling: 5.4, deep: 5.5, dado: 1, cornice: 0.35, panel: 1.5 };
const LAMP = { below: 1.3, colour: [1.0, 0.7, 0.38], reach: 1.5, lit: 0.7, strength: [0.55, 1.0], bulb: 26, wash: 0.95, glare: 1.6 };
const DRAPE = { from: 0.7, behind: 0.3, colour: [0.07, 0.12, 0.3], folds: 34, day: 0.75, lamp: 0.5 };
const DAY = { ambient: [0.05, 0.06, 0.08], window: [0.3, 0.33, 0.38], fade: 0.55 };
const SHINE = { facing: 0.06, grazing: 0.6 };
const PICTURE = { half: [0.62, 0.46], height: 2.7, border: 0.07, gold: [0.85, 0.66, 0.3] };
const SURFACES = { wall: [0.8, 0.72, 0.6], dado: [0.42, 0.33, 0.26], ceiling: [0.88, 0.85, 0.8], floor: [0.3, 0.22, 0.17], cornice: [0.92, 0.88, 0.8] };

const f = (x) => x.toFixed(3);
const v3 = (c) => `vec3(${c.map(f).join(', ')})`;

const VERTEX_HEAD = `
attribute vec2 surfaceUv;
varying vec2 paneAt;
varying vec3 paneWorld;
varying vec3 paneOut;`;

const VERTEX_BODY = `
paneAt = surfaceUv;
paneWorld = (modelMatrix * vec4(position, 1.0)).xyz;
paneOut = normalize(mat3(modelMatrix) * normal);`;

const FRAGMENT_HEAD = `${SKY_GLSL}
varying vec2 paneAt;
varying vec3 paneWorld;
varying vec3 paneOut;
float paneHash(vec3 p) { return fract(sin(dot(floor(p * 2.0 + 0.5), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
vec3 roomSeen() {
  vec3 out3 = normalize(paneOut), along = normalize(cross(out3, vec3(0.0, 1.0, 0.0))), ray = normalize(paneWorld - cameraPosition);
  // the ray in the room's own axes: x along the wall, y up, z into the room
  vec3 r = vec3(dot(ray, along), ray.y, max(-dot(ray, out3), 1e-3)), p = vec3(paneAt.x, paneAt.y, 0.0);
  float tx = ((r.x > 0.0 ? ${f(ROOM.half)} : ${f(-ROOM.half)}) - p.x) / (abs(r.x) > 1e-4 ? r.x : 1e-4);
  float ty = ((r.y > 0.0 ? ${f(ROOM.ceiling)} : ${f(ROOM.floor)}) - p.y) / (abs(r.y) > 1e-4 ? r.y : 1e-4);
  float tz = ${f(ROOM.deep)} / r.z, t = min(tz, min(tx, ty));
  vec3 hit = p + r * t, surface = ${v3(SURFACES.wall)};
  float seed = paneHash(paneWorld - along * paneAt.x - vec3(0.0, paneAt.y, 0.0));
  float lit = step(fract(seed * 3.7), ${f(LAMP.lit)}) * mix(${f(LAMP.strength[0])}, ${f(LAMP.strength[1])}, fract(seed * 13.1));
  float hung = p.x + r.x * ${f(DRAPE.behind)} / r.z;
  if (abs(hung) > ${f(DRAPE.from)}) return ${v3(DRAPE.colour)} * (0.55 + 0.45 * abs(sin(hung * ${f(DRAPE.folds)}))) * (${f(DRAPE.day)} + ${v3(LAMP.colour)} * lit * ${f(DRAPE.lamp)});
  if (t == ty) {
    vec2 tile = step(0.5, fract(hit.xz * 0.9));
    surface = r.y > 0.0 ? ${v3(SURFACES.ceiling)} * (1.0 - 0.12 * step(0.46, abs(fract(hit.x / ${f(ROOM.panel)}) - 0.5))) : ${v3(SURFACES.floor)} * (0.7 + 0.6 * abs(tile.x - tile.y));
  } else {
    float span = t == tz ? hit.x : hit.z;
    surface *= 1.0 - 0.16 * step(0.45, abs(fract(span / ${f(ROOM.panel)}) - 0.5));
    if (hit.y < ${f(ROOM.floor + ROOM.dado)}) surface = ${v3(SURFACES.dado)};
    if (hit.y > ${f(ROOM.ceiling - ROOM.cornice)}) surface = ${v3(SURFACES.cornice)};
    vec2 frame = abs(vec2(hit.x - (seed - 0.5) * 1.8, hit.y - ${f(ROOM.floor + PICTURE.height)})) - ${`vec2(${f(PICTURE.half[0])}, ${f(PICTURE.half[1])})`};
    if (t == tz && max(frame.x, frame.y) < 0.0) surface = max(frame.x, frame.y) > ${f(-PICTURE.border)} ? ${v3(PICTURE.gold)} : mix(vec3(0.1, 0.16, 0.3), vec3(0.4, 0.22, 0.14), fract(seed * 5.1)) * (0.6 + 0.4 * fract(sin(hit.x * 9.0 + hit.y * 7.0) * 3.0));
  }
  vec3 lamp = vec3((fract(seed * 7.3) - 0.5) * 1.6, ${f(ROOM.ceiling - LAMP.below)}, ${f(ROOM.deep * 0.45)}), toLamp = lamp - hit;
  float glow = lit / (1.0 + dot(toLamp, toLamp) / ${f(LAMP.reach * LAMP.reach)});
  vec3 aside = cross(r, lamp - p);
  float bulb = lit * exp(-dot(aside, aside) * ${f(LAMP.bulb)}) * step(dot(lamp - p, r), t);
  vec3 day = ${v3(DAY.ambient)} + ${v3(DAY.window)} * exp(-hit.z * ${f(DAY.fade)});
  return surface * (day + ${v3(LAMP.colour)} * glow * ${f(LAMP.wash)}) + ${v3(LAMP.colour)} * bulb * ${f(LAMP.glare)};
}`;

const FRAGMENT_ROOM = `
#include <emissivemap_fragment>
totalEmissiveRadiance = roomSeen();
diffuseColor.rgb = vec3(0.012);`;

const FRAGMENT_SKY = `
{
  vec3 paneEye = normalize(vViewPosition);
  float paneFacing = clamp(dot(normal, paneEye), 0.0, 1.0);
  float paneShine = mix(${f(SHINE.facing)}, ${f(SHINE.grazing)}, pow(1.0 - paneFacing, 3.0));
  outgoingLight = mix(outgoingLight, skySeen(reflect(-paneEye, normal)) * ${v3(SKY_TINT)}, paneShine);
}
#include <opaque_fragment>`;

export function roomsBehind(material) {
  if (!drawn('panes')) return material;
  Object.assign(material, { roughness: PANE_ROUGHNESS, metalness: 0, vertexColors: false });
  patchMaterial(material, 'panes', (shader) => {
    Object.assign(shader.uniforms, skyUniforms());
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${VERTEX_HEAD}`).replace('#include <begin_vertex>', `#include <begin_vertex>${VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${FRAGMENT_HEAD}`)
      .replace('#include <emissivemap_fragment>', FRAGMENT_ROOM)
      .replace('#include <opaque_fragment>', FRAGMENT_SKY) + SKY_END;
  });
  return material;
}
