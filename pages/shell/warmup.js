const IDLE_MS = 3000;
const CHECK_MS = 500;
const LONGEST_MS = 60000;
const ACTS = ['pointerdown', 'pointermove', 'keydown', 'wheel'];

export function warmUp({ kept, addresses }) {
  const waiting = [...addresses], watched = new WeakSet();
  let actedAt = performance.now(), preparing = null, began = 0;

  function acted() {
    actedAt = performance.now();
    if (!preparing) return;
    const page = preparing;
    preparing = null;
    if (page === kept.shown || page.step?.name === 'First picture') return;
    waiting.unshift(page.path);
    kept.drop(page);
  }

  function watch(win) {
    if (!win || watched.has(win)) return;
    watched.add(win);
    for (const act of ACTS) win.addEventListener(act, acted, { capture: true, passive: true });
  }

  watch(window);
  setInterval(() => {
    watch(kept.shown?.window);
    if (preparing) {
      if (preparing.step?.name === 'First picture' || performance.now() - began > LONGEST_MS) preparing = null;
      return;
    }
    if (document.hidden || !kept.shown?.ready || !kept.roomy() || performance.now() - actedAt < IDLE_MS) return;
    const path = waiting.shift();
    if (!path || kept.at(path)) return;
    began = performance.now();
    preparing = kept.prepare(new URL(path, location.origin));
  }, CHECK_MS);
}
