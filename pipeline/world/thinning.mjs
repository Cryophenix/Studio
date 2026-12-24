import { MeshoptSimplifier } from 'meshoptimizer';

const SHARES = [1 / 3, 1 / 8, 1 / 22, 1 / 60, 1 / 160, 1 / 450];
const FEWEST = 8;
const TRUNK = { tall: 2.5, off: 0.08 };
const WIDEST = 0.3;
const BRANCHED = { corners: 36, times: 4 };
const SEEN_OFF = 0.35;
const STEMS_OFF = 0.5;
const FLAT_FROM = 0.2;
const FLAT = 6;
const FOOT_SEEN = 0.1;
const OUTLINE = { bands: 16, ways: 16 };
const DEEPER = 0.12;
const CELLS = 1023;
const TRIES = 6;

const spaced = (value) => {
  let v = value;
  v = (v | (v << 16)) & 0x30000ff;
  v = (v | (v << 8)) & 0x300f00f;
  v = (v | (v << 4)) & 0x30c30c3;
  return (v | (v << 2)) & 0x9249249;
};

const halved = (n) => {
  let share = 0;
  for (let at = n, step = 0.5; at; at >>= 1, step /= 2) if (at & 1) share += step;
  return share;
};

function spreadOut(cards, weightOf) {
  const low = [0, 1, 2].map((k) => Math.min(...cards.map(({ middle }) => middle[k]))), long = Math.max(...[0, 1, 2].map((k) => Math.max(...cards.map(({ middle }) => middle[k])) - low[k])) || 1;
  const placeOf = ({ middle }) => middle.reduce((sum, v, k) => sum + spaced(Math.round(((v - low[k]) / long) * CELLS)) * 2 ** k, 0);
  const row = cards.map((card) => ({ card, place: placeOf(card) })).sort((a, b) => a.place - b.place).map(({ card }) => card), ends = [], out = new Set();
  row.reduce((sum, card, k) => ends[k] = sum + weightOf(card), 0);
  for (let n = 0; n < row.length * TRIES && out.size < row.length; n++) {
    const wanted = halved(n) * ends.at(-1);
    let first = 0, last = row.length - 1;
    while (first < last) {
      const half = (first + last) >> 1;
      if (ends[half] > wanted) last = half;
      else first = half + 1;
    }
    out.add(row[first]);
  }
  for (const card of row) out.add(card);
  return [...out];
}

function outlineOf(positions, leaves, cards) {
  const { bands, ways } = OUTLINE, reach = Array.from({ length: bands }, () => new Float64Array(ways)), covered = cards.reduce((sum, { area }) => sum + area, 0), [cx, cz] = [0, 2].map((k) => cards.reduce((sum, { area, middle }) => sum + middle[k] * area, 0) / covered);
  let foot = Infinity, top = -Infinity;
  for (const v of leaves) {
    foot = Math.min(foot, positions[v * 3 + 1]);
    top = Math.max(top, positions[v * 3 + 1]);
  }
  const bandAt = (y) => Math.min(bands - 1, Math.max(0, ((y - foot) / (top - foot || 1)) * bands - 0.5)), wayAt = (x, z) => ((Math.atan2(z, x) / (2 * Math.PI) + 1) % 1) * ways;
  for (const v of leaves) {
    const x = positions[v * 3] - cx, z = positions[v * 3 + 2] - cz, band = reach[Math.round(bandAt(positions[v * 3 + 1]))], way = Math.round(wayAt(x, z)) % ways;
    band[way] = Math.max(band[way], Math.hypot(x, z));
  }
  const mended = reach.map((band) => band.map((far, way) => far || Math.max(band[(way + 1) % ways], band[(way + ways - 1) % ways])));
  const placeOf = (point) => {
    const y = Math.min(top, Math.max(foot, point[1])), x = point[0] - cx, z = point[2] - cz, far = Math.hypot(x, z), band = bandAt(y), way = wayAt(x, z), b = Math.floor(band), w = Math.floor(way), up = band - b, on = way - w;
    const at = (level) => mended[Math.min(bands - 1, level)][w % ways] * (1 - on) + mended[Math.min(bands - 1, level)][(w + 1) % ways] * on;
    return { x, y, z, far, most: at(b) * (1 - up) + at(b + 1) * up };
  };
  return {
    depthOf(point) {
      const { far, most } = placeOf(point);
      return Math.min(1, (most ? far / most : 1) + DEEPER);
    },
    within(point, depth) {
      const { x, y, z, far, most } = placeOf(point), share = far > most * depth ? most * depth / far : 1;
      return [cx + x * share, y, cz + z * share];
    },
  };
}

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
  const areaOf = (list) => list.reduce((sum, { area }) => sum + area, 0), heights = cards.map(({ middle }) => middle[1]), low = Math.min(...heights), tall = Math.max(...heights) - low || 1, seenOf = ({ area, middle }) => area * (FOOT_SEEN + (middle[1] - low) / tall), covered = areaOf(cards), levels = [], { depthOf, within } = outlineOf(mesh.positions, mesh.triangles.leaves, cards);
  const sorts = [...new Set(cards.map(({ sort }) => sort))].map((sort) => spreadOut(cards.filter((card) => card.sort === sort), seenOf)), least = Math.max(1, Math.round(FEWEST / sorts.length));
  const seenIn = (list) => list.reduce((sum, card) => sum + seenOf(card), 0) / areaOf(list), all = seenIn(cards), lifts = sorts.map((sort) => seenIn(sort) / all);
  let smallest = false;
  for (const share of SHARES) {
    if (smallest) break;
    const isLeast = Boolean(levels.length) && levels.at(-1).count <= least * sorts.length, fewest = isLeast ? 1 : least;
    smallest = isLeast;
    const kept = sorts.flatMap((sort, one) => {
      const few = sort.slice(0, Math.max(fewest, Math.round(sort.length * share * lifts[one]))), held = areaOf(few), grown = Math.min(Math.sqrt((areaOf(sort) * lifts[one]) / held), Math.max(1, (WIDEST * diagonal) / Math.sqrt(held / few.length)));
      return few.map((card) => ({ ...card, corners: share < FLAT_FROM ? flatOf(card.corners, mesh.positions) : card.corners, grown }));
    });
    const error = SEEN_OFF * Math.sqrt(covered / kept.length), positions = mesh.positions.slice(), leaves = [];
    for (const { corners, middle, grown } of kept) {
      const depth = depthOf(middle);
      for (const v of new Set(corners)) positions.set(within(middle.map((at, k) => at + (mesh.positions[v * 3 + k] - at) * grown), depth), v * 3);
      leaves.push(...corners);
    }
    if (branches.length) for (const v of MeshoptSimplifier.simplify(branches, mesh.positions, 3, 0, error * STEMS_OFF, ['ErrorAbsolute', 'Prune'])[0]) leaves.push(v);
    const stems = simplified(mesh, Math.min(error * STEMS_OFF, tall > TRUNK.tall ? TRUNK.off : Infinity), { loose: Infinity }).triangles.surface;
    levels.push({ error, count: kept.length, mesh: { ...mesh, positions, triangles: { ...mesh.triangles, surface: new Uint32Array(0), leaves: Uint32Array.from([...stems, ...leaves]) } } });
  }
  return levels;
}
