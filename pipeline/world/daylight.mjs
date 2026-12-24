import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rgbOf, toLinear } from '../../engine/models/regionWords.js';
import { SUN_WAY } from '../../engine/world/sun.js';

const OWN = fileURLToPath(new URL('../../engine/scene/fx/', import.meta.url));
const FINE = 1200;
const NORMALS = 300;
const SIDE_DOWN = -0.35;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const DIGITS = 5;
const DARK = { lamp: [0, 0, 0], reach: 1, floor: 1, shiny: 0, lamps: [] };

const linear = (hex, by = 1) => rgbOf(hex).map((v) => toLinear(v / 255) * by);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mended = (values) => values.map((v) => Number(v.toPrecision(DIGITS)));
const sphere = (count) => Array.from({ length: count }, (_, k) => {
  const y = 1 - (2 * k + 1) / count, wide = Math.sqrt(1 - y * y);
  return [Math.cos(k * GOLDEN) * wide, y, Math.sin(k * GOLDEN) * wide];
});
const smooth = (t) => t * t * (3 - 2 * t);

function effect(name, folder) {
  const file = [folder, OWN].filter(Boolean).map((from) => join(from, `${name}.json`)).find((one) => existsSync(one));
  return Object.fromEntries(Object.entries(JSON.parse(readFileSync(file, 'utf8')).params).map(([key, { value }]) => [key, value]));
}

const WAVES = [() => 1, ([x]) => x, ([, y]) => y, ([, , z]) => z, ([x, y]) => x * y, ([, y, z]) => y * z, ([x, , z]) => x * z, ([x, , z]) => x * x - z * z, ([, y]) => 3 * y * y - 1];

// the light of the sky, the ground and the bounce on a surface by its normal, as the nine waves of spherical harmonics up to the second band
function aroundOf(sky, { skyColour, skyStrength, groundColour, groundStrength, sideStrength }) {
  const above = linear(skyColour, skyStrength), below = linear(groundColour, groundStrength), side = linear(groundColour, sideStrength), flat = Math.hypot(SUN_WAY[0], SUN_WAY[2]), long = Math.hypot(1, SIDE_DOWN);
  const away = [-SUN_WAY[0] / flat / long, SIDE_DOWN / long, -SUN_WAY[2] / flat / long], ways = sphere(FINE), seen = ways.map(sky), sums = WAVES.map(() => [0, 0, 0]), weights = WAVES.map(() => 0);
  for (const n of sphere(NORMALS)) {
    const sum = [0, 0, 0], lobe = Math.max(0, (dot(n, away) + 0.6) / 1.6) ** 2;
    let weight = 0;
    ways.forEach((d, k) => {
      const c = dot(n, d);
      if (c <= 0) return;
      weight += c;
      for (let a = 0; a < 3; a++) sum[a] += seen[k][a] * c;
    });
    const all = sum.map((v, a) => v / weight + (below[a] + (above[a] - below[a]) * (n[1] * 0.5 + 0.5) + side[a] * lobe) / Math.PI);
    WAVES.forEach((wave, w) => {
      const v = wave(n);
      weights[w] += v * v;
      for (let a = 0; a < 3; a++) sums[w][a] += all[a] * v;
    });
  }
  return sums.map((sum, w) => mended(sum.map((v) => v / weights[w])));
}

export async function lookOf(place, { module = null, effects = null }) {
  const sun = effect('sun', effects), own = module ? (await import(pathToFileURL(module).href)).lookOf?.(place) : null;
  const [zenith, horizon, ground, glow] = [linear(sun.zenith, sun.skyIntensity), linear(sun.horizon, sun.skyIntensity), linear(sun.ground, sun.skyIntensity), linear(sun.sunColour, sun.sunInSky * sun.skyIntensity)];
  const sky = (d) => {
    const t = d[1] >= 0 ? d[1] ** 0.55 : smooth(Math.min(1, -d[1] / 0.12)), to = d[1] >= 0 ? zenith : ground, s = Math.max(dot(d, SUN_WAY), 0), air = s ** 60 * 0.35 + s ** 6 * 0.06;
    return horizon.map((v, a) => v + (to[a] - v) * t + glow[a] * air);
  };
  return {
    exposure: sun.exposure, sun: mended(linear(sun.sunColour, sun.sunIntensity / Math.PI)), zenith: mended(zenith), horizon: mended(horizon), ground: mended(ground), glow: mended(glow), around: aroundOf(sky, effect('fill-light', effects)),
    ...DARK,
    ...(own && { lamp: mended(linear(own.lamp.colour, own.lamp.strength)), reach: own.lamp.reach, ...own.shade, lamps: own.lamps }),
  };
}
