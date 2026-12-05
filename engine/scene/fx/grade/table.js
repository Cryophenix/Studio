export const SIDE = 32;
export const ACROSS = 8;
export const DOWN = SIDE / ACROSS;

export function identityTable() {
  const width = SIDE * ACROSS, height = SIDE * DOWN, pixels = new Uint8Array(width * height * 4);
  const shade = (step) => Math.round((step * 255) / (SIDE - 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4, slice = Math.floor(y / SIDE) * ACROSS + Math.floor(x / SIDE);
      pixels.set([shade(x % SIDE), shade(y % SIDE), shade(slice), 255], at);
    }
  }
  return { width, height, pixels };
}
