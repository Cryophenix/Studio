import pace from './pace.json';

const KEPT = 'studio-fps';
const kept = Number(globalThis.localStorage?.getItem(KEPT));
let cap = pace.choices.includes(kept) ? kept : pace.fps;
const heard = [];
const counted = { drawnThisSecond: 0, secondFrom: 0, drawnPerS: 0, steadyFrom: null };
const slowLast = new Map();

export const frameCap = () => cap;
export const frameCaps = () => pace.choices;
export function onFrameCap(hear) {
  heard.push(hear);
  return () => heard.splice(heard.indexOf(hear) >>> 0, 1);
}

export function setFrameCap(fps, { keep = true } = {}) {
  cap = fps;
  if (keep) globalThis.localStorage?.setItem(KEPT, String(fps));
  counted.steadyFrom = null;
  for (const hear of heard) hear(cap);
}

const due = (last, now, every) => now < last || now - last >= every - pace.toleranceMs;
const next = (last, now, every) => (now < last || now - last > pace.lateFrames * every ? now : last + every);

export function slowly(name, now) {
  const every = 1000 / Math.min(cap, pace.slowly[name]);
  const last = slowLast.get(name) ?? -Infinity;
  if (!due(last, now, every)) return false;
  slowLast.set(name, next(last, now, every));
  return true;
}

function count(now, drew) {
  if (drew) counted.drawnThisSecond++;
  if (now - counted.secondFrom < 1000) return;
  const busy = counted.drawnThisSecond >= pace.steadyShare * cap;
  counted.drawnPerS = counted.drawnThisSecond;
  counted.steadyFrom = busy ? counted.steadyFrom ?? counted.secondFrom : null;
  counted.drawnThisSecond = 0;
  counted.secondFrom = now;
}

export const drawnPerSecond = () => counted.drawnPerS;
export const steadyMs = (now = performance.now()) => (counted.steadyFrom === null ? 0 : now - counted.steadyFrom);
export const paceFacts = () => ({ cap, drawnPerS: counted.drawnPerS, steadyS: Math.round(steadyMs() / 1000) });
globalThis.paceFacts = paceFacts;
globalThis.studioUncap = () => setFrameCap(Infinity, { keep: false });

export function paceFrames(frame) {
  let last = -Infinity, drawing = false, stopped = false;
  const finish = (now, drew) => {
    drawing = false;
    count(now, drew === true);
  };
  const tick = (now) => {
    if (stopped) return;
    requestAnimationFrame(tick);
    const every = 1000 / cap;
    if (drawing || !due(last, now, every)) return;
    last = next(last, now, every);
    const drew = frame(now);
    if (typeof drew?.then !== 'function') return count(now, drew === true);
    drawing = true;
    drew.then((done) => finish(now, done), (error) => {
      finish(now, false);
      throw error;
    });
  };
  requestAnimationFrame(tick);
  return () => { stopped = true; };
}

let pacedLast = -Infinity;
export const pacedFrame = () => new Promise((done) => {
  const tick = (now) => {
    const every = 1000 / cap;
    if (!due(pacedLast, now, every)) return requestAnimationFrame(tick);
    pacedLast = next(pacedLast, now, every);
    count(now, true);
    done(now);
  };
  requestAnimationFrame(tick);
});
