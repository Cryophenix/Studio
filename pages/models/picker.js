import { hasSkeleton, kindWords } from './counts.js';
import { keep, kept } from './keep.js';
import { collectionsOf } from '../../engine/shared/collections.js';

const API = '/api/models';
const RECENT = 6;
const OPEN_UP_TO = 24;
const READERS = 4;
const MAGIC = 0x46546c67;
const HEAD = 20;
const POLL_MS = 2000;
const FILTERS = {
  all: () => true,
  rigged: (kind) => kind?.rigged,
  static: (kind) => kind && !kind.rigged,
};
const FILTER_WORDS = [['all', 'All', 'Every file'], ['rigged', 'Characters', 'Files with a skeleton'], ['static', 'Props', 'Files without a skeleton']];

const element = (tag, props = {}, ...children) => {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children);
  return made;
};

export const modelName = (path) => path.split('/').pop().replace(/\.glb$/i, '');
const breakable = (name) => name.replace(/([_.-])/g, '$1​');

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

export async function picker({ urls, content, onOpen, onClose }) {
  const collections = await collectionsOf('models', { every: 'Every collection' });
  const collected = (path) => collections.shows(path) || collections.shows(modelName(path));
  const box = document.getElementById('picker');
  const find = box.querySelector('#find'), files = box.querySelector('#files'), filters = box.querySelector('#kinds');
  const make = box.querySelector('#makePictures'), said = box.querySelector('#picturesSay');
  const paths = Object.keys(urls);
  const kinds = new Map(Object.entries(kept('kinds', {})).filter(([path]) => urls[path]).map(([path, [rigged, clips]]) => [path, { rigged: Boolean(rigged), clips }]));
  const state = { current: '', filter: FILTERS[kept('filter', 'all')] ? kept('filter', 'all') : 'all', folders: kept('folders', {}), recent: kept('recent', []).filter((path) => urls[path]), drawing: false, pictures: {}, desk: false, busy: false, missing: 0 };
  const folderOf = (path) => {
    const folder = path.slice(0, path.lastIndexOf('/'));
    return folder === content ? '' : folder.startsWith(`${content}/`) ? folder.slice(content.length + 1) : folder;
  };
  const folders = [...new Set(paths.map(folderOf))].sort();

  function pictureOf(path) {
    const picture = state.pictures[path];
    if (!picture) return element('i', { className: 'nopicture' });
    const image = element('img', { alt: '', loading: 'lazy', src: `${API}/picture?path=${encodeURIComponent(path)}&k=${picture.key}` });
    image.classList.toggle('stale', !picture.current);
    return image;
  }

  function opening(item, path) {
    item.dataset.path = path;
    item.title = path;
    item.classList.toggle('on', path === state.current);
    item.addEventListener('click', () => onOpen(path));
    item.append(collections.mark(element('button', { type: 'button', className: 'collect-button', title: 'The collections this model belongs to', textContent: '+' }), path));
    return item;
  }

  function row(path, folderShown) {
    const kind = kinds.get(path);
    const words = [folderShown && (folderOf(path) || content), kindWords(kind)].filter(Boolean);
    return opening(element('li', { className: 'file' }, pictureOf(path), element('div', {}, element('b', { textContent: breakable(modelName(path)) }), element('small', { textContent: words.join(' · ') }))), path);
  }

  const tile = (path) => opening(element('li', { className: 'tile' }, pictureOf(path), element('span', { textContent: breakable(modelName(path)) })), path);

  function draw() {
    state.drawing = false;
    const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = (path) => collected(path) && FILTERS[state.filter](kinds.get(path)) && words.every((word) => path.toLowerCase().includes(word));
    const groups = [];
    const recent = state.recent.filter((path) => path !== state.current && shown(path));
    if (recent.length && !words.length) groups.push(element('div', { className: 'folder' }, element('div', { className: 'head recent', textContent: 'Opened last' }), element('ul', { className: 'rows' }, ...recent.map((path) => row(path, true)))));
    for (const folder of folders) {
      const inside = paths.filter((path) => folderOf(path) === folder && shown(path)).sort((a, b) => a.localeCompare(b));
      if (!inside.length) continue;
      const total = paths.filter((path) => folderOf(path) === folder).length;
      const open = words.length > 0 || (state.folders[folder] ?? (collections.picked ? inside.length : total) <= OPEN_UP_TO);
      const characters = inside.filter((path) => kinds.get(path)?.rigged || kinds.get(path)?.clips), props = inside.filter((path) => !characters.includes(path));
      const head = element('button', { type: 'button', className: 'head' }, element('i'), element('span', { textContent: folder || content }), element('small', { textContent: String(inside.length) }));
      head.setAttribute('aria-expanded', String(open));
      head.addEventListener('click', () => {
        state.folders[folder] = !open;
        keep('folders', state.folders);
        draw();
      });
      const group = element('div', { className: 'folder' }, head);
      if (open && characters.length) group.append(element('ul', { className: 'rows' }, ...characters.map((path) => row(path, false))));
      if (open && props.length) group.append(props.some((path) => state.pictures[path]) ? element('ul', { className: 'tiles' }, ...props.map(tile)) : element('ul', { className: 'rows plain' }, ...props.map((path) => row(path, false))));
      groups.push(group);
    }
    if (!groups.length) groups.push(element('p', { className: 'say', textContent: paths.length ? 'No file found.' : 'No glb in the content folder: drop one on the page.' }));
    const scrolled = files.scrollTop;
    files.replaceChildren(...groups);
    files.scrollTop = scrolled;
    for (const button of filters.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.kind === state.filter));
      button.querySelector('small').textContent = String(paths.filter((path) => FILTERS[button.dataset.kind](kinds.get(path))).length);
    }
    make.hidden = !state.desk || (!state.missing && !state.busy);
    make.disabled = state.busy;
    make.textContent = state.busy ? 'Making the pictures…' : `Make ${state.missing} missing picture${state.missing === 1 ? '' : 's'}`;
  }

  const later = () => {
    if (state.drawing) return;
    state.drawing = true;
    requestAnimationFrame(draw);
  };

  for (const [kind, label, title] of FILTER_WORDS) {
    const button = element('button', { type: 'button', title }, label, element('small'));
    button.dataset.kind = kind;
    button.addEventListener('click', () => {
      state.filter = kind;
      keep('filter', kind);
      draw();
    });
    filters.append(button);
  }
  collections.fill(box.querySelector('#collection'));
  collections.onChange(draw);
  find.addEventListener('input', draw);
  find.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') files.querySelector('li')?.click();
    if (event.key === 'Escape') {
      find.value = '';
      draw();
      onClose();
    }
  });

  async function readKinds() {
    const listed = await fetch(`${API}/kinds`).then((response) => (response.ok ? response.json() : null)).catch(() => null);
    if (listed) {
      kinds.clear();
      for (const [path, [rigged, clips]] of Object.entries(listed)) if (urls[path]) kinds.set(path, { rigged: Boolean(rigged), clips });
      keep('kinds', listed);
      later();
      return;
    }
    const queue = paths.filter((path) => !kinds.has(path));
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

  async function readPictures() {
    const response = await fetch(`${API}/pictures`).catch(() => null);
    if (!response?.ok || !response.headers.get('content-type')?.includes('json')) return;
    const listing = await response.json();
    const changed = JSON.stringify(listing.pictures) !== JSON.stringify(state.pictures) || listing.busy !== state.busy || !state.desk;
    Object.assign(state, { pictures: listing.pictures, busy: listing.busy, missing: listing.missing, desk: true });
    if (changed) later();
    if (listing.busy) setTimeout(readPictures, POLL_MS);
    else if (said.dataset.making) {
      delete said.dataset.making;
      said.textContent = listing.missing ? `${listing.missing} not made: see the log.` : '';
    }
  }

  make.addEventListener('click', async () => {
    state.busy = true;
    draw();
    const response = await fetch(`${API}/pictures/make`, { method: 'POST' }).catch(() => null);
    const body = await response?.json().catch(() => ({})) ?? {};
    said.textContent = response?.ok ? body.started : `The pictures were not started: ${body.error ?? 'no answer'}`;
    said.dataset.making = '1';
    setTimeout(readPictures, POLL_MS);
  });

  draw();
  readKinds();
  readPictures();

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
    forget() {
      find.value = '';
      draw();
    },
  };
}
