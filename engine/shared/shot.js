export const PHASE = 'phase:';
export const FIRST_PICTURE = 'studio:first picture';
const DRAWING = 'studio:drawing';

const awaited = new Set();

export function drawnAfter(promise) {
  awaited.add(promise);
  const done = () => awaited.delete(promise);
  promise.then(done, done);
}

export async function drawnWaitsSettled() {
  while (awaited.size) await Promise.allSettled([...awaited]);
}

let ready = false;
globalThis.shotFacts = { beforeReady: {}, afterReady: {} };

export function arrivedLate(kind) {
  const counts = ready ? globalThis.shotFacts.afterReady : globalThis.shotFacts.beforeReady;
  counts[kind] = (counts[kind] ?? 0) + 1;
}

export function jumpedForShot() {
  ready = false;
  globalThis.shotFacts = { beforeReady: {}, afterReady: {} };
}

export function countDrawnFrame() {
  if (awaited.size) return false;
  ready = true;
  if (!window.drawnFrames) {
    performance.measure(FIRST_PICTURE, { start: 0, end: performance.now() });
    if (performance.getEntriesByName(DRAWING).length) performance.measure(`${PHASE}first frame`, DRAWING);
  }
  window.drawnFrames = (window.drawnFrames ?? 0) + 1;
  return true;
}

export function stillWorking() {
  window.shotProgress = (window.shotProgress ?? 0) + 1;
  return new Promise((resume) => setTimeout(resume, 0));
}

export function longestFrame() {
  let last = 0, longest = null;
  return {
    beat(now) {
      if (last && (!longest || now - last > longest.end - longest.start)) longest = { start: last, end: now };
      last = now;
    },
    measure(name) {
      if (longest) performance.measure(`${PHASE}${name}`, longest);
    },
  };
}

export function drawnOut(renderer) {
  const gl = renderer.getContext();
  const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  let finished = !sync;
  return () => {
    if (!finished) {
      const status = gl.clientWaitSync(sync, 0, 0);
      finished = status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED;
      if (finished) gl.deleteSync(sync);
    }
    return finished && renderer.info.programs.every((program) => program.isReady());
  };
}

export function aimedAt(search = location.search) {
  const at = (new URLSearchParams(search).get('at') || '').split(',').map(Number);
  return at.length === 3 && at.every(Number.isFinite) && at[2] > 0 ? { x: at[0], y: at[1], radius: at[2] } : null;
}

export const startDrawing = () => performance.mark(DRAWING);

export const reached = (name) => performance.measure(`${PHASE}${name}`, { start: 0, end: performance.now() });

export function timed(name, work) {
  const start = performance.now();
  const done = () => performance.measure(`${PHASE}${name}`, { start, end: performance.now() });
  const result = work();
  if (typeof result?.then !== 'function') {
    done();
    return result;
  }
  return result.then((value) => {
    done();
    return value;
  });
}

