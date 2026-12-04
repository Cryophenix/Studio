import { newSurface } from './surface.js';
import { sheet, turned } from './shapes.js';

const DIAMETER = 0.9;
const BASE = {
  around: 48, plinth: [1.355, 0.14],
  torus: [{ centre: 0.565, tube: 0.065, foot: 0.14 }, { centre: 0.52, tube: 0.0475, foot: 0.37 }], steps: 8,
  scotia: { from: [0.565, 0.285], to: [0.52, 0.355], hollow: 0.028, steps: 6, shadow: 0.25 },
  band: { radius: 0.54, top: 0.5, seat: 0.5 },
};

function base() {
  const marble = newSurface(), gilt = newSurface(), d = DIAMETER, { around, plinth, torus, steps, scotia, band } = BASE;
  const scaled = (profile) => profile.map(([r, h]) => [r * d, h * d]);
  const half = (plinth[0] * d) / 2, top = plinth[1] * d, corners = [[half, half], [-half, half], [-half, -half], [half, -half]];
  corners.forEach(([x, z], i) => {
    const [nx, nz] = corners[(i + 1) % 4], run = i * half * 2;
    sheet(marble, [0, top].map((h) => [{ p: [x, h, z], uv: [run, h] }, { p: [nx, h, nz], uv: [run + half * 2, h] }]), false);
  });
  sheet(marble, [[corners[2], corners[3]], [corners[1], corners[0]]].map((row) => row.map(([x, z]) => ({ p: [x, top, z], uv: [x, z] }))), false);
  const roll = ({ centre, tube, foot }) => Array.from({ length: steps + 1 }, (_, s) => {
    const a = -Math.PI / 2 + (Math.PI * s) / steps;
    return [centre + tube * Math.cos(a), foot + tube + tube * Math.sin(a)];
  });
  const hollowed = Array.from({ length: scotia.steps + 1 }, (_, s) => {
    const k = s / scotia.steps;
    return [scotia.from[0] + (scotia.to[0] - scotia.from[0]) * k - scotia.hollow * Math.sin(Math.PI * k), scotia.from[1] + (scotia.to[1] - scotia.from[1]) * k];
  });
  const lower = roll(torus[0]), upper = roll(torus[1]), crown = upper[upper.length - 1];
  for (const profile of [lower, [lower[lower.length - 1], scotia.from], [scotia.to, upper[0]], upper]) turned(marble, scaled(profile), around);
  turned(marble, scaled(hollowed), around, (k) => 1 - scotia.shadow * Math.sin(Math.PI * k));
  for (const profile of [[crown, [band.radius, crown[1]]], [[band.radius, crown[1]], [band.radius, band.top]], [[band.radius, band.top], [band.seat, band.top]]]) turned(gilt, scaled(profile), around);
  turned(marble, scaled([[band.seat, band.top], [0.001, band.top]]), around);
  return { marble, gilt };
}

export const PIECES = { COLUMN_ATTIC_BASE: base };
