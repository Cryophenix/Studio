import { hasSkeleton, kindWords } from './counts.js';
import { keep, kept } from './keep.js';

const RECENT = 8;
const OPEN_UP_TO = 12;
const READERS = 4;
const MAGIC = 0x46546c67;
const HEAD = 20;
const FILTERS = {
  all: () => true,
  rigged: (kind) => kind?.rigged,
  clips: (kind) => kind?.clips > 0,
  static: (kind) => kind && !kind.rigged,
};

const element = (tag, props = {}, ...children) => {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children);
  return made;
};

async function headOf(url) {
  const response = await fetch(url);
  const reader = response.body.getReader();
  let bytes = new Uint8Array(0), need = HEAD;
  while (bytes.length < need) {
    const { done, value } = await reader.read();
    if (done) break;
    const joined = new Uint8Array(bytes.length + value.length);
    joined.set(bytes);
    joined.set(value, bytes.length);
    bytes = joined;
    if (need === HEAD && bytes.length >= HEAD) {
      const data = new DataView(bytes.buffer);
      if (data.getUint32(0, true) !== MAGIC) break;
      need = HEAD + data.getUint32(12, true);
    }
  }
  reader.cancel().catch(() => {});
  if (bytes.length < need || need === HEAD) return null;
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(HEAD, need)));
  return { rigged: hasSkeleton(json), clips: json.animations?.length ?? 0 };
}

export function picker({ urls, content, onOpen, onPeek }) {
  const box = document.getElementById('picker');
  const find = box.querySelector('#find'), files = box.querySelector('#files'), filters = box.querySelector('#kinds');
  const paths = Object.keys(urls);
  const kinds = new Map(Object.entries(kept('kinds', {})).filter(([path]) => urls[path]).map(([path, [rigged, clips]]) => [path, { rigged: Boolean(rigged), clips }]));
  const state = { current: '', filter: FILTERS[kept('filter', 'all')] ? kept('filter', 'all') : 'all', folders: kept('folders', {}), recent: kept('recent', []).filter((path) => urls[path]), drawing: false };
  const folderOf = (path) => {
    const folder = path.slice(0, path.lastIndexOf('/'));
    return folder === content ? '' : folder.startsWith(`${content}/`) ? folder.slice(content.length + 1) : folder;
  };
  const folders = [...new Set(paths.map(folderOf))].sort();

  function row(path, folderShown) {
    const kind = kinds.get(path);
    const name = path.split('/').pop();
    const item = element('li', { title: path }, element('span', { textContent: name }), element('small', { textContent: folderShown ? [folderOf(path) || content, kindWords(kind)].filter(Boolean).join(' · ') : kindWords(kind) }));
    item.dataset.path = path;
    item.classList.toggle('on', path === state.current);
    item.classList.toggle('rigged', Boolean(kind?.rigged));
    item.addEventListener('click', () => onOpen(path));
    return item;
  }

  function draw() {
    state.drawing = false;
    const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = (path) => FILTERS[state.filter](kinds.get(path)) && words.every((word) => path.toLowerCase().includes(word));
    const groups = [];
    const recent = state.recent.filter(shown);
    if (recent.length && !words.length) groups.push(element('div', { className: 'folder' }, element('div', { className: 'head recent', textContent: 'Opened last' }), element('ul', { className: 'list' }, ...recent.map((path) => row(path, true)))));
    for (const folder of folders) {
      const inside = paths.filter((path) => folderOf(path) === folder && shown(path));
      if (!inside.length) continue;
      const total = paths.filter((path) => folderOf(path) === folder).length;
      const open = words.length > 0 || (state.folders[folder] ?? total <= OPEN_UP_TO);
      const rigged = inside.filter((path) => kinds.get(path)?.rigged).length;
      const head = element('button', { type: 'button', className: 'head' }, element('i'), element('span', { textContent: folder || content }), element('small', { textContent: `${rigged ? `${rigged} rigged · ` : ''}${inside.length}` }));
      head.setAttribute('aria-expanded', String(open));
      head.addEventListener('click', () => {
        state.folders[folder] = !open;
        keep('folders', state.folders);
        draw();
      });
      const group = element('div', { className: 'folder' }, head);
      if (open) group.append(element('ul', { className: 'list' }, ...[...inside].sort((a, b) => Number(Boolean(kinds.get(b)?.rigged)) - Number(Boolean(kinds.get(a)?.rigged)) || a.localeCompare(b)).map((path) => row(path, false))));
      groups.push(group);
    }
    if (!groups.length) groups.push(element('p', { className: 'say', textContent: paths.length ? 'No file found.' : 'No glb in the content folder: drop one on the page.' }));
    const scrolled = files.scrollTop;
    files.replaceChildren(...groups);
    files.scrollTop = scrolled;
    for (const button of filters.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.kind === state.filter));
      const count = paths.filter((path) => FILTERS[button.dataset.kind](kinds.get(path))).length;
      button.querySelector('small').textContent = String(count);
    }
  }

  const later = () => {
    if (state.drawing) return;
    state.drawing = true;
    requestAnimationFrame(draw);
  };

  for (const [kind, label] of [['all', 'All'], ['rigged', 'Rigged'], ['clips', 'Clips'], ['static', 'Static']]) {
    const button = element('button', { type: 'button', title: { all: 'Every file', rigged: 'Files with a skeleton', clips: 'Files with clips', static: 'Files without a skeleton' }[kind] }, label, element('small'));
    button.dataset.kind = kind;
    button.addEventListener('click', () => {
      state.filter = kind;
      keep('filter', kind);
      draw();
    });
    filters.append(button);
  }
  find.addEventListener('input', draw);
  find.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') files.querySelector('li')?.click();
    if (event.key === 'Escape') {
      find.value = '';
      draw();
      onPeek(false);
    }
  });

  async function readKinds() {
    const queue = [...paths];
    const reader = async () => {
      for (let path = queue.shift(); path; path = queue.shift()) {
        const kind = await headOf(urls[path]).catch(() => null);
        if (!kind) continue;
        const was = kinds.get(path);
        kinds.set(path, kind);
        if (was?.rigged !== kind.rigged || was?.clips !== kind.clips) later();
      }
    };
    await Promise.all(Array.from({ length: READERS }, reader));
    keep('kinds', Object.fromEntries([...kinds].map(([path, kind]) => [path, [Number(kind.rigged), kind.clips]])));
  }

  draw();
  readKinds();

  return {
    kindOf: (path) => kinds.get(path) ?? null,
    show(path) {
      state.current = path;
      if (urls[path]) {
        state.recent = [path, ...state.recent.filter((one) => one !== path)].slice(0, RECENT);
        keep('recent', state.recent);
      }
      draw();
    },
    focus() {
      find.focus();
      find.select();
    },
  };
}
