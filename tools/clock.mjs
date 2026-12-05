import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flag, need } from './cli.mjs';

const CLOCK_SCRIPT = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'pageClock.js'), 'utf8');
const STEP_MS = 1000 / 30;
const MARK_MS = 3600000;
const CALLS_PER_TASK = 100000;
const LEAK_MS = 0.01;
const LOADING_MOST_MS = 1000;
export const CLOCK_SECONDS = 0.2;

const OFF = 'off';
const numberOrOff = (words, good) => (text) => (text === OFF ? OFF : need(Number(text), good, words));

export const [CLOCK_FLAG, MOMENT_FLAG, SEED_FLAG] = [
  flag('--clock <seconds|off>', `the page's time, driven by the Studio: while loading each frame the real time it took (at least ${Math.round(STEP_MS)} ms, at most ${LOADING_MOST_MS} ms), then before each picture stepped that many seconds up to --moment plus them, then still; off: the real clock`, { as: numberOrOff('takes seconds or off', (n) => Number.isFinite(n) && n >= 0) }),
  flag('--moment <seconds>', `under the clock, the page time each picture's stepping starts from (default ${MARK_MS / 1000}); --moment 0 --clock 0 draws time zero, as the Studio's pages froze themselves before the clock`, { as: (text) => need(Number(text), (n) => Number.isFinite(n) && n >= 0, "takes seconds from the page's start") }),
  flag('--seed <n|off>', "under the frozen clock, Math.random replaced by a generator seeded with n (off: the browser's own)", { as: numberOrOff('takes a whole number or off', (n) => Number.isInteger(n)) }),
];

export function clockOf(options) {
  if (options.clock === OFF) return null;
  return { seconds: options.clock ?? CLOCK_SECONDS, moment: options.moment ?? MARK_MS / 1000, seed: options.seed === undefined || options.seed === OFF ? null : options.seed };
}

export const clockKey = (clock) => (clock ? `clock ${clock.seed ?? 'random'}` : 'real clock');

export const clockWords = (clock) => (clock ? `the Studio's clock, each picture at ${clock.moment + clock.seconds} s of page time after ${clock.seconds} s stepped${clock.seed === null ? '' : `, Math.random seeded with ${clock.seed}`}` : 'the real clock');

export const clockScript = (clock) => ({ content: `(${CLOCK_SCRIPT})(${JSON.stringify({ stepMs: STEP_MS, markMs: MARK_MS, callsPerTask: CALLS_PER_TASK, leakMs: LEAK_MS, loadingMostMs: LOADING_MOST_MS, seed: clock.seed })})` });

const framesOf = (clock) => Math.max(1, Math.round((clock.seconds * 1000) / STEP_MS));

export const shootClock = (page, clock) => page.evaluate(([frames, pictureMs]) => window.studioClock.shoot(frames, pictureMs), [framesOf(clock), (clock.moment + clock.seconds) * 1000]);

export const loadingClock = (page) => page.evaluate(() => window.studioClock.loading());

export const runClock = (page, ms) => page.evaluate((wanted) => window.studioClock.run(wanted), ms);
