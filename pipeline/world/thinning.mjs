import { MeshoptSimplifier } from 'meshoptimizer';

const SHARES = [1 / 3, 1 / 8, 1 / 22, 1 / 60, 1 / 160, 1 / 450];
const FEWEST = 5;
const WIDEST = 0.3;
const BRANCHED = { corners: 36, times: 4 };
const SEEN_OFF = 0.35;
const STEMS_OFF = 0.5;
const FLAT_FROM = 0.2;
const FLAT = 6;
const SPIRED = { low: 1, tall: 2.5, wide: 1.6, share: 0.01 };
const FOOT_SEEN = 0.1;

const hash = (n) => {
  const s = Math.sin(n * 12.9898 + 4.1414) * 43758.5453;
  return s - Math.floor(s);
};

function cardsOf({ positions, materials, colours, triangles: { leaves } }) {
  const same = MeshoptSimplifier.generatePositionRemap(positions, 3), up = Uint32Array.from(same), found = new Map();
  const top = (v) => {
    let at = v;
    while (up[at] !== at) at = up[at] = up[up[at]];
    return at;
  };
  for (let t = 0; t < leaves.length; t += 3) for (const k of [1, 2]) {
    const a = top(same[leaves[t]]), b = top(same[leaves[t + k]]);
    if (a !== b) up[a] = b;
  }
  for (let t = 0; t < leaves.length; t += 3) {
    const key = top(same[leaves[t]]), [a, b, c] = [0, 1, 2].map((k) => leaves[t + k] * 3), P = positions, u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]);
    const card = found.get(key) ?? found.set(key, { corners: [], area: 0, middle: [0, 0, 0] }).get(key), area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    card.corners.push(leaves[t], leaves[t + 1], leaves[t + 2]);
    card.area += area;
    for (let k = 0; k < 3; k++) card.middle[k] += ((P[a + k] + P[b + k] + P[c + k]) / 3) * area;
  }
  const isGreen = (corners) => {
    const [red, green, blue] = [0, 1, 2].map((k) => corners.reduce((sum, v) => sum + colours[v * 4 + k], 0));
    return green > Math.max(red, blue);
  };
  return [...found.values()].filter(({ area }) => area > 0).map(({ corners, area, middle }) => ({ corners, area, middle: middle.map((sum) => sum / area), sort: materials[corners[0]] * 2 + Number(isGreen(corners)) }));
}

function flatOf(corners, positions) {
  if (corners.length <= FLAT) return corners;
  const flat = MeshoptSimplifier.simplify(Uint32Array.from(corners), positions, 3, FLAT, 1, [])[0];
  return flat.length ? [...flat] : corners;
}

export function thinnedLevels(mesh, diagonal, simplified) {
  const found = cardsOf(mesh), most = Math.max(BRANCHED.corners, (BRANCHED.times * mesh.triangles.leaves.length) / Math.max(1, found.length)), cards = found.filter(({ corners }) => corners.length <= most), branches = Uint32Array.from(found.filter(({ corners }) => corners.length > most).flatMap(({ corners }) => corners));
  if (!cards.length) return [];
  const areaOf = (list) => list.reduce((sum, { area }) => sum + area, 0), heights = cards.map(({ middle }) => middle[1]), low = Math.min(...heights), tall = Math.max(...heights) - low || 1, seenOf = ({ area, middle }) => area * (FOOT_SEEN + (middle[1] - low) / tall), ranked = cards.map((card, k) => ({ ...card, rank: Math.log(Math.max(hash(k + 1), 1e-9)) / seenOf(card) })).sort((a, b) => b.rank - a.rank), covered = areaOf(cards), levels = [];
  const sorts = [...new Set(cards.map(({ sort }) => sort))].map((sort) => ranked.filter((card) => card.sort === sort)), least = Math.max(1, Math.round(FEWEST / sorts.length));
  const seenIn = (list) => list.reduce((sum, card) => sum + seenOf(card), 0) / areaOf(list), all = seenIn(cards), lifts = sorts.map((sort) => seenIn(sort) / all);
  let foot = Infinity, top = -Infinity;
  for (const v of mesh.triangles.leaves) {
    foot = Math.min(foot, mesh.positions[v * 3 + 1]);
    top = Math.max(top, mesh.positions[v * 3 + 1]);
  }
  let smallest = false;
  for (const share of SHARES) {
    if (smallest) break;
    const isSpired = tall > SPIRED.low && tall < SPIRED.tall && share > SPIRED.share;
    const isLeast = Boolean(levels.length) && levels.at(-1).count <= least * sorts.length, fewest = isLeast ? 1 : least;
    smallest = isLeast;
    const kept = sorts.flatMap((sort, one) => {
      const few = sort.slice(0, Math.max(fewest, Math.round(sort.length * share * lifts[one]))), held = areaOf(few), grown = Math.min(Math.sqrt((areaOf(sort) * lifts[one]) / held), Math.max(1, (WIDEST * diagonal) / Math.sqrt(held / few.length)));
      return few.map((card) => ({ ...card, corners: share < FLAT_FROM ? flatOf(card.corners, mesh.positions) : card.corners, grown }));
    });
    const error = SEEN_OFF * Math.sqrt(covered / kept.length), positions = mesh.positions.slice(), leaves = [];
    for (const { corners, middle, grown } of kept) {
      for (const v of new Set(corners)) for (let k = 0; k < 3; k++) {
        const wide = isSpired ? Math.min(grown, SPIRED.wide) : grown, spread = middle[k] + (mesh.positions[v * 3 + k] - middle[k]) * (k === 1 ? (grown * grown) / wide : wide);
        positions[v * 3 + k] = k === 1 && tall < SPIRED.tall ? Math.min(Math.max(spread, foot), top) : spread;
      }
      leaves.push(...corners);
    }
    if (branches.length) for (const v of MeshoptSimplifier.simplify(branches, mesh.positions, 3, 0, error * STEMS_OFF, ['ErrorAbsolute', 'Prune'])[0]) leaves.push(v);
    const stems = simplified(mesh, error * STEMS_OFF, { loose: Infinity }).triangles.surface;
    levels.push({ error, count: kept.length, mesh: { ...mesh, positions, triangles: { ...mesh.triangles, surface: new Uint32Array(0), leaves: Uint32Array.from([...stems, ...leaves]) } } });
  }
  return levels;
}
