import './settings.css';

const WORD = 'settings';
const WIDTH = 300;
const GAP = 6;
const EDGE = 8;
const BUTTON_TITLE = 'Everything that changes what is shown, and how';

const askedOpen = new URLSearchParams(location.search).get(WORD) === 'open';
let menu = null, button = null, opened = false;

const made = (tag, props = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children.flat());
  return element;
};

function place() {
  const { bottom, right } = button.getBoundingClientRect();
  const width = Math.min(WIDTH, innerWidth - 2 * EDGE);
  Object.assign(menu.style, { width: `${width}px`, top: `${bottom + GAP}px`, left: `${Math.max(EDGE, Math.min(right, innerWidth - EDGE) - width)}px`, maxHeight: `${innerHeight - bottom - GAP - EDGE}px` });
}

function build(bar, before, title) {
  menu = made('div', { id: WORD, className: 'settings', popover: 'auto' });
  button = made('button', { id: 'settingsButton', type: 'button', title, textContent: 'Settings' });
  button.popoverTargetElement = menu;
  bar.insertBefore(button, before);
  document.body.append(menu);
  menu.addEventListener('beforetoggle', (event) => {
    if (event.newState === 'open') place();
    button.setAttribute('aria-expanded', String(event.newState === 'open'));
  });
  menu.addEventListener('keydown', (event) => event.stopPropagation());
  addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !menu.matches(':popover-open')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    menu.hidePopover();
  }, true);
  addEventListener('resize', () => {
    if (menu.matches(':popover-open')) place();
  });
}

const settingRow = ({ label, title, control }) => (label ? made('label', { title }, made('span', { textContent: label }), control) : control);

export function settingsMenu(sections, { bar = document.querySelector('.top'), before = null, title = BUTTON_TITLE } = {}) {
  if (!menu) build(bar, before, title);
  const visible = sections.map(({ title: heading, rows }) => [heading, rows.filter((row) => row.shown !== false)]).filter(([, rows]) => rows.length);
  menu.replaceChildren(...visible.map(([heading, rows]) => made('section', {}, made('h3', { textContent: heading }), rows.map(settingRow))));
  button.hidden = !visible.length;
  if (askedOpen && !opened && visible.length) {
    opened = true;
    menu.showPopover();
  }
  return menu;
}

export function choice(entries, value, onPick) {
  const option = ([id, words]) => new Option(words, id);
  const select = made('select', {}, entries.map((entry) => (Array.isArray(entry[1]) ? made('optgroup', { label: entry[0] }, entry[1].map(option)) : option(entry))));
  select.value = value;
  select.addEventListener('change', () => {
    select.blur();
    onPick(select.value);
  });
  return select;
}

export function toggle(on, onChange) {
  const box = made('input', { type: 'checkbox', checked: on });
  box.addEventListener('change', () => onChange(box.checked));
  return box;
}
