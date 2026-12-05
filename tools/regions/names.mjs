import { REGION_WORDS, WILDCARDS } from '../../engine/models/regionWords.js';

const WILDCARD_DISTANCE = 26;
const SMALL_SHARE = 0.06;
const TRIM = { share: 0.25, penalty: 25 };
const LIGHTNESS_SHARE = 0.5;
const KINDS = 10;
const ROUNDS = 16;
const FEWEST = 40000;
const SAME_SHADE = 16;
const LEAST_KIND = 0.015;
const SAME_OWN = 28;

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

export function labOf([r, g, b]) {
  const [R, G, B] = [r, g, b].map((v) => toLinear(v / 255));
  const x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, y = 0.2126 * R + 0.7152 * G + 0.0722 * B, z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

const labDistance = (a, b) => Math.hypot(LIGHTNESS_SHARE * (a[0] - b[0]), a[1] - b[1], a[2] - b[2]);
const seenApart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function wordsSaid(asset) {
  const text = `${asset.request?.prompt ?? ''} ${asset.label ?? ''} ${asset.notes ?? ''}`.toLowerCase();
  const found = new Set(Object.entries(REGION_WORDS).filter(([, word]) => word.said.some((said) => new RegExp(`\\b${said}\\b`).test(text))).map(([name]) => name));
  if (asset.family?.startsWith('people')) for (const [name, word] of Object.entries(REGION_WORDS)) if (word.people) found.add(name);
  if (!found.size) ['marble', 'wood', 'gilt', 'cloth'].forEach((name) => found.add(name));
  return [...found];
}

function closest(colour, { share, height }, said) {
  const candidates = said.filter((name) => (!REGION_WORDS[name].small || share < SMALL_SHARE) && height >= (REGION_WORDS[name].above ?? 0));
  const lab = labOf(colour);
  let best = null;
  for (const name of candidates) {
    const { like } = REGION_WORDS[name];
    if (!like) continue;
    const distance = seenApart(lab, labOf(like)) + (REGION_WORDS[name].trim && share > TRIM.share ? TRIM.penalty : 0);
    if (!best || distance < best.distance) best = { name, distance };
  }
  const wildcard = candidates.find((name) => WILDCARDS.includes(name));
  if (wildcard && (!best || best.distance > WILDCARD_DISTANCE)) return wildcard;
  return best?.name ?? wildcard ?? 'paint';
}

function kindsOf(labs, weights, count) {
  const stride = Math.max(1, Math.floor(count / FEWEST)), picked = [];
  for (let i = 0; i < count; i += stride) picked.push(i);
  const lab = (i) => [labs[3 * i], labs[3 * i + 1], labs[3 * i + 2]];
  const mean = [0, 1, 2].map((k) => picked.reduce((sum, i) => sum + labs[3 * i + k], 0) / picked.length);
  const centres = [lab(picked.reduce((best, i) => (labDistance(lab(i), mean) < labDistance(lab(best), mean) ? i : best), picked[0]))];
  const nearest = new Float64Array(picked.length).fill(Infinity);
  while (centres.length < KINDS) {
    let far = -1, farthest = -1;
    picked.forEach((i, n) => {
      nearest[n] = Math.min(nearest[n], labDistance(lab(i), centres[centres.length - 1]));
      if (nearest[n] > farthest) { farthest = nearest[n]; far = i; }
    });
    if (farthest < SAME_SHADE) break;
    centres.push(lab(far));
  }
  const closestOf = (l, list) => list.reduce((best, c, k) => (labDistance(l, c) < labDistance(l, list[best]) ? k : best), 0);
  for (let round = 0; round < ROUNDS; round++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (const i of picked) {
      const s = sums[closestOf(lab(i), centres)], w = weights[i] + 1e-3;
      for (let k = 0; k < 3; k++) s[k] += labs[3 * i + k] * w;
      s[3] += w;
    }
    sums.forEach((s, k) => { if (s[3]) centres[k] = s.slice(0, 3).map((v) => v / s[3]); });
  }
  const kinds = centres.map((centre) => ({ centre, weight: 0 }));
  for (const i of picked) kinds[closestOf(lab(i), centres)].weight += weights[i];
  const nearestTo = (j) => kinds.reduce((best, k, n) => (n !== j && (best < 0 || labDistance(k.centre, kinds[j].centre) < labDistance(kinds[best].centre, kinds[j].centre)) ? n : best), -1);
  while (kinds.length > 1) {
    const total = kinds.reduce((sum, k) => sum + k.weight, 0);
    let j = kinds.findIndex((k) => k.weight < LEAST_KIND * total), i = j >= 0 ? nearestTo(j) : -1;
    if (j < 0) {
      j = kinds.reduce((best, k, n) => (labDistance(k.centre, kinds[nearestTo(n)].centre) < labDistance(kinds[best].centre, kinds[nearestTo(best)].centre) ? n : best), 0);
      i = nearestTo(j);
      if (labDistance(kinds[i].centre, kinds[j].centre) >= SAME_SHADE) break;
    }
    const a = kinds[i], b = kinds[j], w = a.weight + b.weight || 1;
    a.centre = a.centre.map((v, k) => (v * a.weight + b.centre[k] * b.weight) / w);
    a.weight += b.weight;
    kinds.splice(j, 1);
  }
  return kinds.map((k) => k.centre);
}

export function rgbOfLab([L, a, b]) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inverse = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const [x, y, z] = [inverse(fx) * 0.95047, inverse(fy), inverse(fz) * 1.08883];
  const linear = [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z];
  return linear.map((c) => 255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));
}

export function materialsSeen(samples, asset, heightOf) {
  const count = samples.triangle.length, labs = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) labs.set(labOf([samples.rgb[3 * i], samples.rgb[3 * i + 1], samples.rgb[3 * i + 2]]), 3 * i);
  const centres = kindsOf(labs, samples.weight, count), said = wordsSaid(asset);
  const kindOf = new Uint8Array(count), tally = centres.map(() => ({ weight: 0, height: 0, lab: [0, 0, 0] }));
  for (let i = 0; i < count; i++) {
    const l = [labs[3 * i], labs[3 * i + 1], labs[3 * i + 2]];
    const k = centres.reduce((best, c, n) => (labDistance(l, c) < labDistance(l, centres[best]) ? n : best), 0), w = samples.weight[i];
    kindOf[i] = k;
    tally[k].weight += w;
    tally[k].height += heightOf(samples.triangle[i]) * w;
    for (let j = 0; j < 3; j++) tally[k].lab[j] += l[j] * w;
  }
  const total = tally.reduce((sum, t) => sum + t.weight, 0) || 1;
  const named = tally.map((t, k) => {
    const lab = t.weight ? t.lab.map((v) => v / t.weight) : centres[k];
    const colour = rgbOfLab(lab);
    return { material: closest(colour, { share: t.weight / total, height: t.weight ? t.height / t.weight : 0 }, said), lab, weight: t.weight };
  });
  const labels = [], labelOfKind = named.map((kind) => {
    const own = REGION_WORDS[kind.material]?.own;
    let at = labels.findIndex((label) => label.material === kind.material && (!own || labDistance(label.lab, kind.lab) < SAME_OWN));
    if (at < 0) at = labels.push({ material: kind.material, lab: kind.lab, weight: 0 }) - 1;
    const label = labels[at], w = label.weight + kind.weight || 1;
    label.lab = label.lab.map((v, j) => (v * label.weight + kind.lab[j] * kind.weight) / w);
    label.weight += kind.weight;
    return at;
  });
  return {
    labels: labels.map((label) => ({ material: label.material, colour: rgbOfLab(label.lab), share: label.weight / total })),
    sampleLabel: Uint8Array.from(kindOf, (k) => labelOfKind[k]),
  };
}
