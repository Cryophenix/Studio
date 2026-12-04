import { Raycaster } from 'three';
import { noteTaker } from '../shared/note.js';
import { currentProfile } from '../render/switches.js';
import { CAMERA } from './cameramode.js';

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
    const [x, y] = view.toPlan(hit.point);
    return { at: [tenth(x), tenth(y)], height: tenth(hit.point.y), away: tenth(hit.distance) };
  };
}

function eyeOf(view) {
  const { position, rotation, fov } = view.camera, [x, y] = view.toPlan(position);
  return { at: [hundredth(x), hundredth(y)], height: hundredth(position.y), heading: degrees(-rotation.y), pitch: degrees(rotation.x), lens: fov };
}

export function takeNotes(view, steering, where) {
  noteTaker({
    page: 'live',
    snapshot: view.snapshot,
    onOpen: steering.letGo,
    seen() {
      steering.writeAddress();
      const named = new URLSearchParams(location.search).get(CAMERA);
      return { where: where.textContent, facts: { view: steering.standing(), eye: eyeOf(view), ...(named ? { camera: named } : {}), profile: currentProfile() }, pointAt: pointer(view) };
    },
  });
}
