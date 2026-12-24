export const NOISE_SIZE = 256;

export function* noiseOf(seed) {
  const size = NOISE_SIZE, cells = 16;
  let s = (seed * 2654435761) >>> 0 || 1;
  const random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const angles = Array.from({ length: 4 }, () => Float32Array.from({ length: cells * cells }, () => random() * Math.PI * 2));
  const cosines = angles.map((list) => Float64Array.from(list, Math.cos)), sines = angles.map((list) => Float64Array.from(list, Math.sin));
  const data = new Uint8Array(size * size * 4);
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  for (let y = 0; y < size; y++) {
    yield;
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, fy = (y / size) * cells, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
      for (let c = 0; c < 4; c++) {
        const cos = cosines[c], sin = sines[c];
        const dot = (i, j) => {
          const k = ((iy + j) % cells) * cells + ((ix + i) % cells);
          return cos[k] * (tx - i) + sin[k] * (ty - j);
        };
        const u = fade(tx), v = fade(ty);
        const value = (dot(0, 0) * (1 - u) + dot(1, 0) * u) * (1 - v) + (dot(0, 1) * (1 - u) + dot(1, 1) * u) * v;
        data[(y * size + x) * 4 + c] = Math.max(0, Math.min(255, Math.round((value * 0.75 + 0.5) * 255)));
      }
    }
  }
  return data;
}
