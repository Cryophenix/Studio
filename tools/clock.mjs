import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flag, need } from './cli.mjs';

const CLOCK_SCRIPT = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'pageClock.js'), 'utf8');
const STEP_MS = 1000 / 30;
const MARK_MS = 3600000;
const CALLS_PER_TASK = 100000;
const LEAK_MS = 0.01;
export const CLOCK_SECONDS = 0.2;

const OFF = 'off';
const numberOrOff = (words, good) => (text) => (text === OFF ? OFF : need(Number(text), good, words));

export const [CLOCK_FLAG, SEED_FLAG] = [
  flag('--clock <seconds|off>', `the page's time, driven by the Studio: one ${Math.round(STEP_MS)} ms step a frame while loading, then before each picture set to the same moment and stepped that many seconds, then still; off: the real clock`, { as: numberOrOff('takes seconds or off', (n) => Number.isFinite(n) && n >= 0) }),
  flag('--seed <n|off>', "under the frozen clock, Math.random replaced by a generator seeded with n (off: the browser's own)", { as: numberOrOff('takes a whole number or off', (n) => Number.isInteger(n)) }),
];

export function clockOf(options) {
  if (options.clock === OFF) return null;
  return { seconds: options.clock ?? CLOCK_SECONDS, seed: options.seed === undefined || options.seed === OFF ? null : options.seed };
}

export const clockKey = (clock) => (clock ? `clock ${clock.seed ?? 'random'}` : 'real clock');

export const clockWords = (clock) => (clock ? `the Studio's clock, ${clock.seconds} s stepped before each picture${clock.seed === null ? '' : `, Math.random seeded with ${clock.seed}`}` : 'the real clock');

export const clockScript = (clock) => ({ content: `(${CLOCK_SCRIPT})(${JSON.stringify({ stepMs: STEP_MS, markMs: MARK_MS, callsPerTask: CALLS_PER_TASK, leakMs: LEAK_MS, seed: clock.seed })})` });

const framesOf = (clock) => Math.max(1, Math.round((clock.seconds * 1000) / STEP_MS));

export const shootClock = (page, clock) => page.evaluate((frames) => window.studioClock.shoot(frames), framesOf(clock));

export const loadingClock = (page) => page.evaluate(() => window.studioClock.loading());

export const runClock = (page, ms) => page.evaluate((wanted) => window.studioClock.run(wanted), ms);
