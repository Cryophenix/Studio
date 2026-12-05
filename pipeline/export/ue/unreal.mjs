import { mkdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeAtomic } from '../../../tools/atomic.mjs';
import { glbOf, modelBounds, readModel, triangleCount } from '../glb.mjs';
import { modelOf } from '../object.mjs';

const MOST_UV_SETS = 4;
const UV = /^TEXCOORD_(\d+)$/;

function withNormals(part) {
  if (part.attributes.NORMAL) return part;
  const position = part.attributes.POSITION.values, normal = new Float32Array(position.length), { indices } = part;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
    const e1 = [0, 1, 2].map((k) => position[b + k] - position[a + k]), e2 = [0, 1, 2].map((k) => position[c + k] - position[a + k]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) normal[v + k] += n[k];
  }
  for (let i = 0; i < normal.length; i += 3) {
    const length = Math.hypot(normal[i], normal[i + 1], normal[i + 2]) || 1;
    for (let k = 0; k < 3; k++) normal[i + k] /= length;
  }
  return { ...part, attributes: { ...part.attributes, NORMAL: { values: normal, width: 3 } } };
}

function merged(parts) {
  const names = [...new Set(parts.flatMap((part) => Object.keys(part.attributes)))].filter((name) => name !== 'TANGENT' || parts.every((part) => part.attributes.TANGENT));
  const counts = parts.map((part) => part.attributes.POSITION.values.length / 3), total = counts.reduce((a, b) => a + b, 0);
  const attributes = Object.fromEntries(names.map((name) => {
    const width = Math.max(...parts.map((part) => part.attributes[name]?.width ?? 0));
    const out = new Float32Array(total * width), white = /^COLOR_/.test(name);
    let at = 0;
    parts.forEach((part, k) => {
      const own = part.attributes[name];
      if (!own && white) out.fill(1, at * width, (at + counts[k]) * width);
      else if (!own) out.fill(0, at * width, (at + counts[k]) * width);
      else if (own.width === width) out.set(own.values, at * width);
      else for (let v = 0; v < counts[k]; v++) {
        out.set(own.values.subarray(v * own.width, v * own.width + own.width), (at + v) * width);
        out[(at + v) * width + width - 1] = 1;
      }
      at += counts[k];
    });
    return [name, { values: out, width }];
  }));
  const indices = new Uint32Array(parts.reduce((sum, part) => sum + part.indices.length, 0));
  let at = 0, base = 0;
  parts.forEach((part, k) => {
    for (let i = 0; i < part.indices.length; i++) indices[at + i] = part.indices[i] + base;
    at += part.indices.length;
    base += counts[k];
  });
  return { attributes, indices };
}

function withoutFlat({ attributes, indices }, flat) {
  const position = attributes.POSITION.values, kept = new Uint32Array(indices.length);
  let count = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
    const ab = [position[b] - position[a], position[b + 1] - position[a + 1], position[b + 2] - position[a + 2]];
    const ac = [position[c] - position[a], position[c + 1] - position[a + 1], position[c + 2] - position[a + 2]];
    const bc = [position[c] - position[b], position[c + 1] - position[b + 1], position[c + 2] - position[b + 2]];
    const twiceArea = Math.hypot(ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]);
    const longest = Math.max(Math.hypot(...ab), Math.hypot(...ac), Math.hypot(...bc));
    if (!(twiceArea / longest >= flat)) continue;
    kept.set(indices.subarray(t, t + 3), count);
    count += 3;
  }
  const used = new Int32Array(position.length / 3).fill(-1);
  let vertices = 0;
  const order = kept.subarray(0, count).map((v) => (used[v] < 0 ? (used[v] = vertices++) : used[v]));
  const compact = Object.fromEntries(Object.entries(attributes).map(([name, { values, width }]) => {
    const out = new Float32Array(vertices * width);
    for (let v = 0; v < used.length; v++) if (used[v] >= 0) out.set(values.subarray(v * width, v * width + width), used[v] * width);
    return [name, { values: out, width }];
  }));
  return { attributes: compact, indices: order, dropped: (indices.length - count) / 3 };
}

export function forUnreal(model, { flat }) {
  const slots = [...new Set(model.parts.map((part) => model.materials[part.material].name))];
  const uvSets = model.parts.flatMap((part) => Object.keys(part.attributes).map((name) => UV.exec(name)?.[1])).filter(Boolean).map(Number);
  if (uvSets.some((set) => set >= MOST_UV_SETS)) throw new Error(`${model.name} has ${Math.max(...uvSets) + 1} UV sets; Nanite reads at most ${MOST_UV_SETS}`);
  const materials = slots.map((name) => model.materials.find((material) => material.name === name));
  let dropped = 0;
  const parts = slots.flatMap((name, material) => {
    const own = model.parts.filter((part) => model.materials[part.material].name === name).map(withNormals);
    const clean = withoutFlat(merged(own), flat);
    dropped += clean.dropped;
    return clean.indices.length ? [{ material, attributes: clean.attributes, indices: clean.indices }] : [];
  });
  if (!parts.length) throw new Error(`${model.name} has no triangle left`);
  return { model: { ...model, materials, parts }, dropped };
}

export async function sourceModel(input, { out, args }) {
  if (/\.glb$/i.test(input)) return readModel(input);
  const module = await import(pathToFileURL(resolve(input)).href);
  if (typeof module.default !== 'function') throw new Error(`${input} has no default export that builds the model`);
  return modelOf(await module.default({ out, args }));
}

export async function exportUe(input, { out, flat, args = [] }) {
  mkdirSync(out, { recursive: true });
  const source = await sourceModel(input, { out, args });
  const { model, dropped } = forUnreal(source, { flat });
  const file = join(out, `${model.name}.glb`);
  const bytes = await glbOf(model, { generator: 'studio export ue' });
  writeAtomic(file, bytes);
  const { min, max } = modelBounds(model);
  const report = {
    file: basename(file),
    bytes: bytes.length,
    triangles: triangleCount(model),
    dropped,
    materials: model.parts.map((part) => ({ name: model.materials[part.material].name, triangles: part.indices.length / 3 })),
    bounds: { min, max },
  };
  writeAtomic(join(out, `${model.name}.json`), `${JSON.stringify({ ...model.extras, export: report }, null, 2)}\n`);
  return report;
}
