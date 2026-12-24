export function perspective(lens, aspect, near, far) {
  const f = 1 / Math.tan((lens * Math.PI) / 360), d = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * d, -1, 0, 0, 2 * far * near * d, 0]);
}

export function times(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return out;
}

export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return a.map((v) => v / l);
};

export function looking(eye, right, up, back) {
  return new Float32Array([right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0, -dot(right, eye), -dot(up, eye), -dot(back, eye), 1]);
}

// heading clockwise from north (minus z of the page) and pitch upwards, both in radians
export function facing(heading, pitch) {
  const way = [Math.sin(heading) * Math.cos(pitch), Math.sin(pitch), -Math.cos(heading) * Math.cos(pitch)], right = [Math.cos(heading), 0, Math.sin(heading)];
  return { way, right, up: cross(right, way) };
}

export function box(half, near, far) {
  return new Float32Array([1 / half, 0, 0, 0, 0, 1 / half, 0, 0, 0, 0, -2 / (far - near), 0, 0, 0, -(far + near) / (far - near), 1]);
}

const between = (value, low, high) => Math.max(low - value, 0, value - high);
export const awayFrom = ([x, h, y], [x0, h0, y0, x1, h1, y1]) => Math.hypot(between(x, x0, x1), between(h, h0, h1), between(y, y0, y1));

export const WHOLE = [-1, -1, 1, 1];
// the four sides, turned inwards, of a part of the picture a view draws
export function sidesOf(view, [x0, y0, x1, y1] = WHOLE) {
  const row = (r) => [view[r], view[4 + r], view[8 + r], view[12 + r]], [x, y, , w] = [0, 1, 2, 3].map(row);
  return [[x, x0, 1], [x, x1, -1], [y, y0, 1], [y, y1, -1]].map(([axis, share, sign]) => {
    const plane = axis.map((v, k) => (v - share * w[k]) * sign), long = Math.hypot(plane[0], plane[1], plane[2]);
    return plane.map((v) => v / long);
  });
}
export const boxInside = (planes, box) => planes.every(([a, b, c, d]) => a * box[a > 0 ? 3 : 0] + b * box[b > 0 ? 4 : 1] + c * box[c > 0 ? 5 : 2] + d >= 0);
