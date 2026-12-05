const TAU = Math.PI * 2;

const polar = (r, a) => [r * Math.sin(a), r * Math.cos(a)];
const turned = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
const moved = ([x, y], [dx, dy]) => [x + dx, y + dy];

function ray(at, length, width, from = 0) {
  const base = polar(from, at);
  return [base, moved(base, polar(width, at - Math.PI / 2)), polar(length, at), moved(base, polar(width, at + Math.PI / 2))];
}

function bar([x0, y0], [x1, y1], width) {
  const l = Math.hypot(x1 - x0, y1 - y0) || 1, n = [(-(y1 - y0) / l) * width / 2, ((x1 - x0) / l) * width / 2];
  return [[x0 - n[0], y0 - n[1]], [x1 - n[0], y1 - n[1]], [x1 + n[0], y1 + n[1]], [x0 + n[0], y0 + n[1]]];
}

function ring(outer, inner, sides, centre = [0, 0]) {
  return Array.from({ length: sides }, (_, k) => {
    const a = (k / sides) * TAU, b = ((k + 1) / sides) * TAU;
    return [polar(inner, a), polar(outer, a), polar(outer, b), polar(inner, b)].map((p) => moved(p, centre));
  });
}

function star({ points = 5, lengths = [1], inner = 0.38, minor = null }) {
  const quads = [], spread = Math.PI / points;
  for (let k = 0; k < points; k++) {
    const a = (k / points) * TAU;
    quads.push([[0, 0], polar(inner, a - spread), polar(lengths[k % lengths.length], a), polar(inner, a + spread)]);
  }
  if (minor) for (let k = 0; k < points; k++) quads.push(ray(((k + 0.5) / points) * TAU, minor.length, minor.width, minor.from ?? inner));
  return quads;
}

function sun({ rays = 16, disc = 0.42, length = 1, width = 0.12 }) {
  const quads = ring(disc, 0, 32);
  for (let k = 0; k < rays; k++) quads.push(ray(((k + 0.5) / rays) * TAU, k % 2 ? length * 0.78 : length, width, disc * 0.9));
  return quads;
}

function snowflake({ arms = 6, width = 0.11, branches = [[0.42, 0.34], [0.7, 0.22]] }) {
  const quads = [];
  for (let k = 0; k < arms; k++) {
    const a = (k / arms) * TAU, along = (s) => polar(s, a);
    quads.push(bar([0, 0], along(1), width));
    for (const [at, length] of branches) {
      for (const side of [-1, 1]) {
        const from = along(at), tip = moved(from, polar(length, a + (side * Math.PI) / 3));
        quads.push(bar(from, tip, width * 0.8));
      }
    }
  }
  quads.push(...ring(0.2, 0, 12));
  return quads;
}

function crescent({ horns = 0.75, hollow = 0.38, opens = 90, steps = 28 }) {
  const ri = Math.hypot(Math.cos(horns) - hollow, Math.sin(horns)), from = Math.atan2(Math.sin(horns), Math.cos(horns) - hollow), quads = [];
  const outer = (t) => { const a = horns + t * (TAU - 2 * horns); return [Math.cos(a), Math.sin(a)]; };
  const inner = (t) => { const a = from + t * (TAU - 2 * from); return [hollow + ri * Math.cos(a), ri * Math.sin(a)]; };
  const a = ((opens - 90) * Math.PI) / 180;
  for (let k = 0; k < steps; k++) quads.push([inner(k / steps), outer(k / steps), outer((k + 1) / steps), inner((k + 1) / steps)].map((p) => turned(p, a)));
  return quads;
}

function lozenge({ wide = 0.62 }) {
  return [[[0, -1], [wide, 0], [0, 1], [-wide, 0]]];
}

function cross({ width = 0.28 }) {
  return [bar([0, -1], [0, 1], width), bar([-1, 0], [1, 0], width)];
}

function chevron({ width = 0.3, rise = 0.55 }) {
  return [bar([-1, -rise], [0, rise], width), bar([0, rise], [1, -rise], width)];
}

function laurel({ leaves = 9, size = 0.2, from = 0.25, to = 0.85 }) {
  const quads = [];
  for (const side of [-1, 1]) {
    for (let k = 0; k < leaves; k++) {
      const a = Math.PI + side * (from + ((to - from) * k) / (leaves - 1)) * Math.PI, c = polar(0.9, a), along = a + side * Math.PI / 2;
      quads.push([moved(c, polar(-size, along)), moved(c, polar(size * 0.32, along + Math.PI / 2)), moved(c, polar(size, along)), moved(c, polar(size * 0.32, along - Math.PI / 2))]);
    }
  }
  return quads;
}

const SHAPES = { star, sun, snowflake, crescent, lozenge, cross, chevron, laurel, ring: ({ inner = 0.82 }) => ring(1, inner, 40), disc: () => ring(1, 0, 32) };

const EMBLEM_SHAPES = Object.keys(SHAPES);

export function emblemQuads({ shape, scale = 1, at = [0, 0], turn = 0, ...rest }) {
  if (!SHAPES[shape]) throw new Error(`no emblem shape ${shape}: one of ${EMBLEM_SHAPES.join(', ')}`);
  const a = (turn * Math.PI) / 180;
  return SHAPES[shape](rest).map((quad) => quad.map((p) => moved(turned(p, a).map((v) => v * scale), at)));
}
