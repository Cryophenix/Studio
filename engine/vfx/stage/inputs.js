import { Vector3 } from 'three';

export const FACING = { caster: Math.PI / 2, target: -Math.PI / 2 };

export function inputsOf(anchors, range, groundY, { casts = [{ at: 0, hand: 'rightHand' }], keyed = [] } = {}) {
  const points = Object.fromEntries(anchors.names.map((name) => [name, anchors.at(name, 0)]));
  const place = new Vector3(-range / 2, groundY, 0);
  const all = casts.map(({ at, hand }, index) => ({
    points,
    track: (name, seconds) => anchors.at(name, at + seconds),
    place,
    heading: FACING.caster,
    radius: range,
    turn: { index, count: casts.length },
    hand,
  }));
  function follow(seconds) {
    for (const name of anchors.names) {
      const now = anchors.at(name, seconds);
      points[name].position.copy(now.position);
      points[name].direction.copy(now.direction);
      points[name].speed = now.speed;
    }
    if (!keyed.length) return;
    const walks = keyed.includes('a');
    const { position, direction } = points.feet;
    if (walks) place.copy(position);
    for (const inputs of all) {
      if (walks) inputs.heading = Math.atan2(direction.x, direction.z);
      inputs.radius = Math.hypot(points.targetFeet.position.x - place.x, points.targetFeet.position.z - place.z);
    }
  }
  return { casts: all, follow };
}
