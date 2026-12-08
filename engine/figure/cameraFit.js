import { Euler, Quaternion } from 'three';

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const NEAR = 0.05;
const LOWEST = 0.05;
const BARRIER = 1e4;
const FOV_RANGE = [2, 150];
const NOISE = 2;
const ENOUGH = { at: 0.08, fov: 3, figure: 0.25, facing: 15 };
const STARTS = { elevations: [0, 15, 35, 60], fovs: [20, 40, 65], yaws: 8 };

const deg = (radians) => radians * DEG;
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
  const scale = matrix.map((row, i) => Math.sqrt(Math.abs(row[i])) || 1);
  const scaled = matrix.map((row, i) => row.map((value, j) => value / scale[i] / scale[j]));
  const columns = [];
  for (let k = 0; k < n; k++) {
    const column = solveLinear(scaled, scaled.map((_, i) => (i === k ? 1 : 0)));
    if (!column || column.some((value) => !Number.isFinite(value))) return null;
    columns.push(column);
  }
  const out = matrix.map((_, i) => matrix.map((__, j) => columns[j][i] / scale[i] / scale[j]));
  for (let i = 0; i < n; i++) if (!(out[i][i] > 0)) return null;
  return out;
}

const squares = (r) => r.reduce((sum, value) => sum + value * value, 0);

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

function dot2(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

// Levenberg-Marquardt: solve (JtJ + lambda diag(JtJ)) step = -Jt r, shrinking lambda on success.
function marquardt(f, start, iterations = 80) {
  let x = [...start], r = f(x), cost = squares(r), lambda = 1e-3;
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

function localPoint(figure, part) {
  const joints = figure.joints;
  if (part === 'feet') {
    if (joints?.LeftFoot && joints?.RightFoot) return [(joints.LeftFoot[0] + joints.RightFoot[0]) / 2, 0, (joints.LeftFoot[2] + joints.RightFoot[2]) / 2];
    return [0, 0, 0];
  }
  if (part === 'head') return joints?.HeadTop_End ?? [0, figure.height, 0];
  if (!joints?.[part]) throw new Error(`the figure has no joint "${part}" (give its pose's joints, or click feet or head)`);
  return joints[part];
}

function placeOf(figure) {
  if (figure.place && typeof figure.place === 'object') return 'line';
  return figure.place ?? (figure.at ? 'fixed' : 'free');
}

function unitLine(line) {
  const length = Math.hypot(line.dir[0], line.dir[1]);
  return { from: line.from, dir: [line.dir[0] / length, line.dir[1] / length] };
}

function build({ size, points, figures = [], lock = {} }) {
  const locked = { roll: 0, ...lock };
  const params = [];
  const add = (name) => params.push({ name });
  const used = figures.map((_, i) => points.filter((point) => point.figure === i));
  const offAxis = (i) => used[i].some((point) => {
    const p = localPoint(figures[i], point.part);
    return Math.hypot(p[0], p[2]) > 1e-3;
  });
  const anchors = [];
  for (const point of points) if (point.world) anchors.push([point.world[0], point.world[2]]);
  let oriented = false;
  figures.forEach((figure, i) => {
    if (placeOf(figure) === 'fixed' && used[i].length) anchors.push([figure.at[0], figure.at[1]]);
    if (placeOf(figure) === 'fixed' && typeof figure.facing === 'number' && offAxis(i)) oriented = true;
  });
  const placed = figures.map((figure) => ({ mode: placeOf(figure), line: placeOf(figure) === 'line' ? unitLine(figure.place) : null }));
  let gauge = null;
  const firstFree = placed.findIndex((each, i) => each.mode === 'free' && used[i].length);
  const cameraHeld = Array.isArray(locked.at);
  if (!anchors.length && !cameraHeld && firstFree >= 0) {
    placed[firstFree] = { mode: 'fixed', line: null, at: [0, 0] };
    anchors.push([0, 0]);
    gauge = `figure ${firstFree + 1} is set at the origin: nothing else fixes the frame`;
  }
  const spread = anchors.some((each) => Math.hypot(each[0] - anchors[0][0], each[1] - anchors[0][1]) > 1e-3);
  if (anchors.length && !spread && !oriented && !cameraHeld && typeof locked.yaw !== 'number') {
    const second = placed.findIndex((each, i) => each.mode === 'free' && used[i].length);
    if (second >= 0) {
      placed[second] = { mode: 'line', line: { from: anchors[0], dir: [1, 0], half: true } };
      gauge = `${gauge ? `${gauge}; ` : ''}figure ${second + 1} is set on the +x line through the first: nothing else fixes the frame's turn`;
    } else {
      locked.yaw = 0;
      gauge = `${gauge ? `${gauge}; ` : ''}the camera's yaw is held at 0: nothing fixes the frame's turn`;
    }
  }
  if (!cameraHeld) {
    add('at.x');
    if (typeof locked.height !== 'number') add('height');
    add('at.z');
  }
  for (const name of ['yaw', 'pitch', 'roll']) if (typeof locked[name] !== 'number') add(name);
  if (typeof locked.fov !== 'number') add('fov');
  figures.forEach((figure, i) => {
    if (!used[i].length) return;
    const mode = placed[i].mode;
    if (mode === 'free') {
      add(`figure${i}.x`);
      add(`figure${i}.z`);
    }
    if (mode === 'line') add(`figure${i}.along`);
    if (typeof figure.facing !== 'number' && offAxis(i)) add(`figure${i}.facing`);
  });
  const slot = Object.fromEntries(params.map((param, k) => [param.name, k]));
  const read = (x) => {
    const value = (name, otherwise) => (name in slot ? x[slot[name]] : otherwise);
    const at = cameraHeld ? [...locked.at] : [value('at.x'), typeof locked.height === 'number' ? locked.height : value('height'), value('at.z')];
    const camera = {
      at,
      yaw: 'yaw' in slot ? deg(x[slot.yaw]) : locked.yaw,
      pitch: 'pitch' in slot ? deg(x[slot.pitch]) : locked.pitch,
      roll: 'roll' in slot ? deg(x[slot.roll]) : locked.roll,
      fov: 'fov' in slot ? 2 * deg(Math.atan(Math.exp(x[slot.fov]))) : locked.fov,
    };
    const placedNow = figures.map((figure, i) => {
      const mode = placed[i];
      let at = figure.at ?? [0, 0];
      if (mode.at) at = mode.at;
      if (mode.mode === 'free' && `figure${i}.x` in slot) at = [x[slot[`figure${i}.x`]], x[slot[`figure${i}.z`]]];
      if (mode.mode === 'line') {
        const along = mode.line.half ? Math.abs(value(`figure${i}.along`, 0)) : value(`figure${i}.along`, 0);
        at = [mode.line.from[0] + mode.line.dir[0] * along, mode.line.from[1] + mode.line.dir[1] * along];
      }
      const facing = `figure${i}.facing` in slot ? deg(x[slot[`figure${i}.facing`]]) : figure.facing ?? 0;
      return { at, facing };
    });
    return { camera, figures: placedNow };
  };
  const worldOf = (point, state) => {
    if (point.world) return point.world;
    const figure = figures[point.figure], here = state.figures[point.figure];
    const [lx, ly, lz] = localPoint(figure, point.part);
    const c = Math.cos(here.facing * RAD), s = Math.sin(here.facing * RAD);
    return [here.at[0] + c * lx + s * lz, ly, here.at[1] - s * lx + c * lz];
  };
  const residuals = (x, barriers = true) => {
    const state = read(x);
    const view = viewOf(state.camera, size);
    const out = [];
    for (const point of points) {
      const [u, v, depth] = projectWith(view, worldOf(point, state), size);
      const along = Math.max(depth, NEAR);
      const scale = depth / along;
      out.push((u - size[0] / 2) * scale + size[0] / 2 - point.px[0], (v - size[1] / 2) * scale + size[1] / 2 - point.px[1]);
      if (barriers) out.push(Math.max(0, NEAR - depth) * BARRIER);
    }
    if (barriers) {
      out.push(Math.max(0, LOWEST - state.camera.at[1]) * BARRIER);
      out.push(Math.max(0, FOV_RANGE[0] - state.camera.fov, state.camera.fov - FOV_RANGE[1]) * BARRIER);
    }
    return out;
  };
  const encode = (camera, placedFigures) => params.map((param) => {
    const [head, key] = param.name.split('.');
    if (param.name === 'at.x') return camera.at[0];
    if (param.name === 'height') return camera.at[1];
    if (param.name === 'at.z') return camera.at[2];
    if (['yaw', 'pitch', 'roll'].includes(param.name)) return camera[param.name] * RAD;
    if (param.name === 'fov') return Math.log(Math.tan((camera.fov * RAD) / 2));
    const i = Number(head.slice(6));
    const at = placedFigures[i].at;
    if (key === 'x') return at[0];
    if (key === 'z') return at[1];
    if (key === 'facing') return (placedFigures[i].facing ?? 0) * RAD;
    const line = placed[i].line;
    return (at[0] - line.from[0]) * line.dir[0] + (at[1] - line.from[1]) * line.dir[1];
  });
  return { params, read, residuals, encode, locked, placed, gauge, worldOf, used };
}

function startsFor(problem, { size, points, figures = [], start }) {
  const { locked, placed, encode, worldOf } = problem;
  const known = [];
  for (const point of points) {
    if (point.world) known.push({ world: point.world, px: point.px });
    else if (placed[point.figure].mode === 'fixed') {
      const figure = figures[point.figure];
      const at = placed[point.figure].at ?? figure.at;
      known.push({ world: worldOf(point, { figures: figures.map((each, i) => ({ at: i === point.figure ? at : [0, 0], facing: each.facing ?? 0 })) }), px: point.px });
    }
  }
  const anchorWorld = known.length ? [0, 1, 2].map((k) => known.reduce((sum, each) => sum + each.world[k], 0) / known.length) : [0, 0.9, 0];
  const anchorPx = known.length ? [0, 1].map((k) => known.reduce((sum, each) => sum + each.px[k], 0) / known.length) : [size[0] / 2, size[1] / 2];
  const spans = [];
  figures.forEach((figure, i) => {
    const feet = points.find((p) => p.figure === i && p.part === 'feet'), head = points.find((p) => p.figure === i && p.part === 'head');
    if (feet && head) spans.push({ metres: figure.height, pixels: Math.hypot(feet.px[0] - head.px[0], feet.px[1] - head.px[1]) });
  });
  if (!spans.length && known.length > 1) {
    let best = null;
    for (const a of known) for (const b of known) {
      const metres = Math.hypot(...minus(a.world, b.world)), pixels = Math.hypot(a.px[0] - b.px[0], a.px[1] - b.px[1]);
      if (!best || metres > best.metres) best = { metres, pixels };
    }
    if (best.metres > 0.1 && best.pixels > 2) spans.push(best);
  }
  const fovs = typeof locked.fov === 'number' ? [locked.fov] : STARTS.fovs;
  const out = [];
  if (start?.camera) out.push(encode({ roll: 0, ...start.camera }, figures.map((figure, i) => ({ at: start.figures?.[i]?.at ?? figure.at ?? [0, 0], facing: start.figures?.[i]?.facing ?? figure.facing ?? 0 }))));
  for (const fov of fovs) {
    const f = focal(fov, size[1]);
    const distance = spans.length ? spans.reduce((sum, each) => sum + (f * each.metres) / Math.max(each.pixels, 1), 0) / spans.length : 6;
    for (let k = 0; k < STARTS.yaws; k++) for (const elevation of STARTS.elevations) {
      const around = (k * 2 * Math.PI) / STARTS.yaws, up = elevation * RAD;
      const back = [Math.sin(around) * Math.cos(up), Math.sin(up), Math.cos(around) * Math.cos(up)];
      const at = anchorWorld.map((value, c) => value + back[c] * distance);
      if (typeof locked.height === 'number') at[1] = locked.height;
      if (Array.isArray(locked.at)) at.splice(0, 3, ...locked.at);
      if (at[1] < LOWEST * 2) continue;
      const toward = minus(anchorWorld, at);
      const camera = {
        at,
        yaw: typeof locked.yaw === 'number' ? locked.yaw : deg(Math.atan2(-toward[0], -toward[2])) + deg(Math.atan((anchorPx[0] - size[0] / 2) / f)),
        pitch: typeof locked.pitch === 'number' ? locked.pitch : deg(Math.atan2(toward[1], Math.hypot(toward[0], toward[2]))) + deg(Math.atan((anchorPx[1] - size[1] / 2) / f)),
        roll: locked.roll ?? 0,
        fov,
      };
      const guessed = figures.map((figure, i) => {
        const mode = placed[i];
        if (mode.mode === 'fixed') return { at: mode.at ?? figure.at, facing: figure.facing ?? 0 };
        const feet = points.find((p) => p.figure === i && p.part === 'feet'), head = points.find((p) => p.figure === i && p.part === 'head');
        const any = feet ?? head ?? points.find((p) => p.figure === i);
        const hit = any && groundAt(camera, any.px, size, any === head ? figure.height : any === feet ? 0 : figure.height * 0.5);
        let ground = hit ? [hit[0], hit[2]] : [anchorWorld[0] + 1, anchorWorld[2]];
        if (mode.mode === 'line') {
          const along = (ground[0] - mode.line.from[0]) * mode.line.dir[0] + (ground[1] - mode.line.from[1]) * mode.line.dir[1];
          ground = [mode.line.from[0] + mode.line.dir[0] * along, mode.line.from[1] + mode.line.dir[1] * along];
        }
        return { at: ground, facing: figure.facing ?? 0 };
      });
      const turnable = problem.params.filter((param) => param.name.endsWith('.facing')).map((param) => Number(param.name.split('.')[0].slice(6)));
      let best = null;
      for (const facing of [0, 90, 180, 270]) {
        const trial = guessed.map((each, i) => (turnable.includes(i) ? { ...each, facing } : each));
        const x = encode(camera, trial);
        const cost = squares(problem.residuals(x));
        if (!best || cost < best.cost) best = { x, cost };
      }
      out.push(best.x);
    }
  }
  return out;
}

function covariance(problem, x, noise) {
  const r = problem.residuals(x, false);
  const columns = jacobian((y) => problem.residuals(y, false), x, r);
  const { a } = normal(columns, r);
  const inv = inverse(a);
  return { a, inv: inv && inv.map((row) => row.map((value) => value * noise * noise)) };
}

function spreadOf(problem, x, cov, keep) {
  const { params, read } = problem;
  const state = read(x);
  const slot = Object.fromEntries(params.map((param, k) => [param.name, k]));
  const variance = (name) => (name in slot && keep.includes(slot[name]) ? cov[keep.indexOf(slot[name])][keep.indexOf(slot[name])] : 0);
  const centre = [0, 1, 2].map((k) => problem.focus[k]);
  const distance = Math.hypot(...minus(state.camera.at, centre));
  const at = Math.sqrt(variance('at.x') + variance('height') + variance('at.z')) / distance;
  const fov = 'fov' in slot ? deg(Math.sqrt(variance('fov')) * Math.sin(state.camera.fov * RAD)) : 0;
  const figures = state.figures.map((_, i) => Math.sqrt(variance(`figure${i}.x`) + variance(`figure${i}.z`) + variance(`figure${i}.along`)));
  const facing = state.figures.map((_, i) => deg(Math.sqrt(variance(`figure${i}.facing`))));
  const loose = [
    ...(at > ENOUGH.at ? [`the camera's place to ${(at * 100).toFixed(0)}% of its distance`] : []),
    ...(fov > ENOUGH.fov ? [`the field of view to ${fov.toFixed(1)} degrees`] : []),
    ...figures.flatMap((value, i) => (value > ENOUGH.figure ? [`figure ${i + 1}'s place to ${value.toFixed(2)} m`] : [])),
    ...facing.flatMap((value, i) => (value > ENOUGH.facing ? [`figure ${i + 1}'s facing to ${value.toFixed(0)} degrees`] : [])),
  ];
  const badness = Math.max(at / ENOUGH.at, fov / ENOUGH.fov, ...figures.map((value) => value / ENOUGH.figure), ...facing.map((value) => value / ENOUGH.facing));
  const cameraBadness = Math.max(at / ENOUGH.at, fov / ENOUGH.fov, ...figures.map((value) => value / ENOUGH.figure));
  return { at, fov, figures, facing, badness, cameraBadness, loose, distance };
}

function lockable(name) {
  if (name === 'fov' || name === 'height' || name === 'roll') return name;
  if (name.endsWith('.facing')) return `figure ${Number(name.split('.')[0].slice(6)) + 1} facing`;
  return null;
}

export function fit(options) {
  const { size, points, figures = [], noise = NOISE } = options;
  const problem = build(options);
  const { params, read } = problem;
  const why = [];
  const pixelResiduals = (x) => problem.residuals(x, false);
  const focusPoints = points.filter((point) => point.world || problem.placed[point.figure].mode === 'fixed');
  const starts = startsFor(problem, options);
  const results = [];
  for (const start of starts) {
    const { x } = marquardt(problem.residuals, start);
    const r = problem.residuals(x);
    const barrier = r.filter((_, i) => i % 3 === 2 && i < points.length * 3).some((value) => value > 0) || r.slice(points.length * 3).some((value) => value > 0);
    if (barrier) continue;
    results.push({ x, cost: squares(pixelResiduals(x)) });
  }
  if (!results.length) {
    return { camera: null, figures: [], errors: [], worst: Infinity, rms: Infinity, agreed: 0, starts: starts.length, decided: false, why: ['no start reached a camera above the ground with every point in front of it'], lock: null, spread: null, gauge: problem.gauge, unknowns: params.map((p) => p.name) };
  }
  results.sort((a, b) => a.cost - b.cost);
  const best = results[0];
  const state = read(best.x);
  problem.focus = focusPoints.length ? [0, 1, 2].map((k) => focusPoints.reduce((sum, point) => sum + problem.worldOf(point, state)[k], 0) / focusPoints.length) : [0, 0.9, 0];
  const r = pixelResiduals(best.x);
  const errors = points.map((_, i) => Math.hypot(r[2 * i], r[2 * i + 1]));
  const rms = Math.sqrt(best.cost / Math.max(1, points.length));
  const redundancy = 2 * points.length - params.length;
  const sigma = redundancy > 0 ? Math.max(noise, Math.sqrt(best.cost / redundancy)) : noise;
  if (redundancy < 0) why.push(`${2 * points.length} numbers from ${points.length} points for ${params.length} unknowns (${params.map((p) => p.name).join(', ')})`);
  const pixels = points.map((point) => point.px);
  const mean = [0, 1].map((k) => pixels.reduce((sum, p) => sum + p[k], 0) / pixels.length);
  const sxx = pixels.reduce((sum, p) => sum + (p[0] - mean[0]) ** 2, 0), syy = pixels.reduce((sum, p) => sum + (p[1] - mean[1]) ** 2, 0), sxy = pixels.reduce((sum, p) => sum + (p[0] - mean[0]) * (p[1] - mean[1]), 0);
  // The smaller eigenvalue of the 2x2 scatter matrix: the spread of the points across their best line.
  const across = Math.sqrt(Math.max(0, ((sxx + syy) / 2 - Math.sqrt(((sxx - syy) / 2) ** 2 + sxy * sxy)) / pixels.length));
  if (points.length > 2 && across < 3) why.push('the points lie on one line in the picture');
  const { inv, a } = covariance(problem, best.x, sigma);
  const all = params.map((_, k) => k);
  let spread = inv ? spreadOf(problem, best.x, inv, all) : null;
  if (!inv) why.push('the points cannot decide every unknown: some can move without changing any point');
  else if (spread.loose.length) why.push(`too loose: ${spread.loose.join(', ')}`);
  const facingOnly = Boolean(inv && spread.loose.length && spread.cameraBadness <= 1);
  if (redundancy > 0 && rms > 3 * noise) why.push(`the points disagree: ${rms.toFixed(1)} px off on average (a wrong click, or a figure not standing?)`);
  const unplaced = figures.map((figure, i) => !problem.used[i].length && placeOf(figure) !== 'fixed');
  unplaced.forEach((lost, i) => { if (lost) why.push(`figure ${i + 1} has no point: its place is unknown`); });
  if (problem.gauge) figures.forEach((figure, i) => {
    if (!problem.used[i].length && placeOf(figure) === 'fixed') why.push(`figure ${i + 1} has no point: the frame cannot be tied to it`);
  });
  const camera = state.camera;
  const close = (x) => {
    const other = read(x).camera;
    const room = Math.max(0.01, 2 * (spread?.at ?? 0)) * (spread?.distance ?? 1);
    return Math.hypot(...minus(other.at, camera.at)) <= room && Math.abs(other.fov - camera.fov) <= Math.max(0.5, 2 * (spread?.fov ?? 0));
  };
  const fair = best.cost + sigma * sigma * (4 + params.length);
  const agreed = results.filter((each) => each.cost <= fair && close(each.x)).length;
  const rival = results.find((each) => each.cost <= fair && !close(each.x) && Math.hypot(...minus(read(each.x).camera.at, camera.at)) > Math.max(3 * (spread?.at ?? 0), 0.05) * (spread?.distance ?? 1));
  if (rival) {
    const other = read(rival.x).camera;
    why.push(`another camera fits as well: at ${other.at.map((value) => value.toFixed(2)).join(', ')} with a field of view of ${other.fov.toFixed(1)} degrees`);
  }
  let lock = null;
  if (why.length) {
    let bestBad = Infinity;
    params.forEach((param, k) => {
      const name = lockable(param.name);
      if (!name) return;
      const keep = all.filter((j) => j !== k);
      const sub = inverse(keep.map((i) => keep.map((j) => a[i][j])));
      if (!sub) return;
      const bad = spreadOf(problem, best.x, sub.map((row) => row.map((value) => value * sigma * sigma)), keep).badness;
      if (bad < bestBad) [bestBad, lock] = [bad, name];
    });
  }
  return {
    camera: { at: camera.at, yaw: camera.yaw, pitch: camera.pitch, roll: camera.roll, fov: camera.fov },
    figures: state.figures.map((figure, i) => (unplaced[i] ? { at: null, facing: null } : figure)),
    errors,
    worst: Math.max(...errors),
    rms,
    agreed,
    starts: starts.length,
    decided: why.length === 0,
    cameraDecided: why.length === 0 || (why.length === 1 && facingOnly),
    why,
    lock: why.length ? lock : null,
    spread: spread && { at: spread.at, fov: spread.fov, figures: spread.figures, facing: spread.facing },
    gauge: problem.gauge,
    unknowns: params.map((param) => param.name),
  };
}

function hermite(p0, p1, m0, m1, s, span) {
  const s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * p0 + (s3 - 2 * s2 + s) * span * m0 + (-2 * s3 + 3 * s2) * p1 + (s3 - s2) * span * m1;
}

function slopes(times, values, monotone) {
  const n = times.length;
  const secant = times.slice(1).map((t, i) => (values[i + 1] - values[i]) / (t - times[i]));
  return times.map((_, i) => {
    if (n < 2) return 0;
    if (i === 0) return monotone ? 0 : secant[0];
    if (i === n - 1) return monotone ? 0 : secant[n - 2];
    if (monotone && secant[i - 1] * secant[i] <= 0) return 0;
    const m = (values[i + 1] - values[i - 1]) / (times[i + 1] - times[i - 1]);
    // Fritsch-Carlson: a slope above three times either secant would overshoot.
    return monotone ? Math.sign(m) * Math.min(Math.abs(m), 3 * Math.abs(secant[i - 1]), 3 * Math.abs(secant[i])) : m;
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
  const placeSlopes = tracks.map((track) => slopes(times, track, false));
  const fovSlopes = slopes(times, fovs, true);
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
