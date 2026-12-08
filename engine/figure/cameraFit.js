import { Euler, Quaternion } from 'three';

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const NEAR = 0.05;
const LOWEST = 0.05;
const BARRIER = 1e4;
const FOV_RANGE = [2, 150];
const NOISE = 2;
const noiseOf = (size) => Math.max(0.5, (NOISE * size[1]) / 1080);
const LEAN = 0.1;
const STANCE = { assumed: 0.03, given: 0.05 };
const ENOUGH = { place: 0.08, height: 0.08, turn: 5, roll: 3, fov: 3, figure: 0.08, facing: 15 };
const FAIR = 4;
const OVERHEAD = 55;
const STARTS = { elevations: [0, 15, 35, 60], yaws: 8 };
const LENS_TRIES = [12, 20, 30, 45, 65];

const deg = (radians) => radians * DEG;
const wrap = (degrees) => ((((degrees + 180) % 360) + 360) % 360) - 180;
const focal = (fov, height) => height / 2 / Math.tan((fov * RAD) / 2);

// The camera's turn is Ry(yaw) Rx(pitch) Rz(roll), three's Euler order YXZ; its columns are the camera's right, up and back.
function axes(yaw, pitch, roll) {
  const ca = Math.cos(yaw), sa = Math.sin(yaw), cb = Math.cos(pitch), sb = Math.sin(pitch), cc = Math.cos(roll), sc = Math.sin(roll);
  return {
    right: [ca * cc + sa * sb * sc, cb * sc, -sa * cc + ca * sb * sc],
    up: [-ca * sc + sa * sb * cc, cb * cc, sa * sc + ca * sb * cc],
    back: [sa * cb, -sb, ca * cb],
  };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

function projectWith(view, world, size) {
  const d = minus(world, view.at);
  const depth = -dot(d, view.back);
  const along = Math.max(depth, 1e-9);
  return [size[0] / 2 + (view.f * dot(d, view.right)) / along, size[1] / 2 - (view.f * dot(d, view.up)) / along, depth];
}

function viewOf(camera, size) {
  return { at: camera.at, f: focal(camera.fov, size[1]), ...axes(camera.yaw * RAD, camera.pitch * RAD, (camera.roll ?? 0) * RAD) };
}

export function project(camera, world, size) {
  const [u, v, depth] = projectWith(viewOf(camera, size), world, size);
  return depth > 0 ? [u, v, depth] : null;
}

export function groundAt(camera, pixel, size, height = 0) {
  const view = viewOf(camera, size);
  const x = (pixel[0] - size[0] / 2) / view.f, y = -(pixel[1] - size[1] / 2) / view.f;
  const ray = [0, 1, 2].map((k) => view.right[k] * x + view.up[k] * y - view.back[k]);
  if (Math.abs(ray[1]) < 1e-12) return null;
  const t = (height - camera.at[1]) / ray[1];
  return t > 0 ? camera.at.map((value, k) => value + ray[k] * t) : null;
}

// The horizon is the picture of every horizontal ray: right_y (u - cx) - up_y (v - cy) - f back_y = 0, a line in pixels.
function horizonLine(view, size) {
  return { a: view.right[1], b: -view.up[1], c: -view.right[1] * size[0] / 2 + view.up[1] * size[1] / 2 - view.f * view.back[1] };
}

function horizonGap(view, px, size) {
  const { a, b, c } = horizonLine(view, size);
  const norm = Math.hypot(a, b);
  return norm < 1e-12 ? 0 : (a * px[0] + b * px[1] + c) / norm;
}

export function horizonOf(camera, size) {
  const { a, b, c } = horizonLine(viewOf(camera, size), size);
  if (Math.abs(b) < 1e-9) return null;
  return [[0, -c / b], [size[0], -(a * size[0] + c) / b]];
}

export function turnOf(camera) {
  return new Quaternion().setFromEuler(new Euler(camera.pitch * RAD, camera.yaw * RAD, (camera.roll ?? 0) * RAD, 'YXZ'));
}

function anglesOf(turn) {
  const euler = new Euler().setFromQuaternion(turn, 'YXZ');
  return { yaw: deg(euler.y), pitch: deg(euler.x), roll: deg(euler.z) };
}

function solveLinear(matrix, vector) {
  const n = vector.length;
  const a = matrix.map((row, i) => [...row, vector[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    if (Math.abs(a[pivot][col]) < 1e-300) return null;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    for (let row = col + 1; row < n; row++) {
      const k = a[row][col] / a[col][col];
      for (let c = col; c <= n; c++) a[row][c] -= k * a[col][c];
    }
  }
  const x = new Array(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = a[row][n];
    for (let c = row + 1; c < n; c++) sum -= a[row][c] * x[c];
    x[row] = sum / a[row][row];
  }
  return x;
}

function inverse(matrix) {
  const n = matrix.length;
  if (!n) return [];
  const scale = matrix.map((row, i) => Math.sqrt(Math.abs(row[i])) || 1);
  const scaled = matrix.map((row, i) => row.map((value, j) => value / scale[i] / scale[j]));
  const columns = [];
  for (let k = 0; k < n; k++) {
    const column = solveLinear(scaled, scaled.map((_, i) => (i === k ? 1 : 0)));
    if (!column || column.some((value) => !Number.isFinite(value))) return null;
    columns.push(column);
  }
  const out = matrix.map((_, i) => matrix.map((__, j) => columns[j][i] / scale[i] / scale[j]));
  for (let i = 0; i < n; i++) if (!(out[i][i] > 0) || out[i][i] * scale[i] * scale[i] > 1e12) return null;
  return out;
}

const squares = (r) => r.reduce((sum, value) => sum + value * value, 0);

function dot2(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

function jacobian(f, x, r) {
  return x.map((value, j) => {
    const step = 1e-6 * Math.max(1, Math.abs(value));
    const up = [...x], down = [...x];
    up[j] += step;
    down[j] -= step;
    const a = f(up), b = f(down);
    return r.map((_, i) => (a[i] - b[i]) / (2 * step));
  });
}

function normal(columns, r) {
  const n = columns.length;
  const a = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => dot2(columns[i], columns[j])));
  return { a, g: columns.map((column) => dot2(column, r)) };
}

// Levenberg-Marquardt: solve (JtJ + lambda diag(JtJ)) step = -Jt r, shrinking lambda on success.
function marquardt(f, start, iterations = 80) {
  let x = [...start], r = f(x), cost = squares(r), lambda = 1e-3;
  if (!x.length) return { x, cost, r };
  for (let it = 0; it < iterations; it++) {
    const { a, g } = normal(jacobian(f, x, r), r);
    let moved = false;
    while (lambda < 1e12) {
      const damped = a.map((row, i) => row.map((value, j) => (i === j ? value * (1 + lambda) + 1e-12 : value)));
      const step = solveLinear(damped, g.map((value) => -value));
      if (step) {
        const next = x.map((value, i) => value + step[i]);
        const rNext = f(next), costNext = squares(rNext);
        if (costNext < cost) {
          const gain = cost - costNext;
          [x, r, cost] = [next, rNext, costNext];
          lambda = Math.max(lambda / 3, 1e-9);
          moved = gain > 1e-12 * (1 + cost);
          break;
        }
      }
      lambda *= 4;
    }
    if (!moved) break;
  }
  return { x, cost, r };
}

function jointPoint(joints, height, part) {
  if (part === 'feet') {
    if (joints?.LeftFoot && joints?.RightFoot) return [(joints.LeftFoot[0] + joints.RightFoot[0]) / 2, 0, (joints.LeftFoot[2] + joints.RightFoot[2]) / 2];
    return [0, 0, 0];
  }
  if (part === 'head') return joints?.HeadTop_End ?? [0, height, 0];
  if (!joints?.[part]) throw new Error(`the figure has no joint "${part}" (give its pose's joints, or click feet or head)`);
  return joints[part];
}

const turned = ([x, z], angle) => [Math.cos(angle) * x + Math.sin(angle) * z, -Math.sin(angle) * x + Math.cos(angle) * z];
const labelOf = (frames, k) => frames[k].label ?? `frame ${k + 1}`;

function linksOf(frames) {
  const notes = [];
  const has = (k, i) => (frames[k].points ?? []).some((point) => point.figure === i);
  const marksIn = (k) => new Set((frames[k].points ?? []).filter((point) => point.mark !== undefined).map((point) => point.mark));
  const linked = frames.map((frame, k) => {
    if (!k) return false;
    const still = frame.still ?? {};
    const figures = (still.figures ?? []).filter((i) => has(k, i) && has(k - 1, i));
    const marks = [...marksIn(k)].filter((name) => marksIn(k - 1).has(name));
    const count = (still.camera ? 2 : still.pan ? 1 : 0) + figures.length + marks.length;
    const asked = still.camera || still.pan || (still.figures ?? []).length;
    if (asked && count < 2) notes.push({ frame: k, words: `${labelOf(frames, k)} is tied to ${labelOf(frames, k - 1)} by one thing only (${still.pan ? 'the camera turning in place' : 'one figure standing still'}): that leaves the turn between the two frames free, so the tie is not used; tie the camera, a second figure, or a point on the ground clicked on both` });
    return count >= 2;
  });
  return { linked, notes };
}

function problemOf(spec) {
  const { size, frames, figures, lock = {} } = spec;
  const { linked } = linksOf(frames);
  const pointsOf = frames.map((frame) => frame.points ?? []);
  const standingAt = (k, i) => frames[k].standing?.[i] !== false;
  const comp = [];
  frames.forEach((_, k) => (comp[k] = linked[k] ? comp[k - 1] : k));
  const camPlace = [], camTurn = [], place = figures.map(() => []), placeFigure = [];
  let nPlace = 0, nTurn = 0, nFigure = 0;
  frames.forEach((frame, k) => {
    const still = linked[k] ? frame.still ?? {} : {};
    camPlace[k] = k && (still.camera || still.pan) ? camPlace[k - 1] : nPlace++;
    camTurn[k] = k && still.camera ? camTurn[k - 1] : nTurn++;
    figures.forEach((_, i) => {
      if (k && (still.figures ?? []).includes(i)) place[i][k] = place[i][k - 1];
      else {
        place[i][k] = nFigure++;
        placeFigure.push(i);
      }
    });
  });
  const markIds = new Map();
  const markOf = (k, name) => markIds.get(`${comp[k]}:${name}`);
  pointsOf.forEach((points, k) => points.forEach((point) => {
    if (point.mark !== undefined && !markIds.has(`${comp[k]}:${point.mark}`)) markIds.set(`${comp[k]}:${point.mark}`, markIds.size);
  }));
  const usedPlace = new Set(), usedMark = new Set();
  pointsOf.forEach((points, k) => points.forEach((point) => {
    if (point.figure !== undefined) usedPlace.add(place[point.figure][k]);
    if (point.mark !== undefined) usedMark.add(markOf(k, point.mark));
  }));
  const placeMode = new Map(), markMode = new Map(), yawHeld = new Set(), gauges = [];
  for (const c of new Set(comp)) {
    const ks = frames.map((_, k) => k).filter((k) => comp[k] === c);
    const order = [];
    for (const k of ks) {
      figures.forEach((_, i) => {
        if (pointsOf[k].some((point) => point.figure === i) && !order.some((each) => each.kind === 'place' && each.id === place[i][k])) order.push({ kind: 'place', id: place[i][k], figure: i, k });
      });
      for (const point of pointsOf[k]) if (point.mark !== undefined && !order.some((each) => each.kind === 'mark' && each.id === markOf(k, point.mark))) order.push({ kind: 'mark', id: markOf(k, point.mark), name: point.mark, k });
    }
    const mode = (each, value) => (each.kind === 'place' ? placeMode : markMode).set(each.id, value);
    if (order[0]) mode(order[0], 'origin');
    if (order[1]) mode(order[1], 'line');
    else {
      yawHeld.add(camTurn[ks[0]]);
      if (order[0]) gauges.push({ frame: ks[0], words: `the camera's yaw is held at 0 at ${labelOf(frames, ks[0])}: one ${order[0].kind === 'place' ? 'figure' : 'point'} alone does not fix the frame's turn` });
    }
  }
  const heldHeight = new Map();
  frames.forEach((frame, k) => {
    if (frame.hold?.height > 0 && !heldHeight.has(camPlace[k])) heldHeight.set(camPlace[k], frame.hold.height);
  });
  const horizonCount = new Map();
  pointsOf.forEach((points, k) => horizonCount.set(camTurn[k], (horizonCount.get(camTurn[k]) ?? 0) + points.filter((point) => point.horizon).length));
  const rollFree = (t) => typeof lock.roll !== 'number' && (horizonCount.get(t) ?? 0) >= 2;
  const offAxis = (k, i) => !standingAt(k, i) && pointsOf[k].some((point) => {
    if (point.figure !== i) return false;
    const p = jointPoint(frames[k].joints?.[i], figures[i].height, point.part);
    return Math.hypot(p[0], p[2]) > 1e-3;
  });
  const turnable = new Set();
  frames.forEach((_, k) => figures.forEach((__, i) => {
    if (offAxis(k, i)) turnable.add(place[i][k]);
  }));
  const leaning = frames.map((_, k) => figures.map((__, i) => standingAt(k, i) && pointsOf[k].some((point) => point.figure === i && point.part === 'head')));
  const stance0 = frames.map((frame) => figures.map((_, i) => frame.stance?.[i] ?? 1));

  const params = [];
  const add = (name, kind, extra, get, set) => params.push({ name, kind, ...extra, get, set });
  const angle = (value) => value * RAD;
  if (typeof lock.fov !== 'number') add('fov', 'fov', {}, (s) => Math.log(Math.tan((s.fov * RAD) / 2)), (s, v) => (s.fov = 2 * deg(Math.atan(Math.exp(v)))));
  for (let g = 0; g < nPlace; g++) {
    add('at.x', 'at.x', { group: g }, (s) => s.at[g][0], (s, v) => (s.at[g][0] = v));
    if (!heldHeight.has(g)) add('height', 'height', { group: g }, (s) => s.at[g][1], (s, v) => (s.at[g][1] = v));
    add('at.z', 'at.z', { group: g }, (s) => s.at[g][2], (s, v) => (s.at[g][2] = v));
  }
  for (let t = 0; t < nTurn; t++) {
    if (!yawHeld.has(t)) add('yaw', 'yaw', { group: t }, (s) => angle(s.turn[t].yaw), (s, v) => (s.turn[t].yaw = deg(v)));
    add('pitch', 'pitch', { group: t }, (s) => angle(s.turn[t].pitch), (s, v) => (s.turn[t].pitch = deg(v)));
    if (rollFree(t)) add('roll', 'roll', { group: t }, (s) => angle(s.turn[t].roll), (s, v) => (s.turn[t].roll = deg(v)));
  }
  for (let g = 0; g < nFigure; g++) {
    if (!usedPlace.has(g)) continue;
    const i = placeFigure[g], mode = placeMode.get(g) ?? 'free';
    if (mode === 'line') add(`figure ${i + 1} place`, 'along', { group: g, figure: i }, (s) => s.place[g].at[0], (s, v) => (s.place[g].at = [Math.abs(v), 0]));
    if (mode === 'free') {
      add(`figure ${i + 1} x`, 'place.x', { group: g, figure: i }, (s) => s.place[g].at[0], (s, v) => (s.place[g].at[0] = v));
      add(`figure ${i + 1} z`, 'place.z', { group: g, figure: i }, (s) => s.place[g].at[1], (s, v) => (s.place[g].at[1] = v));
    }
    if (turnable.has(g)) add(`figure ${i + 1} facing`, 'facing', { group: g, figure: i }, (s) => angle(s.place[g].facing), (s, v) => (s.place[g].facing = deg(v)));
  }
  for (let m = 0; m < markIds.size; m++) {
    if (!usedMark.has(m)) continue;
    const mode = markMode.get(m) ?? 'free';
    if (mode === 'line') add('ground point', 'along', { mark: m }, (s) => s.mark[m][0], (s, v) => (s.mark[m] = [Math.abs(v), 0]));
    if (mode === 'free') {
      add('ground point x', 'mark.x', { mark: m }, (s) => s.mark[m][0], (s, v) => (s.mark[m][0] = v));
      add('ground point z', 'mark.z', { mark: m }, (s) => s.mark[m][1], (s, v) => (s.mark[m][1] = v));
    }
  }
  frames.forEach((_, k) => figures.forEach((figure, i) => {
    if (!leaning[k][i]) return;
    add(`figure ${i + 1} lean x`, 'lean', { frame: k, figure: i }, (s) => s.lean[k][i][0], (s, v) => (s.lean[k][i][0] = v));
    add(`figure ${i + 1} lean z`, 'lean', { frame: k, figure: i }, (s) => s.lean[k][i][1], (s, v) => (s.lean[k][i][1] = v));
    add(`figure ${i + 1} height`, 'tall', { frame: k, figure: i }, (s) => s.tall[k][i], (s, v) => (s.tall[k][i] = v));
  }));

  const base = () => ({
    fov: lock.fov ?? 35,
    at: Array.from({ length: nPlace }, (_, g) => [0, heldHeight.get(g) ?? 1.5, 0]),
    turn: Array.from({ length: nTurn }, () => ({ yaw: 0, pitch: 0, roll: lock.roll ?? 0 })),
    place: Array.from({ length: nFigure }, () => ({ at: [0, 0], facing: 0 })),
    lean: frames.map(() => figures.map(() => [0, 0])),
    tall: stance0.map((row) => [...row]),
    mark: Array.from({ length: markIds.size }, () => [0, 0]),
  });
  const read = (x) => {
    const s = base();
    params.forEach((param, j) => param.set(s, x[j]));
    return s;
  };
  const encode = (s) => params.map((param) => param.get(s));
  const cameraOf = (s, k) => ({ at: [...s.at[camPlace[k]]], ...s.turn[camTurn[k]], fov: s.fov });
  const worldOf = (s, k, point) => {
    if (point.mark !== undefined) {
      const m = s.mark[markOf(k, point.mark)];
      return [m[0], 0, m[1]];
    }
    const i = point.figure, here = s.place[place[i][k]];
    if (standingAt(k, i)) {
      if (point.part === 'head') {
        const lean = s.lean[k][i];
        return [here.at[0] + lean[0], s.tall[k][i] * figures[i].height, here.at[1] + lean[1]];
      }
      if (point.part === 'feet') return [here.at[0], 0, here.at[1]];
    }
    const [lx, ly, lz] = jointPoint(frames[k].joints?.[i], figures[i].height, point.part);
    const [wx, wz] = turned([lx, lz], here.facing * RAD);
    return [here.at[0] + wx, ly, here.at[1] + wz];
  };
  const priors = [];
  frames.forEach((frame, k) => figures.forEach((figure, i) => {
    if (!leaning[k][i]) return;
    const reach = LEAN * stance0[k][i] * figure.height;
    const spread = frame.stance?.[i] !== undefined && frame.stance?.[i] !== null ? STANCE.given : STANCE.assumed;
    const noise = noiseOf(size);
    priors.push((s) => (noise * s.lean[k][i][0]) / reach, (s) => (noise * s.lean[k][i][1]) / reach, (s) => (noise * (s.tall[k][i] - stance0[k][i])) / spread);
  }));
  const errorsOf = (s) => frames.map((_, k) => {
    const view = viewOf(cameraOf(s, k), size);
    return pointsOf[k].map((point) => {
      if (point.horizon) return Math.abs(horizonGap(view, point.px, size));
      const [u, v] = projectWith(view, worldOf(s, k, point), size);
      return Math.hypot(u - point.px[0], v - point.px[1]);
    });
  });
  const residuals = (x, barriers = true) => {
    const s = read(x);
    const out = [];
    frames.forEach((_, k) => {
      const view = viewOf(cameraOf(s, k), size);
      for (const point of pointsOf[k]) {
        if (point.horizon) {
          out.push(horizonGap(view, point.px, size));
          continue;
        }
        const [u, v, depth] = projectWith(view, worldOf(s, k, point), size);
        const scale = depth / Math.max(depth, NEAR);
        out.push((u - size[0] / 2) * scale + size[0] / 2 - point.px[0], (v - size[1] / 2) * scale + size[1] / 2 - point.px[1]);
        if (barriers) out.push(Math.max(0, NEAR - depth) * BARRIER);
      }
    });
    for (const prior of priors) out.push(prior(s));
    if (barriers) {
      for (const at of s.at) out.push(Math.max(0, LOWEST - at[1]) * BARRIER);
      out.push(Math.max(0, FOV_RANGE[0] - s.fov, s.fov - FOV_RANGE[1]) * BARRIER);
    }
    return out;
  };
  const inside = (s) => s.at.every((at) => at[1] >= LOWEST * 0.999) && s.fov >= FOV_RANGE[0] && s.fov <= FOV_RANGE[1] && frames.every((_, k) => {
    const view = viewOf(cameraOf(s, k), size);
    return pointsOf[k].every((point) => point.horizon || projectWith(view, worldOf(s, k, point), size)[2] >= NEAR * 0.999);
  });
  const numbers = pointsOf.reduce((sum, points) => sum + points.reduce((n, point) => n + (point.horizon ? 1 : 2), 0), 0) + priors.length;
  return { spec, frames, figures, size, lock, params, read, encode, residuals, errorsOf, inside, cameraOf, worldOf, comp, camPlace, camTurn, place, placeFigure, placeMode, markMode, markOf, markIds, usedPlace, usedMark, heldHeight, yawHeld, rollFree, turnable, leaning, stance0, gauges, numbers, base };
}

function moveState(problem, s, angle, shift) {
  const out = structuredClone(s);
  const at = (p) => {
    const [x, z] = turned(p, angle);
    return [x + shift[0], z + shift[1]];
  };
  out.at = s.at.map((p) => {
    const [x, z] = at([p[0], p[2]]);
    return [x, p[1], z];
  });
  out.turn = s.turn.map((t) => ({ ...t, yaw: t.yaw + deg(angle) }));
  out.place = s.place.map((p) => ({ at: at(p.at), facing: p.facing + deg(angle) }));
  out.lean = s.lean.map((row) => row.map((lean) => turned(lean, angle)));
  out.mark = s.mark.map(at);
  return out;
}

function gaugeState(problem, s) {
  let out = s;
  for (const c of new Set(problem.comp)) {
    const ks = problem.frames.map((_, k) => k).filter((k) => problem.comp[k] === c);
    const find = (mode) => {
      for (const [id, value] of problem.placeMode) if (value === mode && ks.some((k) => problem.place[problem.placeFigure[id]][k] === id)) return out.place[id].at;
      for (const [id, value] of problem.markMode) if (value === mode && [...problem.markIds.entries()].some(([key, m]) => m === id && Number(key.split(':')[0]) === c)) return out.mark[id];
      return null;
    };
    const origin = find('origin');
    if (!origin) continue;
    const line = find('line');
    const angle = line ? Math.atan2(line[1] - origin[1], line[0] - origin[0]) : -out.turn[problem.camTurn[ks[0]]].yaw * RAD;
    const whole = moveState(problem, moveState(problem, out, 0, [-origin[0], -origin[1]]), angle, [0, 0]);
    const keep = (from, to) => {
      for (const k of ks) {
        to.at[problem.camPlace[k]] = from.at[problem.camPlace[k]];
        to.turn[problem.camTurn[k]] = from.turn[problem.camTurn[k]];
        problem.figures.forEach((_, i) => (to.place[problem.place[i][k]] = from.place[problem.place[i][k]]));
        to.lean[k] = from.lean[k];
      }
      for (const [key, m] of problem.markIds) if (Number(key.split(':')[0]) === c) to.mark[m] = from.mark[m];
    };
    const next = structuredClone(out);
    keep(whole, next);
    out = next;
  }
  return out;
}

function gridStarts(problem) {
  const { frames, figures, size, lock } = problem;
  const points = frames[0].points ?? [];
  const fov = lock.fov ?? 35;
  const f = focal(fov, size[1]);
  const originPlace = [...problem.placeMode].find(([, mode]) => mode === 'origin');
  const originFigure = originPlace ? problem.placeFigure[originPlace[0]] : null;
  const known = points.filter((point) => (point.figure !== undefined && point.figure === originFigure) || (point.mark !== undefined && problem.markMode.get(problem.markOf(0, point.mark)) === 'origin'));
  const knownWorld = known.map((point) => problem.worldOf(problem.base(), 0, point));
  const anchorWorld = known.length ? [0, 1, 2].map((k) => mean(knownWorld.map((each) => each[k]))) : [0, 0.9, 0];
  const anchorPx = known.length ? [0, 1].map((k) => mean(known.map((each) => each.px[k]))) : [size[0] / 2, size[1] / 2];
  const spans = [];
  figures.forEach((figure, i) => {
    const feet = points.find((p) => p.figure === i && p.part === 'feet'), head = points.find((p) => p.figure === i && p.part === 'head');
    if (feet && head) spans.push({ metres: figure.height * problem.stance0[0][i], pixels: Math.hypot(feet.px[0] - head.px[0], feet.px[1] - head.px[1]) });
  });
  const distance = spans.length ? mean(spans.map((each) => (f * each.metres) / Math.max(each.pixels, 1))) : 6;
  const held = problem.heldHeight.get(0);
  const out = [];
  const yawHeld = problem.yawHeld.has(0);
  for (let k = 0; k < (yawHeld ? 1 : STARTS.yaws); k++) for (const elevation of STARTS.elevations) {
    const around = (k * 2 * Math.PI) / STARTS.yaws, up = elevation * RAD;
    const back = [Math.sin(around) * Math.cos(up), Math.sin(up), Math.cos(around) * Math.cos(up)];
    const at = anchorWorld.map((value, c) => value + back[c] * distance);
    if (held) at[1] = held;
    if (at[1] < LOWEST * 2) continue;
    if (yawHeld) at[0] -= ((anchorPx[0] - size[0] / 2) / f) * distance * Math.cos(up);
    const toward = minus(anchorWorld, at);
    const s = problem.base();
    s.fov = fov;
    s.at[0] = at;
    s.turn[0] = {
      yaw: yawHeld ? 0 : deg(Math.atan2(-toward[0], -toward[2])) + deg(Math.atan((anchorPx[0] - size[0] / 2) / f)),
      pitch: deg(Math.atan2(toward[1], Math.hypot(toward[0], toward[2]))) + deg(Math.atan((anchorPx[1] - size[1] / 2) / f)),
      roll: lock.roll ?? 0,
    };
    const camera = problem.cameraOf(s, 0);
    figures.forEach((figure, i) => {
      const g = problem.place[i][0];
      if (!problem.usedPlace.has(g) || problem.placeMode.get(g) === 'origin') return;
      const feet = points.find((p) => p.figure === i && p.part === 'feet'), head = points.find((p) => p.figure === i && p.part === 'head');
      const any = feet ?? head ?? points.find((p) => p.figure === i);
      const hit = groundAt(camera, any.px, size, any === head ? figure.height : any === feet ? 0 : figure.height * 0.5);
      s.place[g].at = hit ? [hit[0], hit[2]] : [anchorWorld[0] + 1, anchorWorld[2]];
    });
    for (const point of points) if (point.mark !== undefined) {
      const m = problem.markOf(0, point.mark);
      if (problem.markMode.get(m) === 'origin') continue;
      const hit = groundAt(camera, point.px, size, 0);
      s.mark[m] = hit ? [hit[0], hit[2]] : [anchorWorld[0] + 1, anchorWorld[2]];
    }
    let best = null;
    const turnIds = [...problem.turnable];
    for (const facing of [0, 90, 180, 270]) {
      for (const g of turnIds) s.place[g].facing = facing;
      const x = problem.encode(s);
      const cost = squares(problem.residuals(x));
      if (!best || cost < best.cost) best = { x, cost };
    }
    out.push(best.x);
  }
  return out;
}

function subSpec(spec, ks) {
  return { ...spec, frames: ks.map((k, n) => ({ ...spec.frames[k], ...(n ? {} : { still: {} }) })) };
}

function procrustes(pairs) {
  const pm = [0, 1].map((c) => mean(pairs.map((pair) => pair[0][c]))), qm = [0, 1].map((c) => mean(pairs.map((pair) => pair[1][c])));
  let cosine = 0, sine = 0;
  for (const [p, q] of pairs) {
    const a = [p[0] - pm[0], p[1] - pm[1]], b = [q[0] - qm[0], q[1] - qm[1]];
    cosine += b[0] * a[0] + b[1] * a[1];
    sine += b[0] * a[1] - b[1] * a[0];
  }
  const angle = Math.atan2(sine, cosine);
  const turnedMean = turned(pm, angle);
  return { angle, shift: [qm[0] - turnedMean[0], qm[1] - turnedMean[1]] };
}

function joinedStart(problem, views) {
  const { frames, figures } = problem;
  const placed = [];
  views.forEach((view, k) => {
    if (!k || problem.comp[k] !== problem.comp[k - 1]) {
      placed.push(view.state);
      return;
    }
    const prev = placed[k - 1], prevView = views[k - 1], s = view.state;
    const still = frames[k].still ?? {};
    const cam = (state) => [state.at[0][0], state.at[0][2]];
    let move;
    if (still.camera) {
      const angle = (prev.turn[0].yaw - s.turn[0].yaw) * RAD;
      const t = turned(cam(s), angle);
      move = { angle, shift: [cam(prev)[0] - t[0], cam(prev)[1] - t[1]] };
    } else {
      const pairs = [];
      if (still.pan) pairs.push([cam(s), cam(prev)]);
      for (const i of still.figures ?? []) {
        const a = view.problem.place[i][0], b = prevView.problem.place[i][0];
        if (view.problem.usedPlace.has(a) && prevView.problem.usedPlace.has(b)) pairs.push([s.place[a].at, prev.place[b].at]);
      }
      for (const [key, m] of view.problem.markIds) {
        const other = prevView.problem.markIds.get(key);
        if (other !== undefined) pairs.push([s.mark[m], prev.mark[other]]);
      }
      move = pairs.length >= 2 ? procrustes(pairs) : { angle: 0, shift: [0, 0] };
    }
    placed.push(moveState(view.problem, s, move.angle, move.shift));
  });
  const s = problem.base();
  const groups = (list) => {
    const out = new Map();
    list.forEach((id, k) => out.set(id, [...(out.get(id) ?? []), k]));
    return out;
  };
  s.fov = mean(placed.map((each) => each.fov));
  for (const [g, ks] of groups(problem.camPlace)) s.at[g] = [0, 1, 2].map((c) => mean(ks.map((k) => placed[k].at[0][c])));
  for (const [t, ks] of groups(problem.camTurn)) s.turn[t] = { yaw: mean(ks.map((k) => placed[k].turn[0].yaw)), pitch: mean(ks.map((k) => placed[k].turn[0].pitch)), roll: mean(ks.map((k) => placed[k].turn[0].roll)) };
  figures.forEach((_, i) => {
    for (const [g, ks] of groups(problem.place[i])) {
      const own = ks.filter((k) => views[k].problem.usedPlace.has(views[k].problem.place[i][0]));
      if (!own.length) continue;
      const at = own.map((k) => placed[k].place[views[k].problem.place[i][0]]);
      s.place[g] = { at: [mean(at.map((p) => p.at[0])), mean(at.map((p) => p.at[1]))], facing: mean(at.map((p) => p.facing)) };
    }
  });
  frames.forEach((_, k) => {
    s.lean[k] = placed[k].lean[0];
    s.tall[k] = placed[k].tall[0];
  });
  for (const [key, m] of problem.markIds) {
    const own = views.map((view, k) => {
      const local = view.problem.markIds.get(`0:${key.split(':').slice(1).join(':')}`);
      return problem.comp[k] === Number(key.split(':')[0]) && local !== undefined ? placed[k].mark[local] : null;
    }).filter(Boolean);
    if (own.length) s.mark[m] = [mean(own.map((p) => p[0])), mean(own.map((p) => p[1]))];
  }
  return gaugeState(problem, s);
}

function lockedRun(spec) {
  const problem = problemOf(spec);
  if (spec.frames.length === 1) {
    const starts = gridStarts(problem);
    const results = [];
    for (const start of starts) {
      const { x } = marquardt(problem.residuals, start);
      if (!problem.inside(problem.read(x))) continue;
      results.push({ x, cost: squares(problem.residuals(x, false)) });
    }
    return { problem, results: results.sort((a, b) => a.cost - b.cost), starts: starts.length };
  }
  const views = spec.frames.map((_, k) => {
    const sub = lockedRun(subSpec(spec, [k]));
    return { problem: sub.problem, state: sub.results.length ? sub.problem.read(sub.results[0].x) : sub.problem.base() };
  });
  const start = problem.encode(joinedStart(problem, views));
  const { x } = marquardt(problem.residuals, start, 200);
  const results = problem.inside(problem.read(x)) ? [{ x, cost: squares(problem.residuals(x, false)) }] : [];
  return { problem, results, starts: 1 };
}

function componentsOf(spec) {
  const { linked } = linksOf(spec.frames);
  const out = [];
  spec.frames.forEach((_, k) => (linked[k] ? out.at(-1).push(k) : out.push([k])));
  return out;
}

function runAll(spec) {
  const parts = componentsOf(spec);
  if (typeof spec.lock?.fov === 'number') {
    const runs = parts.map((ks) => ({ ks, ...lockedRun(subSpec(spec, ks)) }));
    return { lensFree: false, runs, fov: spec.lock.fov, tries: [] };
  }
  const whole = problemOf(spec);
  const tries = [];
  for (const fov of LENS_TRIES) {
    const runs = parts.map((ks) => ({ ks, ...lockedRun(subSpec({ ...spec, lock: { ...spec.lock, fov } }, ks)) }));
    if (runs.some((run) => !run.results.length)) continue;
    const s = whole.base();
    s.fov = fov;
    runs.forEach((run) => {
      const sub = run.problem.read(run.results[0].x);
      run.ks.forEach((k, n) => {
        s.at[whole.camPlace[k]] = sub.at[run.problem.camPlace[n]];
        s.turn[whole.camTurn[k]] = sub.turn[run.problem.camTurn[n]];
        whole.figures.forEach((_, i) => (s.place[whole.place[i][k]] = sub.place[run.problem.place[i][n]]));
        s.lean[k] = sub.lean[n];
        s.tall[k] = sub.tall[n];
      });
      for (const [key, m] of run.problem.markIds) {
        const [c, ...name] = key.split(':');
        const there = whole.markIds.get(`${run.ks[Number(c)]}:${name.join(':')}`);
        if (there !== undefined) s.mark[there] = sub.mark[m];
      }
    });
    const { x } = marquardt(whole.residuals, whole.encode(s), 200);
    if (!whole.inside(whole.read(x))) continue;
    tries.push({ x, cost: squares(whole.residuals(x, false)), from: fov });
  }
  tries.sort((a, b) => a.cost - b.cost);
  return { lensFree: true, whole, tries };
}

function covarianceOf(problem, x, sigma) {
  const r = problem.residuals(x, false);
  const columns = jacobian((y) => problem.residuals(y, false), x, r);
  const { a } = normal(columns, r);
  const inv = inverse(a);
  return { a, inv: inv && inv.map((row) => row.map((value) => value * sigma * sigma)) };
}

function frameSpread(problem, s, k, variance) {
  const camera = problem.cameraOf(s, k);
  const points = (problem.frames[k].points ?? []).filter((point) => !point.horizon);
  const focus = points.length ? [0, 1, 2].map((c) => mean(points.map((point) => problem.worldOf(s, k, point)[c]))) : camera.at.map((value, c) => value - viewOf(camera, problem.size).back[c] * 5);
  const distance = Math.max(0.1, Math.hypot(...minus(camera.at, focus)));
  const g = problem.camPlace[k], t = problem.camTurn[k];
  const v = (kind, extra = {}) => variance((param) => param.kind === kind && Object.entries(extra).every(([key, value]) => param[key] === value));
  const place = Math.sqrt(v('at.x', { group: g }) + v('at.z', { group: g })) / distance;
  const height = Math.sqrt(v('height', { group: g })) / distance;
  const turn = deg(Math.sqrt(v('yaw', { group: t }) + v('pitch', { group: t })));
  const roll = deg(Math.sqrt(v('roll', { group: t })));
  const fov = deg(Math.sqrt(v('fov')) * Math.sin(s.fov * RAD));
  const metres = problem.figures.map((_, i) => {
    const pg = problem.place[i][k];
    if (!problem.usedPlace.has(pg)) return null;
    return Math.sqrt(v('place.x', { group: pg }) + v('place.z', { group: pg }) + v('along', { group: pg }));
  });
  const figures = metres.map((value, i) => {
    if (value === null) return null;
    const at = s.place[problem.place[i][k]].at;
    return value / Math.max(0.1, Math.hypot(camera.at[0] - at[0], camera.at[2] - at[1]));
  });
  const facing = problem.figures.map((_, i) => deg(Math.sqrt(v('facing', { group: problem.place[i][k] }))));
  return { place, height, turn, roll, fov, figures, metres, facing, distance };
}

function looseWords(spread, lensFree) {
  const out = [];
  if (spread.place > ENOUGH.place) out.push(`the camera's place to ${(spread.place * 100).toFixed(0)}% of its distance`);
  if (spread.height > ENOUGH.height) out.push(`the camera's height to ${(spread.height * 100).toFixed(0)}% of its distance`);
  if (spread.turn > ENOUGH.turn) out.push(`the camera's turn to ${spread.turn.toFixed(1)} degrees`);
  if (lensFree && spread.fov > ENOUGH.fov) out.push(`the lens to ${spread.fov.toFixed(1)} degrees`);
  spread.figures.forEach((value, i) => {
    if (value !== null && value > ENOUGH.figure) out.push(`figure ${i + 1}'s place to ${spread.metres[i].toFixed(2)} m (${(value * 100).toFixed(0)}% of its distance)`);
  });
  return out;
}

const cameraTight = (spread, lensFree) => spread.place <= ENOUGH.place && spread.height <= ENOUGH.height && spread.turn <= ENOUGH.turn && (!lensFree || spread.fov <= ENOUGH.fov) && spread.figures.every((value) => value === null || value <= ENOUGH.figure);
const badness = (spread, lensFree) => Math.max(spread.place / ENOUGH.place, spread.height / ENOUGH.height, spread.turn / ENOUGH.turn, lensFree ? spread.fov / ENOUGH.fov : 0, ...spread.figures.map((value) => (value === null ? 0 : value / ENOUGH.figure)));

function lockable(param) {
  if (param.kind === 'fov') return 'fov';
  if (param.kind === 'height') return 'height';
  if (param.kind === 'roll') return 'roll';
  if (param.kind === 'facing') return `figure ${param.figure + 1} facing`;
  return null;
}

function judge(problem, x, { lensFree, rivals = [], starts = 1, results = [] }) {
  const s = problem.read(x);
  const { frames, figures, params } = problem;
  const cost = squares(problem.residuals(x, false));
  const redundancy = problem.numbers - params.length;
  const noise = noiseOf(problem.size);
  const sigma = redundancy > 0 ? Math.max(noise, Math.sqrt(cost / redundancy)) : noise;
  const { a, inv } = covarianceOf(problem, x, sigma);
  const variance = (keep) => (want) => params.reduce((sum, param, j) => sum + (want(param) && keep.includes(j) ? inv2(keep)[keep.indexOf(j)][keep.indexOf(j)] : 0), 0);
  const cache = new Map();
  const inv2 = (keep) => {
    const id = keep.join(',');
    if (!cache.has(id)) {
      const sub = keep.length === params.length ? inv : inverse(keep.map((i) => keep.map((j) => a[i][j])));
      cache.set(id, sub && keep.length !== params.length ? sub.map((row) => row.map((value) => value * sigma * sigma)) : sub);
    }
    return cache.get(id);
  };
  const all = params.map((_, j) => j);
  const errors = problem.errorsOf(s);
  return frames.map((frame, k) => {
    const why = [];
    const pointErrors = errors[k];
    const own = frame.points ?? [];
    const figurePoints = own.filter((point) => point.figure !== undefined);
    const rms = Math.sqrt(mean(pointErrors.map((e) => e * e)) || 0);
    const placedFigures = new Set(figurePoints.map((point) => point.figure));
    const others = own.some((point) => point.mark !== undefined || point.horizon);
    const camera = problem.cameraOf(s, k);
    let spread = null;
    if (!inv) {
      why.push('the points cannot decide every unknown: some can move without changing any point');
      if (placedFigures.size === 1 && !others && !problem.heldHeight.has(problem.camPlace[k])) why.unshift('one figure alone leaves the camera\'s height open: hold the height, click the horizon, set the key by hand, or give the figure joints from its pose key');
    } else {
      spread = frameSpread(problem, s, k, variance(all));
      const loose = looseWords(spread, lensFree);
      if (loose.length) {
        if (placedFigures.size === 1 && !others && spread.height > ENOUGH.height) why.push('one figure alone leaves the camera\'s height open: hold the height, click the horizon, set the key by hand, or give the figure joints from its pose key');
        why.push(`too loose: ${loose.join(', ')}`);
      }
    }
    const pixels = own.filter((point) => !point.horizon).map((point) => point.px);
    if (pixels.length > 2) {
      const m = [0, 1].map((c) => mean(pixels.map((p) => p[c])));
      const sxx = mean(pixels.map((p) => (p[0] - m[0]) ** 2)), syy = mean(pixels.map((p) => (p[1] - m[1]) ** 2)), sxy = mean(pixels.map((p) => (p[0] - m[0]) * (p[1] - m[1])));
      // The smaller eigenvalue of the 2x2 scatter matrix: the spread of the points across their best line.
      const across = Math.sqrt(Math.max(0, (sxx + syy) / 2 - Math.sqrt(((sxx - syy) / 2) ** 2 + sxy * sxy)));
      if (across < 3) why.push('the points lie on one line in the picture');
    }
    if (redundancy > 0 && rms > 3 * noise) why.push(`the points disagree: ${rms.toFixed(1)} px off on average (a wrong click, or a figure not standing as marked?)`);
    figures.forEach((_, i) => {
      if (!placedFigures.has(i)) why.push(`figure ${i + 1} has no point here: its place is unknown`);
    });
    const overhead = (state) => {
      const at = problem.cameraOf(state, k).at;
      return figures.some((figure, i) => {
        if (!placedFigures.has(i)) return false;
        const place = state.place[problem.place[i][k]].at;
        return Math.atan2(at[1] - figure.height / 2, Math.hypot(at[0] - place[0], at[2] - place[1])) > OVERHEAD * RAD;
      });
    };
    const bestOverhead = overhead(s);
    for (const rival of rivals) {
      const other = problem.read(rival.x);
      if (!bestOverhead && overhead(other)) continue;
      const there = problem.cameraOf(other, k);
      const room = Math.max(0.05, 3 * (spread?.place ?? 0)) * (spread?.distance ?? 1);
      if (Math.hypot(...minus(there.at, camera.at)) > room || Math.abs(there.fov - camera.fov) > Math.max(1, 3 * (spread?.fov ?? 0))) {
        why.push(`another camera fits as well: at ${there.at.map((value) => value.toFixed(2)).join(', ')} with a lens of ${there.fov.toFixed(1)} degrees`);
        break;
      }
    }
    const tight = Boolean(spread) && cameraTight(spread, lensFree) && !why.some((words) => words.startsWith('another') || words.startsWith('the points lie') || words.startsWith('the points disagree'));
    let lock = null;
    if (!tight) {
      let best = Infinity;
      params.forEach((param, j) => {
        const name = lockable(param);
        if (!name) return;
        if (param.group !== undefined && param.kind === 'height' && param.group !== problem.camPlace[k]) return;
        if (param.kind === 'roll' && param.group !== problem.camTurn[k]) return;
        const keep = all.filter((each) => each !== j);
        if (!inv2(keep)) return;
        const bad = badness(frameSpread(problem, s, k, variance(keep)), lensFree && name !== 'fov');
        if (bad < best) [best, lock] = [bad, name];
      });
    }
    const g = problem.camPlace[k], t = problem.camTurn[k];
    const how = {
      place: spread && spread.place <= ENOUGH.place ? 'measured' : 'loose',
      height: problem.heldHeight.has(g) ? 'held' : spread && spread.height <= ENOUGH.height ? 'measured' : 'loose',
      turn: spread && spread.turn <= ENOUGH.turn ? 'measured' : 'loose',
      roll: problem.rollFree(t) ? (spread && spread.roll <= ENOUGH.roll ? 'measured' : 'loose') : typeof problem.lock.roll === 'number' ? 'set' : 'assumed',
      lens: lensFree ? (spread && spread.fov <= ENOUGH.fov ? 'measured' : 'loose') : 'held',
      figures: figures.map((_, i) => {
        const pg = problem.place[i][k];
        if (!problem.usedPlace.has(pg)) return null;
        const mode = problem.placeMode.get(pg);
        if (mode === 'origin') return 'origin';
        return spread?.figures[i] !== null && spread?.figures[i] <= ENOUGH.figure ? (mode === 'line' ? 'measured on the line' : 'measured') : 'loose';
      }),
      stance: figures.map((_, i) => (problem.leaning[k][i] ? (frame.stance?.[i] !== undefined && frame.stance?.[i] !== null ? 'set' : 'assumed standing') : null)),
    };
    const places = figures.map((_, i) => {
      const pg = problem.place[i][k];
      if (!problem.usedPlace.has(pg)) return null;
      return { at: [...s.place[pg].at], ...(problem.turnable.has(pg) ? { facing: s.place[pg].facing } : {}), tall: s.tall[k][i], lean: [...s.lean[k][i]] };
    });
    const marks = {};
    for (const point of own) if (point.mark !== undefined) marks[point.mark] = [...s.mark[problem.markOf(k, point.mark)]];
    const close = results.filter((each) => {
      const there = problem.cameraOf(problem.read(each.x), k);
      return each.cost <= cost + sigma * sigma * FAIR && Math.hypot(...minus(there.at, camera.at)) <= Math.max(0.01, 2 * (spread?.place ?? 0)) * (spread?.distance ?? 1);
    }).length;
    return {
      camera: { at: camera.at, yaw: wrap(camera.yaw), pitch: wrap(camera.pitch), roll: wrap(camera.roll), fov: camera.fov },
      places,
      marks,
      decided: tight,
      why: tight ? [] : why,
      info: tight ? why.filter((words) => words.includes('has no point')) : [],
      gauge: problem.gauges.find((gauge) => gauge.frame === k)?.words ?? null,
      lock: tight ? null : lock,
      how,
      errors: pointErrors,
      worst: pointErrors.length ? Math.max(...pointErrors) : 0,
      rms,
      spread: spread && { place: spread.place, height: spread.height, turn: spread.turn, roll: spread.roll, fov: spread.fov, figures: spread.figures, facing: spread.facing, distance: spread.distance },
      world: problem.comp[k],
      agreed: close,
      starts,
    };
  });
}

function settle(spec) {
  const ran = runAll(spec);
  if (!ran.lensFree) {
    const frames = [];
    for (const run of ran.runs) {
      if (!run.results.length) {
        run.ks.forEach(() => frames.push(null));
        continue;
      }
      const best = run.results[0];
      const sigma2 = noiseOf(spec.size) ** 2;
      const fair = best.cost + sigma2 * FAIR;
      const rivals = run.results.filter((each) => each.cost <= fair);
      frames.push(...judge(run.problem, best.x, { lensFree: false, rivals, starts: run.starts, results: run.results }).map((frame) => ({ ...frame, world: run.ks[0] + frame.world })));
    }
    return { frames, fov: spec.lock.fov, lensFree: false, fovSpread: 0 };
  }
  if (!ran.tries.length) return { frames: spec.frames.map(() => null), fov: null, lensFree: true, fovSpread: Infinity };
  const best = ran.tries[0];
  const fair = best.cost + noiseOf(spec.size) ** 2 * FAIR;
  const rivals = ran.tries.filter((each) => each.cost <= fair);
  const frames = judge(ran.whole, best.x, { lensFree: true, rivals, starts: ran.tries.length, results: ran.tries });
  const s = ran.whole.read(best.x);
  return { frames, fov: s.fov, lensFree: true, fovSpread: frames[0]?.spread?.fov ?? Infinity };
}

const NO_CAMERA = 'no start reached a camera above the ground with every point in front of it';

export function solve(spec) {
  const notes = linksOf(spec.frames).notes;
  const holds = spec.frames.some((frame) => frame.hold?.height > 0);
  const withHold = settle(spec);
  const free = holds ? settle({ ...spec, frames: spec.frames.map(({ hold, ...frame }) => frame) }) : withHold;
  const allFree = holds && free.frames.every((frame) => frame?.decided);
  const chosen = allFree ? free : withHold;
  const frames = chosen.frames.map((frame, k) => {
    if (!frame) return { camera: null, places: [], marks: {}, decided: false, status: 'loose', why: [NO_CAMERA], notes: [], lock: null, how: null, errors: [], worst: Infinity, rms: Infinity, spread: null, world: k, agreed: 0, starts: 0 };
    const hold = spec.frames[k].hold?.height;
    const freeFrame = free.frames[k];
    let status = frame.decided ? 'measured' : 'loose';
    const note = [...frame.info];
    if (holds && !allFree) {
      if (frame.decided && !freeFrame?.decided) {
        status = 'held';
        const groupHold = hold ?? spec.frames.find((other, j) => other.hold?.height > 0 && chosen.frames[j]?.world === frame.world)?.hold?.height;
        const free = freeFrame?.spread && freeFrame.spread.height > ENOUGH.height ? `left free, the height is loose to ${(freeFrame.spread.height * 100).toFixed(0)}% of the camera's distance` : freeFrame?.why?.[0] ? `left free: ${freeFrame.why[0]}` : null;
        note.push(`agrees only with the camera's height held at ${groupHold?.toFixed(2)} m: the height is not measured${free ? ` (${free})` : ''}`);
      } else if (frame.decided && freeFrame?.decided && hold) note.push(`the points measure the height (${freeFrame.camera.at[1].toFixed(2)} m) as well as the hold`);
    }
    if (allFree && hold) note.push(`the points measure the height (${frame.camera.at[1].toFixed(2)} m): the hold at ${hold.toFixed(2)} m is not used`);
    if (allFree && hold) frame.how.height = 'measured';
    if (status === 'held') frame.how.height = 'held';
    return { ...frame, status, notes: note };
  });
  return { frames, fov: chosen.fov, lensFree: chosen.lensFree, fovSpread: chosen.fovSpread, notes: notes.map((note) => ({ frame: note.frame, words: note.words })) };
}

function hermite(p0, p1, m0, m1, s, span) {
  const s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * p0 + (s3 - 2 * s2 + s) * span * m0 + (-2 * s3 + 3 * s2) * p1 + (s3 - s2) * span * m1;
}

function slopes(times, values) {
  const n = times.length;
  const secant = times.slice(1).map((t, i) => (values[i + 1] - values[i]) / (t - times[i]));
  return times.map((_, i) => {
    if (n < 2 || i === 0 || i === n - 1) return 0;
    if (secant[i - 1] * secant[i] <= 0) return 0;
    const m = (values[i + 1] - values[i - 1]) / (times[i + 1] - times[i - 1]);
    // Fritsch-Carlson: a slope above three times either secant would overshoot.
    return Math.sign(m) * Math.min(Math.abs(m), 3 * Math.abs(secant[i - 1]), 3 * Math.abs(secant[i]));
  });
}

export function path(keys) {
  const sorted = [...keys].sort((a, b) => a.t - b.t);
  if (!sorted.length) throw new Error('a camera path needs at least one key');
  const times = sorted.map((key) => key.t);
  const turns = sorted.map((key) => turnOf(key.camera));
  for (let i = 1; i < turns.length; i++) if (turns[i].dot(turns[i - 1]) < 0) turns[i].set(-turns[i].x, -turns[i].y, -turns[i].z, -turns[i].w);
  const tracks = [0, 1, 2].map((k) => sorted.map((key) => key.camera.at[k]));
  const fovs = sorted.map((key) => key.camera.fov);
  const placeSlopes = tracks.map((track) => slopes(times, track));
  const fovSlopes = slopes(times, fovs);
  return (t) => {
    if (sorted.length === 1 || t <= times[0]) return { ...sorted[0].camera, at: [...sorted[0].camera.at], roll: sorted[0].camera.roll ?? 0 };
    if (t >= times.at(-1)) return { ...sorted.at(-1).camera, at: [...sorted.at(-1).camera.at], roll: sorted.at(-1).camera.roll ?? 0 };
    let i = 0;
    while (times[i + 1] < t) i++;
    const span = times[i + 1] - times[i], s = (t - times[i]) / span;
    const at = tracks.map((track, k) => hermite(track[i], track[i + 1], placeSlopes[k][i], placeSlopes[k][i + 1], s, span));
    const fov = hermite(fovs[i], fovs[i + 1], fovSlopes[i], fovSlopes[i + 1], s, span);
    return { at, ...anglesOf(turns[i].clone().slerp(turns[i + 1], s)), fov };
  };
}

function pairOf(a, b) {
  const middle = [(a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2];
  const gap = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]);
  const along = gap > 1e-9 ? [(b.at[0] - a.at[0]) / gap, (b.at[1] - a.at[1]) / gap] : [1, 0];
  return { middle, gap, along, side: [-along[1], along[0]] };
}

export function relativeTo(camera, a, b, size) {
  const { middle, gap, along, side } = pairOf(a, b);
  const offset = [camera.at[0] - middle[0], camera.at[2] - middle[1]];
  const view = axes(camera.yaw * RAD, camera.pitch * RAD, (camera.roll ?? 0) * RAD);
  const forward = view.back.map((value) => -value);
  const across = forward[0] * side[0] + forward[2] * side[1];
  let reach = Math.abs(across) > 0.1 ? ((a.at[0] - camera.at[0]) * side[0] + (a.at[1] - camera.at[2]) * side[1]) / across : 0;
  if (reach <= 0.1) {
    const flat = Math.hypot(forward[0], forward[2]) || 1;
    reach = ((middle[0] - camera.at[0]) * forward[0] + (middle[1] - camera.at[2]) * forward[2]) / flat / flat;
  }
  if (reach <= 0.1) reach = 1;
  const look = camera.at.map((value, k) => value + forward[k] * reach);
  const rel = [look[0] - a.at[0], look[2] - a.at[1]];
  const frame = size && [a, b].map((figure) => {
    const feet = project(camera, [figure.at[0], 0, figure.at[1]], size), head = project(camera, [figure.at[0], figure.height, figure.at[1]], size);
    const share = (p) => p && [p[0] / size[0], p[1] / size[1]];
    return { feet: share(feet), head: share(head) };
  });
  return {
    distance: Math.hypot(...offset),
    height: camera.at[1],
    around: deg(Math.atan2(offset[0] * side[0] + offset[1] * side[1], offset[0] * along[0] + offset[1] * along[1])),
    look: { height: look[1], toward: gap > 1e-9 ? (rel[0] * along[0] + rel[1] * along[1]) / gap : 0, side: rel[0] * side[0] + rel[1] * side[1] },
    fov: camera.fov,
    roll: camera.roll ?? 0,
    ...(frame ? { frame } : {}),
  };
}

export function fromRelative(rel, a, b) {
  const { middle, gap, along, side } = pairOf(a, b);
  const around = rel.around * RAD;
  const at = [
    middle[0] + rel.distance * (Math.cos(around) * along[0] + Math.sin(around) * side[0]),
    rel.height,
    middle[1] + rel.distance * (Math.cos(around) * along[1] + Math.sin(around) * side[1]),
  ];
  const k = rel.look.toward * gap, s = rel.look.side ?? 0;
  const look = [a.at[0] + along[0] * k + side[0] * s, rel.look.height, a.at[1] + along[1] * k + side[1] * s];
  const toward = minus(look, at);
  return {
    at,
    yaw: deg(Math.atan2(-toward[0], -toward[2])),
    pitch: deg(Math.atan2(toward[1], Math.hypot(toward[0], toward[2]))),
    roll: rel.roll ?? 0,
    fov: rel.fov,
  };
}

export function betweenRelative(a, b, s) {
  const lerp = (p, q) => p + (q - p) * s;
  const turn = ((((b.around - a.around) % 360) + 540) % 360) - 180;
  return {
    distance: lerp(a.distance, b.distance),
    height: lerp(a.height, b.height),
    around: a.around + turn * s,
    look: { height: lerp(a.look.height, b.look.height), toward: lerp(a.look.toward, b.look.toward), side: lerp(a.look.side ?? 0, b.look.side ?? 0) },
    fov: lerp(a.fov, b.fov),
    roll: lerp(a.roll ?? 0, b.roll ?? 0),
  };
}
