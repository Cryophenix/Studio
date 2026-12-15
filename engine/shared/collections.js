import './collections.css';
import { deskUrl } from '../catalogue/listing.js';
import { childrenOf, holds, holdsUnder, treeOf, underOf } from './collectionRules.js';

const KEPT = 'studio:collection:';
const WORD = 'collection';
const MENU_GAP = 4;
const INDENT = '\u2003';
const INDENT_PIXELS = 18;
const driven = navigator.webdriver;

const made = (tag, props = {}, children = []) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const idOf = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

async function read() {
  const reply = await fetch(deskUrl('collections')).catch(() => null);
  return reply?.ok ? reply.json() : {};
}

async function change(body) {
  const reply = await fetch(deskUrl('collections'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const answer = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new Error(answer.error ?? `collections: HTTP ${reply.status}`);
  return answer;
}

export async function collectionsOf(kind, { every = 'Everything' } = {}) {
  let all = (await read())[kind] ?? {};
  const asked = new URLSearchParams(location.search).get(WORD);
  let picked = asked ?? (driven ? '' : localStorage.getItem(KEPT + kind) ?? '');
  if (!all[picked]) picked = '';
  const heard = new Set(), selects = new Set();
  let menu = null;

  const options = (select) => {
    select.replaceChildren(made('option', { value: '', textContent: every }), ...treeOf(all).map(({ id, depth }) => made('option', { value: id, textContent: `${INDENT.repeat(depth)}${all[id].title}` })));
    select.value = picked;
    select.title = all[picked]?.note ?? 'A collection: a named list you fill from the pages or with the collection verb';
  };
  const told = () => {
    for (const select of selects) options(select);
    for (const hear of heard) hear();
  };
  const pick = (id) => {
    picked = all[id] ? id : '';
    if (!driven) localStorage.setItem(KEPT + kind, picked);
    told();
  };
  const closeMenu = () => {
    menu?.remove();
    menu = null;
  };
  const apply = async (body) => {
    try {
      all = (await change({ kind, ...body }))[kind] ?? {};
      if (!all[picked]) picked = '';
      told();
    } catch (error) {
      console.error(error);
      if (menu) menu.querySelector('.said').textContent = error.message;
      return false;
    }
    return true;
  };

  function openMenu(anchor, item) {
    closeMenu();
    const rows = treeOf(all).map(({ id, depth }) => {
      const collection = all[id];
      const listed = (collection.items ?? []).includes(item), fits = !listed && holds(collection)(item);
      const box = made('input', { type: 'checkbox', checked: listed || fits, disabled: fits });
      box.indeterminate = !listed && !fits && holdsUnder(all, id)(item);
      box.addEventListener('change', () => apply(box.checked ? { id, add: [item] } : { id, remove: [item] }));
      const row = made('label', { title: fits ? 'Belongs by a pattern of the collection' : box.indeterminate ? 'Held through a collection in this one' : collection.note ?? '' }, [box, collection.title]);
      row.style.paddingLeft = `${depth * INDENT_PIXELS}px`;
      return row;
    });
    const name = made('input', { type: 'text', className: 'input', placeholder: 'New collection' });
    name.addEventListener('keydown', async (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') return closeMenu();
      if (event.key !== 'Enter' || !idOf(name.value)) return;
      if (await apply({ id: idOf(name.value), title: name.value.trim(), add: [item] })) openMenu(anchor, item);
    });
    menu = made('div', { className: 'collect' }, [made('b', { textContent: item }), ...rows, name, made('span', { className: 'said' })]);
    document.body.append(menu);
    const at = anchor.getBoundingClientRect();
    menu.style.left = `${Math.max(MENU_GAP, Math.min(at.left, innerWidth - menu.offsetWidth - MENU_GAP))}px`;
    menu.style.top = `${Math.max(MENU_GAP, Math.min(at.bottom + MENU_GAP, innerHeight - menu.offsetHeight - MENU_GAP))}px`;
  }

  addEventListener('pointerdown', (event) => {
    if (menu && !menu.contains(event.target) && !event.target.closest?.('[data-collect]')) closeMenu();
  }, true);
  addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeMenu();
  });
  addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-collect]');
    if (!button || button.dataset.collectKind !== kind) return;
    event.preventDefault();
    event.stopPropagation();
    if (menu?.dataset.item === button.dataset.collect) return closeMenu();
    openMenu(button, button.dataset.collect);
    menu.dataset.item = button.dataset.collect;
  }, true);

  return {
    get picked() { return picked; },
    get all() { return all; },
    word: () => (picked ? `${WORD}=${encodeURIComponent(picked)}` : ''),
    shows: (item) => !picked || holdsUnder(all, picked)(item),
    under: (id) => underOf(all, id),
    grouped(items) {
      if (!picked || !childrenOf(all, picked).length) return null;
      const walk = (id, depth) => {
        const inside = childrenOf(all, id);
        const deeper = inside.map((child) => holdsUnder(all, child));
        const own = items.filter((item) => holds(all[id])(item) && !deeper.some((test) => test(item)));
        const below = inside.flatMap((child) => walk(child, depth + 1));
        return own.length || below.length ? [{ id, title: all[id].title, depth, items: own }, ...below] : [];
      };
      return walk(picked, 0);
    },
    pick,
    onChange: (hear) => heard.add(hear),
    fill(select) {
      selects.add(select);
      options(select);
      select.addEventListener('change', () => pick(select.value));
    },
    mark: (button, item) => {
      button.dataset.collect = item;
      button.dataset.collectKind = kind;
      return button;
    },
    buttonHtml: (item) => `<button type="button" class="collect-button" data-collect="${String(item).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])}" data-collect-kind="${kind}" title="The collections this belongs to">+</button>`,
  };
}
