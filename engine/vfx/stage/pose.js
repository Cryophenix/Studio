import { MathUtils, Quaternion, Vector3 } from 'three';
import { ELBOWS, KNEES, lerp, lerp3, smooth, turnOf } from './keys.js';
import { boneTurn, restFrame, solveLimb } from './limb.js';

const HAND_HANGS = { out: 0.05, down: 0.975, front: 0.03 };
const LOWEST_HANGING_HAND = 0.03;
const LIES_FLAT_BELOW = 0.05;
const FOLLOWS_THE_LIMB_ABOVE = 0.3;
const SPINE_SHARES = { Spine: 1 / 3, Spine1: 2 / 3, Spine2: 1 };
const NECK_SHARE = 0.5;
const SPARE_ELBOWS = [ELBOWS.back, ELBOWS.down];
const SPARE_KNEES = [KNEES.front, [0, 1, 0]];

export const LIMBS = {
  handL: { bones: ['LeftArm', 'LeftForeArm', 'LeftHand'], tip: 'LeftHandMiddle1', side: 1, arm: true },
  handR: { bones: ['RightArm', 'RightForeArm', 'RightHand'], tip: 'RightHandMiddle1', side: -1, arm: true },
  footL: { bones: ['LeftUpLeg', 'LeftLeg', 'LeftFoot'], tip: 'LeftToeBase', side: 1, arm: false },
  footR: { bones: ['RightUpLeg', 'RightLeg', 'RightFoot'], tip: 'RightToeBase', side: -1, arm: false },
};

const LIMB_NAMES = Object.keys(LIMBS);
const TURNS = ['pitch', 'yaw', 'roll'];
const vector = (list) => new Vector3(...list);
const angles = (part) => TURNS.map((name) => part[name]);
const scaled = (part, share) => TURNS.map((name) => part[name] * share);

export function buildPoser(rest) {
  const pole = { arm: vector(ELBOWS.back), leg: vector(KNEES.front) };
  const limbs = Object.fromEntries(LIMB_NAMES.map((name) => {
    const { bones, tip, side, arm } = LIMBS[name];
    const [root, joint, end] = bones.map((bone) => rest.place[bone]);
    const restPole = arm ? pole.arm : pole.leg;
    const outward = end.clone().sub(root).normalize();
    const palm = new Vector3(0, -1, 0);
    return [name, {
      bones, side, arm,
      upper: root.distanceTo(joint),
      lower: joint.distanceTo(end),
      restUpper: restFrame(root, joint, restPole),
      restLower: restFrame(joint, end, restPole),
      toTip: rest.place[tip].clone().sub(end),
      handFlat: turnOf([0, -90 * side, 0]),
      wristAxes: { twist: outward, sideways: palm, bend: new Vector3().crossVectors(outward, palm) },
    }];
  }));
  const offset = (child, parent) => rest.place[child].clone().sub(rest.place[parent]);
  const ankleHeight = rest.place.LeftFoot.y;
  const standing = {
    hips: { height: rest.place.Hips.y, forward: 0, side: 0, pitch: 0, yaw: 0, roll: 0 },
    spine: { pitch: 0, yaw: 0, roll: 0 },
    head: { pitch: 0, yaw: 0, roll: 0 },
  };

  function trunk(pose) {
    const lean = {}, joints = {};
    lean.Hips = turnOf(angles(pose.hips));
    joints.Hips = new Vector3(pose.hips.side, pose.hips.height, pose.hips.forward);
    let parent = 'Hips';
    for (const [bone, share] of Object.entries(SPINE_SHARES)) {
      lean[bone] = lean.Hips.clone().multiply(turnOf(scaled(pose.spine, share)));
      joints[bone] = offset(bone, parent).applyQuaternion(lean[parent]).add(joints[parent]);
      parent = bone;
    }
    lean.Neck = lean.Spine2.clone().multiply(turnOf(scaled(pose.head, NECK_SHARE)));
    lean.Head = lean.Spine2.clone().multiply(turnOf(angles(pose.head)));
    joints.Neck = offset('Neck', 'Spine2').applyQuaternion(lean.Spine2).add(joints.Spine2);
    joints.Head = offset('Head', 'Neck').applyQuaternion(lean.Neck).add(joints.Neck);
    for (const side of ['Left', 'Right']) {
      lean[`${side}Shoulder`] = lean.Spine2;
      joints[`${side}Shoulder`] = offset(`${side}Shoulder`, 'Spine2').applyQuaternion(lean.Spine2).add(joints.Spine2);
      joints[`${side}Arm`] = offset(`${side}Arm`, `${side}Shoulder`).applyQuaternion(lean.Spine2).add(joints[`${side}Shoulder`]);
      joints[`${side}UpLeg`] = offset(`${side}UpLeg`, 'Hips').applyQuaternion(lean.Hips).add(joints.Hips);
    }
    return { lean, joints };
  }

  function placeLeftOut(name, joints) {
    const limb = limbs[name];
    const root = joints[limb.bones[0]];
    if (!limb.arm) return [root.x, 0, root.z];
    const reach = limb.upper + limb.lower;
    return [root.x + limb.side * HAND_HANGS.out, Math.max(root.y - reach * HAND_HANGS.down, LOWEST_HANGING_HAND), root.z + HAND_HANGS.front];
  }

  function hintOf(name, written) {
    const limb = limbs[name];
    const [x, y, z] = limb.arm ? ELBOWS[written.elbow] ?? ELBOWS.down : KNEES[written.knee] ?? KNEES.front;
    return [x * limb.side, y, z];
  }

  function fill(written = {}) {
    const pose = {};
    for (const part of Object.keys(standing)) pose[part] = { ...standing[part], ...written[part] };
    const { joints } = trunk(pose);
    for (const name of LIMB_NAMES) {
      const limb = written[name] ?? {};
      pose[name] = { at: limb.at ?? placeLeftOut(name, joints), hint: hintOf(name, limb), turn: limb.turn ?? [0, 0, 0] };
    }
    pose.grip = written.handR?.grip;
    pose.blade = written.blade?.aim ?? null;
    return pose;
  }

  function blend(from, to, amount) {
    if (amount <= 0 || from === to) return from;
    if (amount >= 1) return to;
    const pose = {};
    for (const part of Object.keys(standing)) {
      pose[part] = {};
      for (const name of Object.keys(standing[part])) pose[part][name] = lerp(from[part][name], to[part][name], amount);
    }
    for (const name of LIMB_NAMES) pose[name] = { at: lerp3(from[name].at, to[name].at, amount), hint: lerp3(from[name].hint, to[name].hint, amount), turn: lerp3(from[name].turn, to[name].turn, amount) };
    if (from.grip != null || to.grip != null) pose.grip = lerp(from.grip ?? 0, to.grip ?? 0, amount);
    pose.blade = from.blade || to.blade ? { from: from.blade, to: to.blade, amount } : null;
    return pose;
  }

  function hintsOf(limb, written, heading) {
    const spares = limb.arm ? SPARE_ELBOWS : SPARE_KNEES;
    return [written, ...spares].map((hint) => vector(hint).applyQuaternion(heading)).filter((hint) => hint.lengthSq() > 1e-8).map((hint) => hint.normalize());
  }

  function wristTurn(limb, [pitch, yaw, roll]) {
    const about = (axis, degrees) => new Quaternion().setFromAxisAngle(axis, MathUtils.degToRad(degrees));
    return about(limb.wristAxes.twist, roll).multiply(about(limb.wristAxes.sideways, yaw * limb.side)).multiply(about(limb.wristAxes.bend, pitch));
  }

  function solve(pose) {
    const { lean, joints } = trunk(pose);
    const turns = {}, tips = {};
    for (const [bone, turn] of Object.entries(lean)) turns[bone] = turn.clone().multiply(rest.turn[bone]);
    const headings = { arm: turnOf([0, pose.hips.yaw + pose.spine.yaw, 0]), leg: turnOf([0, pose.hips.yaw, 0]) };
    for (const name of LIMB_NAMES) {
      const limb = limbs[name];
      const [upperBone, lowerBone, endBone] = limb.bones;
      const own = limb.arm ? wristTurn(limb, pose[name].turn) : turnOf(pose[name].turn);
      const place = vector(pose[name].at);
      if (!limb.arm) place.add(new Vector3(0, ankleHeight, 0).applyQuaternion(own));
      const root = joints[upperBone];
      const solved = solveLimb({ root, place, upper: limb.upper, lower: limb.lower, hints: hintsOf(limb, pose[name].hint, limb.arm ? headings.arm : headings.leg) });
      const upper = boneTurn(root, solved.joint, solved.pole, limb.restUpper);
      const lower = boneTurn(solved.joint, solved.end, solved.pole, limb.restLower);
      const kneeAhead = new Vector3(solved.pole.x, 0, solved.pole.z);
      const footFlat = kneeAhead.lengthSq() > 1e-6 ? new Quaternion().setFromUnitVectors(pole.leg, kneeAhead.normalize()) : headings.leg.clone();
      const flat = limb.arm ? headings.arm.clone().multiply(limb.handFlat) : footFlat;
      const end = flat.slerp(lower, smooth(LIES_FLAT_BELOW, FOLLOWS_THE_LIMB_ABOVE, pose[name].at[1])).multiply(own);
      joints[lowerBone] = solved.joint;
      joints[endBone] = solved.end;
      turns[upperBone] = upper.multiply(rest.turn[upperBone]);
      turns[lowerBone] = lower.multiply(rest.turn[lowerBone]);
      tips[name] = limb.arm ? limb.toTip.clone().applyQuaternion(end).add(solved.end) : solved.end;
      turns[endBone] = end.multiply(rest.turn[endBone]);
    }
    const crown = offset('HeadTop_End', 'Head').applyQuaternion(lean.Head);
    return { turns, joints, grip: pose.grip, points: { head: joints.Head.clone().addScaledVector(crown, 0.5), chest: joints.Spine2, hips: joints.Hips, ...tips } };
  }

  return { fill, blend, solve };
}
