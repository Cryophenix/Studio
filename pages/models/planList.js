import { keep, kept } from './keep.js';
import { SHOWN_STATUSES, STATUS_TITLES, plannedModels } from './cells.js';
import { decide, readPlan } from './planned.js';
import { projectUrl } from '../../engine/shared/project.js';

const API = '/api/models';
const FIGURE_COLUMN = 'body';

const element = (tag, props = {}, ...children) => {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children);
  return made;
};

const modelTables = (plan) => plan.tables.filter((table) => table.columns.some((column) => column.model));

export async function planList({ planned, onOpen, onFail }) {
  const part = (id) => document.getElementById(id);
  const find = part('find'), box = part('files');
  const state = { plan: planned, items: plannedModels(planned), kind: kept('kind', modelTables(planned)[0].id), current: null, pictures: {} };
  for (const id of ['makePictures', 'picturesSay']) part(id).hidden = true;

  const shownKind = () => modelTables(state.plan).find((table) => table.id === state.kind) ?? modelTables(state.plan)[0];
  const itemsOf = (table) => state.items.filter((item) => item.table === table.id);
  const itemNamed = (id) => state.items.find((item) => item.id === id) ?? null;

  function pictureOf(item) {
    const made = item.file && state.pictures[item.file];
    const src = made ? `${API}/picture?path=${encodeURIComponent(item.file)}&k=${made.key}` : item.picture && projectUrl(item.picture);
    return src ? element('img', { alt: '', loading: 'lazy', src }) : element('i', { className: 'nopicture' });
  }

  function open(item) {
    state.current = item.id;
    draw();
    onOpen(item);
  }

  async function decided(item, status) {
    try {
      await decide(item, status);
      await read();
    } catch (error) {
      onFail(error);
    }
  }

  const decisions = (item) => element('li', { className: 'decide' },
    element('button', { type: 'button', className: 'accept', textContent: 'Accept', onclick: () => decided(item, 'done') }),
    element('button', { type: 'button', textContent: 'Refuse', onclick: () => decided(item, 'pending') }));

  function rowsOf(item) {
    const row = element('li', { className: `file ${item.status}` }, pictureOf(item), element('div', {}, element('b', { textContent: item.title }), element('small', { textContent: item.note ?? '' })));
    row.classList.toggle('on', item.id === state.current);
    row.addEventListener('click', () => open(item));
    return item.id === state.current && item.status === 'proposed' ? [row, decisions(item)] : [row];
  }

  function section(status, listed) {
    const groups = [...new Set(listed.map((item) => item.group ?? ''))];
    return [
      element('h2', {}, STATUS_TITLES[status], element('span', { textContent: String(listed.length) })),
      ...groups.flatMap((group) => [
        ...(group ? [element('h3', { textContent: group })] : []),
        element('ul', { className: 'rows' }, ...listed.filter((item) => (item.group ?? '') === group).flatMap(rowsOf)),
      ]),
    ];
  }

  const kindButton = (table) => {
    const items = itemsOf(table), done = items.filter((item) => item.status === 'done').length;
    const button = element('button', { type: 'button', title: `${done} done of ${items.length}`, onclick: () => {
      state.kind = table.id;
      keep('kind', table.id);
      draw();
    } }, table.title, element('small', { textContent: `${done}/${items.length}` }));
    button.setAttribute('aria-pressed', String(table === shownKind()));
    return button;
  };

  function draw() {
    const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
    const found = itemsOf(shownKind()).filter((item) => words.every((word) => `${item.title} ${item.note ?? ''} ${item.group ?? ''}`.toLowerCase().includes(word)));
    const scrolled = box.scrollTop;
    box.classList.add('plan');
    box.replaceChildren(element('div', { className: 'kinds' }, ...modelTables(state.plan).map(kindButton)), ...SHOWN_STATUSES.flatMap((status) => section(status, found.filter((item) => item.status === status))));
    box.scrollTop = scrolled;
  }

  async function read() {
    const [next, pictures] = await Promise.all([readPlan(), fetch(`${API}/pictures`).then((answer) => (answer.ok ? answer.json() : null)).catch(() => null)]);
    if (next) Object.assign(state, { plan: next, items: plannedModels(next) });
    if (pictures) state.pictures = pictures.pictures;
    draw();
  }

  find.addEventListener('input', draw);
  find.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') box.querySelector('li.file')?.click();
    if (event.key !== 'Escape') return;
    find.value = '';
    draw();
    find.blur();
  });
  addEventListener('focus', read);
  draw();
  read();

  return {
    kindOf: () => null,
    isFigure: (item) => item.column === FIGURE_COLUMN,
    item: itemNamed,
    first: () => state.items.find((item) => item.status === 'done') ?? state.items[0] ?? null,
    choices: () => state.items.filter((item) => item.file).map((item) => ({ value: item.file, label: item.title, note: STATUS_TITLES[item.status].toLowerCase(), title: item.file })),
    show(id) {
      state.current = id;
      const item = itemNamed(id);
      if (item) state.kind = item.table;
      draw();
      box.querySelector('li.on')?.scrollIntoView({ block: 'nearest' });
    },
    focus() {
      find.focus();
      find.select();
    },
  };
}
