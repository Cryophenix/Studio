import { Governor } from '../../engine/world/governor.js';
import { TIERS, tierFor } from '../../engine/world/tiers.js';
import { Tour, tourLine } from '../../engine/world/tour.js';

const CHOICE = 'studio-world-tier';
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
  return { name: TIERS[named] ? named : asked.has('shot') ? 'strong' : tierFor(card), isHeld: Boolean(TIERS[named]) || asked.has('shot') };
}

function made(tag, words, ...children) {
  const element = Object.assign(document.createElement(tag), words);
  element.append(...children);
  return element;
}

export function createPacing({ world, isHeld, asked, panel, stops, stand, stopped }) {
  const { canvas, context } = world, governor = new Governor(world, { pixels: canvas.width * canvas.height, held: isHeld });
  const line = made('p', { className: 'soft' }), report = made('p', { hidden: true }), copy = made('button', { type: 'button', textContent: 'Copy', hidden: true });
  let tour = null, saidAt = 0, opened = false;

  function finished(facts) {
    tour = null;
    stopped();
    report.textContent = tourLine(facts, { choice: governor.line, card: context.card, width: canvas.width, height: canvas.height });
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
      next.searchParams.delete('tier');
      location.replace(next);
      location.reload();
    } }, ...Object.entries(TITLES).map(([value, textContent]) => made('option', { value, textContent })));
    choice.value = asked.get('tier') ?? kept();
    copy.onclick = () => navigator.clipboard.writeText(report.textContent).then(() => { copy.textContent = 'Copied'; });
    panel.append(made('h2', { textContent: 'Settings' }), made('label', { className: 'meter' }, 'Drawing', choice), line, ...(stops?.length ? [made('button', { type: 'button', textContent: 'Tour of 30 seconds', onclick: start })] : []), report, copy);
    panel.hidden = false;
  }

  return {
    get touring() { return Boolean(tour); },
    ready() {
      if (!opened && stops?.length && asked.get('tour') === '1') start();
      opened = true;
    },
    move: (now) => { tour?.frame(now); },
    before: () => governor.begin(),
    after(now, drawn) {
      governor.end(now, drawn);
      if (now - saidAt < SAID_EVERY_MS) return;
      saidAt = now;
      line.textContent = governor.line;
    },
  };
}
