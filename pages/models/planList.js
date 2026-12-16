import { keep, kept } from './keep.js';
import { SHOWN_STATUSES, STATUS_TITLES } from './statuses.js';
import { projectUrl } from '../../engine/shared/project.js';

const API = '/api/models';

const element = (tag, props = {}, ...children) => {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children);
  return made;
};

export async function plan() {
  const answer = await fetch(`${API}/plan`).catch(() => null);
  return answer?.ok ? answer.json() : null;
}

async function decided(id, status) {
  const answer = await fetch(`${API}/plan`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, status }) });
  const said = await answer.json();
  if (!answer.ok) throw new Error(said.error ?? `${API}/plan answered ${answer.status}`);
}

export async function planList({ planned, onOpen, onFail }) {
  const part = (id) => document.getElementById(id);
  const find = part('find'), box = part('files');
  const state = { plan: planned, kind: kept('kind', planned.kinds[0].id), current: null, pictures: {} };
  for (const id of ['collection', 'makePictures', 'picturesSay']) part(id).hidden = true;

  const items = () => state.plan.kinds.flatMap((kind) => kind.items);
  const kindOf = (id) => state.plan.kinds.find((kind) => kind.items.some((item) => item.id === id));
  const shownKind = () => state.plan.kinds.find((kind) => kind.id === state.kind) ?? state.plan.kinds[0];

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

  async function decide(item, status) {
    try {
      await decided(item.id, status);
      await read();
    } catch (error) {
      onFail(error);
    }
  }

  const decisions = (item) => element('li', { className: 'decide' },
    element('button', { type: 'button', className: 'accept', textContent: 'Accept', onclick: () => decide(item, 'ready') }),
    element('button', { type: 'button', textContent: 'Refuse', onclick: () => decide(item, 'waiting') }));

  function rowsOf(item) {
    const row = element('li', { className: `file ${item.status}` }, pictureOf(item), element('div', {}, element('b', { textContent: item.title }), element('small', { textContent: item.note ?? '' })));
    row.classList.toggle('on', item.id === state.current);
    row.addEventListener('click', () => open(item));
    return item.id === state.current && item.status === 'submitted' ? [row, decisions(item)] : [row];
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

  const kindButton = (kind) => {
    const ready = kind.items.filter((item) => item.status === 'ready').length;
    const button = element('button', { type: 'button', title: `${ready} ready of ${kind.items.length}`, onclick: () => {
      state.kind = kind.id;
      keep('kind', kind.id);
      draw();
    } }, kind.title, element('small', { textContent: `${ready}/${kind.items.length}` }));
    button.setAttribute('aria-pressed', String(kind === shownKind()));
    return button;
  };

  function draw() {
    const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
    const found = shownKind().items.filter((item) => words.every((word) => `${item.title} ${item.note ?? ''} ${item.group ?? ''}`.toLowerCase().includes(word)));
    const scrolled = box.scrollTop;
    box.classList.add('plan');
    box.replaceChildren(element('div', { className: 'kinds' }, ...state.plan.kinds.map(kindButton)), ...SHOWN_STATUSES.flatMap((status) => section(status, found.filter((item) => item.status === status))));
    box.scrollTop = scrolled;
  }

  async function read() {
    const [next, pictures] = await Promise.all([plan(), fetch(`${API}/pictures`).then((answer) => (answer.ok ? answer.json() : null)).catch(() => null)]);
    if (next) state.plan = next;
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
    isFigure: (item) => kindOf(item.id)?.id === 'characters',
    item: (id) => items().find((item) => item.id === id) ?? null,
    first: () => items().find((item) => item.status === 'ready') ?? items()[0] ?? null,
    choices: () => items().filter((item) => item.file).map((item) => ({ value: item.file, label: item.title, note: STATUS_TITLES[item.status].toLowerCase(), title: item.file })),
    show(id) {
      state.current = id;
      const kind = kindOf(id);
      if (kind) state.kind = kind.id;
      draw();
    },
    focus() {
      find.focus();
      find.select();
    },
  };
}
