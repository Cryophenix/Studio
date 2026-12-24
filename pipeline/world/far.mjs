import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { fileURLToPath } from 'node:url';
import { FINISHES, MATERIAL_COLUMNS, VERTEX, decodeMesh, encodeMesh, normalOf } from '../../engine/world/format.js';
import { boxOf, compacted, facedAgain, gathered, layered, layersOf, simplified } from './shapes.mjs';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);

export const FAR = fileURLToPath(import.meta.url);
const FAR_ERRORS = [0.2, 0.5, 1.2];
const SOURCE_ERROR = 0.1;
const PIECE_ERROR = 0.15;
const LEAVES_THINNER = 3;
const LEAST = { outdoors: 1.8, green: 3, rooms: 3 };
const PART = 120;
const KEPT_OF = 0.8;
const TEXEL = 0.3;
const BEHIND = 0.45;
const AROUND = 12;
const RISES = [3, 28];
const EDGE = 1e-6;
const DEG = Math.PI / 180;
const GAMMA = 2.2;
const SPOTS_ACROSS = 5;
const BLUE = 1.6;
const BLOOM_FROM = 0.4;
const BLOOMS_ACROSS = [1, 2, 4];
const LIFT = 0.1;
const PIECES_LOOSER = 1.5;
const LASTS = 5;
const LATTICE = { across: 3, seen: 0.15, least: 0.02, most: 0.25, behind: [0.28, 0.36, 0.5], bars: [0.6, 0.38, 0.1] };

const levelFor = (errors, most) => Math.max(0, errors.findLastIndex((error) => error <= most));
const leavesOf = (errors, scale = 1) => FAR_ERRORS.map((error) => levelFor(errors, (error * LEAVES_THINNER) / scale));

const COLUMN = Object.fromEntries(MATERIAL_COLUMNS.map((name, k) => [name, k]));
const EMBROIDERED = ['damask', 'woven'];
const finishOf = (row) => FINISHES[row[COLUMN.finish]];
const byteOf = (light) => 255 * Math.min(1, Math.max(0, light)) ** (1 / GAMMA);
const lightOf = (byte) => (byte / 255) ** GAMMA;

export function farLooks(materials, used) {
  const flat = {}, read = (row, ...names) => names.map((name) => row[COLUMN[name]]);
  for (const number of used) {
    const row = materials.rows[number], finish = finishOf(row), [roughness, metalness, opacity, glow] = read(row, 'roughness', 'metalness', 'opacity', 'glow');
    flat[number] = materials.rowOf({ roughness: Number(roughness.toFixed(1)), metalness: Number(metalness.toFixed(1)), opacity, finish: EMBROIDERED.includes(finish) ? 'plain' : finish, ...(glow && { glow: [...read(row, 'glowR', 'glowG', 'glowB'), glow] }) });
  }
  return { flat, blossom: materials.rowOf({ roughness: 0.7, finish: 'blossom' }), latticed: materials.rowOf({ roughness: 0.4 }) };
}

export function farSources(cells, models) {
  const out = [];
  for (const { cell, facts } of cells) {
    let at = facts.errors.length;
    const take = (first, errors) => out.push({ store: 'cells', key: `shape/${cell.path}`, level: first + levelFor(errors, SOURCE_ERROR), leaves: leavesOf(errors).map((level) => first + level) });
    if (at) take(0, facts.errors);
    for (const { errors, parts } of facts.blocks) {
      if (!parts && errors.length) take(at, errors);
      at += errors.length;
    }
    const least = cell.kind === 'room' ? LEAST.rooms : LEAST.outdoors;
    for (const { asset, at: stood, turn, scale, tint } of cell.pieces) {
      const { box, errors } = models.at(`model/${asset}`).facts, most = Math.max(...scale), long = Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) * most;
      if (errors.length && (long >= least || cell.kind !== 'room')) out.push({ long, isSmall: long < least, store: 'models', key: `model/${asset}`, level: levelFor(errors, PIECE_ERROR / most), leaves: leavesOf(errors, most), levels: FAR_ERRORS.map((error) => levelFor(errors, (error * PIECES_LOOSER) / most)), place: { at: stood, turn, scale, tint } });
    }
  }
  return out;
}

function shareAt({ width, height, pixels }, u, v) {
  const x = Math.min(width - 1, Math.floor((u - Math.floor(u)) * width)), y = Math.min(height - 1, Math.floor((v - Math.floor(v)) * height)), at = (y * width + x) * 4;
  return [pixels[at], pixels[at + 1], pixels[at + 2], pixels[at + 3]];
}

function lookAt(row, picture, u, v) {
  const tint = [COLUMN.tintR, COLUMN.tintG, COLUMN.tintB].map((k) => row[k]);
  if (!picture) return [...tint, 1];
  const seen = shareAt(picture.colour, u / row[COLUMN.tileU], v / row[COLUMN.tileV]), share = [0, 1, 2].map((k) => lightOf(seen[k]) / picture.mean[k]), veins = row[COLUMN.veins];
  const paint = tint.map((light, k) => light * Math.min(1, share[k]) ** veins * Math.max(1, share[k])), finish = finishOf(row);
  if (picture.orm && EMBROIDERED.includes(finish)) {
    const figure = [COLUMN.figureR, COLUMN.figureG, COLUMN.figureB].map((k) => row[k]), mask = shareAt(picture.orm, u / row[COLUMN.tileU], v / row[COLUMN.tileV])[2] / 255;
    if (figure.some(Boolean)) figure.forEach((light, k) => { paint[k] += ((finish === 'woven' ? light * share[k] : light) - paint[k]) * mask; });
  }
  return [...paint, picture.cut ? seen[3] / 255 : 1];
}

const SPOTS = Array.from({ length: SPOTS_ACROSS * SPOTS_ACROSS }, (_, n) => {
  const across = (n % SPOTS_ACROSS + 0.5) / SPOTS_ACROSS, down = (Math.floor(n / SPOTS_ACROSS) + 0.5) / SPOTS_ACROSS;
  return across + down > 1 ? [1 - across, 1 - down] : [across, down];
});

function areaOf(P, a, b, c) {
  const [u, v] = [b, c].map((at) => [0, 1, 2].map((k) => P[at * 3 + k] - P[a * 3 + k]));
  return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
}

function meanLook({ uvs, colours, row }, [a, b, c], { rows, pictures }) {
  const material = rows[row[a]], picture = pictures[material[COLUMN.set]], sum = [0, 0, 0, 0], own = [0, 1, 2].map((k) => (lightOf(colours[a * 4 + k]) + lightOf(colours[b * 4 + k]) + lightOf(colours[c * 4 + k])) / 3);
  for (const [p, q] of picture ? SPOTS : SPOTS.slice(0, 1)) {
    const [u, v] = [0, 1].map((k) => uvs[a * 2 + k] + (uvs[b * 2 + k] - uvs[a * 2 + k]) * p + (uvs[c * 2 + k] - uvs[a * 2 + k]) * q), seen = lookAt(material, picture, u, v);
    for (const k of [0, 1, 2]) sum[k] += seen[k] * seen[3];
    sum[3] += seen[3];
  }
  return [...own.map((light, k) => (sum[3] ? (light * sum[k]) / sum[3] : 0)), sum[3] / (picture ? SPOTS.length : 1)];
}

function flattened(parts, looks) {
  return parts.map((part) => {
    if (part.program === 'leaves') return part;
    const count = part.row.length, sums = new Float64Array(count * 4), colours = part.colours.slice();
    for (let t = 0; t < part.indices.length; t += 3) {
      const corners = part.indices.subarray(t, t + 3), area = areaOf(part.positions, ...corners) + EDGE, look = meanLook(part, corners, looks);
      for (const v of corners) {
        for (const k of [0, 1, 2]) sums[v * 4 + k] += look[k] * area;
        sums[v * 4 + 3] += area;
      }
    }
    for (let v = 0; v < count; v++) if (sums[v * 4 + 3]) for (const k of [0, 1, 2]) colours[v * 4 + k] = byteOf(sums[v * 4 + k] / sums[v * 4 + 3]);
    return { ...part, colours, row: part.row.map((row) => looks.flat[row] ?? row) };
  });
}

function bloomOf(parts, looks) {
  const kinds = [], box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const part of parts) for (let t = 0; t < part.indices.length; t += 3) {
    const corners = part.indices.subarray(t, t + 3), P = part.positions;
    for (const v of corners) for (const k of [0, 1, 2]) {
      box[k] = Math.min(box[k], P[v * 3 + k]);
      box[k + 3] = Math.max(box[k + 3], P[v * 3 + k]);
    }
    if (part.program !== 'leaves') continue;
    const [r, g, b, share] = meanLook(part, corners, looks), area = areaOf(P, ...corners) * share;
    if (g > Math.max(r, b)) continue;
    const kind = kinds[Number(b > r * BLUE)] ??= { area: 0, light: [0, 0, 0] };
    kind.area += area;
    [r, g, b].forEach((light, k) => { kind.light[k] += light * area; });
  }
  const foot = (box[3] - box[0]) * (box[5] - box[2]) * Math.PI / 4;
  // the share of the ground that leaves of area A cover from above over a foot F: 1 - exp(-A / 2F), Monsi and Saeki 1953
  return { top: box[4], kinds: Object.entries(kinds).map(([kind, { area, light }]) => ({ kind, covers: foot * (1 - Math.exp(-area / (2 * foot))), light: light.map((sum) => sum / (area || 1)) })) };
}

function bloomsLaid(blooms, across, row) {
  const beds = new Map(), positions = [], normals = [], colours = [];
  for (const { bloom, place: { at: [x, y, z], scale, tint } } of blooms) for (const { kind, covers, light } of bloom.kinds) {
    const key = [Math.floor(x / across), Math.floor(y), Math.floor(z / across), kind].join(), bed = beds.get(key) ?? beds.set(key, { covers: 0, at: [0, 0, 0], top: 0, light: [0, 0, 0] }).get(key), own = covers * scale[0] * scale[2];
    bed.covers += own;
    [x, y, z].forEach((v, k) => { bed.at[k] += v * own; });
    bed.top += bloom.top * scale[1] * own;
    light.forEach((v, k) => { bed.light[k] += v * (tint?.[k] ?? 1) * own; });
  }
  for (const { covers, at, top, light } of beds.values()) {
    if (!covers) continue;
    const [x, y, z] = at.map((sum) => sum / covers), high = top / covers, half = Math.sqrt(Math.min(covers, across * across)) / 2, foot = y + high * BLOOM_FROM, ring = [[-half, -half], [-half, half], [half, half], [half, -half]];
    ring.forEach(([dx, dz], k) => {
      const [ex, ez] = ring[(k + 1) % 4], steep = (y + high - foot) / half, long = Math.hypot(1, steep), way = [(dx + ex) / (2 * half), (dz + ez) / (2 * half)];
      positions.push(x + dx, foot, z + dz, x + ex, foot, z + ez, x, y + high, z);
      for (let corner = 0; corner < 3; corner++) {
        normals.push((way[0] * steep) / long, 1 / long, (way[1] * steep) / long);
        colours.push(...light.map((sum) => byteOf(sum / covers)), 255);
      }
    });
  }
  const count = positions.length / 3;
  return { program: 'surface', row, positions: Float32Array.from(positions), normals: Float32Array.from(normals), uvs: new Float32Array(count * 2), colours: Uint8Array.from(colours), indices: Uint32Array.from({ length: count }, (_, v) => v) };
}

function latticed(mesh, bars, { rows, latticed: row }) {
  const { positions: P, materials, triangles: { surface, glass, water } } = mesh, near = new Map(), keyOf = (list, t) => [0, 1, 2].map((k) => Math.floor((P[list[t] * 3 + k] + P[list[t + 1] * 3 + k] + P[list[t + 2] * 3 + k]) / 3 / LATTICE.across)).join();
  const gather = (list, kind) => {
    for (let t = 0; t < list.length; t += 3) {
      const key = keyOf(list, t), held = near.get(key) ?? near.set(key, { pane: 0, bar: 0 }).get(key);
      held[kind] += areaOf(P, list[t], list[t + 1], list[t + 2]);
    }
  };
  gather(bars, 'bar');
  gather(glass, 'pane');
  const colours = mesh.colours.slice(), own = materials.slice(), open = [], closed = [];
  for (let t = 0; t < glass.length; t += 3) {
    const { pane, bar } = near.get(keyOf(glass, t)), share = pane ? Math.min(LATTICE.most, (LATTICE.seen * bar) / pane) : 0;
    (share < LATTICE.least ? open : closed).push(glass[t], glass[t + 1], glass[t + 2]);
    if (share >= LATTICE.least) for (const v of [glass[t], glass[t + 1], glass[t + 2]]) {
      own[v] = row;
      for (const k of [0, 1, 2]) colours[v * 4 + k] = byteOf(LATTICE.behind[k] + (LATTICE.bars[k] - LATTICE.behind[k]) * share);
    }
  }
  return { ...mesh, colours, materials: own, triangles: { surface: Uint32Array.from([...surface, ...closed]), glass: Uint32Array.from(open), water } };
}

function openedPanes(parts, rows) {
  return parts.flatMap((part) => {
    if (!part.isGlass) return [part];
    const sides = [[], []];
    for (let t = 0; t < part.indices.length; t += 3) sides[Number(finishOf(rows[part.row[part.indices[t]]]) === 'plain')].push(...part.indices.subarray(t, t + 3));
    return sides.map((list, k) => ({ ...part, program: k ? 'glass' : 'surface', indices: Uint32Array.from(list) })).filter(({ indices }) => indices.length);
  });
}

function partsOf(bytes, isCell = false) {
  const { count, vertices, indices, draws, from, step, uvFrom, uvStep } = decodeMesh(bytes, MeshoptDecoder), view = new DataView(vertices.buffer, vertices.byteOffset);
  const mesh = { positions: new Float32Array(count * 3), normals: new Float32Array(count * 3), uvs: new Float32Array(count * 2), colours: new Uint8Array(count * 4), occlusion: new Uint8Array(count), row: new Uint16Array(count) };
  for (let v = 0; v < count; v++) {
    const o = v * VERTEX.stride;
    for (const a of [0, 1, 2]) mesh.positions[v * 3 + a] = from[a] + view.getUint16(o + a * 2, true) * step[a];
    mesh.normals.set(normalOf(view.getInt8(o + VERTEX.normal.at), view.getInt8(o + VERTEX.normal.at + 1)), v * 3);
    for (const a of [0, 1]) mesh.uvs[v * 2 + a] = uvFrom[a] + view.getUint16(o + VERTEX.uv.at + a * 2, true) * uvStep[a];
    for (const a of [0, 1, 2, 3]) mesh.colours[v * 4 + a] = vertices[o + VERTEX.colour.at + a];
    mesh.occlusion[v] = vertices[o + VERTEX.occlusion.at];
    mesh.row[v] = view.getUint16(o + VERTEX.material.at, true);
  }
  return draws.map(({ program, first, count: corners }) => ({ ...mesh, isGlass: isCell && program === 'glass', program: program === 'leaves' || (isCell && program === 'water') ? program : 'surface', indices: indices.subarray(first, first + corners) }));
}

function placed(parts, { at, turn, scale, tint = null }) {
  const angle = -turn * DEG, cos = Math.cos(angle), sin = Math.sin(angle), tints = tint?.map((light) => light ** (1 / GAMMA));
  return parts.map((part) => {
    const positions = new Float32Array(part.positions.length), normals = new Float32Array(positions.length), { positions: P, normals: N } = part;
    for (let i = 0; i < positions.length; i += 3) {
      const x = P[i] * scale[0], y = P[i + 1] * scale[1], z = P[i + 2] * scale[2], nx = N[i] / scale[0], ny = N[i + 1] / scale[1], nz = N[i + 2] / scale[2], long = Math.hypot(nx, ny, nz) || 1;
      positions[i] = at[0] + x * cos + z * sin;
      positions[i + 1] = at[1] + y;
      positions[i + 2] = at[2] - x * sin + z * cos;
      normals[i] = (nx * cos + nz * sin) / long;
      normals[i + 1] = ny / long;
      normals[i + 2] = (nz * cos - nx * sin) / long;
    }
    return { ...part, positions, normals, colours: tints ? part.colours.map((byte, i) => byte * (tints[i % 4] ?? 1)) : part.colours };
  });
}

const waysAround = () => RISES.flatMap((rise) => Array.from({ length: AROUND }, (_, k) => {
  const turn = (k + (rise === RISES[0] ? 0 : 0.5)) * 2 * Math.PI / AROUND, flat = Math.cos(rise * DEG);
  return [Math.sin(turn) * flat, Math.sin(rise * DEG), Math.cos(turn) * flat];
}));

function seenFromOutside({ positions: P, triangles: { surface } }) {
  const count = P.length / 3, kept = new Uint8Array(surface.length / 3), p = new Float32Array(count), q = new Float32Array(count), depth = new Float32Array(count);
  for (const way of waysAround()) {
    const flat = Math.hypot(way[0], way[2]), u = [way[2] / flat, 0, -way[0] / flat], v = [way[1] * u[2], way[2] * u[0] - way[0] * u[2], -way[1] * u[0]];
    let left = Infinity, right = -Infinity, low = Infinity, high = -Infinity;
    for (let k = 0; k < count; k++) {
      const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2];
      p[k] = (x * u[0] + z * u[2]) / TEXEL;
      q[k] = (x * v[0] + y * v[1] + z * v[2]) / TEXEL;
      depth[k] = x * way[0] + y * way[1] + z * way[2];
      left = Math.min(left, p[k]);
      right = Math.max(right, p[k]);
      low = Math.min(low, q[k]);
      high = Math.max(high, q[k]);
    }
    const x0 = Math.floor(left) - 1, y0 = Math.floor(low) - 1, wide = Math.ceil(right) - x0 + 2, tall = Math.ceil(high) - y0 + 2, map = new Float32Array(wide * tall).fill(-Infinity);
    const shows = (x, y, d) => d + BEHIND >= map[(Math.floor(y) - y0) * wide + Math.floor(x) - x0];
    for (const isLook of [false, true]) for (let t = 0; t < surface.length; t += 3) {
      if (isLook && kept[t / 3]) continue;
      const a = surface[t], b = surface[t + 1], c = surface[t + 2], area = (p[b] - p[a]) * (q[c] - q[a]) - (p[c] - p[a]) * (q[b] - q[a]);
      if (Math.abs(area) < EDGE || (isLook && area <= 0)) continue;
      if (isLook) {
        const middle = (list) => (list[a] + list[b] + list[c]) / 3, x = middle(p), y = middle(q), d = middle(depth);
        if (shows(x, y, d) || [a, b, c].some((k) => shows(p[k] * 0.9 + x * 0.1, q[k] * 0.9 + y * 0.1, depth[k] * 0.9 + d * 0.1))) {
          kept[t / 3] = 1;
          continue;
        }
      }
      const fromX = Math.ceil(Math.min(p[a], p[b], p[c]) - 0.5), toX = Math.floor(Math.max(p[a], p[b], p[c]) - 0.5), fromY = Math.ceil(Math.min(q[a], q[b], q[c]) - 0.5), toY = Math.floor(Math.max(q[a], q[b], q[c]) - 0.5);
      for (let y = fromY; y <= toY; y++) for (let x = fromX; x <= toX; x++) {
        const sx = x + 0.5, sy = y + 0.5, wa = ((p[b] - sx) * (q[c] - sy) - (p[c] - sx) * (q[b] - sy)) / area, wb = ((p[c] - sx) * (q[a] - sy) - (p[a] - sx) * (q[c] - sy)) / area, wc = 1 - wa - wb;
        if (wa < 0 || wb < 0 || wc < 0) continue;
        const at = (y - y0) * wide + x - x0, d = wa * depth[a] + wb * depth[b] + wc * depth[c];
        if (isLook) {
          if (d + BEHIND >= map[at]) kept[t / 3] = 1;
        } else if (d > map[at]) map[at] = d;
      }
    }
  }
  return { surface: surface.filter((_, i) => kept[Math.floor(i / 3)]) };
}

export function packFar({ sources, looks }) {
  const known = new Map(), once = (kind, bytes, make) => {
    const held = known.get(bytes) ?? known.set(bytes, {}).get(bytes);
    return (held[kind] ??= make());
  };
  const plainOf = (bytes) => once('plain', bytes, () => partsOf(bytes)), flatOf = (bytes) => once('flat', bytes, () => flattened(plainOf(bytes), looks)), isLeafy = ({ bytes }) => once('leafy', bytes, () => [plainOf(bytes).some(({ program }) => program === 'leaves')])[0];
  const cells = [], pieces = [], leafy = [], blooms = [];
  for (const source of sources) {
    if (!source.place) (isLeafy(source) ? leafy : cells).push(source);
    else if (isLeafy(source) && source.long < LEAST.green) blooms.push({ bloom: once('bloom', source.bytes, () => bloomOf(plainOf(source.bytes), looks)), place: source.place });
    else if (!source.isSmall) (isLeafy(source) ? leafy : pieces).push(source);
  }
  const given = [...cells.map(({ bytes }) => openedPanes(partsOf(bytes, true), looks.rows)), ...pieces.map(({ bytes, place }) => placed(plainOf(bytes), place))], whole = gathered(given.flat());
  if (!whole.positions.length) return { parts: [], from: 0 };
  const outside = seenFromOutside(whole).surface, firsts = [0];
  for (const parts of given) firsts.push(firsts.at(-1) + parts.reduce((sum, { positions }) => sum + positions.length / 3, 0));
  const ofCells = firsts[cells.length], ownerOf = new Uint32Array(whole.materials.length), isSeen = new Uint8Array(given.length);
  given.forEach((_, k) => ownerOf.fill(k, firsts[k], firsts[k + 1]));
  for (const v of outside) isSeen[ownerOf[v]] = 1;
  const standing = pieces.filter((_, k) => isSeen[cells.length + k]);
  const isBar = looks.rows.map((row) => row[COLUMN.metalness] > 0.5), { surface: before, glass, water } = whole.triangles;
  const bars = before.filter((_, i) => before[i - (i % 3)] < ofCells && isBar[whole.materials[before[i - (i % 3)]]]);
  let surface = compacted(latticed({ ...whole, triangles: { surface: outside.filter((v) => v < ofCells), glass, water } }, bars, looks));
  const box = boxOf(surface), [across, deep] = [0, 2].map((a) => Math.max(1, Math.round((box[a + 3] - box[a]) / PART))), parts = Array.from({ length: across * deep }, () => []);
  const partOf = ({ positions }, list, t) => [0, 2].reduce((at, a) => {
    const n = a ? deep : across, middle = (positions[list[t] * 3 + a] + positions[list[t + 1] * 3 + a] + positions[list[t + 2] * 3 + a]) / 3;
    return at * n + Math.min(n - 1, Math.max(0, Math.floor((middle - box[a]) / (box[a + 3] - box[a] || 1) * n)));
  }, 0);
  surface = layered(surface, LIFT, layersOf(surface, LIFT));
  FAR_ERRORS.forEach((error, level) => {
    surface = compacted(simplified(surface, error));
    const lists = parts.map(() => []), green = gathered([
      ...leafy.flatMap(({ leaves, place }) => (place ? placed(flatOf(leaves[level]), place) : plainOf(leaves[level]))),
      ...standing.filter(({ long }) => long >= error * LASTS).flatMap(({ levels, place }) => placed(flatOf(levels[level]), place)),
      bloomsLaid(blooms, BLOOMS_ACROSS[level], looks.blossom),
    ]);
    for (const [program, mesh] of [['surface', facedAgain(surface)], ['glass', surface], ['water', surface], ['surface', green], ['leaves', green]]) {
      const own = parts.map(() => []), all = mesh.triangles[program];
      for (let t = 0; t < all.length; t += 3) own[partOf(mesh, all, t)].push(all[t], all[t + 1], all[t + 2]);
      own.forEach((list, k) => {
        if (!list.length) return;
        const one = compacted({ ...mesh, triangles: { [program]: Uint32Array.from(list) } });
        lists[k].push({ ...one, row: one.materials, program, indices: one.triangles[program] });
      });
    }
    lists.forEach((list, k) => {
      const triangles = list.reduce((sum, { indices }) => sum + indices.length / 3, 0), before = parts[k].at(-1);
      if (!triangles || (before && triangles > before.triangles * KEPT_OF)) return;
      const own = gathered(list);
      parts[k].push({ bytes: encodeMesh(own, MeshoptEncoder), error, triangles, box: boxOf(own), rows: [...new Set(own.materials)] });
    });
  });
  return { parts: parts.filter((levels) => levels.length), from: sources.length };
}