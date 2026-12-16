import { Quaternion, Vector3 } from 'three';
import { pose } from './figure.js';

const SAMPLES_PER_SECOND = 120;
const HEAD_MIDDLE_ABOVE_ITS_BONE = 0.09;
const SPEED_OVER_SECONDS = 1 / 60;
const FORWARD = new Vector3(0, 0, 1);
const STANDING = { chest: 1.3, head: 1.6, hand: 1.2, handAhead: 0.35, handAside: 0.2 };

const TARGET_NAMES = { targetChest: 'chest', targetHead: 'head', targetFeet: 'feet' };

export function bodyPoints(body, groundY) {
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

function bladePoints(body, points, held) {
  if (!held.ends()) return { bladeTip: points.rightHand, bladeBase: points.rightHand };
  const along = (which) => () => {
    const { tip, base } = held.ends();
    return { position: which === 'tip' ? tip : base, direction: tip.clone().sub(base).normalize() };
  };
  return { bladeTip: along('tip'), bladeBase: along('base') };
}

function standingPoints(x, facing, groundY) {
  const ahead = new Vector3(facing, 0, 0);
  const point = (height, forward = 0, aside = 0) => () => ({ position: new Vector3(x + facing * forward, groundY + height, aside), direction: ahead.clone() });
  const points = { chest: point(STANDING.chest), head: point(STANDING.head), feet: point(0), rightHand: point(STANDING.hand, STANDING.handAhead, STANDING.handAside), leftHand: point(STANDING.hand, STANDING.handAhead, -STANDING.handAside) };
  return { ...points, bladeTip: points.rightHand, bladeBase: points.rightHand };
}

function record(moving, seconds, pointsAt) {
  const names = Object.keys(moving);
  const count = Math.ceil(seconds * SAMPLES_PER_SECOND) + 2;
  const tracks = Object.fromEntries(names.map((name) => [name, { position: new Float32Array(count * 3), direction: new Float32Array(count * 3) }]));
  for (let n = 0; n < count; n++) {
    const moved = pointsAt ? pointsAt(n / SAMPLES_PER_SECOND) : null;
    for (const name of names) {
      const { position, direction } = moved?.[name] ?? moving[name]();
      position.toArray(tracks[name].position, n * 3);
      direction.toArray(tracks[name].direction, n * 3);
    }
  }
  return { names, count, tracks };
}

function anchorsOf({ names, count, tracks }, sampleOf, still = {}) {
  const between = (values, at) => {
    const n = Math.min(count - 2, Math.floor(at));
    return new Vector3().fromArray(values, n * 3).lerp(new Vector3().fromArray(values, n * 3 + 3), at - n);
  };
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

const armedPoints = (body, groundY, held) => {
  const points = bodyPoints(body, groundY);
  Object.assign(points, held ? bladePoints(body, points, held) : { bladeTip: points.rightHand, bladeBase: points.rightHand });
  return points;
};

export function bakeAnchors({ caster, target, clip, range, groundY, clipTimeAt, held = null }) {
  const moving = caster ? armedPoints(caster, groundY, held) : standingPoints(-range / 2, 1, groundY);
  const seconds = caster && clip ? clip.seconds : 0;
  const recorded = record(moving, seconds, seconds ? (at) => void pose(clip, caster, at) : null);
  const standing = target ? bodyPoints(target, groundY) : standingPoints(range / 2, -1, groundY);
  const still = Object.fromEntries(Object.entries(TARGET_NAMES).map(([name, point]) => [name, standing[point]()]));
  return anchorsOf(recorded, (t) => Math.min(Math.max(clipTimeAt(t), 0), seconds) * SAMPLES_PER_SECOND, still);
}

export function bakePerformance({ caster, target, range, groundY, seconds, perform, held = null, targetMoves = false }) {
  const moving = caster ? armedPoints(caster, groundY, held) : standingPoints(-range / 2, 1, groundY);
  const standing = target ? bodyPoints(target, groundY) : standingPoints(range / 2, -1, groundY);
  const still = {};
  for (const [name, point] of Object.entries(TARGET_NAMES)) {
    if (targetMoves) moving[name] = standing[point];
    else still[name] = standing[point]();
  }
  return anchorsOf(record(moving, seconds, perform), (t) => Math.min(Math.max(t, 0), seconds) * SAMPLES_PER_SECOND, still);
}
