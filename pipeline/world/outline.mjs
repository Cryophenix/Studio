const ACROSS = 64;
const SLACK = 1.5;
const VIEWS = [[0, 1], [2, 1], [0, 2]];

function coveredBy({ positions: P, triangles }, box, cell) {
  const seen = VIEWS.map(() => new Uint8Array((ACROSS + 1) ** 2)), at = [0, 0, 0];
  for (const list of Object.values(triangles)) for (let t = 0; t < (list?.length ?? 0); t += 3) {
    const corners = [0, 1, 2].map((k) => list[t + k] * 3), sides = [0, 1, 2].map((k) => Math.hypot(...[0, 1, 2].map((a) => P[corners[(k + 1) % 3] + a] - P[corners[k] + a]))), longest = sides.indexOf(Math.max(...sides));
    const [a, b, c] = [0, 1, 2].map((k) => corners[(longest + k) % 3]), u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]);
    const long = sides[longest], high = long ? Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / long : 0, rows = Math.max(1, Math.ceil((high / cell) * SLACK)), steps = Math.max(1, Math.ceil((long / cell) * SLACK));
    for (let row = 0; row <= rows; row++) {
      const q = row / rows, few = Math.max(1, Math.ceil(steps * (1 - q)));
      for (let step = 0; step <= few; step++) {
        const p = (step / few) * (1 - q);
        for (let k = 0; k < 3; k++) at[k] = Math.max(0, Math.min(ACROSS, Math.floor((P[a + k] + u[k] * p + v[k] * q - box[k]) / cell)));
        for (let n = 0; n < VIEWS.length; n++) seen[n][at[VIEWS[n][1]] * (ACROSS + 1) + at[VIEWS[n][0]]] = 1;
      }
    }
  }
  return seen;
}

function farthestFrom(one, other) {
  const wide = ACROSS + 1;
  let most = 0;
  for (let y = 0; y < wide; y++) for (let x = 0; x < wide; x++) {
    if (!one[y * wide + x] || other[y * wide + x]) continue;
    let least = Infinity;
    for (let ring = 1; ring < wide && ring < least; ring++) for (let j = -ring; j <= ring; j++) for (let i = -ring; i <= ring; i += Math.abs(j) === ring ? 1 : ring * 2) {
      if (y + j >= 0 && y + j < wide && x + i >= 0 && x + i < wide && other[(y + j) * wide + x + i]) least = Math.min(least, Math.hypot(i, j));
    }
    most = Math.max(most, Math.min(least, wide));
  }
  return most;
}

export function trueErrors(chain, box, diagonal) {
  const cell = diagonal / ACROSS, whole = coveredBy(chain[0].mesh, box, cell), kept = [];
  for (const { mesh, error } of chain) {
    const seen = kept.length ? coveredBy(mesh, box, cell) : whole, off = Math.max(...whole.map((view, k) => Math.max(farthestFrom(view, seen[k]), farthestFrom(seen[k], view)))), own = Math.max(error, (off - SLACK) * cell);
    while (kept.length > 1 && kept.at(-1).error >= own) kept.pop();
    kept.push({ mesh, error: own });
  }
  return kept;
}
