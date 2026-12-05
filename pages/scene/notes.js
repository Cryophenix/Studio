import { Raycaster } from 'three';
import { currentProfile } from '../../engine/render/switches.js';
import { CAMERA } from '../../engine/scene/address.js';
import { identify } from './inspector.js';

const tenth = (value) => Math.round(value * 10) / 10;
const hundredth = (value) => Math.round(value * 100) / 100;
const degrees = (radians) => hundredth((radians * 180) / Math.PI);

function hitsUnder(ray, object, found = []) {
  if (!object.visible) return found;
  if (object.isMesh) object.raycast(ray, found);
  for (const child of object.children) hitsUnder(ray, child, found);
  return found;
}

function pointer(view) {
  const eye = view.camera.clone(), ray = new Raycaster();
  return (u, v) => {
    ray.setFromCamera({ x: u * 2 - 1, y: 1 - v * 2 }, eye);
    const [hit] = hitsUnder(ray, view.root).sort((a, b) => a.distance - b.distance);
    if (!hit) return null;
    const [x, y] = view.toPlan(hit.point), found = identify(hit);
    return { ...(found && { object: found.asset }), ...(found?.copy !== undefined && { copy: found.copy }), ...(found?.node && { node: found.node }), at: [tenth(x), tenth(y)], height: tenth(hit.point.y), away: tenth(hit.distance) };
  };
}

function eyeOf(view) {
  const { position, rotation, fov } = view.camera, [x, y] = view.toPlan(position);
  return { at: [hundredth(x), hundredth(y)], height: hundredth(position.y), heading: degrees(-rotation.y), pitch: degrees(rotation.x), lens: fov };
}

export function offerNotes(view, steering, where) {
  window.studioNote = {
    page: 'live',
    snapshot: view.snapshot,
    letGo: steering.letGo,
    seen() {
      steering.writeAddress();
      const named = new URLSearchParams(location.search).get(CAMERA);
      return { where: where.textContent, facts: { view: steering.standing(), eye: eyeOf(view), ...(named ? { camera: named } : {}), profile: currentProfile() }, pointAt: pointer(view) };
    },
  };
}
