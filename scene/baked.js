import { BufferAttribute, BufferGeometry, Color, SRGBColorSpace } from 'three';
import { drain } from '../shared/slices.js';

const BAKE_FORMAT = 'studio-bake/1';
const MAGIC = 0x31424846;
const STEPS = 65535;
const FINEST = 2 ** -12;
const stepFor = (span) => Math.max(FINEST, 2 ** Math.ceil(Math.log2(span / STEPS)));
const align = (n) => (n + 3) & ~3;

export function boundsOf(layers) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const { position } of layers) {
    for (let i = 0; i < position.length; i += 3) {
      for (let a = 0; a < 3; a++) {
        const v = position[i + a];
        if (v < min[a]) min[a] = v;
        if (v > max[a]) max[a] = v;
      }
    }
  }
  return { min, max };
}

export function encodeBake({ meta, layers }, bounds = boundsOf(layers)) {
  const step = bounds.min.map((m, a) => stepFor(bounds.max[a] - m)), min = bounds.min.map((m, a) => Math.floor(m / step[a]) * step[a]), { max } = bounds;
  let offset = 0;
  const table = layers.map(({ kind, position, index, materials, uv, normal, effect, facts, cell }) => {
    const vertices = position.length / 3, wide = vertices > 65535;
    const entry = { kind, vertices, triangles: index.length / 3, indexBytes: wide ? 4 : 2, materials, ...(effect && { effect }), ...(cell && { cell }), position: offset };
    offset = align(offset + vertices * 6);
    entry.color = offset;
    offset = align(offset + vertices * 3);
    entry.index = offset;
    offset = align(offset + index.length * entry.indexBytes);
    if (uv) {
      entry.uv = offset;
      offset += vertices * 8;
    }
    if (normal) {
      entry.normal = offset;
      offset = align(offset + vertices * 3);
    }
    if (facts) {
      entry.facts = facts.map(({ name, size }) => {
        const at = offset;
        offset += vertices * size * 4;
        return { name, size, at };
      });
    }
    return entry;
  });
  const head = { meta: { ...meta, format: BAKE_FORMAT, bounds: { min, max, step }, triangles: table.reduce((s, l) => s + l.triangles, 0) }, layers: table };
  const json = new TextEncoder().encode(JSON.stringify(head));
  const start = align(8 + json.length);
  const bytes = new Uint8Array(start + offset);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, json.length, true);
  bytes.set(json, 8);
  bytes.fill(0x20, 8 + json.length, start);
  layers.forEach(({ position, color, index, uv, normal, facts }, k) => {
    const t = table[k];
    const q = new Uint16Array(bytes.buffer, start + t.position, t.vertices * 3);
    for (let i = 0; i < q.length; i++) q[i] = Math.round(position[i] / step[i % 3]) - min[i % 3] / step[i % 3];
    bytes.set(color, start + t.color);
    (t.indexBytes === 4 ? new Uint32Array(bytes.buffer, start + t.index, index.length) : new Uint16Array(bytes.buffer, start + t.index, index.length)).set(index);
    if (uv) new Float32Array(bytes.buffer, start + t.uv, uv.length).set(uv);
    if (normal) new Int8Array(bytes.buffer, start + t.normal, normal.length).set(normal);
    facts?.forEach(({ values }, f) => new Float32Array(bytes.buffer, start + t.facts[f].at, values.length).set(values));
  });
  return bytes;
}

let linear = null;
function linearTable() {
  if (linear) return linear;
  const c = new Color();
  linear = new Float32Array(256);
  for (let i = 0; i < 256; i++) linear[i] = c.setRGB(i / 255, i / 255, i / 255, SRGBColorSpace).r;
  return linear;
}

export function openBakeHead(buffer) {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== MAGIC) throw new Error('not a studio bake');
  const length = view.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length)));
  if (head.meta.format !== BAKE_FORMAT) throw new Error(`unsupported bake format ${head.meta.format}`);
  const start = align(8 + length), { min, step } = head.meta.bounds, lut = linearTable();
  const origin = min.map((m, a) => m / step[a]);
  const layer = (k, buffer, at = 0) => {
    const t = head.layers[k], base = start - at;
    const q = new Uint16Array(buffer, base + t.position, t.vertices * 3);
    const srgb = new Uint8Array(buffer, base + t.color, t.vertices * 3);
    const position = new Float32Array(q.length), color = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) {
      const a = i % 3;
      position[i] = (origin[a] + q[i]) * step[a];
      color[i] = lut[srgb[i]];
    }
    const index = (t.indexBytes === 4 ? new Uint32Array(buffer, base + t.index, t.triangles * 3) : new Uint16Array(buffer, base + t.index, t.triangles * 3)).slice();
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('color', new BufferAttribute(color, 3));
    geometry.setIndex(new BufferAttribute(index, 1));
    if (t.uv !== undefined) geometry.setAttribute('surfaceUv', new BufferAttribute(new Float32Array(buffer, base + t.uv, t.vertices * 2).slice(), 2));
    if (t.normal !== undefined) geometry.setAttribute('normal', new BufferAttribute(new Int8Array(buffer, base + t.normal, t.vertices * 3).slice(), 3, true));
    for (const { name, size, at: from } of t.facts ?? []) geometry.setAttribute(name, new BufferAttribute(new Float32Array(buffer, base + from, t.vertices * size).slice(), size));
    return { kind: t.kind, geometry, materials: t.materials, effect: t.effect, cell: t.cell };
  };
  return { meta: head.meta, count: head.layers.length, start, layers: head.layers, layer };
}

function openBake(input) {
  const buffer = ArrayBuffer.isView(input) ? input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) : input;
  const bake = openBakeHead(buffer);
  return { ...bake, layer: (k) => bake.layer(k, buffer) };
}

function* decodingBake(input, { without = [] } = {}) {
  const bake = openBake(input), layers = [];
  for (const [k, { kind }] of bake.layers.entries()) {
    if (without.includes(kind)) continue;
    layers.push(bake.layer(k));
    yield;
  }
  return { meta: bake.meta, layers };
}

export const decodeBake = (input, options) => drain(decodingBake(input, options));
