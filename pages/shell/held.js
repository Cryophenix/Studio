import { graphicsMemory } from '../../engine/render/gpumemory.js';
import { sleeperOf } from '../../engine/shared/asleep.js';
import { RELOAD } from '../../engine/shared/steps.js';

const contexts = [];
const drawingOn = /^(experimental-)?webgl/;
const LONGEST_MS = 30000, POLL_MS = 10;
const own = () => [...document.querySelectorAll('script[type=module][src]')].map(({ src }) => new URL(src).pathname);

function holdPage() {
  const sleeper = sleeperOf(window), { getContext } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function open(kind, ...given) {
    const made = getContext.call(this, kind, ...given);
    if (made && drawingOn.test(kind) && !contexts.includes(made)) contexts.push(made);
    return made;
  };
  const inside = () => [...document.querySelectorAll('iframe')].flatMap((frame) => {
    try {
      return frame.contentWindow.studioHeld ?? [];
    } catch {
      return [];
    }
  });
  const alive = () => [...contexts.filter((one) => !one.isContextLost())];
  const drawn = async () => {
    const until = performance.now() + LONGEST_MS, waiting = alive().filter((one) => one.fenceSync).map((one) => [one, one.fenceSync(one.SYNC_GPU_COMMANDS_COMPLETE, 0)]);
    for (const [one, fence] of waiting) {
      one.flush();
      while (fence && !one.isContextLost() && performance.now() < until && one.clientWaitSync(fence, 0, 0) === one.TIMEOUT_EXPIRED) await new Promise((resume) => setTimeout(resume, POLL_MS));
      one.deleteSync(fence);
    }
    await Promise.all(inside().map((one) => one.drawn()));
  };
  window.studioHeld = {
    sleeper,
    drawn,
    contexts: () => [...alive(), ...inside().flatMap((one) => one.contexts())],
    graphicsMB: () => [...alive().map((one) => graphicsMemory(one).totalMB), ...inside().map((one) => one.graphicsMB())].reduce((sum, one) => sum + one, 0),
    unsaved: () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })),
  };
  if (window.frameElement?.dataset.asleep) sleeper.sleep();
}

function reload() {
  const sleeper = window.studioHeld?.sleeper;
  if (!sleeper?.asleep) return location.reload();
  if (window.parent.studioHeld) return sleeper.woken().then(() => location.reload());
  return window.parent.postMessage({ studio: 'stale' }, location.origin);
}

if (window.parent !== window) holdPage();

import.meta.hot?.on(RELOAD, ({ reached }) => own().some((path) => reached.includes(path)) && reload());
import.meta.hot?.on('vite:beforeUpdate', () => window.studioHeld?.sleeper.woken());
