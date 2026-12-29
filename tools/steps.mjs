import { loadingClock, runClock } from './clock.mjs';
import { SIGNALS_HOLD, saidOf, signalsOf } from '../engine/shared/signals.mjs';

const ACTIONS = ['press', 'hold', 'click', 'wait', 'eval', 'time', 'shoot', 'frames'];
const MOST_WAIT_MS = 120000;
const SAVE_NAME = /^[A-Za-z0-9._-]+$/;
const FRAME_NAME = (prefix, n) => `${prefix ? `${prefix}-` : ''}${String(n).padStart(5, '0')}`;

const keysOf = (value) => [value].flat().map(String);
const positive = (value) => Number.isFinite(value) && value > 0;

function stepOf(raw, n) {
  const at = `step ${n + 1}`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${at}: a step is an object such as { "press": "KeyW" }`);
  const named = ACTIONS.filter((action) => action in raw);
  if (named.length !== 1) throw new Error(`${at}: name exactly one of ${ACTIONS.join(', ')} (got ${Object.keys(raw).join(', ') || 'nothing'})`);
  const [action] = named, value = raw[action];
  if (action === 'press') return { action, keys: keysOf(value), times: raw.times ?? 1, said: `press ${keysOf(value).join('+')}${raw.times > 1 ? ` ${raw.times} times` : ''}` };
  if (action === 'hold') {
    if (!positive(raw.ms)) throw new Error(`${at}: hold takes "ms", how long the keys stay down`);
    return { action, keys: keysOf(value), ms: raw.ms, said: `hold ${keysOf(value).join('+')} for ${raw.ms} ms` };
  }
  if (action === 'click') {
    if (!Array.isArray(value) || value.length !== 2 || !value.every(Number.isFinite)) throw new Error(`${at}: click takes [x, y] in pixels of the page`);
    return { action, at: value, button: raw.button ?? 'left', said: `click at ${value.join(',')}` };
  }
  if (action === 'wait') {
    if (typeof value === 'number') {
      if (!positive(value)) throw new Error(`${at}: wait takes milliseconds or a signal`);
      return { action, ms: value, said: `wait ${value} ms` };
    }
    const signals = signalsOf(value);
    return { action, signals, ms: raw.ms ?? MOST_WAIT_MS, said: `wait until ${saidOf(signals)} (at most ${raw.ms ?? MOST_WAIT_MS} ms)` };
  }
  if (action === 'eval') {
    if (typeof value !== 'string') throw new Error(`${at}: eval takes an expression of the page`);
    if (raw.save !== undefined && !SAVE_NAME.test(raw.save)) throw new Error(`${at}: save takes a file name for the value, such as "numbers.json" (letters, digits, dots, dashes and underscores)`);
    return { action, expression: value, save: raw.save ?? null, said: `evaluate ${value}${raw.save ? ` into ${raw.save}` : ''}` };
  }
  if (action === 'time') {
    if (!Number.isFinite(value)) throw new Error(`${at}: time takes the hour of the day as a number`);
    return { action, hour: value, said: `time of day ${value}` };
  }
  if (action === 'shoot') {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${at}: shoot takes the picture's name`);
    return { action, name: value.trim(), said: `shoot ${value.trim()}` };
  }
  if (!Number.isInteger(value) || value < 1 || !positive(raw.every)) throw new Error(`${at}: frames takes a count and "every" in milliseconds`);
  return { action, count: value, every: raw.every, name: raw.name ?? '', said: `${value} frames every ${raw.every} ms${raw.name ? ` named ${raw.name}-00000...` : ''}` };
}

export function checkSteps(raw) {
  if (!Array.isArray(raw) || !raw.length) throw new Error('a steps file is a JSON list of steps');
  const steps = raw.map(stepOf);
  const names = steps.flatMap((step) => (step.action === 'shoot' ? [step.name] : step.action === 'frames' ? [FRAME_NAME(step.name, 0)] : []));
  if (!names.length) throw new Error('the steps take no picture: add { "shoot": "<name>" } or { "frames": n, "every": ms }');
  const twice = names.filter((name, k) => names.indexOf(name) !== k);
  if (twice.length) throw new Error(`two pictures named ${twice[0]}`);
  const saves = steps.flatMap((step) => (step.save ? [step.save] : []));
  const savedTwice = saves.filter((name, k) => saves.indexOf(name) !== k);
  if (savedTwice.length) throw new Error(`two eval steps save into ${savedTwice[0]}`);
  return steps;
}

export const framesAsSteps = (count, every, name = '') => [{ action: 'frames', count, every, name, said: `${count} frames every ${every} ms` }];

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

export async function runSteps(page, steps, { hooks = {}, shoot: take, save = () => {}, step = (name, promise) => promise, frameHook = null, clock = null }) {
  const pass = (ms) => (clock ? runClock(page, ms) : pause(ms));
  const shoot = async (name, at) => {
    if (clock) await step(`${at}, one frame`, runClock(page, 0));
    await take(name, at);
  };
  for (const [n, one] of steps.entries()) {
    const at = `step ${n + 1} (${one.said})`;
    if (one.action === 'press') for (let k = 0; k < one.times; k++) await step(at, page.keyboard.press(one.keys.join('+')));
    else if (one.action === 'hold') {
      for (const key of one.keys) await page.keyboard.down(key);
      await step(at, pass(one.ms));
      for (const key of [...one.keys].reverse()) await page.keyboard.up(key);
    } else if (one.action === 'click') await step(at, page.mouse.click(one.at[0], one.at[1], { button: one.button }));
    else if (one.action === 'wait' && !one.signals) await step(at, pass(one.ms));
    else if (one.action === 'wait') {
      if (clock) await loadingClock(page);
      await step(at, page.waitForFunction(SIGNALS_HOLD, one.signals, { timeout: one.ms, polling: 100 }));
      if (clock) await step(at, runClock(page, 0));
    }
    else if (one.action === 'eval') {
      const value = await step(at, page.evaluate((expression) => Promise.resolve((0, eval)(expression)).then((answer) => JSON.stringify(answer ?? null)), one.expression));
      if (one.save) save(one.save, JSON.parse(value));
    }
    else if (one.action === 'time') {
      const hook = hooks.time ?? 'window.studioTime';
      await step(at, page.evaluate(([expression, hour]) => {
        const set = (0, eval)(expression);
        if (typeof set !== 'function') throw new Error(`${expression} is not a function of the page: name the page's time hook in hooks.time`);
        return Promise.resolve(set(hour)).then(() => true);
      }, [hook, one.hour]));
    } else if (one.action === 'shoot') await shoot(one.name, at);
    else {
      for (let k = 0; k < one.count; k++) {
        const began = Date.now();
        if (frameHook) await step(`${at}, frame ${k + 1}`, page.evaluate(([expression, frame, every]) => Promise.resolve((0, eval)(expression)(frame, every)).then(() => true), [frameHook, k, one.every]));
        else if (clock && k) await step(`${at}, frame ${k + 1}`, runClock(page, one.every));
        await take(FRAME_NAME(one.name, k), `${at}, frame ${k + 1}`);
        if (!frameHook && !clock) await pause(Math.max(0, one.every - (Date.now() - began)));
      }
    }
  }
}
