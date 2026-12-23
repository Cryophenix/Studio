import { TAU, dot } from './space.js';

const LEAN = 0.2;
const FLAT = 2;
const HOLLOW = 0.6;

export const BACK =-Math.PI / 2;

export function travelled(points) {
  let sum = 0;
  return points.map((p, i) => (i ? (sum += Math.hypot(...p.map((v, k) => v - points[i - 1][k]))) : 0));
}

// the mean of the two envelopes of r whose slope is at most LEAN: a round part unrolled by it neither shears nor steps where the radius swings
export const girths = (radii, along) => radii.map((_, i) => {
  let above = Infinity, below = -Infinity;
  radii.forEach((r, j) => {
    const reach = LEAN * Math.abs(along[j] - along[i]);
    above = Math.min(above, r + reach);
    below = Math.max(below, r - reach);
  });
  return (above + below) / 2;
});

export function anglesFrom(seam, n, turn = 0) {
  const first = Math.round(((seam - turn) / TAU) * n);
  return Array.from({ length: n + 1 }, (_, k) => turn + ((k + first) / n) * TAU);
}

export const anglesFromBack = (n, turn) => anglesFrom(BACK, n, turn);

const spread = (rows) => Math.min(...rows.map(({ p }) => p[0])) / (Math.max(...rows.map(({ p }) => p[0])) || 1);

function zonesOf(run) {
  const zones = [];
  for (let i = 0; i + 1 < run.length; i++) {
    const [a, b] = [run[i].p, run[i + 1].p], flat = Math.abs(b[0] - a[0]) > FLAT * Math.abs(b[1] - a[1]), last = zones[zones.length - 1];
    if (last?.flat === flat) last.rows.push(run[i + 1]);
    else zones.push({ flat, rows: [run[i], run[i + 1]] });
  }
  const joined = [];
  for (const { flat, rows } of zones) {
    const disc = flat && spread(rows) < HOLLOW, last = joined[joined.length - 1];
    if (last && last.disc === disc) last.rows.push(...rows.slice(1));
    else joined.push({ disc, rows });
  }
  return joined;
}

export function turnedZones(runs) {
  const rows = runs.flat(), along = travelled(rows.map(({ p }) => p)), at = new Map(rows.map((row, i) => [row, along[i]]));
  const zones = runs.flatMap(zonesOf), round = [...new Set(zones.flatMap((zone) => (zone.disc ? [] : zone.rows)))];
  const girth = girths(round.map(({ p }) => p[0]), round.map((row) => at.get(row))), girthOf = new Map(round.map((row, i) => [row, girth[i]]));
  return zones.map(({ disc, rows }) => ({ rows, unrolled: (angles) => (disc ? null : rows.map((row) => angles.map((a) => [at.get(row), girthOf.get(row) * (a - angles[0] - Math.PI)]))) }));
}

export function centred(points) {
  const lengths = travelled(points), middle = lengths[lengths.length - 1] / 2;
  return lengths.map((length) => length - middle);
}

export const undersideOf = ([side, up], tangent) => {
  const down = Math.abs(tangent[1]) < 0.9 ? [0, -1, 0] : [0, 0, -1];
  return Math.atan2(dot(down, up), dot(down, side));
};

export function tubeRows(radii, along, angles, squash = 1) {
  const arcs = centred(angles.map((a) => [Math.cos(a), squash * Math.sin(a)]));
  return girths(radii, along).map((r, i) => arcs.map((arc) => [along[i], r * arc]));
}

export function hung(P, across = 1, down = 1) {
  const fall = travelled(P.map((row) => row[row.length >> 1]));
  return P.map((row, i) => centred(row).map((u) => [across * u, down * fall[i]]));
}
