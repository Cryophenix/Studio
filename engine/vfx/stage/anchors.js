import { Quaternion, Vector3 } from 'three';
import { pose } from './figure.js';
import { findBlade } from './blade.js';

const SAMPLES_PER_SECOND = 120;
const HEAD_MIDDLE_ABOVE_ITS_BONE = 0.09;
const SPEED_OVER_SECONDS = 1 / 60;
const FORWARD = new Vector3(0, 0, 1);
const STANDING = { chest: 1.3, head: 1.6, hand: 1.2, handAhead: 0.35, handAside: 0.2 };

const TARGET_NAMES = { targetChest: 'chest', targetHead: 'head', targetFeet: 'feet' };

function bodyPoints(body, groundY) {
  const at = (name) => body.bones[name].getWorldPosition(new Vector3());
  const turned = (name) => body.bones[name].getWorldQuaternion(new Quaternion()).multiply(body.rest[name].clone().invert());
  const facing = (name) => FORWARD.clone().applyQuaternion(turned(name));
  const hand = (side) => () => {
    const wrist = at(`${side}Hand`);
    const knuckle = body.bones[`${side}HandMiddle1`] ? at(`${side}HandMiddle1`) : wrist.clone().add(facing(`${side}Hand`).multiplyScalar(0.08));
    return { position: wrist.clone().lerp(knuckle, 0.5), direction: knuckle.sub(wrist).normalize() };
  };
  return {
    chest: () => ({ position: at('Spine2'), direction: facing('Spine2') }),
    head: () => ({ position: at('Head').add(new Vector3(0, HEAD_MIDDLE_ABOVE_ITS_BONE, 0).applyQuaternion(turned('Head'))), direction: facing('Head') }),
    feet: () => ({ position: at('LeftFoot').lerp(at('RightFoot'), 0.5).setY(groundY), direction: facing('Hips').setY(0).normalize() }),
    rightHand: hand('Right'),
    leftHand: hand('Left'),
  };
}

function bladePoints(body, points) {
  const hand = body.bones.RightHand;
  const blade = findBlade(hand);
  if (!blade) return { bladeTip: points.rightHand, bladeBase: points.rightHand };
  const ends = () => {
    const tip = hand.localToWorld(blade.tip.clone()), base = hand.localToWorld(blade.base.clone());
    return { tip, base, direction: tip.clone().sub(base).normalize() };
  };
  return {
    bladeTip: () => {
      const { tip, direction } = ends();
      return { position: tip, direction };
    },
    bladeBase: () => {
      const { base, direction } = ends();
      return { position: base, direction };
    },
  };
}

function standingPoints(x, facing, groundY) {
  const ahead = new Vector3(facing, 0, 0);
  const point = (height, forward = 0, aside = 0) => () => ({ position: new Vector3(x + facing * forward, groundY + height, aside), direction: ahead.clone() });
  const points = { chest: point(STANDING.chest), head: point(STANDING.head), feet: point(0), rightHand: point(STANDING.hand, STANDING.handAhead, STANDING.handAside), leftHand: point(STANDING.hand, STANDING.handAhead, -STANDING.handAside) };
  return { ...points, bladeTip: points.rightHand, bladeBase: points.rightHand };
}

export function bakeAnchors({ caster, target, clip, range, groundY, clipTimeAt }) {
  const moving = caster ? bodyPoints(caster, groundY) : standingPoints(-range / 2, 1, groundY);
  if (caster) Object.assign(moving, bladePoints(caster, moving));
  const names = Object.keys(moving);
  const seconds = caster && clip ? clip.seconds : 0;
  const count = Math.ceil(seconds * SAMPLES_PER_SECOND) + 2;
  const tracks = Object.fromEntries(names.map((name) => [name, { position: new Float32Array(count * 3), direction: new Float32Array(count * 3) }]));
  for (let n = 0; n < count; n++) {
    if (seconds) pose(clip, caster, n / SAMPLES_PER_SECOND);
    for (const name of names) {
      const { position, direction } = moving[name]();
      position.toArray(tracks[name].position, n * 3);
      direction.toArray(tracks[name].direction, n * 3);
    }
  }
  const standing = target ? bodyPoints(target, groundY) : standingPoints(range / 2, -1, groundY);
  const still = Object.fromEntries(Object.entries(TARGET_NAMES).map(([name, point]) => [name, standing[point]()]));
  const between = (values, at) => {
    const n = Math.min(count - 2, Math.floor(at));
    return new Vector3().fromArray(values, n * 3).lerp(new Vector3().fromArray(values, n * 3 + 3), at - n);
  };
  const sampleOf = (t) => Math.min(Math.max(clipTimeAt(t), 0), seconds) * SAMPLES_PER_SECOND;
  const placeOf = (name, t) => between(tracks[name].position, sampleOf(t));
  return {
    names: [...names, ...Object.keys(still)],
    at(name, t) {
      if (still[name]) return { position: still[name].position.clone(), direction: still[name].direction.clone(), speed: 0 };
      const track = tracks[name];
      if (!track) throw new Error(`no point named ${name}; there are: ${this.names.join(', ')}`);
      const speed = placeOf(name, t + SPEED_OVER_SECONDS / 2).distanceTo(placeOf(name, t - SPEED_OVER_SECONDS / 2)) / SPEED_OVER_SECONDS;
      return { position: placeOf(name, t), direction: between(track.direction, sampleOf(t)).normalize(), speed };
    },
  };
}
