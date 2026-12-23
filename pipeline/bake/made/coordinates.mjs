import { seedOf, seedWith, seeded } from '../../../made/composed/space.js';

export const FACES = 7;

const GIVEN = 6;
const SPAN = 4;
const TIE = 1.0001;
// the axes of u and v for a face looking along x, y, z; v runs down a wall and towards the viewer on a top
const ACROSS = [[2, 1, -1], [0, 2, 1], [0, 1, -1]];
// no both: mirrored twice is turned, and a grain or a pile may not turn
const SIDES = { both: [[1, 1], [-1, 1], [1, -1]], along: [[1, 1], [-1, 1]], none: [[1, 1]] };
const SPANS = { both: [SPAN, SPAN], along: [SPAN, 0], none: [0, 0] };

function facingAxis(space, [a, b, c]) {
  const e = [0, 1, 2].map((k) => space[3 * b + k] - space[3 * a + k]), f = [0, 1, 2].map((k) => space[3 * c + k] - space[3 * a + k]);
  const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]].map(Math.abs);
  let axis = 2;
  for (const k of [1, 0]) if (n[k] > n[axis] * TIE) axis = k;
  return axis;
}

function projected(space, [a, b, c]) {
  const axis = facingAxis(space, [a, b, c]), [u, v, down] = ACROSS[axis];
  // a triangle runs counter-clockwise seen from outside, and v runs down a picture: a positive turn in (u, v) would mirror it, so u is flipped
  const turn = (space[3 * b + u] - space[3 * a + u]) * (space[3 * c + v] - space[3 * a + v]) - (space[3 * c + u] - space[3 * a + u]) * (space[3 * b + v] - space[3 * a + v]);
  const way = turn * down > 0 ? -1 : 1;
  return { key: axis * 2 + (way > 0 ? 1 : 0), at: (i) => [way * space[3 * i + u], down * space[3 * i + v]] };
}

export function coordinatesOf({ position, grain, uv, cut }, { seed, mirrored, slide = 'both' }) {
  const space = grain ?? position, from = seedOf(seed), cuts = new Map(), sides = SIDES[slide], spans = SPANS[slide];
  const cutOf = (piece) => {
    if (!cuts.has(piece)) {
      const random = seeded(seedWith(from, piece)), shift = spans.map((span) => random() * span), side = sides[mirrored ? Math.floor(random() * sides.length) : 0];
      cuts.set(piece, ([u, v]) => [side[0] * u + shift[0], side[1] * v + shift[1]]);
    }
    return cuts.get(piece);
  };
  const given = (i) => [uv[2 * i], uv[2 * i + 1]];
  return (triangle) => {
    const { key, at } = uv && triangle.every((i) => Number.isFinite(uv[2 * i])) ? { key: GIVEN, at: given } : projected(space, triangle);
    return { key, at: (i) => cutOf(cut ? cut[i] : 0)(at(i)) };
  };
}
