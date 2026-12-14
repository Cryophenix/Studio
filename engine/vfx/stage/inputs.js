import { Vector3 } from 'three';

export const FACING = { caster: Math.PI / 2, target: -Math.PI / 2 };

export function inputsOf(anchors, range, groundY) {
  const points = Object.fromEntries(anchors.names.map((name) => [name, anchors.at(name, 0)]));
  return {
    points,
    track: (name, seconds) => anchors.at(name, seconds),
    place: new Vector3(-range / 2, groundY, 0),
    heading: FACING.caster,
    radius: range,
    follow(seconds) {
      for (const name of anchors.names) {
        const now = anchors.at(name, seconds);
        points[name].position.copy(now.position);
        points[name].direction.copy(now.direction);
        points[name].speed = now.speed;
      }
    },
  };
}
