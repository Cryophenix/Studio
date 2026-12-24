export const WORLD_FORMAT = 'world/2';

export const PROGRAMS = ['surface', 'leaves', 'glass', 'water', 'flame'];

export const VERTEX = {
  stride: 20,
  position: { at: 0, type: 'uint16', size: 3 },
  material: { at: 6, type: 'uint16', size: 1 },
  normal: { at: 8, type: 'int8', size: 2, normalized: true },
  occlusion: { at: 10, type: 'uint8', size: 1, normalized: true },
  uv: { at: 12, type: 'uint16', size: 2 },
  colour: { at: 16, type: 'uint8', size: 4, normalized: true },
};

export const MATERIAL_COLUMNS = [
  'set', 'tileU', 'tileV', 'veins',
  'tintR', 'tintG', 'tintB', 'opacity',
  'figureR', 'figureG', 'figureB', 'stagger',
  'roughness', 'metalness', 'bump', 'finish',
  'glowR', 'glowG', 'glowB', 'glow',
  'slide', 'shuffle', 'rows', 'columns',
];
export const FINISHES = ['plain', 'satin', 'watered', 'damask', 'velvet', 'crushed', 'weave', 'leaf', 'cloth', 'ice', 'crystal', 'blossom', 'snow', 'clear', 'street', 'rooms', 'amber', 'water', 'woven', 'bars', 'dome'];
export const SLIDES = ['none', 'along', 'both'];

export const PICTURE_SHAPES = [[1024, 1024], [2048, 1024]];
export const PICTURES = ['colour', 'normal', 'orm'];

export const PIECE = { stride: 28, position: 0, model: 12, turn: 14, scale: 16, node: 22, tint: 24 };
const TURN_STEPS = 65536;
const SCALE_STEPS = 1024;

export const CELL_KINDS = ['room', 'shell', 'ground', 'far'];
export const OUTSIDE = -1;

const STEPS = 65535;
const MAGIC = 0x31444c57;
const HEAD_WORDS = 3 + PROGRAMS.length + 10;
const HEAD_BYTES = HEAD_WORDS * 4;
const SOLID = { stride: 8, words: 10 };
const LIGHT_STRIDE = 4;
const LIGHT_HEAD = 24;
const UNUSED = 0xffffffff;

const aligned = (n) => (n + 3) & ~3;
const byte = (value) => Math.max(0, Math.min(255, Math.round(value * 255)));

function octahedral(x, y, z) {
  const sum = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / sum, v = y / sum;
  // the lower half of the octahedron folds over the diagonals of the square
  if (z < 0) [u, v] = [(1 - Math.abs(v)) * (u >= 0 ? 1 : -1), (1 - Math.abs(u)) * (v >= 0 ? 1 : -1)];
  return [Math.round(u * 127), Math.round(v * 127)];
}

export function normalOf(u, v) {
  let x = u / 127, y = v / 127;
  const z = 1 - Math.abs(x) - Math.abs(y), under = Math.max(0, -z);
  x += x >= 0 ? -under : under;
  y += y >= 0 ? -under : under;
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

function spanOf(values, width) {
  const low = new Array(width).fill(Infinity), high = new Array(width).fill(-Infinity);
  for (let i = 0; i < values.length; i += width) {
    for (let k = 0; k < width; k++) {
      const value = values[i + k];
      if (value < low[k]) low[k] = value;
      if (value > high[k]) high[k] = value;
    }
  }
  return low.map((from, k) => ({ from: Number.isFinite(from) ? from : 0, step: high[k] > from ? (high[k] - from) / STEPS : 1 / STEPS }));
}

function packedVertices({ positions, normals, uvs, colours, occlusion, materials }, place, lay) {
  const count = positions.length / 3, bytes = new Uint8Array(count * VERTEX.stride), view = new DataView(bytes.buffer);
  for (let v = 0; v < count; v++) {
    const at = v * VERTEX.stride;
    for (let k = 0; k < 3; k++) view.setUint16(at + k * 2, Math.round((positions[v * 3 + k] - place[k].from) / place[k].step), true);
    view.setUint16(at + VERTEX.material.at, materials[v], true);
    const [u, w] = octahedral(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]);
    view.setInt8(at + VERTEX.normal.at, u);
    view.setInt8(at + VERTEX.normal.at + 1, w);
    bytes[at + VERTEX.occlusion.at] = occlusion ? occlusion[v] : 255;
    for (let k = 0; k < 2; k++) view.setUint16(at + VERTEX.uv.at + k * 2, Math.round((uvs[v * 2 + k] - lay[k].from) / lay[k].step), true);
    for (let k = 0; k < 4; k++) bytes[at + VERTEX.colour.at + k] = colours ? colours[v * 4 + k] : 255;
  }
  return bytes;
}

function withoutTwins(bytes, stride, indices) {
  const words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4), width = stride / 4;
  const mask = 2 ** Math.ceil(Math.log2(Math.max(2, indices.length) * 2)) - 1, slots = new Uint32Array(mask + 1).fill(UNUSED);
  const kept = new Uint32Array(Math.min(indices.length, words.length / width)), into = new Uint32Array(indices.length);
  let count = 0;
  for (let i = 0; i < indices.length; i++) {
    const from = indices[i] * width;
    let hash = 0;
    for (let k = 0; k < width; k++) hash = Math.imul(hash ^ words[from + k], 0x9e3779b1) ^ (hash >>> 15);
    let slot = (hash ^ (hash >>> 13)) & mask;
    for (; slots[slot] !== UNUSED; slot = (slot + 1) & mask) {
      const other = kept[slots[slot]] * width;
      let k = 0;
      while (k < width && words[other + k] === words[from + k]) k++;
      if (k === width) break;
    }
    if (slots[slot] === UNUSED) {
      kept[count] = indices[i];
      slots[slot] = count++;
    }
    into[i] = slots[slot];
  }
  const packed = new Uint32Array(count * width);
  for (let v = 0; v < count; v++) for (let k = 0; k < width; k++) packed[v * width + k] = words[kept[v] * width + k];
  return { vertices: new Uint8Array(packed.buffer), indices: into, count };
}

const withoutSlivers = (indices) => {
  const kept = new Uint32Array(indices.length);
  let n = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t], b = indices[t + 1], c = indices[t + 2];
    if (a === b || b === c || a === c) continue;
    kept[n++] = a;
    kept[n++] = b;
    kept[n++] = c;
  }
  return kept.slice(0, n);
};

function ordered(bytes, stride, indices, encoder) {
  const { vertices, indices: merged, count } = withoutTwins(bytes, stride, indices), triangles = withoutSlivers(merged);
  if (!triangles.length) return { vertices: new Uint8Array(0), indices: triangles, count: 0 };
  const [remap, unique] = encoder.reorderMesh(triangles, true, true), moved = new Uint8Array(unique * stride);
  for (let v = 0; v < count; v++) if (remap[v] !== UNUSED) moved.set(vertices.subarray(v * stride, (v + 1) * stride), remap[v] * stride);
  return { vertices: moved, indices: triangles, count: unique };
}

function joined(parts) {
  const bytes = new Uint8Array(parts.reduce((sum, part) => aligned(sum) + part.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), at);
    at += aligned(part.byteLength);
  }
  return bytes;
}

export function encodeMesh(mesh, encoder) {
  const place = spanOf(mesh.positions, 3), lay = spanOf(mesh.uvs, 2), packed = packedVertices(mesh, place, lay);
  const parts = PROGRAMS.map((program) => ordered(packed, VERTEX.stride, mesh.triangles[program] ?? new Uint32Array(0), encoder));
  const vertices = parts.reduce((sum, part) => sum + part.count, 0), corners = parts.reduce((sum, part) => sum + part.indices.length, 0);
  const all = new Uint8Array(vertices * VERTEX.stride), indices = new Uint32Array(corners);
  let base = 0, first = 0;
  for (const part of parts) {
    all.set(part.vertices, base * VERTEX.stride);
    for (let i = 0; i < part.indices.length; i++) indices[first + i] = part.indices[i] + base;
    base += part.count;
    first += part.indices.length;
  }
  const vertexBytes = vertices ? encoder.encodeVertexBuffer(all, vertices, VERTEX.stride) : new Uint8Array(0);
  const indexBytes = corners ? encoder.encodeIndexBuffer(new Uint8Array(indices.buffer), corners, 4) : new Uint8Array(0);
  const head = new DataView(new ArrayBuffer(HEAD_BYTES));
  [MAGIC, vertices, vertexBytes.byteLength, ...parts.map((part) => part.indices.length)].forEach((value, k) => head.setUint32(k * 4, value, true));
  [...place, ...lay].flatMap(({ from, step }) => [from, step]).forEach((value, k) => head.setFloat32((3 + PROGRAMS.length + k) * 4, value, true));
  return joined([head, vertexBytes, indexBytes]);
}

export function decodeMesh(bytes, decoder, { base = 0 } = {}) {
  const head = new DataView(bytes.buffer, bytes.byteOffset, HEAD_BYTES);
  if (head.getUint32(0, true) !== MAGIC) throw new Error('not a mesh of a world pack');
  const count = head.getUint32(4, true), vertexBytes = head.getUint32(8, true), counts = PROGRAMS.map((_, k) => head.getUint32((3 + k) * 4, true));
  const [x, stepX, y, stepY, z, stepZ, u, stepU, v, stepV] = Array.from({ length: 10 }, (_, k) => head.getFloat32((3 + PROGRAMS.length + k) * 4, true));
  const corners = counts.reduce((sum, n) => sum + n, 0), vertices = new Uint8Array(count * VERTEX.stride), indices = new Uint32Array(corners);
  if (count) decoder.decodeVertexBuffer(vertices, count, VERTEX.stride, bytes.subarray(HEAD_BYTES, HEAD_BYTES + vertexBytes));
  if (corners) decoder.decodeIndexBuffer(new Uint8Array(indices.buffer), corners, 4, bytes.subarray(HEAD_BYTES + aligned(vertexBytes)));
  if (base) for (let i = 0; i < corners; i++) indices[i] += base;
  let first = 0;
  const draws = counts.flatMap((n, k) => {
    const draw = { program: PROGRAMS[k], first, count: n };
    first += n;
    return n ? [draw] : [];
  });
  return { count, vertices, indices, draws, from: [x, y, z], step: [stepX, stepY, stepZ], uvFrom: [u, v], uvStep: [stepU, stepV] };
}

export function encodeSolid({ positions, wet = null, indices }, encoder) {
  const place = spanOf(positions, 3), count = positions.length / 3, packed = new Uint8Array(count * SOLID.stride), view = new DataView(packed.buffer);
  for (let v = 0; v < count; v++) {
    for (let k = 0; k < 3; k++) view.setUint16(v * SOLID.stride + k * 2, Math.round((positions[v * 3 + k] - place[k].from) / place[k].step), true);
    view.setUint16(v * SOLID.stride + 6, wet?.[v] ? 1 : 0, true);
  }
  const part = ordered(packed, SOLID.stride, indices, encoder);
  const vertexBytes = part.count ? encoder.encodeVertexBuffer(part.vertices, part.count, SOLID.stride) : new Uint8Array(0);
  const indexBytes = part.count ? encoder.encodeIndexBuffer(new Uint8Array(part.indices.buffer), part.indices.length, 4) : new Uint8Array(0);
  const head = new DataView(new ArrayBuffer(SOLID.words * 4));
  [MAGIC, part.count, vertexBytes.byteLength, part.indices.length].forEach((value, k) => head.setUint32(k * 4, value, true));
  place.flatMap(({ from, step }) => [from, step]).forEach((value, k) => head.setFloat32((4 + k) * 4, value, true));
  return joined([head, vertexBytes, indexBytes]);
}

export function decodeSolid(bytes, decoder) {
  const headBytes = SOLID.words * 4, head = new DataView(bytes.buffer, bytes.byteOffset, headBytes);
  if (head.getUint32(0, true) !== MAGIC) throw new Error('not a solid of a world pack');
  const [count, vertexBytes, corners] = [1, 2, 3].map((k) => head.getUint32(k * 4, true)), place = Array.from({ length: 6 }, (_, k) => head.getFloat32((4 + k) * 4, true));
  const packed = new Uint16Array(count * 4), indices = new Uint32Array(corners), positions = new Float32Array(count * 3), wet = new Uint8Array(count);
  if (count) {
    decoder.decodeVertexBuffer(new Uint8Array(packed.buffer), count, SOLID.stride, bytes.subarray(headBytes, headBytes + vertexBytes));
    decoder.decodeIndexBuffer(new Uint8Array(indices.buffer), corners, 4, bytes.subarray(headBytes + aligned(vertexBytes)));
  }
  for (let v = 0; v < count; v++) {
    for (let k = 0; k < 3; k++) positions[v * 3 + k] = place[k * 2] + packed[v * 4 + k] * place[k * 2 + 1];
    wet[v] = packed[v * 4 + 3] & 1;
  }
  return { positions, wet, indices };
}

export function encodePieces(pieces, encoder) {
  const bytes = new Uint8Array(pieces.length * PIECE.stride), view = new DataView(bytes.buffer);
  pieces.forEach(({ model, at, turn, scale, node, tint = [1, 1, 1] }, k) => {
    const from = k * PIECE.stride;
    at.forEach((value, a) => view.setFloat32(from + PIECE.position + a * 4, value, true));
    view.setUint16(from + PIECE.model, model, true);
    view.setUint16(from + PIECE.turn, Math.round((((turn % 360) + 360) % 360) / 360 * TURN_STEPS) % TURN_STEPS, true);
    scale.forEach((value, a) => {
      if (value * SCALE_STEPS > STEPS) throw new Error(`a piece is ${value} times its model: the pack holds at most ${Math.floor(STEPS / SCALE_STEPS)}`);
      view.setUint16(from + PIECE.scale + a * 2, Math.round(value * SCALE_STEPS), true);
    });
    view.setUint16(from + PIECE.node, node, true);
    tint.forEach((value, a) => { bytes[from + PIECE.tint + a] = byte(value); });
    bytes[from + PIECE.tint + 3] = 255;
  });
  return pieces.length ? encoder.encodeVertexBuffer(bytes, pieces.length, PIECE.stride) : bytes;
}

export function decodePieces(bytes, count, decoder) {
  const packed = new Uint8Array(count * PIECE.stride), view = new DataView(packed.buffer);
  if (count) decoder.decodeVertexBuffer(packed, count, PIECE.stride, bytes);
  return Array.from({ length: count }, (_, k) => {
    const from = k * PIECE.stride;
    return {
      model: view.getUint16(from + PIECE.model, true),
      at: [0, 1, 2].map((a) => view.getFloat32(from + PIECE.position + a * 4, true)),
      turn: view.getUint16(from + PIECE.turn, true) / TURN_STEPS * 360,
      scale: [0, 1, 2].map((a) => view.getUint16(from + PIECE.scale + a * 2, true) / SCALE_STEPS),
      node: view.getUint16(from + PIECE.node, true),
      tint: [0, 1, 2].map((a) => packed[from + PIECE.tint + a] / 255),
    };
  });
}

export function encodeLight({ colour, way, nearest }, encoder) {
  const count = colour.length, one = encoder.encodeVertexBuffer(new Uint8Array(colour.buffer, colour.byteOffset, count * 4), count, LIGHT_STRIDE), other = encoder.encodeVertexBuffer(new Uint8Array(way.buffer, way.byteOffset, count * 4), count, LIGHT_STRIDE), third = encoder.encodeVertexBuffer(new Uint8Array(nearest.buffer, nearest.byteOffset, count * 2), count / 2, LIGHT_STRIDE);
  return joined([new Uint32Array([MAGIC, count, one.byteLength, other.byteLength, third.byteLength, 0]), one, other, third]);
}

export function decodeLight(bytes, decoder, lampsFrom) {
  const head = new DataView(bytes.buffer, bytes.byteOffset, LIGHT_HEAD);
  if (head.getUint32(0, true) !== MAGIC) throw new Error('not a light volume of a world pack');
  const [count, first, second, third] = [4, 8, 12, 16].map((at) => head.getUint32(at, true)), nearest = new Uint16Array(count), colour = new Uint32Array(count), way = new Uint8Array(count * 4), next = LIGHT_HEAD + aligned(first), last = next + aligned(second);
  decoder.decodeVertexBuffer(new Uint8Array(colour.buffer), count, LIGHT_STRIDE, bytes.subarray(LIGHT_HEAD, LIGHT_HEAD + first));
  decoder.decodeVertexBuffer(way, count, LIGHT_STRIDE, bytes.subarray(next, next + second));
  decoder.decodeVertexBuffer(new Uint8Array(nearest.buffer), count / 2, LIGHT_STRIDE, bytes.subarray(last, last + third));
  return { colour, way, nearest: lampsFrom ? nearest.map((lamp) => lamp && lamp + lampsFrom) : nearest };
}

const isRange = (range) => Array.isArray(range) && range.length >= 3 && range.every(Number.isFinite);

const checker = (packs, problems) => (range, what) => { if (!isRange(range) || !packs[range[0]]) problems.push(`${what} has no range in a pack`); };
const whole = (problems) => { if (problems.length) throw new Error(`the world is not whole: ${problems.join('; ')}`); };

export function writeIndex(place) {
  const problems = [], { packs, cells, models } = place, checked = checker(packs, problems);
  cells.forEach((cell) => {
    if (!CELL_KINDS.includes(cell.kind)) problems.push(`${cell.path} is a ${cell.kind}: a cell is one of ${CELL_KINDS.join(', ')}`);
    if (cell.box?.length !== 6) problems.push(`${cell.path} has no box [x0, height0, y0, x1, height1, y1]`);
    for (const [k, level] of cell.levels.entries()) checked(level, `${cell.path} level ${k}`);
    for (const model of cell.models) if (!models[model]) problems.push(`${cell.path} places model ${model}, which does not exist`);
    for (const { to } of cell.openings) if (to !== OUTSIDE && !cells[to]) problems.push(`${cell.path} opens to cell ${to}, which does not exist`);
    if (cell.light) checked(cell.light.range, `the light of ${cell.path}`);
    if (cell.mirror) checked(cell.mirror.range, `the mirror of ${cell.path}`);
  });
  models.forEach((model) => model.levels.forEach((level, k) => checked(level, `${model.id} level ${k}`)));
  whole(problems);
  return JSON.stringify({ format: WORLD_FORMAT, ...place });
}

export function writeShared(shared) {
  const problems = [], { packs, materials, sets } = shared, checked = checker(packs, problems);
  materials.forEach((row, k) => { if (row.length !== MATERIAL_COLUMNS.length) problems.push(`material ${k} has ${row.length} numbers, not ${MATERIAL_COLUMNS.length}`); });
  sets.forEach(({ id, shape, pictures }) => {
    if (!PICTURE_SHAPES[shape]) problems.push(`the set ${id} is of shape ${shape}`);
    for (const [kind, sizes] of Object.entries(pictures)) {
      if (!PICTURES.includes(kind)) problems.push(`the set ${id} has a picture ${kind}, not one of ${PICTURES.join(', ')}`);
      sizes.forEach((size, k) => checked(size, `${kind} of the set ${id} size ${k}`));
    }
  });
  whole(problems);
  return JSON.stringify({ format: WORLD_FORMAT, columns: MATERIAL_COLUMNS, ...shared });
}

// each file as { url, read }: its packs are named from its own address, its numbers of packs, models and cells count from its own first
export function readWorld(shared, places) {
  for (const { read: { format }, url } of [shared, ...places]) if (format !== WORLD_FORMAT) throw new Error(`${url} is written as ${format}, this page reads ${WORLD_FORMAT}: pack it again`);
  if (shared.read.columns.join() !== MATERIAL_COLUMNS.join()) throw new Error('the material rows have other columns than this page reads: pack the world again');
  const packs = [], packAt = new Map(), models = [], modelAt = new Map(), cells = [], tours = [], lamps = [], opened = [];
  const packsOf = ({ url, read }) => read.packs.map((pack) => {
    const { href } = new URL(pack, url);
    if (!packAt.has(href)) packAt.set(href, packs.push(href) - 1);
    return packAt.get(href);
  });
  const pictured = packsOf(shared), sets = shared.read.sets.map((set) => ({ ...set, pictures: Object.fromEntries(Object.entries(set.pictures).map(([kind, sizes]) => [kind, sizes.map(([pack, ...rest]) => [pictured[pack], ...rest])])) }));
  let mirrors, grade;
  for (const place of places) {
    const own = packsOf(place), moved = (range) => range && [own[range[0]], ...range.slice(1)], first = cells.length, { read } = place;
    const numbers = read.models.map((model) => {
      if (!modelAt.has(model.id)) modelAt.set(model.id, models.push({ ...model, levels: model.levels.map(moved), solid: moved(model.solid) }) - 1);
      return modelAt.get(model.id);
    });
    for (const cell of read.cells) {
      cells.push({
        ...cell, place: opened.length, levels: cell.levels.map(moved), solid: moved(cell.solid), names: moved(cell.names), models: cell.models.map((model) => numbers[model]),
        openings: cell.openings.map((opening) => (opening.to === OUTSIDE ? opening : { ...opening, to: opening.to + first })),
        pieces: { ...cell.pieces, range: moved(cell.pieces.range), numbers },
        ...(cell.light && { light: { ...cell.light, range: moved(cell.light.range), lampsFrom: lamps.length } }), ...(cell.mirror && { mirror: { ...cell.mirror, range: moved(cell.mirror.range) } }),
      });
    }
    const far = read.cells.filter(({ kind }) => kind === 'far');
    opened.push({ from: first, to: cells.length, far: far.length > 0, box: [0, 1, 2, 3, 4, 5].map((a) => Math[a < 3 ? 'min' : 'max'](...(far.length ? far : read.cells).map(({ box }) => box[a]))) });
    lamps.push(...read.look.lamps);
    mirrors ??= read.mirrors;
    grade ??= moved(read.grade);
    if (read.tour) tours.push(read.tour);
  }
  return { packs, places: opened, cells, models, materials: shared.read.materials, sets, look: { ...places[0].read.look, lamps }, mirrors, grade, tour: tours.length === 1 ? tours[0] : null, cellAt: new Map(cells.map(({ path }, k) => [path, k])), modelAt };
}
