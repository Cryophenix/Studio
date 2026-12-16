import { Matrix4, Vector3 } from 'three';
import { bodyPoints } from './anchors.js';
import { createPerformers, measureBody, poseBones } from './bodies.js';
import { FPS, WHO, frameOf, radians } from './keys.js';
import { cameraAt, coverAt, readShots } from './shots.js';
import { createSway } from './sway.js';

const STAND_IN_HEIGHT = 1.2;
const FEET_POINTS = { a: 'feet', b: 'targetFeet' };
const HIPS_AND_FEET = { hips: 'Hips', footL: 'LeftFoot', footR: 'RightFoot' };
const BONE_POINTS = { head: 'head', chest: 'chest', handL: 'leftHand', handR: 'rightHand' };

export function createScene({ spec, figures, held, empty, groundY, length, range }) {
  const frames = Math.max(1, Math.round(length * FPS));
  const unmade = WHO.filter((who) => spec.bodies?.[who] && !figures[who]);
  if (unmade.length) throw new Error(`stage.scene.bodies.${unmade[0]} needs the stage's figures: vfx.caster and vfx.target in studio.config.mjs`);
  const measured = Object.fromEntries(WHO.filter((who) => figures[who]).map((who) => [who, measureBody(figures[who], who)]));
  const grows = Object.values(measured).map((body) => body.grow);
  const scale = grows.length ? grows.reduce((sum, grow) => sum + grow, 0) / grows.length : 1;
  const toWorld = new Matrix4().makeScale(scale, scale, scale).setPosition(0, groundY, 0);
  const toLab = toWorld.clone().invert();
  const performers = createPerformers(spec, measured);
  const shots = spec.shots?.length ? readShots(spec.shots, frames) : null;
  const shrunk = new Matrix4().makeScale(1 / scale, 1 / scale, 1 / scale);
  const holder = new Matrix4();
  const frameAt = (t) => Math.min(frameOf(t), frames - 1);
  const cuts = (spec.shots ?? []).map((shot) => shot.f);
  const sways = spec.sway ? Object.fromEntries(performers.keyed.map((who) => [who, createSway(figures[who], measured[who].grow / scale, cuts, (f) => performers.stateAt(who, f))])) : {};
  const bladeOf = (who) => (empty && who === 'a' ? null : held[who]?.ends());

  function pose(t) {
    const f = frameAt(t), moved = {};
    for (const who of performers.keyed) {
      const figure = figures[who], hands = held[who], state = performers.stateAt(who, f);
      poseBones(figure, measured[who], state.solved);
      sways[who]?.(f);
      holder.copy(toWorld).multiply(state.matrix).multiply(shrunk);
      holder.decompose(figure.stand.position, figure.stand.quaternion, figure.stand.scale);
      figure.stand.visible = !state.hidden;
      figure.stand.updateMatrixWorld(true);
      hands.reset();
      hands.show(state.weapon && !(empty && who === 'a'));
      if (state.blade && state.weapon) hands.aim(state.blade, figure.stand);
      const heading = radians(90 + state.yaw);
      moved[FEET_POINTS[who]] = { position: new Vector3(...state.at).applyMatrix4(toWorld), direction: new Vector3(Math.sin(heading), 0, Math.cos(heading)) };
    }
    return moved;
  }

  function fromBones(who, name) {
    const figure = figures[who];
    if (!figure) return new Vector3((who === 'a' ? -range : range) / 2, groundY + (name === 'ground' ? 0 : STAND_IN_HEIGHT), 0);
    if (HIPS_AND_FEET[name]) return figure.bones[HIPS_AND_FEET[name]].getWorldPosition(new Vector3());
    const points = bodyPoints(figure, groundY);
    if (name === 'ground') return points.feet().position;
    if (name === 'bladeTip' || name === 'bladeBase') return bladeOf(who)?.[name === 'bladeTip' ? 'tip' : 'base'] ?? points.rightHand().position;
    return points[BONE_POINTS[name]]().position;
  }

  function point(who, name, f) {
    if (!performers.has(who)) return fromBones(who, name).applyMatrix4(toLab);
    const state = performers.stateAt(who, f);
    if (name === 'ground') return new Vector3(...state.at);
    if (name === 'bladeTip' || name === 'bladeBase') {
      const ends = bladeOf(who);
      if (ends) return ends[name === 'bladeTip' ? 'tip' : 'base'].applyMatrix4(toLab);
      return point(who, 'handR', f);
    }
    return state.solved.points[name].clone().multiplyScalar(measured[who].grow / scale).applyMatrix4(state.matrix);
  }

  function shot(t) {
    const now = cameraAt(shots, frameAt(t), point);
    return { ...now, eye: now.eye.applyMatrix4(toWorld), aim: now.aim.applyMatrix4(toWorld), shake: { x: now.shake.x * scale, y: now.shake.y * scale } };
  }

  return {
    keyed: performers.keyed,
    has: performers.has,
    filmed: Boolean(shots),
    pose,
    shot,
    cover: (t) => coverAt(shots, frameAt(t)),
  };
}
