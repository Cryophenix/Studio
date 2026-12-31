import limits from './guard.json';
import { graphicsMemory } from './gpumemory.js';
import { frameCap, setFrameCap, steadyMs } from './pace.js';

const PENDING_KEPT = 8;

export const guardLimits = limits;

const seconds = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);

function gpuClock(gl) {
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!timer) return null;
  const pending = [];
  let open = null;
  return {
    begin() {
      if (open || pending.length >= PENDING_KEPT) return;
      open = gl.createQuery();
      gl.beginQuery(timer.TIME_ELAPSED_EXT, open);
    },
    end(kept) {
      if (!open) return;
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      if (kept) pending.push(open);
      else gl.deleteQuery(open);
      open = null;
    },
    read() {
      const done = [];
      while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const query = pending.shift();
        done.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(query);
      }
      return gl.getParameter(timer.GPU_DISJOINT_EXT) ? [] : done;
    },
  };
}

export function watchFrames(gl, { stepDown, cooled, timed, mostMB = limits.graphicsMB }) {
  const clock = gpuClock(gl);
  let slow = 0, hung = 0, checkedAt = 0, done = false, warmUntil = 0;

  function stop(why) {
    if (done) return;
    done = true;
    stepDown(why);
  }

  function cool(now) {
    if (frameCap() <= limits.steadyFps || steadyMs(now) < limits.steadyMinutes * 60000) return;
    const text = `Drawn at ${frameCap()} frames a second for ${limits.steadyMinutes} minutes without a pause: lowered to ${limits.steadyFps} to let the computer cool.`;
    console.warn(text);
    setFrameCap(limits.steadyFps, { keep: false });
    cooled(text);
  }

  function judge(ms) {
    const now = performance.now();
    if (!warmUntil) warmUntil = now + limits.warmUpMs;
    if (now < warmUntil) return;
    slow = ms > limits.slowFrameMs ? slow + 1 : 0;
    if (ms > limits.hungFrameMs) hung++;
    if (hung >= limits.hungFrames) stop(`Frames took ${seconds(ms)}`);
    else if (slow >= limits.slowFramesInRow) stop(`Frames stayed over ${seconds(limits.slowFrameMs)} (the last ${seconds(ms)})`);
  }

  return {
    begin(drawing) {
      if (!done && drawing) clock?.begin();
    },
    end(drew, { elapsedMs, settled }) {
      if (done) return;
      clock?.end(drew);
      if (clock) for (const ms of clock.read()) {
        timed?.(ms);
        judge(ms);
      }
      else if (drew && settled) judge(elapsedMs);
      const now = performance.now();
      if (done || now - checkedAt < limits.checkEveryMs) return;
      checkedAt = now;
      cool(now);
      const { totalMB } = graphicsMemory(gl);
      if (totalMB > mostMB) stop(`Graphics memory reached ${Math.round(totalMB)} MB, over the ${mostMB} MB allowed`);
    },
  };
}
