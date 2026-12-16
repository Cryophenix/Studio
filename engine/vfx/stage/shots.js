import { Vector3 } from 'three';
import { between, chance, lerp } from './keys.js';

const PLAIN_KEY = { eye: [0, 1.4, 6], aim: [0, 1, 0], lens: 35, roll: 0 };
const PLAIN_FADE_FRAMES = 12;
const BLACK = '#000000';

const inOrder = (list) => [...list].sort((one, other) => (one.f ?? 0) - (other.f ?? 0));

export function readShots(written, frames) {
  const listed = written?.length ? inOrder(written) : [];
  return listed.map((shot, i) => {
    let held = { ...PLAIN_KEY };
    const keys = (shot.keys?.length ? inOrder(shot.keys) : [{}]).map((key) => {
      held = { ...held, f: shot.f ?? 0, ease: 'linear', ...key };
      return held;
    });
    return {
      f: shot.f ?? 0,
      end: listed[i + 1]?.f ?? frames,
      join: shot.join ?? 'cut',
      frames: shot.frames ?? PLAIN_FADE_FRAMES,
      colour: shot.colour ?? BLACK,
      out: shot.out ? { frames: shot.out.frames ?? PLAIN_FADE_FRAMES, colour: shot.out.colour ?? BLACK } : null,
      keys,
      shake: shot.shake ?? [],
    };
  });
}

export function shotAt(shots, f) {
  let i = 0;
  while (i + 1 < shots.length && shots[i + 1].f <= f) i += 1;
  return i;
}

function shakeAt(shot, index, f) {
  const offset = { x: 0, y: 0 };
  shot.shake.forEach((shake, i) => {
    const age = f - shake.f;
    if (age < 0 || age >= shake.frames) return;
    const reach = shake.strength * (1 - age / shake.frames);
    offset.x += reach * (chance(index * 31 + i, age * 2) * 2 - 1);
    offset.y += reach * (chance(index * 31 + i, age * 2 + 1) * 2 - 1);
  });
  return offset;
}

export function cameraAt(shots, f, point) {
  const index = shotAt(shots, f);
  const shot = shots[index];
  const { before, after, amount } = between(shot.keys, f);
  const place = (written) => (Array.isArray(written) ? new Vector3(...written) : point(written.who, written.point, f).add(new Vector3(...(written.add ?? [0, 0, 0]))));
  return {
    eye: place(before.eye).lerp(place(after.eye), amount),
    aim: place(before.aim).lerp(place(after.aim), amount),
    lens: lerp(before.lens, after.lens, amount),
    roll: lerp(before.roll, after.roll, amount),
    shake: shakeAt(shot, index, f),
  };
}

export function coverAt(shots, f) {
  const shot = shots[shotAt(shots, f)];
  if (shot.out && f >= shot.end - shot.out.frames) return { colour: shot.out.colour, amount: Math.min(1, (f - (shot.end - shot.out.frames) + 1) / shot.out.frames) };
  if (shot.join === 'fade' && f < shot.f + shot.frames) return { colour: shot.colour, amount: 1 - (f - shot.f) / shot.frames };
  return { colour: BLACK, amount: 0 };
}
