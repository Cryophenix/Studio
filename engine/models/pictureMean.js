const LEVELS = 256;
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

export function pictureMean(pixels, linear) {
  const counts = [0, 1, 2].map(() => new Float64Array(LEVELS));
  for (let i = 0; i < pixels.length; i += 4) for (let k = 0; k < 3; k++) counts[k][pixels[i + k]]++;
  return counts.map((count) => count.reduce((sum, n, level) => sum + n * (linear ? toLinear(level / (LEVELS - 1)) : level / (LEVELS - 1)), 0) / (pixels.length / 4));
}
