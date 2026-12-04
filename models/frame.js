import { Matrix4, Quaternion, Vector3 } from 'three';

const UP = new Vector3(0, 1, 0);

export function placedMatrix({ at: [x, y, z], turn, scale: [length, depth, height] }) {
  return new Matrix4().compose(new Vector3(x, z, y), new Quaternion().setFromAxisAngle(UP, -turn), new Vector3(length, height, depth));
}
