export const BODY = { radius: 0.3, step: 0.5, knee: 0.65, chest: 1.5, eye: 1.7 };

const FEELERS = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);
const HEIGHTS = [BODY.knee, BODY.chest];
const PUSHES = 3;

export function footing(terrain, x, y, feet) {
  const h = terrain.floor(x, y, feet + BODY.step);
  return h >= feet - BODY.step && !terrain.wet ? h : NaN;
}

export function wayClear(terrain, x0, y0, x1, y1, feet) {
  return HEIGHTS.every((h) => terrain.hit(x0, y0, x1, y1, feet + h) === 1);
}

export function roomAt(terrain, x, y, feet) {
  return HEIGHTS.every((h) => FEELERS.every(([dx, dy]) => terrain.hit(x, y, x + dx * BODY.radius, y + dy * BODY.radius, feet + h) === 1));
}

export function pushedOut(terrain, x, y, feet) {
  for (let push = 0; push < PUSHES; push++) {
    let nearest = 1, alongX = 0, alongY = 0, feelX = 0, feelY = 0;
    for (const h of HEIGHTS) {
      for (const [dx, dy] of FEELERS) {
        const t = terrain.hit(x, y, x + dx * BODY.radius, y + dy * BODY.radius, feet + h);
        if (t < nearest) [nearest, alongX, alongY, feelX, feelY] = [t, terrain.wallAlong[0], terrain.wallAlong[1], dx, dy];
      }
    }
    if (nearest === 1) break;
    const length = Math.hypot(alongX, alongY), nx = -alongY / length, ny = alongX / length;
    const gap = -(feelX * nx + feelY * ny) * nearest * BODY.radius, away = gap < 0 ? -1 : 1;
    x += nx * away * (BODY.radius - Math.abs(gap));
    y += ny * away * (BODY.radius - Math.abs(gap));
  }
  return [x, y];
}
