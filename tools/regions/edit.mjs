import { REGION_WORDS, WORDS, hexOf } from '../../engine/models/regionWords.js';
import { Flow } from './flow.mjs';
import { bounds } from './mesh.mjs';
import { LEAST_SHARE, crossing, dataCost, edgeWeights, smoothestLabels, sureSamples } from './parts.mjs';
import { labOf, rgbOfLab } from './names.mjs';

const ROUNDS = 12;
const HUE_LIGHTNESS = 0.15;

const AXES = { x: 0, y: 1, z: 2 };

export const isChosen = (region) => Boolean(region.chosen) || region.material !== region.guess;

export function renumbered(part, regions, area) {
  const total = area.reduce((sum, a) => sum + a, 0), sizes = regions.map(() => 0);
  part.forEach((k, t) => { sizes[k] += area[t]; });
  const order = regions.map((_, k) => k).filter((k) => sizes[k] > 0).sort((a, b) => sizes[b] - sizes[a]), index = new Map(order.map((k, n) => [k, n]));
  return {
    part: Uint8Array.from(part, (k) => index.get(k)),
    regions: order.map((k) => ({ ...regions[k], share: Number((sizes[k] / total).toFixed(4)) })),
  };
}

const partNumber = (regions) => (text) => {
  const k = Number(text);
  if (!Number.isInteger(k) || k < 0 || k >= regions.length) throw new Error(`no part ${text}: parts are 0 to ${regions.length - 1}`);
  return k;
};

export function renamed(regions, list) {
  const out = regions.map((region) => ({ ...region }));
  for (const item of list) {
    const [who, what] = item.split('='), [material, colour] = (what ?? '').split(':');
    if (!WORDS.includes(material)) throw new Error(`${item}: say <part or material>=<material>[:#rrggbb], materials are ${WORDS.join(', ')}`);
    if (colour && !/^#[0-9a-f]{6}$/i.test(colour)) throw new Error(`${item}: a colour is written #rrggbb`);
    const targets = WORDS.includes(who) ? out.map((r, k) => (r.material === who ? k : -1)).filter((k) => k >= 0) : [partNumber(out)(who)];
    if (!targets.length) throw new Error(`${item}: no part is ${who}`);
    const kin = out.filter((r) => r.material === material && r.colour).sort((a, b) => b.share - a.share)[0];
    for (const k of targets) {
      out[k].material = material;
      out[k].chosen = true;
      if (colour) out[k].colour = colour.toLowerCase();
      else if (REGION_WORDS[material].own && kin) out[k].colour = kin.colour;
    }
  }
  return out;
}

export function merged(part, regions, list) {
  const numbers = list.flatMap((item) => (WORDS.includes(item) ? regions.map((r, k) => (r.material === item ? k : -1)).filter((k) => k >= 0) : [partNumber(regions)(item)]));
  if (numbers.length < 2) throw new Error('--merge takes two or more parts, like 3,7, or a material whose parts all become one, like gilt');
  const [into] = numbers, out = regions.map((region) => ({ ...region }));
  out[into].chosen = true;
  return { part: Uint8Array.from(part, (k) => (numbers.includes(k) ? into : k)), regions: out };
}

function planeSides(chosen, mesh, face, spec, band) {
  const { low, high } = bounds(mesh.position), size = Math.max(...high.map((v, k) => v - low[k]));
  const tests = spec.split('&').map((term) => {
    const match = /^([xyz])(?:([<>])(-?[0-9.]+)|=(-?[0-9.]+):(-?[0-9.]+))$/.exec(term);
    if (!match) throw new Error(`--plane ${spec}: write <axis><side><share> like y>0.4, a slab between two planes like x=0.2:0.3, or several joined by & like "x<0.1&z>0.9" (x left to right, y bottom to top, z back to front, 0 to 1 across the model)`);
    const axis = AXES[match[1]], extent = high[axis] - low[axis], along = (t) => (face.centre[3 * t + axis] - low[axis]) / extent;
    const beyond = match[2]
      ? (t) => (along(t) - Number(match[3])) * (match[2] === '>' ? 1 : -1)
      : (t) => Math.min(along(t) - Number(match[4]), Number(match[5]) - along(t));
    return (t) => (beyond(t) * extent) / size;
  });
  return chosen.map((t) => {
    const d = Math.min(...tests.map((test) => test(t)));
    return d > band ? 1 : d < -band ? 0 : -1;
  });
}

function cutBetween(chosen, sides, links) {
  const index = new Map(chosen.map((t, n) => [t, n])), flow = new Flow(chosen.length + 2), source = chosen.length, sink = chosen.length + 1;
  if (!sides.includes(0) || !sides.includes(1)) throw new Error('the plane leaves the whole part on one side');
  sides.forEach((side, n) => {
    if (side === 0) flow.link(source, n, Infinity, 0);
    if (side === 1) flow.link(n, sink, Infinity, 0);
  });
  for (const link of links) {
    const a = index.get(link.s), b = index.get(link.t);
    if (a === undefined || b === undefined) continue;
    const w = link.length * crossing(link);
    flow.link(a, b, w, w);
  }
  return flow.sinkSide(source, sink).subarray(0, chosen.length);
}

function creasePieces(chosen, links, area, degrees, total) {
  const index = new Map(chosen.map((t, n) => [t, n])), root = chosen.map((_, n) => n);
  const find = (n) => { while (root[n] !== n) n = root[n] = root[root[n]]; return n; };
  const inside = links.filter((link) => index.has(link.s) && index.has(link.t));
  for (const link of inside) if (link.angle < degrees) root[find(index.get(link.s))] = find(index.get(link.t));
  for (let crumbs = true; crumbs;) {
    crumbs = false;
    const size = new Map();
    chosen.forEach((t, n) => size.set(find(n), (size.get(find(n)) ?? 0) + area[t]));
    const border = new Map();
    for (const link of inside) {
      const a = find(index.get(link.s)), b = find(index.get(link.t));
      if (a === b) continue;
      for (const [x, y] of [[a, b], [b, a]]) {
        if (size.get(x) >= LEAST_SHARE * total) continue;
        const best = border.get(x) ?? new Map();
        best.set(y, (best.get(y) ?? 0) + link.length);
        border.set(x, best);
      }
    }
    for (const [x, best] of border) {
      if (find(x) !== x) continue;
      root[x] = find([...best].sort((p, q) => q[1] - p[1])[0][0]);
      crumbs = true;
    }
  }
  return chosen.map((_, n) => find(n));
}

export function splitPart(part, regions, mesh, face, links, how) {
  const k = partNumber(regions)(how.part), chosen = [];
  part.forEach((p, t) => { if (p === k) chosen.push(t); });
  const total = face.area.reduce((sum, a) => sum + a, 0);
  let pieceOf;
  if (how.plane) pieceOf = cutBetween(chosen, planeSides(chosen, mesh, face, how.plane, how.band), links);
  else pieceOf = creasePieces(chosen, links, face.area, how.crease ?? Infinity, total);
  const kinds = how.plane ? [0, 1].filter((side) => pieceOf.includes(side)) : [...new Set(pieceOf)];
  if (kinds.length < 2) throw new Error(`part ${k} stays whole${how.crease !== undefined ? `: lower --crease (no crease above ${how.crease} degrees closes a piece)` : ''}`);
  const out = regions.map((region) => ({ ...region }));
  const numberOf = new Map(kinds.map((kind, n) => [kind, n === 0 ? k : out.push({ ...out[k] }) - 1]));
  const next = Uint8Array.from(part);
  chosen.forEach((t, n) => { next[t] = numberOf.get(pieceOf[n]); });
  if (out.length > 255) throw new Error('more than 255 parts');
  if (how.as) {
    const named = renamed(out, [`${numberOf.get(kinds[kinds.length - 1])}=${how.as}`]);
    return { part: next, regions: named, pieces: kinds.length };
  }
  return { part: next, regions: out, pieces: kinds.length };
}

export const colourHex = (rgb, lift) => hexOf(rgb.map((v) => v * lift));

export function splitByColours(part, regions, how, samples, links, face, pixelsPerUnit, lift) {
  const k = partNumber(regions)(how.part), materials = how.colours;
  for (const material of materials) if (!WORDS.includes(material)) throw new Error(`--colours ${material}: materials are ${WORDS.join(', ')}`);
  if (materials.length < 2) throw new Error('--colours takes two or more materials, like wood,iron');
  const chosen = [], local = new Map();
  part.forEach((p, t) => { if (p === k) local.set(t, chosen.push(t) - 1); });
  const picked = [];
  samples.triangle.forEach((t, i) => { if (local.has(t)) picked.push(i); });
  if (!picked.length) throw new Error(`part ${k} is not seen in the concept: split it with --plane or --crease`);
  const labs = picked.map((i) => labOf([samples.rgb[3 * i], samples.rgb[3 * i + 1], samples.rgb[3 * i + 2]]));
  const mean = [0, 1, 2].map((j) => labs.reduce((sum, l) => sum + l[j], 0) / labs.length);
  let centres = materials.map((m) => (REGION_WORDS[m].like ? labOf(REGION_WORDS[m].like) : mean));
  const tint = (a, b) => Math.hypot(HUE_LIGHTNESS * (a[0] - b[0]), a[1] - b[1], a[2] - b[2]);
  const nearest = (l) => centres.reduce((best, c, n) => (tint(l, c) < tint(l, centres[best]) ? n : best), 0);
  for (let round = 0; round < ROUNDS; round++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    labs.forEach((l) => { const s = sums[nearest(l)]; for (let j = 0; j < 3; j++) s[j] += l[j]; s[3]++; });
    centres = centres.map((c, n) => (sums[n][3] ? sums[n].slice(0, 3).map((v) => v / sums[n][3]) : c));
  }
  const sub = { width: samples.width, height: samples.height, pixel: Int32Array.from(picked, (i) => samples.pixel[i]), triangle: Int32Array.from(picked, (i) => local.get(samples.triangle[i])), weight: Float32Array.from(picked, (i) => samples.weight[i]) };
  const subLabel = Uint8Array.from(labs, nearest);
  const inside = links.filter((link) => local.has(link.s) && local.has(link.t)).map((link) => ({ ...link, s: local.get(link.s), t: local.get(link.t) }));
  const { cost } = dataCost(chosen.length, materials.length, sub, subLabel, sureSamples(sub, subLabel));
  const label = smoothestLabels(chosen.length, materials.length, inside, edgeWeights(inside, pixelsPerUnit), cost);
  const out = regions.map((region) => ({ ...region })), numberOf = materials.map((material, n) => {
    const region = { ...out[k], material, colour: colourHex(rgbOfLab(centres[n]), lift), seen: true, chosen: true };
    if (n === 0) { out[k] = region; return k; }
    return out.push(region) - 1;
  });
  const next = Uint8Array.from(part);
  chosen.forEach((t, n) => { next[t] = numberOf[label[n]]; });
  return { part: next, regions: out, pieces: new Set(label).size };
}
