import { camerasOf } from '../../engine/shared/cameras.js';
import { CAMERA } from '../../engine/scene/address.js';
import { createCameraMap } from './cameramap.js';
import { addressWithProfile, currentProfile, profiles } from '../../engine/render/switches.js';

const STEPS = { ArrowLeft: -1, ArrowRight: 1 };
const SHORTCUTS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const PAGES = { PageUp: -1, PageDown: 1 };
const PANEL_CLOSED = 'studio:camera-list-closed';
const ENTER = ['Enter', 'NumpadEnter'];

const $ = (id) => document.getElementById(id);

function make(tag, props = {}, children = []) {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children);
  return made;
}

function levelOf(found, top) {
  const siblings = found === top || !found.parent ? [found] : found.parent.children;
  return siblings.flatMap((sibling) => camerasOf(sibling).filter((camera) => camera.node === sibling));
}

const firstCameraBelow = (found) => found.children.map((child) => camerasOf(child)[0]).find(Boolean) ?? null;

function addressWith(path) {
  const query = new URLSearchParams(location.search);
  if (path) query.set(CAMERA, path);
  else query.delete(CAMERA);
  return `${location.pathname}${String(query) ? `?${query}` : ''}${location.hash}`;
}

const shortcutOf = (code) => SHORTCUTS.indexOf(code.replace(/^(Digit|Numpad)/, ''));

function titles(level) {
  const counts = new Map();
  for (const camera of level) counts.set(camera.node, (counts.get(camera.node) ?? 0) + 1);
  return (camera) => (camera.standIn || (counts.size > 1 && counts.get(camera.node) === 1) ? camera.node.name : counts.size > 1 ? `${camera.node.name}: ${camera.name}` : camera.name);
}

function createPanel(panel, map, { jump }) {
  let open = localStorage.getItem(PANEL_CLOSED) !== 'yes';
  let page = 0, shown = [], context = null;
  const hide = make('button', { type: 'button', className: 'hide', textContent: '‹', title: 'Hide the cameras (L)' });
  const reopen = make('button', { type: 'button', className: 'reopen', textContent: 'Cameras (L)' });
  const rows = make('ol');
  panel.append(make('div', { className: 'plan' }, [map.canvas, hide]), rows, reopen);
  hide.addEventListener('click', () => setOpen(false));
  reopen.addEventListener('click', () => setOpen(true));

  function draw() {
    panel.classList.toggle('closed', !open);
    if (!context || !open) return;
    const { current, here, holder } = context;
    const pages = Math.max(1, Math.ceil(here.length / SHORTCUTS.length));
    page = Math.min(page, pages - 1);
    shown = here.slice(page * SHORTCUTS.length, (page + 1) * SHORTCUTS.length);
    map.show({ holder, cameras: here, current, labelOf: (camera) => SHORTCUTS[shown.indexOf(camera)] ?? '' });
    const titleOf = titles(here);
    rows.replaceChildren(...here.map((camera) => {
      const button = make('button', { type: 'button' }, [make('kbd', { textContent: SHORTCUTS[shown.indexOf(camera)] ?? '' }), make('span', { textContent: titleOf(camera) })]);
      button.setAttribute('aria-current', String(camera === current));
      button.addEventListener('click', () => jump(camera));
      return make('li', {}, [button]);
    }));
    rows.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
  }

  function setOpen(value) {
    open = value;
    localStorage.setItem(PANEL_CLOSED, open ? 'no' : 'yes');
    draw();
  }

  function turnPage(by) {
    page = Math.max(0, page + by);
    draw();
  }

  function follow(next) {
    context = next;
    panel.hidden = !next;
    if (next) page = Math.floor(Math.max(0, next.here.indexOf(next.current)) / SHORTCUTS.length);
    draw();
  }

  function key(e) {
    const k = shortcutOf(e.code);
    const action = e.code === 'KeyL' ? () => setOpen(!open)
      : !open ? null
        : e.code in PAGES ? () => turnPage(PAGES[e.code])
          : k >= 0 && shown[k] ? () => jump(shown[k]) : null;
    if (!action) return false;
    if (!e.repeat) action();
    return true;
  }

  return { follow, key };
}

export function createCameraMode(tree, top, { standAtView, steering, plans, here = top }) {
  const button = $('cameras'), hud = $('camera');
  const remembered = new Map();
  let current = null;
  const jump = (camera) => go(camera);
  const list = createPanel($('cameralist'), createCameraMap(tree, plans, { jump }), { jump });

  function show() {
    button.setAttribute('aria-pressed', String(Boolean(current)));
    hud.hidden = !current;
    if (!current) return list.follow(null);
    const level = levelOf(current.node, top);
    hud.textContent = current.name;
    hud.title = current.path;
    list.follow({ current, here: level, holder: current.node === top || !current.node.parent ? current.node : current.node.parent });
  }

  function go(camera) {
    if (!camera) return;
    current = camera;
    remembered.set(camera.node, camera);
    standAtView(camera);
    history.replaceState(null, '', addressWith(camera.path));
    show();
  }

  function leave() {
    if (!current) return;
    current = null;
    history.replaceState(null, '', addressWith(null));
    show();
  }

  const enter = () => go(remembered.get(here) ?? camerasOf(here)[0] ?? firstCameraBelow(here));

  function step(code) {
    const found = current.node;
    if (code in STEPS) {
      const level = levelOf(found, top), at = level.indexOf(current);
      return go(level[(at + STEPS[code] + level.length) % level.length]);
    }
    if (code === 'ArrowUp') return go(found.children.map((child) => remembered.get(child) ?? camerasOf(child)[0]).find(Boolean));
    if (code === 'ArrowDown' && found !== top && found.parent) return go(remembered.get(found.parent) ?? camerasOf(found.parent)[0] ?? firstCameraBelow(found.parent));
  }

  function nextProfile(by) {
    const names = profiles().map(({ name }) => name), at = names.indexOf(currentProfile());
    location.assign(addressWithProfile(names[(at + by + names.length) % names.length]));
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('#fx, select, input')) return;
    if (e.code === 'KeyC' && !e.repeat) return current ? leave() : enter();
    if (!current) return;
    if (e.code.startsWith('Arrow') || ENTER.includes(e.code)) {
      e.preventDefault();
      if (!e.repeat) step(ENTER.includes(e.code) ? 'ArrowUp' : e.code);
    }
    if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && !e.repeat) nextProfile(e.code === 'BracketLeft' ? -1 : 1);
    if (list.key(e)) e.preventDefault();
  });
  button.addEventListener('click', () => (current ? leave() : enter()));
  steering.onManual(leave);

  const asked = new URLSearchParams(location.search).get(CAMERA);
  const start = asked && (allUnder(top).find((camera) => camera.path === asked) ?? null);
  if (start) go(start);
  else if (asked) history.replaceState(null, '', addressWith(null));
  show();
  return { active: () => Boolean(current) };
}

function allUnder(found) {
  return [...camerasOf(found).filter((camera) => camera.node === found), ...found.children.flatMap(allUnder)];
}

