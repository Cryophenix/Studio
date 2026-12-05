import { newSurface } from './surface.js';
import { box, ovolo, rectangle, roll, sweptProfile, turnedProfile } from './shapes.js';

const AROUND = 32;
const CURVE = 8;

const BOLLARD = { foot: 0.225, plinth: 0.05, torus: [0.19, 0.03], flare: 0.21, shaft: [0.16, 0.15], band: [0.69, 0.715], proud: 0.01, collar: [0.735, 0.17, 0.765], top: 0.9 };
const URN = { foot: { half: 0.26, plinth: 0.02, step: 0.05, top: 0.2, cap: 0.02, crown: 0.24 }, body: { from: [0.09, 0.43], to: [0.13, 1.0], swell: 0.15, lean: 1.35 }, top: 1.4 };

const surfaces = (...names) => Object.fromEntries(names.map((name) => [name, newSurface()]));
const curve = (steps, at) => Array.from({ length: steps + 1 }, (_, s) => at(s / steps));
const runs = (points) => points.slice(1).map((p, i) => ({ points: [points[i], p] }));

function bollard() {
  const target = surfaces('marble', 'gilt'), { foot, plinth, torus, flare, shaft, band, proud, collar, top } = BOLLARD;
  turnedProfile(target.marble, [
    { points: [[foot, 0], [foot, plinth]] },
    { points: [[foot, plinth], [torus[0], plinth]] },
    { points: roll(torus[0], plinth, torus[1], CURVE) },
    { points: curve(CURVE, (q) => [shaft[0] + (torus[0] - shaft[0]) * (1 - Math.sin((q * Math.PI) / 2)), plinth + 2 * torus[1] + (flare - plinth - 2 * torus[1]) * (1 - Math.cos((q * Math.PI) / 2))]) },
    { points: [[shaft[0], flare], [shaft[1], band[0]]] },
    { points: [[shaft[1], band[1]], [shaft[1], collar[0]]] },
    { points: [[shaft[1], collar[0]], [collar[1], collar[0]]] },
    { points: [[collar[1], collar[0]], [collar[1], collar[2]]] },
    { points: [[collar[1], collar[2]], [shaft[1] - 0.01, collar[2]]] },
    { points: curve(2 * CURVE, (q) => [(shaft[1] - 0.01) * Math.cos((q * Math.PI) / 2), collar[2] + (top - collar[2]) * Math.sin((q * Math.PI) / 2)]) },
  ], AROUND);
  turnedProfile(target.gilt, runs([[shaft[1], band[0]], [shaft[1] + proud, band[0]], [shaft[1] + proud, band[1]], [shaft[1], band[1]]]), AROUND);
  return target;
}

function urn() {
  const target = surfaces('marble', 'gilt'), { foot, body, top } = URN, { half, plinth, step, cap, crown } = foot;
  sweptProfile(target.marble, [
    { points: [[plinth, 0], [plinth, step]] },
    { points: [[plinth, step], [0, step]] },
    { points: [[0, step], [0, foot.top]] },
    { points: ovolo(0, foot.top, cap, cap, CURVE) },
    { points: [[cap, foot.top + cap], [cap, crown]] },
  ], rectangle(half, half));
  box(target.marble, [-(half + cap), crown, -(half + cap)], [half + cap, crown, half + cap], ['+y']);
  const swell = (q) => body.from[0] + (body.to[0] - body.from[0]) * q + body.swell * Math.sin(Math.PI * q ** body.lean);
  turnedProfile(target.marble, [
    { points: [[0.15, crown], [0.15, crown + 0.03]] },
    { points: curve(CURVE, (q) => [0.07 + 0.08 * (1 - Math.sin((q * Math.PI) / 2)), crown + 0.03 + 0.09 * (1 - Math.cos((q * Math.PI) / 2))]) },
    { points: [[0.07, 0.36], [0.07, 0.4]] },
  ], AROUND);
  turnedProfile(target.gilt, [{ points: roll(0.07, 0.4, 0.015, CURVE) }], AROUND);
  turnedProfile(target.marble, [
    { points: [[0.07, 0.43], [body.from[0], body.from[1]]] },
    { points: curve(2 * CURVE, (q) => [swell(q), body.from[1] + (body.to[1] - body.from[1]) * q]) },
    { points: curve(CURVE, (q) => [body.to[0] - 0.03 * Math.sin((q * Math.PI) / 2), body.to[1] + 0.07 * q]) },
  ], AROUND);
  turnedProfile(target.gilt, [
    { points: [[0.1, 1.07], [0.145, 1.07]] },
    { points: [[0.145, 1.07], [0.145, 1.1]] },
    { points: [[0.145, 1.1], [0.12, 1.1]] },
  ], AROUND);
  turnedProfile(target.marble, [
    { points: curve(CURVE, (q) => [0.04 + 0.08 * Math.cos((q * Math.PI) / 2), 1.1 + 0.14 * Math.sin((q * Math.PI) / 2)]) },
    { points: [[0.04, 1.24], [0.032, 1.268]] },
  ], AROUND);
  turnedProfile(target.gilt, [{ points: curve(CURVE, (q) => { const a = -1.1 + (Math.PI / 2 + 1.1) * q; return [0.07 * Math.cos(a), top - 0.07 + 0.07 * Math.sin(a)]; }) }], AROUND);
  return target;
}

export const PIECES = {
  BOLLARD_STONE: bollard,
  ROOF_FINIAL_URN: urn,
};
