import { Vector3 } from 'three';

const MOST = 6000, TURNS = 60, FLAT = 0.7, LONG = 3;

function pointsOf(root) {
  const meshes = root.getObjectsByProperty('isMesh', true), total = meshes.reduce((sum, { geometry }) => sum + geometry.attributes.position.count, 0), step = Math.max(1, Math.ceil(total / MOST)), points = [];
  root.updateMatrixWorld(true);
  for (const { geometry: { attributes: { position } }, matrixWorld } of meshes) for (let i = 0; i < position.count; i += step) points.push(new Vector3().fromBufferAttribute(position, i).applyMatrix4(matrixWorld));
  return points;
}

// The covariance of the points, then its largest axis by power iteration;
// the same on (trace - covariance) gives the smallest.
function axesOf(points, centre) {
  const c = [0, 0, 0, 0, 0, 0], d = new Vector3();
  for (const point of points) {
    d.subVectors(point, centre);
    [d.x * d.x, d.y * d.y, d.z * d.z, d.x * d.y, d.x * d.z, d.y * d.z].forEach((value, i) => { c[i] += value; });
  }
  const [xx, yy, zz, xy, xz, yz] = c, trace = xx + yy + zz;
  const times = (v) => new Vector3(xx * v.x + xy * v.y + xz * v.z, xy * v.x + yy * v.y + yz * v.z, xz * v.x + yz * v.y + zz * v.z);
  const settle = (step) => { let v = new Vector3(0.53, 0.62, 0.58).normalize(); for (let i = 0; i < TURNS; i += 1) v = step(v).normalize(); return v; };
  const long = settle(times), thin = settle((v) => v.clone().multiplyScalar(trace).sub(times(v)).projectOnPlane(long));
  return { long, thin, wide: new Vector3().crossVectors(thin, long) };
}

const spanOf = (points, axis) => { let low = Infinity, high = -Infinity; for (const point of points) { const at = point.dot(axis); low = Math.min(low, at); high = Math.max(high, at); } return [low, high]; };

export function broadside(root) {
  const points = pointsOf(root);
  if (!points.length) return null;
  const { long, thin, wide } = axesOf(points, points.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(points.length));
  const [tall, across, deep] = [long, wide, thin].map((axis) => { const [low, high] = spanOf(points, axis); return high - low; });
  if (deep > across * FLAT && tall < across * LONG) return null;
  if (thin.dot(new Vector3(0.35, 0.3, 1)) < 0) thin.negate();
  const [low, high] = spanOf(points, long);
  if (low + high < 0) long.negate();
  return {
    facing: thin,
    diagonal: new Vector3().crossVectors(thin, long).add(long).normalize(),
    seen(up) {
      const right = new Vector3().crossVectors(up, thin).normalize(), spans = [right, up, thin].map((axis) => [axis, spanOf(points, axis)]);
      const centre = spans.reduce((sum, [axis, [from, to]]) => sum.addScaledVector(axis, (from + to) / 2), new Vector3()), [w, h, d] = spans.map(([, [from, to]]) => to - from);
      return { centre, w, h, d };
    },
  };
}
