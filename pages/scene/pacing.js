import { Governor } from '../../engine/world/governor.js';
import { TIERS, tierFor } from '../../engine/world/tiers.js';
import { Tour, tourLine } from '../../engine/world/tour.js';
import { frameCap, frameCaps, onFrameCap, setFrameCap } from '../../engine/render/pace.js';
import { guardFrames } from './guard.js';

const CHOICE = 'studio-world-tier';
const STEPPED = 'stepped';
const SAID_EVERY_MS = 500;
const TITLES = { '': 'Automatic', weak: 'Light', middle: 'Middle', strong: 'Full' };

const kept = () => {
  try {
    return localStorage.getItem(CHOICE) ?? '';
  } catch {
    return '';
  }
};

export function chosenTier(asked, card) {
  const own = asked.has('shot') ? '' : kept(), named = asked.get('tier') ?? own;
  return { name: TIERS[named] ? named : asked.has('shot') ? 'strong' : tierFor(card), isHeld: (Boolean(TIERS[named]) && !asked.has(STEPPED)) || asked.has('shot') };
}

function lighterThan(name) {
  const names = Object.keys(TIERS), next = names[names.indexOf(name) - 1], address = new URL(location.href);
  if (!next) return null;
  address.searchParams.set('tier', next);
  address.searchParams.set(STEPPED, '1');
  return { label: TIERS[next].label, address };
}

function made(tag, words, ...children) {
  const element = Object.assign(document.createElement(tag), words);
  element.append(...children);
  return element;
}

export function createPacing({ world, isHeld, asked, panel, tell, stops, stand, stopped, redraw }) {
  const { canvas, context } = world, governor = new Governor(world, { pixels: canvas.width * canvas.height, held: isHeld });
  const line = made('p', { className: 'soft' }), report = made('p', { hidden: true }), copy = made('button', { type: 'button', textContent: 'Copy', hidden: true });
  let tour = null, saidAt = 0, opened = false, drewAt = null, paused = false;
  function pause(on) {
    paused = on;
    drewAt = null;
    redraw();
  }
  const guard = guardFrames(context.gl, { off: navigator.webdriver || asked.has('shot'), label: world.tier.label, lighter: lighterThan(world.name), where: 'Settings', timed: (ms) => governor.timed(ms), pause, tell });
  document.addEventListener('visibilitychange', () => { drewAt = null; });

  function finished(facts) {
    tour = null;
    stopped();
    report.textContent = tourLine(facts, { choice: governor.line, card: context.card, width: canvas.width, height: canvas.height, cap: frameCap() });
    report.hidden = copy.hidden = false;
    window.studioTour = { ...facts, line: report.textContent, step: governor.at };
  }
  function start() {
    report.hidden = copy.hidden = true;
    tour = new Tour(stops, { stand, done: finished });
  }

  if (!asked.has('shot')) {
    const choice = made('select', { ariaLabel: 'Drawing', onchange() {
      if (choice.value) localStorage.setItem(CHOICE, choice.value);
      else localStorage.removeItem(CHOICE);
      const next = new URL(location.href);
      for (const word of ['tier', STEPPED]) next.searchParams.delete(word);
      location.replace(next);
      location.reload();
    } }, ...Object.entries(TITLES).map(([value, textContent]) => made('option', { value, textContent })));
    choice.value = asked.get('tier') ?? kept();
    copy.onclick = () => navigator.clipboard.writeText(report.textContent).then(() => { copy.textContent = 'Copied'; });
    const cap = made('select', { ariaLabel: 'Frames a second', onchange() { setFrameCap(Number(cap.value)); } }, ...frameCaps().map((fps) => made('option', { value: String(fps), textContent: String(fps) })));
    const showCap = () => { cap.value = String(frameCap()); };
    showCap();
    onFrameCap(showCap);
    panel.append(made('h2', { textContent: 'Settings' }), made('label', { className: 'meter' }, 'Drawing', choice), made('label', { className: 'meter' }, 'Frames a second', cap), line, ...(stops?.length ? [made('button', { type: 'button', textContent: 'Tour of 30 seconds', onclick: start })] : []), report, copy);
    panel.hidden = false;
  }

  return {
    get touring() { return Boolean(tour); },
    get paused() { return paused; },
    pause,
    ready() {
      if (!opened && stops?.length && asked.get('tour') === '1') start();
      opened = true;
    },
    move: (now) => { tour?.frame(now); },
    before: () => guard.begin(true),
    after(now, drawn, { alone = false } = {}) {
      const elapsedMs = drawn && drewAt !== null ? now - drewAt : 0;
      drewAt = drawn ? now : null;
      guard.end(drawn, { elapsedMs, settled: elapsedMs > 0 });
      governor.end(now, drawn && !alone);
      if (now - saidAt < SAID_EVERY_MS) return;
      saidAt = now;
      line.textContent = governor.line;
    },
  };
}
