import { CanvasTexture, Color, DataTexture, LinearFilter, Vector4 } from 'three';
import note from './frost-ground.json';
import { insertAfter } from '../../render/kit.js';
import SCENE_FILES from 'virtual:studio-lazy/{content}/scenes/**/*.json';
import { BED, isOutline } from '../nodes.js';

const ID = 'fx_frost_ground_';
const NUMS = ['amount', 'veil', 'macroScale', 'macroVar', 'grain', 'cavity', 'cavityLow', 'joints', 'jointFrom', 'jointTo', 'pathClear', 'pathSoft', 'bedCover', 'glaze', 'pathGlaze', 'glazeDarken', 'snowRoughness', 'farLift', 'farStart', 'farEnd'];
const SKIPPED_ROLES = ['look', 'glass', 'panes', 'water'];
const BARE_LAYERS = ['glass', 'panes', 'clear', 'windows', 'water', 'crowd'];
const DIM = 'gl_FragColor = vec4(0.06, 0.06, 0.06, 1.0);';
const skipped = ({ layer, roles = [] }) => roles.some((role) => SKIPPED_ROLES.includes(role)) || BARE_LAYERS.includes(layer) || Boolean(layer?.startsWith('fx:'));
const roofSlots = ({ surfaces = {} }) => Object.entries(surfaces).filter(([name]) => /roof/.test(name) && !/glass/.test(name)).map(([, { slot }]) => slot);
const slotTest = (slots) => (slots.length ? slots.map((slot) => `abs(vSurfaceSlot - ${slot.toFixed(1)}) < 0.5`).join(' || ') : 'false');
let SCENES = {};
const METRES_PER_PIXEL = 0.5;
const MARGIN = 10;
const HEIGHTS = 64;
const FLOOR = 0.06;

function walkedLines(params) {
  return Object.values(SCENES).flatMap((scene) => (scene.nodes ?? []).flatMap((node) => (Array.isArray(node.paths) ? node.paths : []).filter((path) => Array.isArray(path?.line)).map((path) => ({
    points: path.line.map(([x, y, h]) => [x, y, FLOOR + (path.level ?? node.level ?? 0) + (h || 0)]),
    width: path.width ?? params.laneWidth,
    bed: path.area === BED,
    outline: isOutline(path.line),
  })))).filter(({ points }) => points.length > 1);
}

const heightShade = (h) => Math.round(Math.max(0, Math.min(1, h / HEIGHTS)) * 255);
const ink = (bed, h) => (bed ? `rgb(0, ${heightShade(h)}, 255)` : `rgb(255, ${heightShade(h)}, 0)`);

const masks = new Map();
function pathMask(params) {
  const key = `${params.laneWidth}`;
  if (masks.has(key)) return masks.get(key);
  const lines = walkedLines(params);
  if (!lines.length || typeof document === 'undefined') {
    const empty = { texture: new DataTexture(new Uint8Array(4), 1, 1), box: new Vector4(0, 0, 0, 0) };
    empty.texture.needsUpdate = true;
    masks.set(key, empty);
    return empty;
  }
  const xs = lines.flatMap(({ points }) => points.map((p) => p[0])), ys = lines.flatMap(({ points }) => points.map((p) => p[1]));
  const x0 = Math.min(...xs) - MARGIN, y0 = Math.min(...ys) - MARGIN;
  const width = Math.ceil((Math.max(...xs) + MARGIN - x0) / METRES_PER_PIXEL), height = Math.ceil((Math.max(...ys) + MARGIN - y0) / METRES_PER_PIXEL);
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  const g = canvas.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, width, height);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const toCanvas = ([x, y]) => [(x - x0) / METRES_PER_PIXEL, (y - y0) / METRES_PER_PIXEL];
  for (const { points, width: metres, bed, outline } of lines) {
    g.lineWidth = metres / METRES_PER_PIXEL;
    if (outline) {
      g.fillStyle = ink(bed, points.reduce((sum, p) => sum + p[2], 0) / points.length);
      g.beginPath();
      points.forEach((point, k) => (k ? g.lineTo(...toCanvas(point)) : g.moveTo(...toCanvas(point))));
      g.closePath();
      g.fill();
      continue;
    }
    for (let k = 0; k + 1 < points.length; k++) {
      const [ax, ay, ah] = points[k], [bx, by, bh] = points[k + 1];
      g.strokeStyle = ink(bed, (ah + bh) / 2);
      g.beginPath();
      g.moveTo((ax - x0) / METRES_PER_PIXEL, (ay - y0) / METRES_PER_PIXEL);
      g.lineTo((bx - x0) / METRES_PER_PIXEL, (by - y0) / METRES_PER_PIXEL);
      g.stroke();
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.flipY = false;
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  const mask = { texture, box: new Vector4(x0, y0, 1 / (width * METRES_PER_PIXEL), 1 / (height * METRES_PER_PIXEL)) };
  masks.set(key, mask);
  return mask;
}

const GRAINS = `
float P_grains(vec2 p, float cell, float density, float px, float seed) {
  vec2 g = p / cell + seed;
  vec2 id = floor(g);
  vec2 f = fract(g);
  vec3 r = fxHash32(id);
  float rad = 0.16 + 0.2 * fract(r.x * 23.17);
  vec2 c = 0.3 + 0.4 * r.yz;
  float w = px / cell;
  float d = length(f - c);
  float dotv = (1.0 - smoothstep(rad - w * 0.7, rad + w * 0.7, d)) * step(r.x, density);
  float avg = density * 0.13;
  return mix(dotv, avg, smoothstep(0.25, 0.9, w));
}
`;

const VERTEX = `
{
  vec4 P_wp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    P_wp = instanceMatrix * P_wp;
  #endif
  P_vPlan = P_wp.xz;
}`;

const MASK = `
float P_mask = 0.0;
float P_pathV = 0.0;
float P_upV = 0.0;
#ifndef USE_INSTANCING
{
  vec3 gN = fxFaceNormal;
  vec3 pN = fxShadedNormal();
  float up = smoothstep(0.72, 0.92, gN.y) * smoothstep(0.12, 0.2, roughnessFactor) * (1.0 - step(0.5, metalnessFactor));
  #ifdef P_ROOF
    if (P_ROOF) up = 0.0;
  #endif
  #ifdef P_INDOORS
    up *= 1.0 - step(0.5, P_inside);
  #endif
  P_upV = up;
  if (up > 0.0) {
    vec2 xz = fxWorld.xz;
    float px = max(length(fxWorldWidth.xz), 1e-4);
    float macro = fxGradientFbm(xz / P_macroScale, P_OCTAVES);
    float field = clamp(1.0 + P_macroVar * (macro * 2.0 - 1.0), 0.0, 2.0);
    float rag = fxGradientNoise(xz / 0.8) * 2.0 - 1.0;
    vec2 at = (P_vPlan - P_pathBox.xy) * P_pathBox.zw;
    vec3 walked = all(greaterThan(at, vec2(0.0))) && all(lessThan(at, vec2(1.0))) ? textureLod(P_paths, at, 0.0).rgb : vec3(0.0);
    float onLevel = 1.0 - smoothstep(0.6, 1.5, abs(fxWorld.y - walked.y / max(max(walked.x, walked.z), 1e-3) * P_HEIGHTS));
    float lane = walked.x * onLevel;
    float bed = smoothstep(0.5 - 0.5 * P_pathSoft, 0.5 + 0.5 * P_pathSoft, walked.z * onLevel * (1.0 + 0.4 * rag));
    float path = smoothstep(0.5 - 0.5 * P_pathSoft, 0.5 + 0.5 * P_pathSoft, lane * (1.0 + 0.4 * rag));
    P_pathV = path;
    float clear = 1.0 - P_pathClear * path;
    float far = 1.0 + P_farLift * smoothstep(P_farStart, P_farEnd, length(vViewPosition));
    float density = clamp(P_amount * field * clear, 0.0, 1.0);
    #ifdef P_HQ
      float grains = clamp(P_grains(xz, P_grain, density, px, 0.0) + P_grains(xz, P_grain * 2.3, density * 0.7, px, 17.0) + P_grains(xz, P_grain * 0.55, density, px, 41.0), 0.0, 1.0);
    #else
      float grains = clamp(P_grains(xz, P_grain, density * 1.6, px, 0.0) + P_grains(xz, P_grain * 2.3, density * 0.7, px, 17.0), 0.0, 1.0);
    #endif
    float veil = P_veil * clamp(field, 0.0, 1.5) * clear * (0.6 + 0.8 * fxGradientNoise(xz / 0.5 + 9.1));
    float cav = P_cavity * smoothstep(P_cavityLow, P_cavityLow * 3.0, 1.0 - dot(pN, gN));
    float cavClear = mix(1.0, clear, 0.75);
    #ifdef P_SURFACES
      if (surfaceReliefOf.z > 0.0) {
        cav = P_joints * (1.0 - smoothstep(P_jointTo, P_jointFrom, surfaceBump.a));
        cavClear = mix(1.0, clear, 0.4);
      }
    #endif
    float cover = max(clamp((veil + grains + cav * cavClear) * far, 0.0, 1.0), P_bedCover * bed) * up;
    P_mask = cover;
    float film = P_glazeDarken * up * (0.6 + 0.4 * path) * (0.7 + 0.6 * fxGradientNoise(xz / 1.3 + 2.2));
    diffuseColor.rgb *= 1.0 - film * vec3(1.0, 0.75, 0.35);
    diffuseColor.rgb = mix(diffuseColor.rgb, P_snowColor, cover);
    float bare = roughnessFactor * mix(P_glaze, P_pathGlaze, path);
    roughnessFactor = mix(roughnessFactor, mix(bare, P_snowRoughness, cover), up);
    normal = normalize(mix(normal, nonPerturbedNormal, cover));
  }
}
#endif`;

const SHOW = `
{
  vec3 c = vec3(P_mask);
  c = mix(c, vec3(0.75, 0.18, 0.08) + c * 0.35, P_pathV * 0.55 * P_upV);
  gl_FragColor = vec4(pow(c, vec3(2.2)), 1.0);
}`;

const P = (s) => s.replace(/P_/g, ID);

function variant(params, facts) {
  if (skipped(facts) || facts.model) return null;
  return { quality: params.quality ? 1 : 0, roofs: roofSlots(facts), indoors: Boolean(facts.indoors), surfaces: Boolean(facts.roles?.includes('surfaces')) };
}

export default {
  uses: ['world', 'worldWidth', 'faceNormal', 'shadedNormal', 'gradientNoise', 'hash3'],
  async load() {
    SCENES = Object.fromEntries(await Promise.all(Object.entries(SCENE_FILES).map(async ([file, scene]) => [file, await scene()])));
  },
  key(params, facts) {
    const kind = variant(params, facts);
    return kind && `q${kind.quality}${kind.roofs.length ? `r${kind.roofs.join(',')}` : ''}${kind.indoors ? 'i' : ''}${kind.surfaces ? 's' : ''}`;
  },
  patch(shader, params, facts) {
    const kind = variant(params, facts);
    if (!kind) {
      if (facts.show) shader.fragmentShader = insertAfter(shader.fragmentShader, 'opaque_fragment', DIM);
      return;
    }
    const mask = pathMask(params);
    for (const name of NUMS) shader.uniforms[ID + name] = { value: params[name] };
    shader.uniforms[ID + 'snowColor'] = { value: new Color(note.color) };
    shader.uniforms[ID + 'paths'] = { value: mask.texture };
    shader.uniforms[ID + 'pathBox'] = { value: mask.box };
    shader.vertexShader = insertAfter(insertAfter(shader.vertexShader, 'common', P('varying vec2 P_vPlan;')), 'worldpos_vertex', P(VERTEX));
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'common', P(`
${kind.quality ? '#define P_HQ' : ''}
#define P_OCTAVES ${kind.quality ? 4 : 2}
#define P_HEIGHTS ${HEIGHTS.toFixed(1)}
${kind.roofs.length ? `#define P_ROOF (${slotTest(kind.roofs)})` : ''}
${kind.surfaces ? '#define P_SURFACES' : ''}
${NUMS.map((name) => `uniform float P_${name};`).join('\n')}
uniform vec3 P_snowColor;
uniform sampler2D P_paths;
uniform vec4 P_pathBox;
varying vec2 P_vPlan;
${GRAINS}`));
    if (kind.indoors) {
      shader.vertexShader = insertAfter(insertAfter(shader.vertexShader, 'common', P('#ifndef INDOORS_ATTRIBUTE\n#define INDOORS_ATTRIBUTE\nattribute float indoors;\n#endif\nvarying float P_inside;')), 'begin_vertex', P('P_inside = indoors;'));
      shader.fragmentShader = insertAfter(shader.fragmentShader, 'common', P('#define P_INDOORS\nvarying float P_inside;'));
    }
    shader.fragmentShader = insertAfter(shader.fragmentShader, 'normal_fragment_maps', P(MASK));
    if (facts.show) shader.fragmentShader = insertAfter(shader.fragmentShader, 'opaque_fragment', P(SHOW));
  },
};
