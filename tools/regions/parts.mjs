import { Flow } from './flow.mjs';

const CONCAVE = 22;
const CONVEX = 40;
const FLOOR = 0.002;
const SMOOTH = 4;
const MARGIN = 0.008;
const UNSURE = 0.1;
const SWEEPS = 4;
const PIN = 1e9;
export const LEAST_SHARE = 0.002;

export const crossing = ({ angle, concave }) => Math.max(FLOOR, Math.exp(-((angle / (concave ? CONCAVE : CONVEX)) ** 2)));
export const edgeWeights = (links, pixelsPerUnit) => Float64Array.from(links, (link) => SMOOTH * link.length * pixelsPerUnit * crossing(link));

export function sureSamples(samples, sampleLabel) {
  const { width, height, pixel } = samples, reach = Math.max(2, Math.round(MARGIN * width));
  const map = new Int16Array(width * height).fill(-1);
  pixel.forEach((p, i) => { map[p] = sampleLabel[i]; });
  const steps = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  return Uint8Array.from(pixel, (p, i) => {
    const x = p % width, y = (p - x) / width;
    let probes = 0, unlike = 0;
    for (const r of [reach >> 1, reach]) {
      for (const [dx, dy] of steps) {
        const nx = x + dx * r, ny = y + dy * r;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const other = map[ny * width + nx];
        if (other < 0) continue;
        probes++;
        if (other !== sampleLabel[i]) unlike++;
      }
    }
    return unlike <= UNSURE * probes ? 1 : 0;
  });
}

export function dataCost(count, labelCount, samples, sampleLabel, sure) {
  const cost = new Float64Array(labelCount * count), seen = new Float64Array(count);
  samples.triangle.forEach((t, i) => {
    if (!sure[i]) return;
    const w = samples.weight[i];
    seen[t] += w;
    for (let l = 0; l < labelCount; l++) if (l !== sampleLabel[i]) cost[l * count + t] += w;
  });
  return { cost, seen };
}

export function pinned(cost, count, labelCount, pins) {
  pins.forEach((pin, t) => {
    if (pin < 0) return;
    for (let l = 0; l < labelCount; l++) cost[l * count + t] = l === pin ? 0 : PIN;
  });
}

export function smoothestLabels(count, labelCount, links, weights, cost, start) {
  const label = start ?? Int32Array.from({ length: count }, (_, t) => {
    let best = 0;
    for (let l = 1; l < labelCount; l++) if (cost[l * count + t] < cost[best * count + t]) best = l;
    return best;
  });
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    let changed = 0;
    for (let alpha = 0; alpha < labelCount; alpha++) {
      const flow = new Flow(count + 2), source = count, sink = count + 1;
      const toSource = new Float64Array(count), toSink = new Float64Array(count);
      const unary = (node, c) => { if (c > 0) toSource[node] += c; else toSink[node] -= c; };
      for (let t = 0; t < count; t++) {
        if (label[t] === alpha) continue;
        toSource[t] += cost[alpha * count + t];
        toSink[t] += cost[label[t] * count + t];
      }
      links.forEach(({ s: p, t: q }, e) => {
        const w = weights[e], A = label[p] !== label[q] ? w : 0, B = label[p] !== alpha ? w : 0, C = alpha !== label[q] ? w : 0;
        unary(p, C - A);
        unary(q, -C);
        if (B + C - A > 0) flow.link(p, q, B + C - A, 0);
      });
      for (let t = 0; t < count; t++) {
        const both = Math.min(toSource[t], toSink[t]);
        flow.link(source, t, toSource[t] - both, 0);
        flow.link(t, sink, toSink[t] - both, 0);
      }
      const takes = flow.sinkSide(source, sink);
      for (let t = 0; t < count; t++) {
        if (takes[t] && label[t] !== alpha) { label[t] = alpha; changed++; }
      }
    }
    if (!changed) break;
  }
  return label;
}

function pieces(count, links, same) {
  const root = Int32Array.from({ length: count }, (_, t) => t);
  const find = (t) => { while (root[t] !== t) t = root[t] = root[root[t]]; return t; };
  for (const { s, t } of links) if (same(s, t)) root[find(s)] = find(t);
  return Int32Array.from({ length: count }, (_, t) => find(t));
}

export function partsOf(label, links, area, held = null) {
  const count = label.length, total = area.reduce((sum, a) => sum + a, 0);
  for (let crumbs = true; crumbs;) {
    crumbs = false;
    const piece = pieces(count, links, (s, t) => label[s] === label[t]), size = new Map(), borders = new Map();
    const locked = new Set();
    for (let t = 0; t < count; t++) {
      size.set(piece[t], (size.get(piece[t]) ?? 0) + area[t]);
      if (!held || held[t]) locked.add(piece[t]);
    }
    for (const { s, t, length } of links) {
      if (piece[s] === piece[t]) continue;
      for (const [a, b] of [[s, t], [t, s]]) {
        const border = borders.get(piece[a]) ?? new Map();
        border.set(label[b], (border.get(label[b]) ?? 0) + length);
        borders.set(piece[a], border);
      }
    }
    const into = new Map();
    for (const [id, a] of size) {
      if (a >= LEAST_SHARE * total || locked.has(id) || !borders.has(id)) continue;
      into.set(id, [...borders.get(id)].sort((x, y) => y[1] - x[1])[0][0]);
    }
    for (let t = 0; t < count; t++) {
      if (into.has(piece[t])) { label[t] = into.get(piece[t]); crumbs = true; }
    }
  }
  const piece = pieces(count, links, (s, t) => label[s] === label[t]), size = new Map();
  for (let t = 0; t < count; t++) size.set(piece[t], (size.get(piece[t]) ?? 0) + area[t]);
  const order = [...size].sort((a, b) => b[1] - a[1]).map(([id]) => id), index = new Map(order.map((id, k) => [id, k]));
  if (order.length > 255) throw new Error(`${order.length} parts: more than 255`);
  const part = Uint8Array.from(piece, (id) => index.get(id));
  const labelOfPart = order.map((id) => label[piece.indexOf(id)]);
  return { part, labelOfPart, share: order.map((id) => size.get(id) / total) };
}
