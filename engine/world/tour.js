const WORST = 0.01;
const FIRST_MS = 500;

const eased = (t) => t * t * (3 - 2 * t);
const turnTo = (from, to) => from + (((to - from) % 360 + 540) % 360 - 180);

// stops: [{ x, y, level, heading, pitch, seconds }]: `seconds` is the way from the stop to the next one, the last has none
export function standingAt(stops, time) {
  let left = time;
  for (let k = 0; k < stops.length - 1; k++) {
    const { seconds } = stops[k];
    if (left > seconds) {
      left -= seconds;
      continue;
    }
    const [a, b] = [stops[k], stops[k + 1]], t = b.jump ? 0 : eased(left / seconds), between = (name) => a[name] + (b[name] - a[name]) * t;
    return { x: between('x'), y: between('y'), level: between('level'), heading: a.heading + (turnTo(a.heading, b.heading) - a.heading) * t, pitch: between('pitch') };
  }
  return null;
}

export class Tour {
  constructor(stops, { stand, done }) {
    Object.assign(this, { stops, stand, done, gaps: [], from: null, last: null });
  }

  frame(now) {
    this.from ??= now;
    const time = now - this.from, standing = standingAt(this.stops, time / 1000);
    if (this.last !== null && time > FIRST_MS) this.gaps.push(now - this.last);
    this.last = now;
    if (standing) this.stand(standing);
    else this.done(this.facts);
    return Boolean(standing);
  }

  get facts() {
    const { gaps } = this, sorted = gaps.slice().sort((a, b) => b - a), worst = sorted.slice(0, Math.max(1, Math.ceil(sorted.length * WORST))), mean = (list) => list.reduce((sum, v) => sum + v, 0) / Math.max(1, list.length);
    return { frames: gaps.length, seconds: gaps.reduce((sum, v) => sum + v, 0) / 1000, mean: 1000 / mean(gaps), worst: 1000 / mean(worst) };
  }
}

export const tourLine = ({ frames, seconds, mean, worst }, { choice, card, width, height, cap }) => `Tour: ${mean.toFixed(1)} frames a second of at most ${cap}, worst 1% ${worst.toFixed(1)}, ${frames} frames in ${seconds.toFixed(1)} s; ${choice}; window ${width} by ${height}; ${card}`;
