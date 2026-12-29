import { Vector3 } from 'three';

const SLICES = 48;
const ITERATIONS = 60;

function longAxis(points, centre) {
  const c = [0, 0, 0, 0, 0, 0];
  for (const point of points) {
    const x = point.x - centre.x, y = point.y - centre.y, z = point.z - centre.z;
    c[0] += x * x;
    c[1] += x * y;
    c[2] += x * z;
    c[3] += y * y;
    c[4] += y * z;
    c[5] += z * z;
  }
  // power iteration on the covariance matrix: it converges on the direction the points spread most along
  const axis = new Vector3(1, 1, 1);
  for (let n = 0; n < ITERATIONS; n++) axis.set(c[0] * axis.x + c[1] * axis.y + c[2] * axis.z, c[1] * axis.x + c[3] * axis.y + c[4] * axis.z, c[2] * axis.x + c[4] * axis.y + c[5] * axis.z).normalize();
  return axis;
}

function namedBlade(hand) {
  let holder = null;
  hand.traverse((node) => { holder ??= node.userData.blade ? node : null; });
  if (!holder) return null;
  const end = (at) => hand.worldToLocal(holder.localToWorld(new Vector3(...at)));
  return { tip: end(holder.userData.blade.tip), base: end(holder.userData.blade.base) };
}

export function findBlade(hand) {
  const named = namedBlade(hand);
  if (named) return named;
  const points = [];
  hand.traverse((node) => {
    if (!node.isMesh || node.isSkinnedMesh) return;
    const position = node.geometry.attributes.position;
    for (let n = 0; n < position.count; n++) points.push(hand.worldToLocal(node.localToWorld(new Vector3().fromBufferAttribute(position, n))));
  });
  if (points.length < 3) return null;
  const centre = points.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(points.length);
  const axis = longAxis(points, centre);
  const along = points.map((point) => point.clone().sub(centre).dot(axis));
  const low = Math.min(...along);
  const slice = (Math.max(...along) - low) / SLICES;
  const width = new Array(SLICES).fill(0);
  points.forEach((point, n) => {
    const s = Math.min(SLICES - 1, Math.floor((along[n] - low) / slice));
    width[s] = Math.max(width[s], point.clone().sub(centre).addScaledVector(axis, -along[n]).length());
  });
  const guard = width.indexOf(Math.max(...width));
  const toTip = guard < SLICES / 2 ? 1 : -1;
  let edge = guard;
  while (edge > 0 && edge < SLICES - 1 && width[edge] > width[guard] / 2) edge += toTip;
  const on = (distance) => centre.clone().addScaledVector(axis, distance);
  return { tip: on(toTip > 0 ? low + SLICES * slice : low), base: on(low + (toTip > 0 ? edge : edge + 1) * slice) };
}
