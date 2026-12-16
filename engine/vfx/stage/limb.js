import { Matrix4, Quaternion, Vector3 } from 'three';
import { clamp } from './keys.js';

const STRAIGHTEST = 0.999;
const WEAK_HINT = 0.35;

function across(along, hints) {
  const pole = new Vector3();
  for (const hint of hints) {
    const flat = hint.clone().addScaledVector(along, -hint.dot(along));
    pole.addScaledVector(flat, clamp(1 - pole.length() / WEAK_HINT, 0, 1));
  }
  return pole.normalize();
}

export function solveLimb({ root, place, upper, lower, hints }) {
  const toward = place.clone().sub(root);
  const far = toward.length();
  const span = clamp(far, Math.abs(upper - lower) + 1e-4, (upper + lower) * STRAIGHTEST);
  const along = far > 1e-6 ? toward.divideScalar(far) : new Vector3(0, -1, 0);
  const pole = across(along, hints);
  // law of cosines: how far along the line from the root the joint sits, and how far off it
  const foot = (upper * upper - lower * lower + span * span) / (2 * span);
  const off = Math.sqrt(Math.max(upper * upper - foot * foot, 0));
  const joint = root.clone().addScaledVector(along, foot).addScaledVector(pole, off);
  return { joint, end: root.clone().addScaledVector(along, span), pole };
}

function frame(along, pole) {
  const side = new Vector3().crossVectors(along, pole).normalize();
  const up = new Vector3().crossVectors(side, along);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(along, up, side));
}

export function boneTurn(from, to, pole, rest) {
  return frame(to.clone().sub(from).normalize(), pole).multiply(rest.clone().invert());
}

export function restFrame(from, to, pole) {
  return frame(to.clone().sub(from).normalize(), pole);
}
