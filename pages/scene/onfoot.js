import { BODY } from './body.js';

export const EYE_LENS = 65;
const LOOK_SPEED = 0.0022;
const DEG = 180 / Math.PI;
const KEYS = { forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], fast: ['ShiftLeft', 'ShiftRight'] };

export const standingOf = (at, lens = EYE_LENS) => `${[at.x, at.y, at.eye - BODY.eye].map((v) => v.toFixed(1)).join(',')},${Math.round(at.heading * DEG)},${Math.round(at.pitch * DEG)}${lens === EYE_LENS ? '' : `,${Number(lens.toFixed(2))}`}`;

export function standingFrom(text) {
  const [x, y, level, heading, pitch, lens] = String(text ?? '').split(',').map(Number);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y, level: Number.isFinite(level) ? level : null, heading: Number.isFinite(heading) ? heading / DEG : 0, pitch: Number.isFinite(pitch) ? pitch / DEG : 0, lens: Number.isFinite(lens) ? lens : null };
}

export function placeCamera(camera, at, toWorld) {
  camera.position.copy(toWorld(at.x, at.y, at.eye));
  camera.rotation.set(at.pitch, -at.heading, 0, 'YXZ');
}

export function onFoot(canvas, walker, { moved, touched = () => {}, active = () => true, ignored = '', arrowsTaken = () => false }) {
  const held = new Set();
  const down = (names) => names.some((code) => held.has(code));
  const skipped = (e) => !active() || e.ctrlKey || e.metaKey || e.altKey || (ignored && e.target.closest?.(ignored));

  function toggleFlight() {
    touched();
    walker.toggleFlight();
    moved();
  }

  window.addEventListener('keydown', (e) => {
    if (skipped(e)) return;
    if (e.code === 'KeyF' && !e.repeat) toggleFlight();
    if (e.code.startsWith('Arrow') && arrowsTaken()) return;
    held.add(e.code);
    if (e.code.startsWith('Arrow')) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  const letGo = () => held.clear();
  window.addEventListener('blur', letGo);

  canvas.addEventListener('click', () => { if (active()) canvas.requestPointerLock()?.catch(() => {}); });
  canvas.addEventListener('pointermove', (e) => {
    if (!active() || (document.pointerLockElement !== canvas && !e.buttons)) return;
    touched();
    walker.turn(e.movementX * LOOK_SPEED, -e.movementY * LOOK_SPEED);
    moved();
  });

  function walk(dt) {
    const forward = (down(KEYS.forward) ? 1 : 0) - (down(KEYS.back) ? 1 : 0), strafe = (down(KEYS.right) ? 1 : 0) - (down(KEYS.left) ? 1 : 0);
    const moving = forward !== 0 || strafe !== 0;
    if (moving) touched();
    if (moving || !walker.settled()) {
      walker.step(dt, forward, strafe, down(KEYS.fast));
      moved();
    }
    return moving;
  }

  return { walk, toggleFlight, letGo };
}
