import pages from 'virtual:studio-pages';
import { STEP, TOLD } from '../../engine/shared/steps.js';
import { SIGNALS_HOLD, signalsOf } from '../../engine/shared/signals.mjs';

const HERE = import.meta.url;
const SHELL = new URL('./', HERE).href;
const ASKED = 'at';
const ALONE = 'alone';
const LONGEST_MS = 60000;
const QUIET_FRAMES = 300;
const PICTURE_WORDS = ['shotFacts', 'drawnFrames', 'propsReady'];
const ASSET = /\.(glb|ktx2|png|webp|jpe?g|avif|bin|mp4|webm|vrm|fbx)(\?|$)/i;

const framed = window.parent !== window;
const asked = new URLSearchParams(location.search);
const alone = Boolean(window.studioTool) || navigator.webdriver || asked.has(ALONE);
const say = (words) => window.parent.postMessage(words, location.origin);
const tell = () => say({ studio: ASKED, href: location.href, title: document.title });

function telling(change) {
  return function told(...given) {
    const result = change.apply(this, given);
    tell();
    return result;
  };
}

function tellSteps() {
  const counted = { Code: 0, Models: 0 }, own = pages.find((page) => page.folder && (location.pathname.startsWith(`/${page.name}/`) || location.pathname.startsWith(`/${page.folder}/`)))?.ready;
  const signals = signalsOf(own), began = performance.now();
  let over = false, failed = false, told = false, quiet = 0;
  say({ studio: 'opening' });
  const step = (name, done, total = 0) => {
    quiet = 0;
    if (!over) say({ studio: 'step', name, done, total });
  };
  const seen = new PerformanceObserver((list) => {
    for (const { name } of list.getEntries()) counted[ASSET.test(name) ? 'Models' : 'Code'] += 1;
    if (told) return;
    if (counted.Models) step('Models', counted.Models);
    else step('Code', counted.Code);
  });
  seen.observe({ type: 'resource', buffered: true });
  window.addEventListener(STEP, ({ detail: { name, done, total } }) => {
    told = true;
    step(name, done, total);
  });
  const finish = () => {
    if (over) return;
    over = true;
    seen.disconnect();
    say({ studio: 'ready', counted });
  };
  const promised = () => own || PICTURE_WORDS.some((word) => word in window) || window.studioHeld?.contexts().length;
  const plain = () => document.readyState === 'complete' && !promised();
  const stuck = () => failed && (quiet += 1) > QUIET_FRAMES;
  const onScreen = async () => {
    await window.studioHeld?.drawn();
    requestAnimationFrame(() => requestAnimationFrame(finish));
  };
  const look = () => {
    if (over) return;
    if (SIGNALS_HOLD(signals) || plain() || stuck() || performance.now() - began > LONGEST_MS) return void onScreen();
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  const fail = () => { failed = true; };
  window.addEventListener('error', ({ target }) => (target === window || target instanceof HTMLScriptElement) && fail(), true);
  window.addEventListener('unhandledrejection', fail);
  window.addEventListener(TOLD, finish);
  import.meta.hot?.on('vite:error', finish);
}

function leaveToShell() {
  window.navigation?.addEventListener('navigate', (event) => {
    const { url, sameDocument } = event.destination, to = new URL(url);
    if (!event.cancelable || sameDocument || event.downloadRequest !== null || event.formData || !['push', 'replace'].includes(event.navigationType)) return;
    if (to.origin !== location.origin || to.pathname === location.pathname) return;
    event.preventDefault();
    say({ studio: 'go', href: to.href });
  });
}

if (framed) {
  history.replaceState = telling(history.replaceState);
  history.pushState = telling(history.pushState);
  window.addEventListener('hashchange', tell);
  window.addEventListener('popstate', tell);
  tell();
  tellSteps();
  leaveToShell();
} else if (!alone) location.replace(`${SHELL}#${location.pathname}${location.search}${location.hash}`);
