import { CAMERA, NODE } from '../../engine/scene/address.js';
import { ringOf } from '../../engine/shared/cameras.js';
import { createCameraMode } from './cameramode.js';
import { openViews } from './views.js';

const within = (path, node) => path === node || path.startsWith(`${node}/`);
const below = (found) => found.children.flatMap((child) => [child, ...below(child)]);

function reopenAt(camera) {
  const query = new URLSearchParams(location.search);
  query.set(NODE, camera.node.path);
  query.set(CAMERA, camera.path);
  location.assign(`${location.pathname}?${query}`);
}

export async function steerByCameras(asked, covers, { standAtView, onManual }) {
  const { tree, top, here } = await openViews(asked), isLoaded = ({ node: { path } }) => covers.some((held) => within(path, held) || within(held, path));
  const plans = Promise.resolve(below(top).filter((found) => found.box).map((found) => ({ room: found, floor: found.floor, top: Infinity, rings: [ringOf(found.box)] })));
  let opening = true;
  const mode = createCameraMode(tree, top, { standAtView: (camera) => (opening || isLoaded(camera) ? standAtView(camera) : reopenAt(camera)), steering: { onManual }, plans, here });
  opening = false;
  return mode;
}
