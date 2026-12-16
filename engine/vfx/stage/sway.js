import { Quaternion, Vector3 } from 'three';
import { smooth } from './keys.js';

const PROFILES = [
  { pattern: /^coat_/, delay: 5, swing: 0.41, gravity: 0.32 },
  { pattern: /^hair_lock_/, delay: 4, swing: 0.27, gravity: 0.14 },
  { pattern: /^hair_ponytail_/, delay: 6, swing: 0.85, gravity: 0.2 },
  { pattern: /^braid_/, delay: 5, swing: 0.61, gravity: 0.28 },
  { pattern: /^fox_tail_/, delay: 8, swing: 0.91, gravity: 0.19, twitch: 0.23 },
  { pattern: /^tail_/, delay: 7, swing: 0.84, gravity: 0.23, twitch: 0.15 },
];
const ANCHORS = ['Hips', 'Head'];
const CARRIED_BY_MOVING = 1.7;
const CARRIED_BY_TURNING = 0.55;
const TWITCH_PER_FRAME = 0.058;
const TWITCH_TRAVELS = 9;
const TWITCH_SIDEWAYS = -0.54;
const STILL_FROM = 0.02;
const STILL_TO = 0.44;
const STILL_OVER_FRAMES = 6;

function chainsOf({ bones, local }) {
  const chains = [];
  for (const [name, root] of Object.entries(bones)) {
    if (!name.endsWith('_1') || !ANCHORS.includes(root.parent?.name)) continue;
    const profile = PROFILES.find(({ pattern }) => pattern.test(name));
    if (!profile) continue;
    const { delay, swing, gravity, twitch = 0 } = profile;
    const joints = [];
    const rest = new Quaternion();
    let bone = root;
    while (bone) {
      const end = bone.children.find((child) => child.isBone);
      if (!end || end.position.lengthSq() < 1e-10) break;
      rest.multiply(local[bone.name]);
      joints.push({ bone, rest: rest.clone(), axis: end.position.clone().normalize().applyQuaternion(rest) });
      bone = end;
    }
    for (const [i, joint] of joints.entries()) {
      const depth = (i + 1) / joints.length;
      const span = Math.round(delay * (0.45 + depth));
      joint.samples = [[Math.ceil(span / 2), 0.58], [span, 0.55], [2 * span, -0.17]];
      joint.response = swing * (0.7 + depth);
      joint.wave = twitch * depth;
    }
    if (joints.length) chains.push({ anchor: root.parent.name, joints, swing, gravity });
  }
  return chains;
}

export function createSway(figure, scale, cuts, stateAt) {
  const chains = chainsOf(figure);
  if (!chains.length) return null;
  const anchors = new Map();

  function at(f) {
    if (anchors.has(f)) return anchors.get(f);
    const { solved, matrix } = stateAt(f);
    const frame = Object.fromEntries(ANCHORS.map((name) => [name, {
      position: solved.joints[name].clone().multiplyScalar(scale).applyMatrix4(matrix),
      turn: new Quaternion().setFromRotationMatrix(matrix).multiply(solved.turns[name]),
    }]));
    anchors.set(f, frame);
    return frame;
  }

  const parent = new Quaternion(), world = new Quaternion(), inverse = new Quaternion();
  const axis = new Vector3(), lag = new Vector3(), delta = new Vector3(), target = new Vector3();

  return (f) => {
    const start = cuts.findLast((cut) => cut <= f) ?? 0;
    for (const { anchor, joints, swing, gravity } of chains) {
      const now = at(f)[anchor];
      parent.copy(now.turn);
      for (const joint of joints) {
        axis.copy(joint.axis).applyQuaternion(now.turn);
        lag.set(0, -gravity, 0);
        if (joint.wave) {
          const phase = f * TWITCH_PER_FRAME - joint.wave * TWITCH_TRAVELS;
          const still = 1 - smooth(STILL_FROM, STILL_TO, now.position.distanceTo(at(Math.max(start, f - STILL_OVER_FRAMES))[anchor].position));
          delta.set(Math.sin(phase), 0, TWITCH_SIDEWAYS * Math.cos(phase * 2)).applyQuaternion(now.turn);
          lag.addScaledVector(delta, joint.wave * still);
        }
        for (const [age, weight] of joint.samples) {
          const past = at(Math.max(start, f - age))[anchor];
          delta.subVectors(past.position, now.position).multiplyScalar(CARRIED_BY_MOVING).clampLength(0, 1);
          delta.add(target.copy(joint.axis).applyQuaternion(past.turn).sub(axis).multiplyScalar(CARRIED_BY_TURNING));
          lag.addScaledVector(delta, weight);
        }
        lag.addScaledVector(axis, -lag.dot(axis)).multiplyScalar(joint.response).clampLength(0, swing * 1.5);
        target.copy(axis).add(lag).normalize();
        world.setFromUnitVectors(axis, target).multiply(now.turn).multiply(joint.rest);
        joint.bone.quaternion.copy(inverse.copy(parent).invert().multiply(world));
        parent.copy(world);
      }
    }
  };
}
