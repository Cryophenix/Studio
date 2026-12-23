import { frameCap, onFrameCap } from '../render/pace.js';

const SCREEN_MS = 1000 / 60;
const LEAST_MS = 1000 / 30;
const SLOWEST = 1.25;
const WINDOW = 24;
const LONGEST_GAP_MS = 400;
const SETTLE = 6;
const TRUSTED_QUERIES = 3;
const OVER = 1.12;
const UNDER = { timed: 0.62, paced: 1.06 };
const CALM_MS = 3000;
const REFUSED_MS = 30000;
const PLAIN = { scale: 1, detail: 1, relief: true, soft: true, samples: true };
const LADDER = [
  { scale: 0.9 }, { scale: 0.8 }, { detail: 1.4 }, { soft: false }, { scale: 0.7 }, { detail: 2 }, { samples: false }, { scale: 0.6 }, { relief: false }, { detail: 3 }, { scale: 0.5 },
];

export const stepsFor = (tier) => {
  const steps = [PLAIN];
  for (const change of LADDER) {
    const [name] = Object.keys(change);
    if (name in tier && !tier[name]) continue;
    steps.push({ ...steps.at(-1), ...change });
  }
  return steps;
};

const middleOf = (values) => values.slice().sort((a, b) => a - b)[values.length >> 1];

const HICCUPS = 2;
// the mean without the longest few: a frame missed now and then is no reason to move, every third one is
const calmMean = (values) => values.slice().sort((a, b) => a - b).slice(0, -HICCUPS).reduce((sum, v) => sum + v, 0) / (values.length - HICCUPS);

export class Governor {
  constructor(world, { pixels, held = false }) {
    this.world = world;
    this.steps = stepsFor(world.tier);
    this.held = held;
    this.times = [];
    this.refused = new Map();
    this.last = null;
    this.calmFrom = 0;
    this.wait = SETTLE;
    this.shown = 0;
    this.tried = null;
    this.card = [];
    onFrameCap(() => this.apply());
    const wanted = Math.min(1, Math.sqrt(world.tier.pixels / Math.max(1, pixels)));
    this.at = held ? 0 : Math.max(0, this.steps.findIndex(({ scale }) => scale <= wanted + 0.05));
    this.apply();
  }

  apply() {
    this.world.step(this.steps[this.at]);
    this.times.length = this.card.length = 0;
    this.wait = SETTLE;
  }

  hold(isHeld) {
    this.held = isHeld;
    if (isHeld) this.at = 0;
    this.apply();
  }

  timed(ms) {
    this.card.push(ms);
  }

  // `now` is the frame's own time; a frame that was not drawn breaks the row, for a still page draws nothing
  end(now, drawn) {
    const gap = this.last === null ? Infinity : now - this.last;
    this.last = drawn ? now : null;
    if (!drawn || gap > LONGEST_GAP_MS) return;
    if (this.wait > 0) {
      this.wait--;
      this.card.length = 0;
      return;
    }
    this.times.push(gap);
    if (this.times.length < WINDOW) return;
    const paced = calmMean(this.times), timed = this.card.length >= TRUSTED_QUERIES ? middleOf(this.card) : null;
    this.shown = paced;
    this.times.length = this.card.length = 0;
    if (!this.held) this.weigh(now, paced, timed);
  }

  weigh(now, paced, timed) {
    const last = this.steps.length - 1, capped = 1000 / frameCap(), aim = timed === null ? Math.max(capped, SCREEN_MS) : capped || SCREEN_MS, least = Math.max(LEAST_MS, aim * SLOWEST);
    const slow = timed === null ? paced > aim * OVER : timed > aim * 0.92 || paced > least * 0.9;
    if (slow && this.at < last) {
      const long = this.refused.get(this.at)?.long ?? REFUSED_MS, wasTried = this.tried === this.at;
      this.refused.set(this.at, { until: now + long, long: long * 3 });
      this.at = Math.min(last, this.at + (!wasTried && Math.max(paced, timed ?? 0) > least * OVER ? 3 : 1));
      this.tried = null;
      this.calmFrom = now;
      this.apply();
      return;
    }
    const spare = timed === null ? paced < aim * UNDER.paced : timed < aim * UNDER.timed;
    if (!spare) this.calmFrom = now;
    else if (this.at > 0 && now - this.calmFrom > CALM_MS && now > (this.refused.get(this.at - 1)?.until ?? 0)) {
      this.at--;
      this.tried = this.at;
      this.calmFrom = now;
      this.apply();
    }
  }

  get line() {
    const { scale, detail, soft, relief } = this.steps[this.at], { width, height } = this.world.canvas, words = [`${this.world.tier.label}, ${Math.round(width * scale)} by ${Math.round(height * scale)}`];
    if (detail > 1) words.push('fewer details');
    if (this.world.tier.soft && !soft) words.push('harder shadows');
    if (this.world.tier.normals && !relief) words.push('no relief');
    if (this.shown) words.push(`${Math.round(1000 / this.shown)} frames a second`);
    return words.join(', ');
  }
}
