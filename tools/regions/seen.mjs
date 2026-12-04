const BORDER = 8;
const BACKGROUND_DISTANCE = 26;
const SIDE_ROWS = 40;
const SHADOW = { chroma: 14, darkest: 0.35, below: 0.6, reach: 3, smooth: 4, halo: 24 };
const SEARCH_GRID = 128;
const FINE_GRID = 256;
const YAWS = { from: -90, to: 90, step: 10 };
const PITCHES = [0, 10, 20, 30];
const PITCH_REACH = [-5, 45];
const EDGE_PIXELS = 2;
const RAD = Math.PI / 180;

function smoothness(pixels, width, height) {
  const sum = new Float64Array((width + 1) * (height + 1)), squares = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4, v = 0.3 * pixels[o] + 0.59 * pixels[o + 1] + 0.11 * pixels[o + 2], at = (y + 1) * (width + 1) + x + 1;
      sum[at] = v + sum[at - 1] + sum[at - width - 1] - sum[at - width - 2];
      squares[at] = v * v + squares[at - 1] + squares[at - width - 1] - squares[at - width - 2];
    }
  }
  const r = SHADOW.reach;
  return (x, y) => {
    const x0 = Math.max(0, x - r), x1 = Math.min(width, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(height, y + r + 1), n = (x1 - x0) * (y1 - y0);
    const box = (table) => table[y1 * (width + 1) + x1] - table[y0 * (width + 1) + x1] - table[y1 * (width + 1) + x0] + table[y0 * (width + 1) + x0];
    const mean = box(sum) / n;
    return Math.sqrt(Math.max(0, box(squares) / n - mean * mean));
  };
}

export function foreground({ width, height, pixels }) {
  const mask = new Uint8Array(width * height), shadowy = new Uint8Array(width * height), greyish = new Uint8Array(width * height);
  const edge = (y, x) => [0, 1, 2].map((k) => { let v = 0; for (let i = 0; i < BORDER; i++) v += pixels[(y * width + (x ? width - 1 - i : i)) * 4 + k] / BORDER; return v; });
  const sides = [0, 1].map((side) => {
    const seen = Array.from({ length: height }, (_, y) => edge(y, side));
    return seen.map((colour, y) => {
      const near = seen.slice(Math.max(0, y - SIDE_ROWS), y + SIDE_ROWS + 1);
      const usual = [0, 1, 2].map((k) => near.map((c) => c[k]).sort((a, b) => a - b)[near.length >> 1]);
      return Math.hypot(...colour.map((v, k) => v - usual[k])) > BACKGROUND_DISTANCE ? usual : colour;
    });
  });
  for (let y = 0; y < height; y++) {
    const left = sides[0][y], right = sides[1][y];
    for (let x = 0; x < width; x++) {
      const s = x / (width - 1), o = (y * width + x) * 4, p = y * width + x;
      const ground = [0, 1, 2].map((k) => left[k] * (1 - s) + right[k] * s), seen = [0, 1, 2].map((k) => pixels[o + k]);
      mask[p] = Math.hypot(...seen.map((v, k) => v - ground[k])) > BACKGROUND_DISTANCE ? 1 : 0;
      shadowy[p] = Math.max(...seen) - Math.min(...seen) < SHADOW.chroma && seen[1] < ground[1] && seen[1] > ground[1] * SHADOW.darkest ? 1 : 0;
      greyish[p] = Math.max(...seen) - Math.min(...seen) < SHADOW.chroma && Math.hypot(...seen.map((v, k) => v - ground[k])) < 2 * BACKGROUND_DISTANCE ? 1 : 0;
    }
  }
  const { y0, y1 } = boundsOf(mask, width, height), floor = y0 + SHADOW.below * (y1 - y0), spread = smoothness(pixels, width, height);
  for (let y = Math.ceil(floor); y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (mask[p] && shadowy[p] && spread(x, y) < SHADOW.smooth) mask[p] = 0;
    }
  }
  const outline = largestPieces(filled(mask, width, height), width, height), rim = nearEdge(outline, width, height, SHADOW.halo);
  return { outline, solid: Uint8Array.from(mask, (v, p) => v & outline[p] & (rim[p] & greyish[p] ? 0 : 1)) };
}

function nearEdge(inside, width, height, reach) {
  const far = new Float32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = y * width + x;
    far[p] = inside[p] ? Math.min(y > 0 ? far[p - width] : 0, x > 0 ? far[p - 1] : 0) + 1 : 0;
  }
  for (let y = height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--) {
    const p = y * width + x;
    if (inside[p]) far[p] = Math.min(far[p], Math.min(y < height - 1 ? far[p + width] : 0, x < width - 1 ? far[p + 1] : 0) + 1);
  }
  return Uint8Array.from(far, (d) => (d > 0 && d <= reach ? 1 : 0));
}

function filled(mask, width, height) {
  const outside = new Uint8Array(width * height), stack = [];
  for (let x = 0; x < width; x++) stack.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y++) stack.push(y * width, y * width + width - 1);
  while (stack.length) {
    const p = stack.pop();
    if (outside[p] || mask[p]) continue;
    outside[p] = 1;
    const x = p % width, y = (p - x) / width;
    if (x > 0) stack.push(p - 1);
    if (x < width - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - width);
    if (y < height - 1) stack.push(p + width);
  }
  return Uint8Array.from(outside, (v) => 1 - v);
}

function largestPieces(mask, width, height) {
  const label = new Int32Array(width * height).fill(-1), sizes = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || label[start] >= 0) continue;
    const id = sizes.length, stack = [start];
    label[start] = id;
    let size = 0;
    while (stack.length) {
      const p = stack.pop();
      size++;
      const x = p % width, y = (p - x) / width;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, q = ny * width + nx;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || !mask[q] || label[q] >= 0) continue;
        label[q] = id;
        stack.push(q);
      }
    }
    sizes.push(size);
  }
  const biggest = Math.max(0, ...sizes), kept = sizes.map((size) => size >= biggest * 0.02);
  return Uint8Array.from(label, (id) => (id >= 0 && kept[id] ? 1 : 0));
}

export function viewBasis(yaw, pitch) {
  const y = yaw * RAD, p = pitch * RAD;
  const toward = [Math.cos(p) * Math.sin(y), Math.sin(p), Math.cos(p) * Math.cos(y)];
  const right = [Math.cos(y), 0, -Math.sin(y)];
  const up = [toward[1] * right[2] - toward[2] * right[1], toward[2] * right[0] - toward[0] * right[2], toward[0] * right[1] - toward[1] * right[0]];
  return { toward, right, up };
}

function projected(position, { yaw, pitch }) {
  const { toward, right, up } = viewBasis(yaw, pitch), n = position.length / 3, out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = position[3 * i], y = position[3 * i + 1], z = position[3 * i + 2];
    out[3 * i] = x * right[0] + y * right[1] + z * right[2];
    out[3 * i + 1] = x * up[0] + y * up[1] + z * up[2];
    out[3 * i + 2] = x * toward[0] + y * toward[1] + z * toward[2];
  }
  return out;
}

export function raster(width, height, corners, triangles, visit) {
  const depth = new Float32Array(width * height).fill(-Infinity), owner = new Int32Array(width * height).fill(-1);
  for (let t = 0; t < triangles.length / 3; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => triangles[3 * t + k] * 3);
    const ax = corners[a], ay = corners[a + 1], bx = corners[b], by = corners[b + 1], cx = corners[c], cy = corners[c + 1];
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-12) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(width - 1, Math.ceil(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(height - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
        const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * corners[a + 2] + w1 * corners[b + 2] + w2 * corners[c + 2], p = y * width + x;
        if (z <= depth[p]) continue;
        depth[p] = z;
        owner[p] = t;
      }
    }
  }
  if (visit) for (let p = 0; p < owner.length; p++) if (owner[p] >= 0) visit(p, owner[p]);
  return owner;
}

function boundsOf(mask, width, height) {
  let x0 = width, x1 = -1, y0 = height, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!mask[y * width + x]) continue;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return { x0, x1: x1 + 1, y0, y1: y1 + 1 };
}

function shrunk(mask, width, height, grid) {
  const out = new Uint8Array(grid * grid), sums = new Float32Array(grid * grid), k = grid / width;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) sums[Math.floor(y * k) * grid + Math.floor(x * k)] += mask[y * width + x];
  const per = (width / grid) * (height / grid);
  for (let i = 0; i < out.length; i++) out[i] = sums[i] >= per / 2 ? 1 : 0;
  return out;
}

export function screenOf(position, camera, size) {
  const view = projected(position, camera), k = size / camera.width;
  for (let i = 0; i < view.length; i += 3) {
    view[i] = (camera.cx + camera.scale * view[i]) * k;
    view[i + 1] = (camera.cy - camera.scale * view[i + 1]) * k;
  }
  return view;
}

function overlap(position, triangles, camera, target, grid) {
  const owner = raster(grid, grid, screenOf(position, camera, grid), triangles);
  let both = 0, either = 0;
  for (let i = 0; i < owner.length; i++) {
    const a = owner[i] >= 0, b = target[i] === 1;
    if (a && b) both++;
    if (a || b) either++;
  }
  return either ? both / either : 0;
}

function framed(position, pose, bounds) {
  const view = projected(position, pose);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < view.length; i += 3) {
    u0 = Math.min(u0, view[i]); u1 = Math.max(u1, view[i]);
    v0 = Math.min(v0, view[i + 1]); v1 = Math.max(v1, view[i + 1]);
  }
  const scale = (bounds.y1 - bounds.y0) / Math.max(v1 - v0, 1e-9);
  return { ...pose, scale, cx: (bounds.x0 + bounds.x1) / 2 - (scale * (u0 + u1)) / 2, cy: (bounds.y0 + bounds.y1) / 2 + (scale * (v0 + v1)) / 2 };
}

export function matchView(position, triangles, image, mask) {
  const { width, height } = image, bounds = boundsOf(mask, width, height);
  const coarse = shrunk(mask, width, height, SEARCH_GRID), fine = shrunk(mask, width, height, FINE_GRID);
  const at = (pose, grid, target) => {
    const camera = { ...framed(position, pose, bounds), width };
    return { camera, iou: overlap(position, triangles, camera, target, grid) };
  };
  let best = null;
  for (let yaw = YAWS.from; yaw < YAWS.to; yaw += YAWS.step) {
    for (const pitch of PITCHES) {
      const tried = at({ yaw, pitch }, SEARCH_GRID, coarse);
      if (!best || tried.iou > best.iou) best = tried;
    }
  }
  const mirrored = at({ yaw: best.camera.yaw + 180, pitch: best.camera.pitch }, SEARCH_GRID, coarse);
  best = at({ yaw: best.camera.yaw, pitch: best.camera.pitch }, FINE_GRID, fine);
  for (const step of [4, 2, 1]) {
    for (let better = true; better;) {
      better = false;
      for (const [dy, dp] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
        const pitch = best.camera.pitch + dp;
        if (pitch < PITCH_REACH[0] || pitch > PITCH_REACH[1]) continue;
        const tried = at({ yaw: best.camera.yaw + dy, pitch }, FINE_GRID, fine);
        if (tried.iou > best.iou + 1e-4) { best = tried; better = true; }
      }
    }
  }
  const nudged = (camera, change) => ({ camera: { ...camera, ...change }, iou: overlap(position, triangles, { ...camera, ...change }, fine, FINE_GRID) });
  for (const share of [0.04, 0.02, 0.01, 0.005]) {
    for (let better = true; better;) {
      better = false;
      const { camera } = best, reach = share * width;
      for (const change of [{ scale: camera.scale * (1 + share) }, { scale: camera.scale * (1 - share) }, { cx: camera.cx + reach }, { cx: camera.cx - reach }, { cy: camera.cy + reach }, { cy: camera.cy - reach }]) {
        const tried = nudged(camera, change);
        if (tried.iou > best.iou + 1e-4) { best = tried; better = true; }
      }
    }
  }
  return { ...best, mirroredIou: mirrored.iou };
}

export function samplesOf(position, triangles, image, solid, camera, normal) {
  const { width, height, pixels } = image;
  const owner = raster(width, height, screenOf(position, camera, width), triangles);
  const { toward } = viewBasis(camera.yaw, camera.pitch);
  const triangle = [], rgb = [], weight = [], pixel = [];
  for (let y = EDGE_PIXELS; y < height - EDGE_PIXELS; y++) {
    for (let x = EDGE_PIXELS; x < width - EDGE_PIXELS; x++) {
      const p = y * width + x, t = owner[p];
      if (t < 0 || !solid[p]) continue;
      let inside = true;
      for (let dy = -EDGE_PIXELS; dy <= EDGE_PIXELS && inside; dy++) {
        for (let dx = -EDGE_PIXELS; dx <= EDGE_PIXELS; dx++) {
          const q = p + dy * width + dx;
          if (owner[q] < 0 || !solid[q]) { inside = false; break; }
        }
      }
      if (!inside) continue;
      triangle.push(t);
      rgb.push(pixels[p * 4], pixels[p * 4 + 1], pixels[p * 4 + 2]);
      weight.push(Math.abs(normal[3 * t] * toward[0] + normal[3 * t + 1] * toward[1] + normal[3 * t + 2] * toward[2]));
      pixel.push(p);
    }
  }
  return { triangle: Int32Array.from(triangle), rgb: Uint8Array.from(rgb), weight: Float32Array.from(weight), pixel: Int32Array.from(pixel), width, height };
}
