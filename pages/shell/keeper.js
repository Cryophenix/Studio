const ROOMY = (navigator.deviceMemory ?? 8) >= 8;
const BUDGET = { graphicsMB: ROOMY ? 4000 : 700, heap: 0.5, contexts: 10 };

const reached = (page) => {
  try {
    return page.frame.contentDocument ? page.frame.contentWindow : null;
  } catch {
    return null;
  }
};

export function keeper({ stage, onLoad }) {
  const pages = new Map();
  let shown = null;

  const addressOf = ({ pathname, search, hash }) => `${pathname}${search}${hash}`;
  const heldOf = (page) => page.window?.studioHeld;

  function make(path) {
    const frame = Object.assign(document.createElement('iframe'), { className: 'page', title: 'The page' });
    const page = { path, frame, address: path, title: '', ready: false, stale: false, step: null, seen: 0, get window() { return reached(page); } };
    frame.addEventListener('load', () => onLoad(page));
    pages.set(path, page);
    return page;
  }

  function place(page, url) {
    page.frame.src = url.href;
    stage.prepend(page.frame);
  }

  function drop(page) {
    const contexts = heldOf(page)?.contexts() ?? [];
    page.frame.remove();
    for (const context of contexts) context.getExtension('WEBGL_lose_context')?.loseContext();
    pages.delete(page.path);
    if (shown === page) shown = null;
  }

  const spent = () => ({
    graphicsMB: [...pages.values()].reduce((sum, page) => sum + (heldOf(page)?.graphicsMB() ?? 0), 0),
    contexts: [...pages.values()].reduce((sum, page) => sum + (heldOf(page)?.contexts().length ?? 0), 0),
    heap: performance.memory ? performance.memory.usedJSHeapSize / performance.memory.jsHeapSizeLimit : 0,
  });
  const over = (now) => Object.keys(BUDGET).some((what) => now[what] > BUDGET[what]);
  const droppable = () => [...pages.values()].filter((page) => page !== shown && !heldOf(page)?.unsaved()).sort((one, other) => one.seen - other.seen);

  return {
    spent,
    drop,
    at: (path) => pages.get(path),
    of: (source) => [...pages.values()].find(({ frame }) => frame.contentWindow === source),
    get shown() {
      return shown;
    },
    show(path) {
      const next = pages.get(path) ?? null;
      if (shown && shown !== next) {
        shown.seen = Date.now();
        shown.frame.dataset.asleep = '1';
        heldOf(shown)?.sleeper.sleep();
      }
      shown = next;
      if (!next) return;
      delete next.frame.dataset.asleep;
      heldOf(next)?.sleeper.wake();
    },
    load(url) {
      const page = pages.get(url.pathname) ?? make(url.pathname);
      Object.assign(page, { address: addressOf(url), ready: false, stale: false, step: null });
      shown = page;
      if (page.frame.isConnected) page.window ? page.window.location.replace(url.href) : (page.frame.src = url.href);
      else place(page, url);
    },
    prepare(url) {
      const page = make(url.pathname);
      page.address = addressOf(url);
      page.frame.dataset.asleep = '1';
      place(page, url);
      return page;
    },
    roomy: () => Object.entries(spent()).every(([what, now]) => now < BUDGET[what] / 2),
    moved(page, url) {
      page.address = addressOf(url);
      if (url.pathname === page.path) return;
      pages.delete(page.path);
      const other = pages.get(url.pathname);
      if (other) drop(other);
      page.path = url.pathname;
      pages.set(page.path, page);
    },
    tend() {
      for (const page of droppable()) if (page.stale) drop(page);
      const now = spent(), [oldest] = droppable();
      if (over(now) && oldest) drop(oldest);
    },
  };
}
