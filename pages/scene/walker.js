import { BODY, footing, pushedOut, wayClear } from './body.js';

const SPEED = { walk: 5, run: 14, fly: 30, flyFast: 90 };
const STRIDE = 0.2;
const EYE_SETTLES = 14;
const EYE_SETTLED = 0.002;
const LOOK_LIMIT = 1.45;
const HOVER = 0.1;

export function createWalker(terrain) {
  const at = { x: 0, y: 0, feet: 0, eye: BODY.eye, heading: 0, pitch: 0, flying: false };

  const attempt = (x, y) => {
    const [nx, ny] = pushedOut(terrain, x, y, at.feet);
    const h = footing(terrain, nx, ny, at.feet);
    if (Number.isNaN(h) || !wayClear(terrain, at.x, at.y, nx, ny, Math.max(at.feet, h))) return false;
    Object.assign(at, { x: nx, y: ny, feet: h });
    return true;
  };

  const land = () => {
    const h = terrain.floor(at.x, at.y, at.eye - BODY.eye + BODY.step);
    if (Number.isNaN(h) || terrain.wet) return;
    Object.assign(at, { feet: h, flying: false });
  };

  return {
    at,
    standOn(ground) {
      terrain = ground;
    },
    place(x, y, level, heading = at.heading, pitch = at.pitch) {
      const h = footing(terrain, x, y, level), aloft = Number.isNaN(h) || level - h >= HOVER, feet = aloft ? level : h;
      Object.assign(at, { x, y, heading, pitch, feet, eye: feet + BODY.eye, flying: aloft });
    },
    alight(x, y) {
      const top = terrain.floor(x, y, Infinity);
      this.place(x, y, Number.isNaN(top) ? 0 : top);
    },
    turn(heading, pitch) {
      at.heading = (at.heading + heading) % (Math.PI * 2);
      at.pitch = Math.max(-LOOK_LIMIT, Math.min(LOOK_LIMIT, at.pitch + pitch));
    },
    toggleFlight() {
      if (at.flying) land(); else at.flying = true;
    },
    sees(x, y, short) {
      const dx = x - at.x, dy = y - at.y, far = Math.hypot(dx, dy);
      if (far <= short) return true;
      const k = (far - short) / far;
      return terrain.hit(at.x, at.y, at.x + dx * k, at.y + dy * k, at.eye) === 1;
    },
    settled: () => at.flying || Math.abs(at.feet + BODY.eye - at.eye) < EYE_SETTLED,
    step(dt, forward, strafe, fast) {
      const sin = Math.sin(at.heading), cos = Math.cos(at.heading);
      if (at.flying) {
        const reach = (fast ? SPEED.flyFast : SPEED.fly) * dt, level = Math.cos(at.pitch);
        at.x += (sin * level * forward + cos * strafe) * reach;
        at.y += (-cos * level * forward + sin * strafe) * reach;
        at.eye += Math.sin(at.pitch) * forward * reach;
        return;
      }
      const length = Math.hypot(forward, strafe);
      if (length) {
        const reach = ((fast ? SPEED.run : SPEED.walk) * dt) / length;
        const dx = (sin * forward + cos * strafe) * reach, dy = (-cos * forward + sin * strafe) * reach;
        const strides = Math.ceil(Math.hypot(dx, dy) / STRIDE), sx = dx / strides, sy = dy / strides;
        for (let i = 0; i < strides; i++) {
          if (!(attempt(at.x + sx, at.y + sy) || attempt(at.x + sx, at.y) || attempt(at.x, at.y + sy))) break;
        }
      }
      at.eye += (at.feet + BODY.eye - at.eye) * Math.min(1, dt * EYE_SETTLES);
    },
  };
}
