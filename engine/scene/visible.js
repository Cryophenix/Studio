import { isProp } from './nodes.js';

const EYE_SLACK = 0.4;
const IN_THE_DOORWAY = 0.8;
const SMALLEST_SEEN = 0.03;
const DEEPEST = 10;
const OUTSIDE = null;

const inBox = ([x0, y0, x1, y1], x, y, pad = 0) => x >= x0 - pad && x <= x1 + pad && y >= y0 - pad && y <= y1 + pad;
const areaOf = ([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0);
const isClosed = (entry) => Boolean(entry.written.box) && Number.isFinite(entry.written.level);

function reachOf([ax, ay, bx, by], x, y) {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return [Math.hypot(ax + dx * t - x, ay + dy * t - y), Math.max(Math.hypot(ax - x, ay - y), Math.hypot(bx - x, by - y))];
}

const turned = (angle) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
const sideOfLine = ([ax, ay, bx, by], [x, y]) => Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax));

function wedgeTo({ line: [ax, ay, bx, by], foot, top }, [near, far], [x, y, height]) {
  const one = Math.atan2(ay - y, ax - x), across = turned(Math.atan2(by - y, bx - x) - one), low = foot - height, high = top - height;
  return { from: across < 0 ? one + across : one, width: Math.abs(across), low: low / (low < 0 ? near : far), high: high / (high > 0 ? near : far) };
}

function narrowed(wedge, way) {
  if (!wedge) return way;
  const offset = turned(way.from - wedge.from), from = Math.max(0, offset), width = Math.min(wedge.width, offset + way.width) - from, low = Math.max(wedge.low, way.low), high = Math.min(wedge.high, way.high);
  return width > 0 && high > low ? { from: wedge.from + from, width, low, high } : null;
}

export function openingProblem(opening) {
  const { between, line, foot, top } = opening ?? {};
  if (!Array.isArray(between) || between.length !== 2 || !between.every((path) => path === OUTSIDE || typeof path === 'string') || between[0] === between[1]) return 'between is not two different node paths, null for outside';
  if (line === null) return null;
  if (!Array.isArray(line) || line.length !== 4 || !line.every(Number.isFinite)) return 'line is not [x0, y0, x1, y1], nor null where nothing stands between the two';
  if (!Number.isFinite(foot) || !Number.isFinite(top) || foot >= top) return 'foot and top are not two heights, the lower first';
  return null;
}

export function createSight(entries, openings = []) {
  const places = entries.filter((entry) => !isProp(entry)), known = new Set(places.map((entry) => entry.path));
  const closed = places.filter(isClosed).sort((a, b) => b.written.level - a.written.level || areaOf(a.written.box) - areaOf(b.written.box));
  const inside = new Map(closed.map(({ path, written: { box: [x0, y0, x1, y1] } }) => [path, [(x0 + x1) / 2, (y0 + y1) / 2]])), open = places.filter((entry) => !inside.has(entry.path)).map((entry) => entry.path);
  const ways = new Map([OUTSIDE, ...inside.keys()].map((path) => [path, []])), sideOf = (path) => (inside.has(path) ? path : OUTSIDE);
  const listed = new Set(openings.map(({ between }) => [...between].sort().join('|'))), levels = new Map(closed.map((entry) => [entry.path, entry.written.level]));
  const byWord = closed.flatMap((entry) => (entry.written.sees ?? [])
    .filter((seen) => known.has(seen) && (!openings.length || (levels.has(seen) && levels.get(seen) !== entry.written.level && !listed.has([entry.path, seen].sort().join('|')))))
    .map((seen) => ({ between: [entry.path, seen], line: null })));
  for (const { between, line, foot, top } of [...openings, ...byWord]) {
    const [a, b] = between.map(sideOf);
    if (a === b) continue;
    const size = line && Math.min(Math.hypot(line[2] - line[0], line[3] - line[1]), top - foot);
    const inner = line && [a, b].map((path) => path !== OUTSIDE && sideOfLine(line, inside.get(path)));
    ways.get(a).push({ to: b, line, foot, top, size, eyeOn: line && (b === OUTSIDE ? inner[0] : -inner[1]) });
    ways.get(b).push({ to: a, line, foot, top, size, eyeOn: line && (a === OUTSIDE ? inner[1] : -inner[0]) });
  }

  const under = (entries, height) => entries.find((entry) => entry.written.level <= height);
  const roomAt = ([x, y, height]) => {
    const within = closed.filter((entry) => inBox(entry.written.box, x, y)), near = within.length ? within : closed.filter((entry) => inBox(entry.written.box, x, y, EYE_SLACK));
    return under(near, height)?.path ?? OUTSIDE;
  };

  const from = ([x, y, height]) => {
    const seen = new Map(), start = roomAt([x, y, height]);
    const enter = (path, wedge, trail, away) => {
      if (!seen.has(path) || seen.get(path) > away) seen.set(path, away);
      if (trail.length >= DEEPEST) return;
      for (const way of ways.get(path)) {
        if (trail.includes(way.to) || way.to === path) continue;
        const next = [...trail, path];
        if (!way.line) {
          enter(way.to, wedge, next, away);
          continue;
        }
        const reach = reachOf(way.line, x, y);
        if (reach[0] < IN_THE_DOORWAY) {
          if (height > way.foot && height < way.top) enter(way.to, wedge, next, Math.max(away, reach[0]));
          continue;
        }
        if (way.size < reach[0] * SMALLEST_SEEN || sideOfLine(way.line, [x, y]) === -way.eyeOn) continue;
        const through = narrowed(wedge, wedgeTo(way, reach, [x, y, height]));
        if (through) enter(way.to, through, next, Math.max(away, reach[0]));
      }
    };
    enter(start, null, [], 0);
    const outside = seen.get(OUTSIDE);
    const list = [...seen].filter(([path]) => path !== OUTSIDE);
    if (outside !== undefined) list.push(...open.map((path) => [path, outside]));
    return new Map(list.sort((a, b) => a[1] - b[1]));
  };

  return { from, roomAt, isInside: (path) => inside.has(path) };
}
