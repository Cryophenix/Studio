import { graphicsMemory } from '../render/gpumemory.js';

const MB = 1048576;
const POLL_MS = 10;
export const ARRIVALS = ['code ready', 'first image', 'seen complete', 'all loaded'];

const marks = {}, heard = [], frames = [];
let drawing = null;

const rounded = (value, k = 10) => Math.round(value * k) / k;

// a frame and a script count for the mark that comes next after they start, also when the browser tells of them later
function weigh() {
  let since = 0;
  for (const mark of Object.values(marks)) {
    const within = ({ startTime }) => startTime >= since && startTime < mark.ms;
    mark.slowestFrameMs = Math.max(0, ...frames.filter(within).map(({ duration }) => Math.round(duration)));
    mark.longest = null;
    for (const { startTime, duration } of frames.flatMap(({ scripts }) => scripts).filter(within)) if (!mark.longest || duration > mark.longest.ms) mark.longest = { at: rounded(startTime), ms: rounded(duration) };
    since = mark.ms;
  }
}

try {
  new PerformanceObserver((list) => {
    if (marks[ARRIVALS.at(-1)]) return;
    frames.push(...list.getEntries().map(({ startTime, duration, scripts }) => ({ startTime, duration, scripts: scripts.map((one) => ({ startTime: one.startTime, duration: one.duration })) })));
    weigh();
  }).observe({ type: 'long-animation-frame', buffered: true });
} catch {}

function fetched() {
  const entries = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')];
  return { files: entries.length, MB: rounded(entries.reduce((sum, { encodedBodySize }) => sum + (encodedBodySize || 0), 0) / MB) };
}

export const countArrivalsOf = (counted) => { drawing = counted; };

export const onArrival = (hear) => {
  heard.push(hear);
  hear(marks);
};

function pictureOut() {
  const { gl } = drawing, sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  return new Promise((done) => {
    const look = () => {
      const status = gl.clientWaitSync(sync, 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) return setTimeout(look, POLL_MS);
      gl.deleteSync(sync);
      done();
    };
    look();
  });
}

function mark(name) {
  marks[name] = {
    ms: Math.round(performance.now()), ...fetched(),
    programs: drawing?.programs() ?? 0,
    graphicsMB: drawing ? graphicsMemory(drawing.gl).totalMB : 0,
    heapMB: rounded((performance.memory?.usedJSHeapSize ?? 0) / MB),
  };
  weigh();
  performance.measure(`phase:${name}`, { start: 0, end: performance.now() });
  for (const hear of heard) hear(marks);
}

export async function arrived(name, { drawn = false } = {}) {
  if (marks[name]) return;
  if (drawn) await pictureOut();
  if (!marks[name]) mark(name);
}

globalThis.studioArrival = marks;
