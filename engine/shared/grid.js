function hash32(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function makeRng(seed, stream) {
  let a = hash32(`${seed}/${stream}`);
  const r = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.int = (lo, hi) => Math.floor(r.range(lo, hi + 1));
  r.pick = (arr) => arr[Math.floor(r() * arr.length)];
  r.chance = (p) => r() < p;
  r.weighted = (items, weight) => {
    let total = 0;
    for (const it of items) total += Math.max(0, weight(it));
    let x = r() * total;
    for (const it of items) { x -= Math.max(0, weight(it)); if (x <= 0) return it; }
    return items[items.length - 1];
  };
  r.shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  };
  return r;
}

export function pointInPoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function shoelace(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  return a;
}

export function inset(poly, d) {
  const n = poly.length, sgn = shoelace(poly) > 0 ? 1 : -1, out = [];
  for (let i = 0; i < n; i++) {
    const a = poly[(i - 1 + n) % n], p = poly[i], b = poly[(i + 1) % n];
    const e1 = [p[0] - a[0], p[1] - a[1]], e2 = [b[0] - p[0], b[1] - p[1]], l1 = Math.hypot(...e1) || 1, l2 = Math.hypot(...e2) || 1;
    const n1 = [(-e1[1] / l1) * sgn, (e1[0] / l1) * sgn], n2 = [(-e2[1] / l2) * sgn, (e2[0] / l2) * sgn];
    const m = [n1[0] + n2[0], n1[1] + n2[1]], k = -d / Math.max(0.5, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    out.push([p[0] + m[0] * k, p[1] + m[1] * k]);
  }
  return out;
}

let heapK = new Int32Array(1 << 16), heapD = new Float32Array(1 << 16);
export function blur(G, src, radius) {
  const tmp = new Float32Array(G.n), out = new Float32Array(G.n);
  const { w, h } = G;
  for (let j = 0; j < h; j++) {
    let acc = 0;
    for (let i = -radius; i < w + radius; i++) {
      if (i + radius < w && i + radius >= 0) acc += src[j * w + i + radius];
      if (i - radius - 1 >= 0 && i - radius - 1 < w) acc -= src[j * w + i - radius - 1];
      if (i >= 0 && i < w) tmp[j * w + i] = acc;
    }
  }
  for (let i = 0; i < w; i++) {
    let acc = 0;
    for (let j = -radius; j < h + radius; j++) {
      if (j + radius < h && j + radius >= 0) acc += tmp[(j + radius) * w + i];
      if (j - radius - 1 >= 0 && j - radius - 1 < h) acc -= tmp[(j - radius - 1) * w + i];
      if (j >= 0 && j < h) out[j * w + i] = acc / ((2 * radius + 1) ** 2);
    }
  }
  return out;
}

export function normalise(a) {
  let m = 0;
  for (let k = 0; k < a.length; k++) m = Math.max(m, a[k]);
  if (m > 0) for (let k = 0; k < a.length; k++) a[k] /= m;
  return a;
}


