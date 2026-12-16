import { Matrix4, Quaternion, Vector3 } from 'three';
import { between, lerp, lerp3, radians, turnOf, WHO } from './keys.js';
import { buildPoser } from './pose.js';

const LAB_HEAD_TOP = 1.78;
const SIDES = ['Left', 'Right'];
const TRUNK = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'];
const DRIVEN = [...TRUNK, ...SIDES.flatMap((side) => ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot'].map((part) => side + part))];
const MEASURED = [...DRIVEN, ...SIDES.flatMap((side) => [`${side}HandMiddle1`, `${side}ToeBase`])];
const GRIP_BEND = [0, 1.08, 1.52, 0.94];
const THUMB_ON_THE_FIST = [null, { ahead: 0.6, palm: 0.75, out: 0.2 }, { ahead: 0.45, palm: 0.35, out: -0.8 }, { ahead: -0.1, palm: 0, out: -1 }];
const ALONG_X = new Vector3(1, 0, 0);
const PALM = new Vector3(0, -1, 0);
const CROWN_ABOVE_THE_HEAD_JOINT = 0.16;
const STARTS = { a: { yaw: 0 }, b: { yaw: 180 } };
const ONE = new Vector3(1, 1, 1);

export function measureBody(figure, who) {
  const missing = MEASURED.filter((name) => !figure.bones[name]);
  if (missing.length) throw new Error(`stage.scene.bodies.${who} poses the figure by its bones, and this figure has no ${missing.join(', ')}`);
  const place = { ...figure.place };
  place.HeadTop_End ??= place.Head.clone().add(new Vector3(0, place.Head.y * CROWN_ABOVE_THE_HEAD_JOINT, 0));
  const grow = place.HeadTop_End.y / LAB_HEAD_TOP;
  const rest = { turn: figure.rest, place: Object.fromEntries(Object.entries(place).map(([name, at]) => [name, at.clone().divideScalar(grow)])) };
  const parents = Object.fromEntries(DRIVEN.map((name) => [name, figure.bones[name].parent?.name ?? '']));
  const curled = Object.entries(figure.bones).flatMap(([name, bone]) => {
    const finger = /^RightHand(Index|Middle|Ring|Pinky)([123])$/.exec(name);
    if (!finger) return [];
    const open = figure.local[name];
    return [{ bone, open, closed: open.clone().multiply(new Quaternion().setFromAxisAngle(ALONG_X, GRIP_BEND[finger[2]])) }];
  });
  return { grow, rest, parents, fingers: [...curled, ...foldedThumb(figure)] };
}

function foldedThumb({ bones, local, rest, place }) {
  const names = [1, 2, 3].map((n) => `RightHandThumb${n}`);
  if (names.some((name) => !bones[name])) return [];
  const ahead = place.RightHandMiddle1.clone().sub(place.RightHand).normalize();
  const out = ahead.clone().cross(PALM).normalize();
  let parent = rest.RightHand;
  return names.map((name, n) => {
    const from = Math.min(n, 1);
    const lies = place[names[from + 1]].clone().sub(place[names[from]]).normalize();
    const way = THUMB_ON_THE_FIST[n + 1];
    const wanted = new Vector3().addScaledVector(ahead, way.ahead).addScaledVector(PALM, way.palm).addScaledVector(out, way.out).normalize();
    const turned = new Quaternion().setFromUnitVectors(lies, wanted).multiply(rest[name]);
    const closed = parent.clone().invert().multiply(turned);
    parent = turned;
    return { bone: bones[name], open: local[name], closed };
  });
}

export function poseBones(figure, body, solved) {
  for (const name of figure.order) figure.bones[name].quaternion.copy(figure.local[name]);
  const local = new Quaternion();
  for (const name of DRIVEN) {
    const parent = solved.turns[body.parents[name]] ?? (name === 'Hips' ? figure.hipsParentTurn : null);
    local.copy(solved.turns[name]);
    if (parent) local.premultiply(parent.clone().invert());
    figure.bones[name].quaternion.copy(local);
  }
  for (const { bone, open, closed } of body.fingers) bone.quaternion.slerpQuaternions(open, closed, solved.grip ?? 0);
  figure.bones.Hips.position.copy(solved.joints.Hips).multiplyScalar(body.grow).applyMatrix4(figure.hipsParentInverse);
}

function readKeys(written, who, poses, standing) {
  let held = { f: 0, pose: standing, at: [0, 0, 0], yaw: STARTS[who].yaw, pitch: 0, roll: 0, hide: false, weapon: false };
  const keys = [...written].sort((one, other) => one.f - other.f);
  return keys.map((key) => {
    held = { ...held, ease: 'linear', arc: 0, ...key, pose: poses[key.pose] ?? held.pose };
    return held;
  });
}

function matrixOf(body, hips) {
  const spin = turnOf([body.pitch, 0, body.roll]);
  const pivot = hips.clone().sub(hips.clone().applyQuaternion(spin));
  const whole = new Matrix4().makeRotationY(radians(90 + body.yaw)).setPosition(...body.at);
  return whole.multiply(new Matrix4().compose(pivot, spin, ONE));
}

export function createPerformers(scene, measured) {
  const keyed = WHO.filter((who) => scene?.bodies?.[who]);
  const tracks = Object.fromEntries(keyed.map((who) => {
    const poser = buildPoser(measured[who].rest);
    const poses = Object.fromEntries(Object.entries(scene.poses ?? {}).map(([name, written]) => [name, poser.fill(written)]));
    return [who, { poser, keys: readKeys(scene.bodies[who], who, poses, poser.fill({})) }];
  }));
  const known = new Map();

  function stateAt(who, f) {
    const name = `${who} ${f}`;
    if (known.has(name)) return known.get(name);
    const { poser, keys } = tracks[who];
    const { before, after, amount } = between(keys, f);
    const at = lerp3(before.at, after.at, amount);
    at[1] += after.arc * 4 * amount * (1 - amount);
    const body = { at, yaw: lerp(before.yaw, after.yaw, amount), pitch: lerp(before.pitch, after.pitch, amount), roll: lerp(before.roll, after.roll, amount) };
    const pose = poser.blend(before.pose, after.pose, amount);
    const solved = poser.solve(pose);
    const state = { at, yaw: body.yaw, hidden: Boolean(before.hide), weapon: Boolean(before.weapon), blade: pose.blade, solved, matrix: matrixOf(body, solved.joints.Hips) };
    known.set(name, state);
    return state;
  }

  return { keyed, stateAt, has: (who) => keyed.includes(who) };
}
