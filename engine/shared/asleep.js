const sleepers = new WeakMap();

function reachable(frame) {
  try {
    return frame.contentDocument ? frame.contentWindow : null;
  } catch {
    return null;
  }
}

function sleeper(win) {
  const { document } = win, asked = new Map(), heard = new Set(), sounds = new Set(), waiting = [];
  const request = win.requestAnimationFrame.bind(win), cancel = win.cancelAnimationFrame.bind(win), every = win.setInterval.bind(win);
  let asleep = false, count = 0, resumed = [];

  function schedule(id) {
    asked.get(id).pending = request((now) => {
      const frame = asked.get(id);
      if (asleep) return void (frame.pending = 0);
      asked.delete(id);
      frame.work.call(win, now);
    });
  }

  win.requestAnimationFrame = (work) => {
    asked.set(++count, { work, pending: 0 });
    if (!asleep) schedule(count);
    return count;
  };
  win.cancelAnimationFrame = (id) => {
    if (asked.get(id)?.pending) cancel(asked.get(id).pending);
    asked.delete(id);
  };
  win.setInterval = (work, ms, ...given) => every(typeof work === 'function' ? () => { if (!asleep) work.apply(win, given); } : work, ms);

  const media = win.HTMLMediaElement.prototype, { play } = media;
  media.play = function start() {
    if (asleep) {
      resumed.push(this);
      return Promise.resolve();
    }
    heard.add(this);
    const stopped = () => this.paused && heard.delete(this);
    this.addEventListener('pause', stopped, { once: true });
    this.addEventListener('ended', stopped, { once: true });
    return play.call(this);
  };
  const { AudioContext } = win;
  if (AudioContext) win.AudioContext = class extends AudioContext {
    constructor(...given) {
      super(...given);
      sounds.add(this);
    }
  };

  const { get } = Object.getOwnPropertyDescriptor(win.Document.prototype, 'hidden');
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => asleep || get.call(document) });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (document.hidden ? 'hidden' : 'visible') });
  const told = () => document.dispatchEvent(new win.Event('visibilitychange', { bubbles: true }));
  const inside = () => [...document.querySelectorAll('iframe')].map(reachable).filter(Boolean).map(sleeperOf);

  return {
    get asleep() {
      return asleep;
    },
    inside,
    woken: () => (asleep ? new Promise((resume) => waiting.push(resume)) : Promise.resolve()),
    sleep() {
      if (asleep) return;
      asleep = true;
      told();
      const playing = [...new Set([...document.querySelectorAll('video, audio'), ...heard])].filter((one) => !one.paused);
      const running = [...sounds].filter((one) => one.state === 'running');
      for (const one of playing) one.pause();
      for (const one of running) one.suspend();
      resumed = [...playing, ...running];
      for (const one of inside()) one.sleep();
    },
    wake() {
      if (!asleep) return;
      asleep = false;
      for (const one of resumed.splice(0)) (one.resume ? one.resume() : play.call(one)).catch(() => {});
      for (const [id, { pending }] of asked) if (!pending) schedule(id);
      told();
      for (const one of inside()) one.wake();
      for (const resume of waiting.splice(0)) resume();
    },
  };
}

export function sleeperOf(win) {
  if (!sleepers.has(win.document)) sleepers.set(win.document, win.studioHeld?.sleeper ?? sleeper(win));
  return sleepers.get(win.document);
}
