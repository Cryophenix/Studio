import * as THREE from 'three';
import { patchMaterial } from './surfacechain.js';
import { after, patched } from '../render/kit.js';
import { drawn } from '../render/switches.js';
import { feature } from '../render/features.js';
import { drain, inSlices } from '../shared/slices.js';
import { drawnAfter } from '../shared/shot.js';

const TEX_SIZE = 256;
const FROZEN_SECONDS = 7.25;
const TIME_WRAP = 7200;
const shared = { time: { value: FROZEN_SECONDS }, texture: null, rim: null, inView: false };
let thawed = false;
export const thawWater = () => { thawed = true; };

export function flowWater(nowMs) {
  const seen = shared.inView;
  shared.inView = false;
  if (!seen || (!thawed && globalThis.navigator?.webdriver)) return false;
  shared.time.value = FROZEN_SECONDS + ((nowMs / 1000) % TIME_WRAP) * feature('water').params.speed.value;
  return true;
}

function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function waveSet(rand, count, kMin, kMax, power) {
  const waves = [];
  while (waves.length < count) {
    const a = rand() * Math.PI * 2;
    const k = kMin + (kMax - kMin) * Math.pow(rand(), 1.3);
    const kx = Math.round(k * Math.cos(a));
    const ky = Math.round(k * Math.sin(a));
    if (kx === 0 && ky === 0) continue;
    const len = Math.hypot(kx, ky);
    waves.push({ kx, ky, amp: Math.pow(len, -power) * (0.6 + 0.8 * rand()), phase: rand() * Math.PI * 2 });
  }
  return waves;
}

function* slopeField(n, waves) {
  const gx = new Float32Array(n * n);
  const gy = new Float32Array(n * n);
  const tau = Math.PI * 2;
  for (const w of waves) {
    const cx = new Float32Array(n);
    const sx = new Float32Array(n);
    const cy = new Float32Array(n);
    const sy = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      cx[i] = Math.cos(tau * w.kx * i / n);
      sx[i] = Math.sin(tau * w.kx * i / n);
      cy[i] = Math.cos(tau * w.ky * i / n + w.phase);
      sy[i] = Math.sin(tau * w.ky * i / n + w.phase);
    }
    const ax = w.amp * tau * w.kx;
    const ay = w.amp * tau * w.ky;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const c = cx[x] * cy[y] - sx[x] * sy[y];
        const i = y * n + x;
        gx[i] += ax * c;
        gy[i] += ay * c;
      }
    }
    yield;
  }
  return { gx, gy };
}

function normalise(arr) {
  let m = 0;
  for (let i = 0; i < arr.length; i++) m += arr[i] * arr[i];
  m = Math.sqrt(m / arr.length) || 1;
  for (let i = 0; i < arr.length; i++) arr[i] /= m;
}

function* causticField(n, rand) {
  const src = 512;
  const { gx, gy } = yield* slopeField(src, waveSet(rand, 22, 1.5, 6.5, 1.6));
  normalise(gx);
  normalise(gy);
  const acc = new Float32Array(n * n);
  const push = 0.034;
  const sub = 2;
  for (let y = 0; y < src; y++) {
    yield;
    for (let x = 0; x < src; x++) {
      const i = y * src + x;
      for (let s = 0; s < sub * sub; s++) {
        const u = (x + ((s % sub) + 0.5) / sub) / src - gx[i] * push;
        const v = (y + (Math.floor(s / sub) + 0.5) / sub) / src - gy[i] * push;
        const fx = (u - Math.floor(u)) * n - 0.5;
        const fy = (v - Math.floor(v)) * n - 0.5;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const tx = fx - x0;
        const ty = fy - y0;
        const xa = (x0 + n) % n;
        const xb = (x0 + 1 + n) % n;
        const ya = (y0 + n) % n;
        const yb = (y0 + 1 + n) % n;
        acc[ya * n + xa] += (1 - tx) * (1 - ty);
        acc[ya * n + xb] += tx * (1 - ty);
        acc[yb * n + xa] += (1 - tx) * ty;
        acc[yb * n + xb] += tx * ty;
      }
    }
  }
  let mean = 0;
  for (let i = 0; i < acc.length; i++) mean += acc[i];
  mean /= acc.length;
  for (let i = 0; i < acc.length; i++) acc[i] /= mean;
  return acc;
}

function* cellNoise(n, rand, cells) {
  const out = new Float32Array(n * n);
  const pts = [];
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) pts.push([(i + rand()) / cells, (j + rand()) / cells]);
  for (let y = 0; y < n; y++) {
    yield;
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n;
      const v = (y + 0.5) / n;
      const ci = Math.floor(u * cells);
      const cj = Math.floor(v * cells);
      let d1 = 9;
      let d2 = 9;
      for (let dj = -2; dj <= 2; dj++) {
        for (let di = -2; di <= 2; di++) {
          const ii = (ci + di + cells) % cells;
          const jj = (cj + dj + cells) % cells;
          const p = pts[jj * cells + ii];
          const px = p[0] + Math.floor((ci + di) / cells);
          const py = p[1] + Math.floor((cj + dj) / cells);
          const d = Math.hypot(px - u, py - v);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
      }
      out[y * n + x] = (d2 - d1) * cells;
    }
  }
  return out;
}

function* buildingTexture() {
  const n = TEX_SIZE;
  const rand = random(20251123);
  const { gx, gy } = yield* slopeField(n, waveSet(rand, 40, 2, 26, 1.25));
  normalise(gx);
  normalise(gy);
  const caustic = yield* causticField(n, rand);
  const cells = yield* cellNoise(n, rand, 12);
  const data = new Uint8Array(n * n * 4);
  const enc = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let i = 0; i < n * n; i++) {
    data[i * 4] = enc(0.5 + gx[i] * 0.16);
    data[i * 4 + 1] = enc(0.5 + gy[i] * 0.16);
    data[i * 4 + 2] = enc(Math.sqrt(caustic[i] / 7));
    data[i * 4 + 3] = enc(Math.min(1, cells[i] * 1.6));
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function waterTexture() {
  if (!shared.texture) shared.texture = drain(buildingTexture());
  return shared.texture;
}

export function* preparingWaterTexture() {
  if (drawn('water') && !shared.texture) shared.texture = yield* buildingTexture();
}

const ATLAS = 1024;
const TILE = 64;
const TILES_PER_ROW = ATLAS / TILE;
const FAR = 1000;
const UPRIGHT = 0.92;
const LEAST_POOL_AREA = 0.1;
const BLOCK_TILES = [[24, 1], [64, 2], [Infinity, 4]];

function rimAtlas() {
  if (!shared.rim) {
    const data = new Uint16Array(ATLAS * ATLAS).fill(THREE.DataUtils.toHalfFloat(FAR));
    const texture = new THREE.DataTexture(data, ATLAS, ATLAS, THREE.RedFormat, THREE.HalfFloatType);
    texture.magFilter = texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.colorSpace = THREE.NoColorSpace;
    texture.needsUpdate = true;
    const taken = new Uint8Array(TILES_PER_ROW * TILES_PER_ROW);
    taken[0] = 1;
    shared.rim = { data, texture, taken };
  }
  return shared.rim;
}

function claimBlock(atlas, tiles) {
  for (let ty = 0; ty + tiles <= TILES_PER_ROW; ty++) {
    for (let tx = 0; tx + tiles <= TILES_PER_ROW; tx++) {
      let free = true;
      for (let j = 0; j < tiles && free; j++) for (let i = 0; i < tiles && free; i++) free = !atlas.taken[(ty + j) * TILES_PER_ROW + tx + i];
      if (!free) continue;
      for (let j = 0; j < tiles; j++) for (let i = 0; i < tiles; i++) atlas.taken[(ty + j) * TILES_PER_ROW + tx + i] = 1;
      return { ox: tx * TILE, oy: ty * TILE, pixels: tiles * TILE };
    }
  }
  return null;
}

function triangles(geometry) {
  const index = geometry.index;
  const count = index ? index.count : geometry.attributes.position.count;
  const out = new Uint32Array(count - (count % 3));
  for (let i = 0; i < out.length; i++) out[i] = index ? index.getX(i) : i;
  return out;
}

const coordinate = (pos, i, axis) => (axis === 0 ? pos.getX(i) : axis === 1 ? pos.getY(i) : pos.getZ(i));

function pools(geometry, matrixWorld) {
  const pos = geometry.attributes.position;
  const tri = triangles(geometry);
  const canon = new Int32Array(pos.count);
  const keyOf = new Map();
  for (let i = 0; i < pos.count; i++) {
    const k = Math.round(pos.getX(i) * 1e3) + ',' + Math.round(pos.getY(i) * 1e3) + ',' + Math.round(pos.getZ(i) * 1e3);
    let c = keyOf.get(k);
    if (c === undefined) { c = i; keyOf.set(k, c); }
    canon[i] = c;
  }
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrixWorld);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const faces = tri.length / 3;
  const parent = Int32Array.from({ length: faces }, (_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  };
  const axisOf = new Int8Array(faces).fill(-1);
  const areaOf = new Float32Array(faces);
  const meeting = new Map();
  for (let t = 0; t < faces; t++) {
    a.fromBufferAttribute(pos, tri[t * 3]);
    b.fromBufferAttribute(pos, tri[t * 3 + 1]).sub(a);
    c.fromBufferAttribute(pos, tri[t * 3 + 2]).sub(a);
    n.crossVectors(b, c);
    const twice = n.length();
    if (twice < 1e-10) continue;
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    const axis = ax > ay ? (ax > az ? 0 : 2) : (ay > az ? 1 : 2);
    const plane = Math.round(coordinate(pos, tri[t * 3], axis) * 100);
    n.applyMatrix3(normalMatrix).normalize();
    if (n.y < UPRIGHT) continue;
    axisOf[t] = axis;
    areaOf[t] = twice / 2;
    for (let j = 0; j < 3; j++) {
      const key = `${canon[tri[t * 3 + j]]}|${axis}|${plane}`;
      const other = meeting.get(key);
      if (other === undefined) meeting.set(key, t);
      else parent[find(t)] = find(other);
    }
  }
  const groups = new Map();
  for (let t = 0; t < faces; t++) {
    if (axisOf[t] < 0) continue;
    const root = find(t);
    const group = groups.get(root) || { faces: [], area: 0 };
    group.faces.push(t);
    group.area += areaOf[t];
    groups.set(root, group);
  }
  return { tri, canon, axisOf, groups: [...groups.values()].filter((group) => group.area >= LEAST_POOL_AREA) };
}

function boundaryEdges(faces, tri, canon, u, v) {
  const edges = new Map();
  for (const t of faces) {
    for (let j = 0; j < 3; j++) {
      const a = canon[tri[t * 3 + j]];
      const b = canon[tri[t * 3 + ((j + 1) % 3)]];
      if (a === b) continue;
      const k = a < b ? a + ',' + b : b + ',' + a;
      const e = edges.get(k);
      if (e) e.n++; else edges.set(k, { a, b, n: 1 });
    }
  }
  const out = [];
  for (const e of edges.values()) if (e.n === 1) out.push([u(e.a), v(e.a), u(e.b), v(e.b)]);
  return out;
}

function drawPool(atlas, pos, tri, canon, faces, axis, uv) {
  const ua = axis === 0 ? 1 : 0;
  const va = axis === 2 ? 1 : 2;
  const u = (i) => coordinate(pos, i, ua);
  const v = (i) => coordinate(pos, i, va);
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (const t of faces) {
    for (let j = 0; j < 3; j++) {
      const i = tri[t * 3 + j];
      u0 = Math.min(u0, u(i)); u1 = Math.max(u1, u(i));
      v0 = Math.min(v0, v(i)); v1 = Math.max(v1, v(i));
    }
  }
  const span = Math.max(u1 - u0, v1 - v0, 1e-6);
  const block = claimBlock(atlas, BLOCK_TILES.find(([most]) => span <= most)[1]);
  if (!block) return false;
  const { ox, oy, pixels } = block;
  const cell = span / (pixels - 1);
  const cu = (pixels - 1 - (u1 - u0) / cell) * 0.5;
  const cv = (pixels - 1 - (v1 - v0) / cell) * 0.5;
  const edges = boundaryEdges(faces, tri, canon, u, v);

  const inside = new Uint8Array(pixels * pixels);
  for (const t of faces) {
    const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2];
    const ax = cu + (u(a) - u0) / cell, ay = cv + (v(a) - v0) / cell;
    const bx = cu + (u(b) - u0) / cell, by = cv + (v(b) - v0) / cell;
    const cx = cu + (u(c) - u0) / cell, cy = cv + (v(c) - v0) / cell;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-12) continue;
    const xs = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 1));
    const xe = Math.min(pixels - 1, Math.ceil(Math.max(ax, bx, cx) + 1));
    const ys = Math.max(0, Math.floor(Math.min(ay, by, cy) - 1));
    const ye = Math.min(pixels - 1, Math.ceil(Math.max(ay, by, cy) + 1));
    for (let y = ys; y <= ye; y++) {
      for (let x = xs; x <= xe; x++) {
        const w0 = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area;
        const w1 = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 >= -1e-6 && w1 >= -1e-6 && w2 >= -1e-6) inside[y * pixels + x] = 1;
      }
    }
  }
  for (let y = 0; y < pixels; y++) {
    for (let x = 0; x < pixels; x++) {
      let d = 0;
      if (inside[y * pixels + x]) {
        const px = u0 + (x - cu) * cell;
        const py = v0 + (y - cv) * cell;
        d = Infinity;
        for (const [ax, ay, bx, by] of edges) {
          const ex = bx - ax, ey = by - ay;
          const qx = px - ax, qy = py - ay;
          const h = Math.max(0, Math.min(1, (qx * ex + qy * ey) / (ex * ex + ey * ey || 1e-12)));
          const dx = qx - ex * h, dy = qy - ey * h;
          const dd = dx * dx + dy * dy;
          if (dd < d) d = dd;
        }
        d = Math.sqrt(d);
      }
      atlas.data[(oy + y) * ATLAS + ox + x] = THREE.DataUtils.toHalfFloat(d);
    }
  }
  for (const t of faces) {
    for (let j = 0; j < 3; j++) {
      const i = tri[t * 3 + j];
      uv[i * 2] = (ox + 0.5 + cu + (u(i) - u0) / cell) / ATLAS;
      uv[i * 2 + 1] = (oy + 0.5 + cv + (v(i) - v0) / cell) / ATLAS;
    }
  }
  return true;
}

function* rimField(geometry, matrixWorld) {
  const pos = geometry.attributes.position;
  const uv = new Float32Array(pos.count * 2).fill((TILE * 0.5) / ATLAS);
  const { tri, canon, axisOf, groups } = pools(geometry, matrixWorld);
  yield;
  const atlas = rimAtlas();
  let drawn = false;
  for (const group of groups) {
    drawn = drawPool(atlas, pos, tri, canon, group.faces, axisOf[group.faces[0]], uv) || drawn;
    yield;
  }
  if (drawn) atlas.texture.needsUpdate = true;
  return uv;
}

const pendingRims = new WeakSet();
const readyListeners = new Set();
const rimsWanted = [];
let rimming = null;

async function rimInTurn() {
  while (rimsWanted.length) {
    const { geometry, matrixWorld } = rimsWanted.shift();
    geometry.setAttribute('waterRim', new THREE.BufferAttribute(await inSlices(rimField(geometry, matrixWorld)), 2));
    pendingRims.delete(geometry);
    for (const listener of readyListeners) listener();
  }
  rimming = null;
}

function prepareGeometry(geometry, object) {
  if (geometry.attributes.waterRim || pendingRims.has(geometry) || !geometry.attributes.position) return;
  pendingRims.add(geometry);
  object.updateWorldMatrix(true, false);
  rimsWanted.push({ geometry, matrixWorld: object.matrixWorld.clone() });
  if (rimming) return;
  rimming = rimInTurn();
  drawnAfter(rimming);
}

export function rimWater(meshes) {
  for (const mesh of meshes) prepareGeometry(mesh.geometry, mesh);
  return rimming ?? Promise.resolve();
}

export function onWaterReady(listener) {
  readyListeners.add(listener);
}

const vertexHead = `
attribute vec2 waterRim;
varying vec3 vWaterPos;
varying vec3 vWaterNormal;
varying vec3 vWaterRim;
`;

const vertexBody = `
mat4 waterModel = modelMatrix;
#ifdef USE_INSTANCING
waterModel = modelMatrix * instanceMatrix;
#endif
vec4 waterWorld = waterModel * vec4(transformed, 1.0);
vWaterPos = waterWorld.xyz;
vWaterNormal = mat3(waterModel) * objectNormal;
vWaterRim = vec3(waterRim, (length(waterModel[0].xyz) + length(waterModel[1].xyz) + length(waterModel[2].xyz)) / 3.0);
`;

const fragmentHead = `
uniform float uWaterTime;
uniform vec2 uWaterFlow;
uniform sampler2D uWaterTex;
uniform sampler2D uWaterRimTex;
varying vec3 vWaterPos;
varying vec3 vWaterNormal;
varying vec3 vWaterRim;

vec3 waterSky(vec3 r) {
  vec3 horizon = vec3(0.95, 0.97, 1.0);
  vec3 zenith = vec3(0.5, 0.68, 1.0);
  vec3 sky = mix(horizon, zenith, sqrt(max(r.y, 0.0)));
  return mix(sky, vec3(0.40, 0.48, 0.44), 0.6 * (1.0 - smoothstep(0.0, 0.3, r.y)));
}

float waterHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float waterCaustic(float b) {
  return b * b * 7.0;
}
`;

const fragmentBody = `
vec3 wP = vWaterPos;
vec3 wN0 = normalize(vWaterNormal);
vec3 wV = normalize(cameraPosition - wP);
float wT = uWaterTime;
float wFoot = max(length(fwidth(wP)), 1e-4);
float wCaus = 1.0;
float wSun = 1.0;
float wSky = 1.0;
vec3 wN;
vec3 wCol;
float wRough;
float wAlpha = 1.0;
float wGlint = 0.0;

#ifdef WATER_FOAM
float wRed = vColor.r;
wSun = clamp(max(max(vColor.r, vColor.g), vColor.b) * 1.15, 0.0, 1.0);
#else
float wRed = 0.0;
#endif

{
  vec2 xz = wP.xz;
  float wDetail = 1.0 - smoothstep(0.03, 0.25, wFoot);

  #ifdef WATER_BED
  vec2 flowing = vec2(dot(xz, vec2(uWaterFlow.y, -uWaterFlow.x)), dot(xz, uWaterFlow)) * vec2(1.0, 0.42);
  vec2 uvA = flowing * 0.3 - vec2(0.0, 0.09) * wT;
  mat2 rotB = mat2(0.96, 0.28, -0.28, 0.96);
  vec2 uvB = rotB * flowing * 0.7 - vec2(0.0, 0.14) * wT;
  #else
  vec2 uvA = xz * 0.21 + vec2(0.017, 0.008) * wT;
  mat2 rotB = mat2(0.8, 0.6, -0.6, 0.8);
  vec2 uvB = rotB * xz * 0.52 + vec2(-0.015, 0.024) * wT;
  #endif
  vec4 tA = texture2D(uWaterTex, uvA);
  vec4 tB = texture2D(uWaterTex, uvB);
  vec2 slope = (tA.rg - 0.5) * 0.5 + (transpose(rotB) * (tB.rg - 0.5)) * 0.24 * wDetail;

  vec2 dPx = dFdx(xz);
  vec2 dPy = dFdy(xz);
  float wRing = 0.0;
  #ifdef WATER_FOAM
  float rx = dFdx(wRed);
  float ry = dFdy(wRed);
  float det = dPx.x * dPy.y - dPx.y * dPy.x;
  float solvable = float(abs(det) > 1e-9);
  vec2 grad = vec2(rx * dPy.y - ry * dPx.y, ry * dPx.x - rx * dPy.x) / (det + 1.0 - solvable) * solvable;
  float gLen = length(grad);
  float ringing = float(gLen > 1e-5) * float(wRed > 0.005);
  float ringPhase = wRed * 110.0 + wT * 5.0;
  float env = smoothstep(0.0, 0.12, wRed) * (1.0 - smoothstep(0.38, 0.5, wRed));
  float ringFade = 1.0 - smoothstep(0.3, 1.0, gLen * 110.0 / 6.2832 * wFoot * 4.0);
  wRing = env * ringFade * ringing;
  slope += (grad / max(gLen, 1e-5)) * cos(ringPhase) * wRing * 0.2;
  #endif

  vec3 flatN = normalize(vec3(-slope.x, sign(wN0.y), -slope.y));

  float rim = texture2D(uWaterRimTex, vWaterRim.xy).r * vWaterRim.z;
  float rimNear = 1.0 - exp(-rim / 0.7);
  #ifdef WATER_CLEAR
  float depth = mix(0.3, 0.8, 1.0 - exp(-rim / 1.5));
  #else
  float depth = mix(0.3, 1.1, 1.0 - exp(-rim / 3.0));
  #endif

  vec3 rd = refract(-wV, flatN, 0.75);
  float down = max(-rd.y, 0.22);
  vec2 fP = xz + rd.xz / down * depth + slope * 0.08;

  vec2 tc = fP * 1.1;
  vec2 ti = floor(tc);
  vec2 tf = fract(tc);
  float th = waterHash(ti);
  float tEdge = min(min(tf.x, 1.0 - tf.x), min(tf.y, 1.0 - tf.y));
  float tw = fwidth(tc.x) + fwidth(tc.y);

  vec2 cA = fP * 0.3 + vec2(0.031, 0.013) * wT;
  vec2 cB = rotB * fP * 0.38 + vec2(-0.021, 0.027) * wT;
  float c1 = waterCaustic(texture2D(uWaterTex, cA, 0.8).b);
  float c2 = waterCaustic(texture2D(uWaterTex, cB, 0.8).b);

  float qx = dFdx(rim);
  float qy = dFdy(rim);

  #ifdef WATER_FOAM
  float f1 = texture2D(uWaterTex, xz * 1.9 + vec2(0.0, wT * 0.11)).a;
  float f2 = texture2D(uWaterTex, rotB * xz * 4.3 - vec2(wT * 0.17, 0.0)).a;
  #endif

  vec2 hz = normalize(wN0.xz + vec2(1e-5, 0.0));
  vec2 tang = vec2(-hz.y, hz.x);
  float u = dot(wP.xz, tang);
  float ang = atan(hz.y, hz.x) * 0.159155;
  vec4 s1 = texture2D(uWaterTex, vec2(u * 2.3 + ang * 3.0, wP.y * 0.11 + wT * 0.9));
  vec4 s2 = texture2D(uWaterTex, vec2(u * 4.7 + ang * 7.0 + 0.37, wP.y * 0.23 + wT * 1.7));
  vec4 s3 = texture2D(uWaterTex, vec2(u * 0.27 + ang + 0.71, wP.y * 0.03 + wT * 0.28));

  if (abs(wN0.y) > 0.92) {
    wN = flatN;
    float grout = smoothstep(0.01, 0.01 + tw + 0.015, tEdge);
    grout = mix(grout, 0.96, smoothstep(0.08, 0.35, tw));
    vec3 stone = mix(vec3(0.74, 0.76, 0.73), vec3(0.82, 0.82, 0.78), th);
    stone = mix(stone, vec3(0.78, 0.79, 0.75), smoothstep(0.08, 0.35, tw)) * mix(0.9, 1.0, grout);

    float caustic = 0.55 + 0.75 * min(c1, c2);
    caustic = mix(1.0, caustic, (1.0 - smoothstep(0.05, 0.4, wFoot)) * mix(0.4, 1.0, rimNear));

    vec2 rimGrad = vec2(0.0);
    {
      float qd = dPx.x * dPy.y - dPx.y * dPy.x;
      if (abs(qd) > 1e-9) rimGrad = vec2(qx * dPy.y - qy * dPx.y, qy * dPx.x - qx * dPy.x) / qd;
    }
    float wallShade = 0.0;
    #if NUM_DIR_LIGHTS > 0
    vec3 sunW = normalize((vec4(directionalLights[0].direction, 0.0) * viewMatrix).xyz);
    float sunFlat = length(sunW.xz);
    if (sunFlat > 1e-3 && dot(rimGrad, rimGrad) > 1e-4) {
      float towardWall = dot(-normalize(rimGrad), sunW.xz / sunFlat);
      float reach = (depth + 0.14) * sunFlat / max(sunW.y, 0.1);
      wallShade = smoothstep(0.0, 0.35, towardWall) * (1.0 - smoothstep(reach * 0.75, reach * 1.15, rim));
    }
    #endif

    float path = depth + depth / down;
    vec3 sigma = vec3(0.78, 0.2, 0.1);
    vec3 trans = exp(-sigma * path);
    vec3 scatter = vec3(0.03, 0.17, 0.26);
    vec3 floorLight = stone * trans * 0.42;
    vec3 under = floorLight + scatter * (1.0 - trans) * 0.42;
    under *= 1.0 + 0.2 * (pow(0.5 + 0.5 * sin(wRing > 0.0 ? wRed * 110.0 + wT * 5.0 : 0.0), 3.0) - 0.2) * wRing;
    float occl = mix(0.62, 1.0, rimNear) * mix(0.72, 1.0, smoothstep(0.0, 0.3, rim));
    under *= occl;

    float floorShare = dot(floorLight * occl, vec3(0.3, 0.6, 0.1)) / max(dot(under, vec3(0.3, 0.6, 0.1)), 1e-4);
    wCaus = mix(1.0, caustic * (1.0 - 0.72 * wallShade), floorShare);

    float fres = pow(1.0 - clamp(dot(wN, wV), 0.0, 1.0), 5.0);
    wCol = under;
    wRough = 0.05 + clamp(wFoot * 0.25, 0.0, 0.25);
    #if NUM_DIR_LIGHTS > 0
    vec3 gN = normalize(vec3(-slope.x * 2.2, 1.0, -slope.y * 2.2));
    float spark = pow(max(dot(gN, normalize(sunW + wV)), 0.0), 1400.0);
    wGlint = spark * wDetail * 10.0;
    #endif

    #ifdef WATER_FOAM
    if (wRed > 0.4) {
      float foamMask = smoothstep(0.45, 0.85, wRed);
      float foam = smoothstep(0.3, 0.7, foamMask * 1.15 - (1.0 - f1) * 0.45 - (1.0 - f2) * 0.35);
      wCol = mix(wCol, vec3(0.93, 0.96, 0.96), foam);
      wCaus = mix(wCaus, 1.0, foam);
      wRough = mix(wRough, 0.5, foam);
    }
    #endif

    #ifdef WATER_BED
    float bedDepth = vColor.b * 2.0;
    float deepness = 1.0 - exp(-bedDepth * 2.2);
    float bedFoam = 0.0;
    #ifdef WATER_FOAM
    bedFoam = smoothstep(0.45, 0.85, wRed) * smoothstep(0.3, 0.7, smoothstep(0.45, 0.85, wRed) * 1.15 - (1.0 - f1) * 0.45 - (1.0 - f2) * 0.35);
    #endif
    wCol = mix(mix(vec3(0.07, 0.2, 0.17), vec3(0.01, 0.075, 0.095), deepness), vec3(0.93, 0.96, 0.96), bedFoam);
    wCaus = 1.0;
    wAlpha = mix(mix(0.08, 0.92, deepness * deepness), 1.0, max(fres * 0.8, bedFoam));
    #elif defined(WATER_CLEAR)
    wAlpha = mix(0.62, 0.92, 1.0 - exp(-rim / 1.2));
    wAlpha = mix(wAlpha, 1.0, fres);
    #endif
  } else {
    float streak = mix(s1.a * s2.a, s3.a * s3.a, smoothstep(0.03, 0.3, wFoot));
    float white = smoothstep(0.08, 0.55, streak);
    #ifdef WATER_FOAM
    white = max(white, smoothstep(0.45, 1.0, wRed) * smoothstep(0.02, 0.3, s2.a));
    #endif
    float rim2 = pow(1.0 - abs(dot(wN0, wV)), 2.0);
    wCol = mix(vec3(0.16, 0.36, 0.40), vec3(0.97, 0.99, 1.0), clamp(white + rim2 * 0.5, 0.0, 1.0));
    vec2 sl = (s1.rg - 0.5) * 1.2 + (s2.rg - 0.5) * 0.8;
    vec3 side = normalize(vec3(tang.x, 0.0, tang.y));
    wN = normalize(wN0 + side * sl.x + vec3(0.0, sl.y * 0.6, 0.0));
    wRough = mix(0.08, 0.5, white);
    wSky = 0.8;
    #ifdef WATER_CLEAR
    wAlpha = mix(0.35, 0.95, clamp(white + rim2, 0.0, 1.0));
    #endif
  }
}

diffuseColor.rgb = wCol;
diffuseColor.a = wAlpha;
roughnessFactor = wRough;
normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);
`;

const radianceBody = `
#if defined( RE_IndirectSpecular )
vec3 wR = reflect(-wV, wN);
wR.y = abs(wR.y);
radiance = waterSky(wR) * wSky * 0.72;
#endif
`;

const lightBody = `
reflectedLight.directDiffuse *= wCaus * wSun;
reflectedLight.directSpecular *= wSun;
reflectedLight.directSpecular += wGlint * wSun * reflectedLight.directDiffuse / max(diffuseColor.rgb * max(wCaus, 0.05), vec3(0.02));
`;

export function waterMaterial({ foam = false, clear = false, bed = false } = {}) {
  if (!drawn('water')) return new THREE.MeshStandardMaterial({ color: feature('water').params.colour.value, roughness: 0.06, metalness: 0 });
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.06,
    metalness: 0,
    vertexColors: foam || bed,
    transparent: clear || bed,
    depthWrite: !(clear || bed),
  });
  const texture = waterTexture();
  material.onBeforeRender = (renderer, scene, camera, geometry, object) => {
    shared.inView = true;
    prepareGeometry(geometry, object);
  };
  const downstream = (feature('water').params.flow.value * Math.PI) / 180;
  patchMaterial(material, 'water', (shader) => {
    shader.uniforms.uWaterTime = shared.time;
    shader.uniforms.uWaterFlow = { value: new THREE.Vector2(Math.sin(downstream), Math.cos(downstream)) };
    shader.uniforms.uWaterTex = { value: texture };
    shader.uniforms.uWaterRimTex = { value: rimAtlas().texture };
    shader.defines = shader.defines || {};
    if (foam) shader.defines.WATER_FOAM = '';
    if (clear) shader.defines.WATER_CLEAR = '';
    if (bed) shader.defines.WATER_BED = '';
    shader.vertexShader = patched(shader.vertexShader,
      after('common', '\n' + vertexHead),
      after('project_vertex', '\n' + vertexBody));
    shader.fragmentShader = patched(shader.fragmentShader,
      after('common', '\n' + fragmentHead),
      ['#include <color_fragment>', ''],
      after('normal_fragment_maps', '\n' + fragmentBody),
      after('lights_fragment_maps', '\n' + radianceBody),
      after('lights_fragment_end', '\n' + lightBody));
  }, `water-${foam ? 1 : 0}${clear ? 1 : 0}${bed ? 1 : 0}-${downstream}`);
  return material;
}

