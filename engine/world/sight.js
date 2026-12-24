const DEEPEST = 7;
const BESIDE = 0.6;
const WHOLE = [-1, -1, 1, 1];
const LEAST = 0.004;
const NEAR = 0.05;
const GROWN = 0.01;

const cornersOf = ({ quad, box }) => (quad
  ? [[quad[0], quad[4], quad[1]], [quad[2], quad[4], quad[3]], [quad[2], quad[5], quad[3]], [quad[0], quad[5], quad[1]]]
  : [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [box[k & 1 ? 3 : 0], box[k & 2 ? 4 : 1], box[k & 4 ? 5 : 2]]));

const EDGES = { 4: [[0, 1], [1, 2], [2, 3], [3, 0]], 8: [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] };

const AT = new Float64Array(24);

const wayOf = (opening) => {
  const corners = cornersOf(opening);
  return { to: opening.to, corners, box: [Math.min, Math.max].flatMap((most) => [0, 1, 2].map((a) => most(...corners.map((corner) => corner[a])))) };
};

// the part of the picture an opening fills, cut at the plane of the eye
function rectangle(corners, view, out, to) {
  const count = corners.length;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  };
  for (let k = 0; k < count; k++) {
    const [x, y, z] = corners[k], w = view[3] * x + view[7] * y + view[11] * z + view[15];
    AT[k * 3] = view[0] * x + view[4] * y + view[8] * z + view[12];
    AT[k * 3 + 1] = view[1] * x + view[5] * y + view[9] * z + view[13];
    AT[k * 3 + 2] = w;
    if (w > NEAR) add(AT[k * 3] / w, AT[k * 3 + 1] / w);
  }
  for (const [a, b] of EDGES[count]) {
    const p = AT[a * 3 + 2], q = AT[b * 3 + 2];
    if ((p > NEAR) === (q > NEAR)) continue;
    const t = (NEAR - p) / (q - p);
    add((AT[a * 3] + (AT[b * 3] - AT[a * 3]) * t) / NEAR, (AT[a * 3 + 1] + (AT[b * 3 + 1] - AT[a * 3 + 1]) * t) / NEAR);
  }
  out[to] = x0;
  out[to + 1] = y0;
  out[to + 2] = x1;
  out[to + 3] = y1;
}

const distanceTo = ([x0, y0, z0, x1, y1, z1], x, y, z) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1), Math.max(z0 - z, 0, z - z1));

export class Sight {
  constructor(cells) {
    this.cells = cells;
    this.outdoors = cells.flatMap(({ kind }, k) => (kind === 'room' ? [] : [k]));
    this.ways = cells.map(({ kind, openings }) => (kind === 'room' ? openings.map((opening) => {
      if (!opening.quad && !opening.box) return { to: opening.to, corners: null };
      const way = wayOf(opening);
      return opening.top ? { ...way, above: wayOf({ to: opening.to, box: [...opening.box.slice(0, 4), opening.top, opening.box[5]] }) } : way;
    }) : []));
    this.inwards = this.ways.flatMap((ways, from) => ways.filter(({ to }) => to < 0).map((way) => ({ ...(way.above ?? way), to: from })));
    this.doorways = this.ways.flatMap((ways, from) => ways.filter(({ corners }) => corners?.length === 4).map(({ to, box }) => ({ from, to, box })));
    this.all = [...this.ways.flat(), ...this.inwards];
    this.all.forEach((way, k) => { way.at = k * 4; });
    this.cuts = new Float32Array(this.all.length * 4);
    this.known = new Uint32Array(this.all.length);
    this.depths = new Uint8Array(cells.length);
    this.outside = new Float32Array(4);
    // how far the nearest way is that each cell is seen through
    this.beyond = new Float32Array(cells.length);
    this.turn = 0;
    this.rects = new Float32Array(cells.length * 4);
    this.seen = new Uint8Array(cells.length);
  }

  cellAt([x, y, z]) {
    let found = -1, least = Infinity;
    this.cells.forEach(({ kind, box }, k) => {
      if (kind !== 'room' || x < box[0] || x > box[3] || y < box[1] || y > box[4] || z < box[2] || z > box[5]) return;
      const size = (box[3] - box[0]) * (box[4] - box[1]) * (box[5] - box[2]);
      if (size < least) {
        least = size;
        found = k;
      }
    });
    return found;
  }

  // the part of the picture seen through a way, whole beside one, kept while the eye stays
  cutOf(way, [x, y, z], view) {
    const { cuts, known } = this, { at } = way;
    if (known[at / 4] !== this.turn) {
      known[at / 4] = this.turn;
      if (!way.corners || distanceTo(way.box, x, y, z) < BESIDE) cuts.set(WHOLE, at);
      else rectangle(way.corners, view, cuts, at);
    }
    return at;
  }

  from(eye, view, { inside = 40, least = LEAST } = {}) {
    const { seen, rects, cuts, outside, depths, beyond } = this, cell = this.cellAt(eye), waiting = [];
    this.turn++;
    seen.fill(0);
    beyond.fill(Infinity);
    let open = false, out = Infinity;
    const widened = (held, at, x0, y0, x1, y1, isNew) => {
      const grows = isNew || x0 < held[at] - GROWN || y0 < held[at + 1] - GROWN || x1 > held[at + 2] + GROWN || y1 > held[at + 3] + GROWN;
      held[at] = isNew ? x0 : Math.min(held[at], x0);
      held[at + 1] = isNew ? y0 : Math.min(held[at + 1], y0);
      held[at + 2] = isNew ? x1 : Math.max(held[at + 2], x1);
      held[at + 3] = isNew ? y1 : Math.max(held[at + 3], y1);
      return grows;
    };
    const pass = (way, held, from, depth, before) => {
      const at = this.cutOf(way, eye, view), x0 = Math.max(held[from], cuts[at]), y0 = Math.max(held[from + 1], cuts[at + 1]), x1 = Math.min(held[from + 2], cuts[at + 2]), y1 = Math.min(held[from + 3], cuts[at + 3]);
      if (x1 - x0 <= least || y1 - y0 <= least) return;
      const away = way.corners ? Math.max(before, distanceTo(way.box, ...eye)) : before;
      if (way.to < 0) {
        out = Math.min(out, away);
        widened(outside, 0, x0, y0, x1, y1, !open);
        open = true;
        return;
      }
      const isNew = !seen[way.to];
      beyond[way.to] = Math.min(beyond[way.to], away);
      if (!widened(rects, way.to * 4, x0, y0, x1, y1, isNew)) return;
      seen[way.to] = 1;
      depths[way.to] = isNew ? depth : Math.min(depths[way.to], depth);
      if (depth < DEEPEST) waiting.push(way.to);
    };
    const follow = () => {
      while (waiting.length) {
        const k = waiting.shift();
        for (const way of this.ways[k]) pass(way, rects, k * 4, depths[k] + 1, beyond[k]);
      }
    };
    const start = (k) => {
      if (seen[k]) return;
      seen[k] = 1;
      depths[k] = 0;
      beyond[k] = 0;
      rects.set(WHOLE, k * 4);
      waiting.push(k);
    };
    const within = cell < 0 ? this.doorways.filter(({ box }) => distanceTo(box, ...eye) < BESIDE) : [];
    if (cell >= 0) start(cell);
    for (const { from: k, to } of within) for (const room of [k, to]) if (room >= 0) start(room);
    follow();
    if (cell < 0 && (!within.length || within.some(({ to }) => to < 0))) {
      open = true;
      out = 0;
      outside.set(WHOLE);
    }
    if (open) {
      for (const k of this.outdoors) {
        seen[k] = 1;
        beyond[k] = out;
        rects.set(outside, k * 4);
      }
      for (const way of this.inwards) if (!way.corners || distanceTo(way.box, ...eye) <= inside) pass(way, outside, 0, DEEPEST - 2, out);
      follow();
    }
    return { cell, open };
  }
}
