import pages from 'virtual:studio-pages';
import shell from 'virtual:studio-shell';
import { projectUrl } from '../../engine/shared/project.js';
import { VISIT } from '../../engine/shared/steps.js';
import { loadingCover } from './cover.js';
import { keeper } from './keeper.js';
import { warmUp } from './warmup.js';

const HERE = import.meta.url;
const STUDIO = new URL('../../', HERE);
const LABS_API = '/api/labs';
const LAB = 'lab:';
const ASKED = 'at';
const STARTING = 'starting', RUNNING = 'running', FAILED = 'failed';
const SEEN_EVERY_MS = 5000;
const CLOCK_EVERY_MS = 1000;
const REACHED_WITHIN_MS = 20000;
const REACH_EVERY_MS = 400;
const STATE_WORDS = { [STARTING]: 'Starting', [RUNNING]: 'Running', [FAILED]: 'Did not start, or stopped by itself' };
const dot = (x, y) => `M${x - 2} ${y}a2 2 0 1 0 4 0a2 2 0 1 0-4 0`;
const ICONS = {
  home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  flag: 'M6 21V4M6 5h11l-2.5 4 2.5 4H6',
  graph: `${dot(6, 6)}${dot(18, 12)}${dot(6, 18)}M8 7l8 4M8 17l8-4`,
  pose: `M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3${dot(12, 12)}`,
  sliders: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
  figure: `${dot(12, 5)}M12 7v8M7 10h10M12 15l-3 5M12 15l3 5`,
  gauge: 'M4 18a8 8 0 0 1 16 0zM12 18l4-6',
  tiles: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z',
  flask: 'M9 3h6M10 3v6l-5 10a1 1 0 0 0 1 2h12a1 1 0 0 0 1-2l-5-10V3',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4',
  out: 'M9 5H5v14h14v-4M13 5h6v6M19 5l-8 8',
  spark: 'M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3',
  film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4',
};
const LOGO = '<svg width="22" height="22" viewBox="0 0 26 26" aria-hidden="true"><path d="M13 2L24 8L13 14L2 8Z" fill="#F2A33A"/><path d="M2 12.5L13 18.5L24 12.5" fill="none" stroke="#F2A33A" stroke-width="2"/><path d="M2 17.5L13 23.5L24 17.5" fill="none" stroke="#8A6A2E" stroke-width="2"/></svg>';

const nav = document.getElementById('nav'), stage = document.getElementById('stage'), wait = document.getElementById('wait');
const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const later = (ms) => new Promise((done) => setTimeout(done, ms));
const addressOf = (href) => {
  const url = new URL(href, location.origin);
  return `${url.pathname}${url.search}${url.hash}`;
};
const studio = (path) => addressOf(new URL(path, STUDIO));
const START = studio('pages/start/');
const SCENE = studio('pages/scene/');
const state = { labs: [], shown: null, lab: null, labFrame: null, starting: null, drawn: '' };
const covering = loadingCover(document.getElementById('loading'));
const kept = keeper({ stage, onLoad: loaded });
const WARMED = 'studio.warmup';
const FOLDED = 'studio.sidebar.folded';
const CHEVRON = 'M15 6l-6 6 6 6';
const isFolded = () => localStorage.getItem(FOLDED) === '1';

const own = (page) => ({ label: page.title, at: addressOf(projectUrl(page.link ?? `${page.folder}/`)), also: page.folder ? `/${page.name}/` : null, icon: ICONS[page.icon] ? page.icon : page.lab ? 'flask' : 'out', lab: Boolean(page.lab) });
const labState = (lab) => (state.starting?.name === lab.name ? STARTING : lab.state);

function groups() {
  const isolated = new Set(state.labs.map((lab) => lab.folder));
  const listed = pages.filter((page) => !isolated.has(page.folder)), mine = listed.filter((page) => !page.lab);
  const inGroup = (name) => mine.filter((page) => (page.group ?? 'Project') === name).map(own);
  const built = [
    { name: 'Library', items: [{ label: 'Props', at: studio('pages/catalogue/'), also: studio('pages/props/'), icon: 'cube', count: shell.counts.props }, { label: 'Scenes', at: studio('pages/scenes/'), also: studio('pages/scene/'), icon: 'map', count: shell.counts.scenes }, { label: shell.models, at: studio('pages/models/'), icon: 'figure' }] },
    { name: 'Motion', items: [...(shell.study ? [{ label: 'Study', at: studio('pages/study/'), icon: 'film' }] : []), ...(shell.counts.vfx ? [{ label: 'VFX', at: studio('pages/vfx/'), icon: 'spark', count: shell.counts.vfx }] : []), ...(shell.counts.graphs ? [{ label: 'Motion graph', at: studio('labs/motion-graph/'), icon: 'graph', count: shell.counts.graphs }] : [])] },
  ];
  const builtNames = new Set(built.map((group) => group.name));
  const labItems = [
    ...listed.filter((page) => page.lab).map(own),
    ...state.labs.map((lab) => ({ label: lab.title, at: `${LAB}${lab.name}`, icon: 'box', lab: true, state: labState(lab), name: lab.name, note: lab.note })),
  ];
  return [
    { items: [{ label: 'Overview', at: START, icon: 'home' }] },
    ...built.map((group) => ({ ...group, items: [...inGroup(group.name), ...group.items] })),
    ...[...new Set(mine.map((page) => page.group ?? 'Project'))].filter((name) => !builtNames.has(name)).map((name) => ({ name, items: inGroup(name) })),
    ...(labItems.length ? [{ name: 'Labs', labs: true, note: 'temporary', items: labItems }] : []),
  ];
}

function oneAddress(url) {
  const page = pages.find(({ name, folder }) => folder && url.pathname.startsWith(`/${name}/`));
  if (page) url.pathname = pathOf(addressOf(projectUrl(`${page.folder}/`))) + url.pathname.slice(page.name.length + 2);
  return url;
}

const pathOf = (at) => at.split(/[?#]/)[0];
const isCurrent = (item) => (state.lab ? item.at === `${LAB}${state.lab}` : Boolean(state.shown) && [item.at, item.also].filter(Boolean).some((at) => !at.startsWith(LAB) && pathOf(state.shown).startsWith(pathOf(at))));

function tailHtml(item) {
  if (item.count) return `<em>${item.count}</em>`;
  if (!STATE_WORDS[item.state]) return '';
  const stop = item.state === FAILED ? '' : `<button type="button" data-stop="${esc(item.name)}" title="Stop this lab" aria-label="Stop ${esc(item.label)}">&times;</button>`;
  return `<i class="${item.state}" title="${STATE_WORDS[item.state]}"></i>${stop}`;
}

const itemHtml = (item) => `<a class="item${item.lab ? ' lab' : ''}" href="#${esc(item.at)}"${item.also ? ` data-also="${esc(item.also)}"` : ''} title="${esc(item.note ?? item.label)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[item.icon]}"/></svg><span>${esc(item.label)}</span>${tailHtml(item)}</a>`;

function drawNav() {
  const where = [shell.project, shell.branch, shell.commit].filter(Boolean).join(' · ');
  const drawn = groups().map((group) => `${group.name ? `<h2${group.labs ? ' class="labs"' : ''}>${esc(group.name)}${group.note ? `<small>${esc(group.note)}</small>` : ''}</h2>` : ''}${group.items.map(itemHtml).join('')}`).join('');
  const folded = isFolded(), fold = folded ? 'Unfold the sidebar' : 'Fold the sidebar';
  document.body.classList.toggle('folded', folded);
  const html = `<div class="head"><a class="brand" href="#${esc(START)}" title="Overview">${LOGO}<span>Studio</span></a><button type="button" data-fold title="${fold}" aria-label="${fold}" aria-expanded="${!folded}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${CHEVRON}"/></svg></button></div><div class="where" title="${esc(where)}">${esc(where)}</div>${drawn}`;
  if (html !== state.drawn) {
    nav.innerHTML = html;
    state.drawn = html;
  }
  for (const link of nav.querySelectorAll('a.item')) {
    const current = isCurrent({ at: link.getAttribute('href').slice(1), also: link.dataset.also });
    if (current === link.hasAttribute('aria-current')) continue;
    if (current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function cover({ title, detail = '', bad = false, again = '' } = {}) {
  wait.hidden = !title;
  wait.classList.toggle('bad', bad);
  wait.innerHTML = title ? `<b>${esc(title)}</b>${detail ? `<pre>${esc(detail)}</pre>` : ''}${again ? `<button type="button" class="ghost" data-again>${esc(again)}</button>` : ''}` : '';
}

function coverStarting() {
  const { title, began } = state.starting;
  const seconds = Math.round((Date.now() - began) / 1000);
  cover({ title: `Starting ${title}…${seconds ? ` ${seconds} s` : ''}`, detail: 'Its own process is coming up.' });
}

async function labs(verb, name) {
  const reply = await fetch(`${LABS_API}/${verb}${name ? `?name=${encodeURIComponent(name)}` : ''}`, { method: verb === 'list' ? 'GET' : 'POST' });
  const answer = await reply.json().catch(() => ({ error: `HTTP ${reply.status}` }));
  if (!reply.ok) throw new Error(answer.error ?? `HTTP ${reply.status}`);
  return answer;
}

async function readLabs() {
  state.labs = await labs('list').catch(() => []);
  drawNav();
}

async function reached(url, wanted) {
  const until = Date.now() + REACHED_WITHIN_MS;
  while (wanted() && Date.now() < until) {
    if (await fetch(url, { mode: 'no-cors', cache: 'no-store' }).then(() => true, () => false)) return;
    await later(REACH_EVERY_MS);
  }
  if (wanted()) throw new Error(`Its server is up, but this browser cannot reach ${url} (a port that is not passed on to where the browser runs?).`);
}

async function showLab(name) {
  const lab = state.labs.find((each) => each.name === name);
  closeLab();
  state.lab = name;
  state.shown = null;
  kept.show(null);
  covering.hide();
  if (!lab) {
    drawNav();
    return cover({ title: `No lab "${name}" here`, bad: true });
  }
  const mine = { name, title: lab.title, began: Date.now() };
  const wanted = () => state.starting === mine;
  state.starting = mine;
  document.title = `${lab.title} · Studio`;
  coverStarting();
  drawNav();
  try {
    const { port } = await labs('start', name);
    const url = `${location.protocol}//${location.hostname}:${port}/`;
    await reached(url, wanted);
    if (wanted()) openLab(url);
  } catch (error) {
    if (!wanted()) return;
    state.starting = null;
    cover({ title: `${lab.title} did not start`, detail: error.message, bad: true, again: 'Try again' });
  }
  await readLabs();
}

function openLab(url) {
  state.labFrame = Object.assign(document.createElement('iframe'), { className: 'page', title: 'The lab', src: url });
  state.labFrame.addEventListener('load', () => {
    state.starting = null;
    cover();
    drawNav();
  }, { once: true });
  stage.prepend(state.labFrame);
}

function closeLab() {
  state.labFrame?.remove();
  Object.assign(state, { lab: null, labFrame: null, starting: null });
}

function arrive(page, url, already) {
  if (page.stale) return false;
  const address = addressOf(url), [search] = page.address.slice(url.pathname.length).split('#');
  if (address === page.address || (!already && !url.search && !url.hash)) return true;
  if (url.search === search && url.hash) {
    page.window.location.replace(url.href);
    return true;
  }
  return !page.window.dispatchEvent(new page.window.CustomEvent(VISIT, { detail: url, cancelable: true }));
}

function show(at) {
  if (at.startsWith(LAB)) return showLab(at.slice(LAB.length));
  const url = oneAddress(new URL(at, location.origin));
  closeLab();
  if (url.origin !== location.origin) return cover({ title: 'Not a page of this server', detail: at, bad: true });
  if (url.pathname === SCENE) return location.replace(url.href);
  cover();
  const known = kept.at(url.pathname), already = Boolean(known) && known === kept.shown;
  kept.show(url.pathname);
  if (!known || !arrive(known, url, already)) kept.load(url);
  const page = kept.at(url.pathname);
  state.shown = page.address;
  settle(page);
}

function settle(page) {
  if (page !== kept.shown) return;
  if (page.ready) covering.hide();
  else covering.show(page);
  if (page.title) document.title = page.title;
  if (location.hash.slice(1) !== page.address) history.replaceState(null, '', `#${page.address}`);
  state.shown = page.address;
  drawNav();
}

function loaded(page) {
  const status = page.window?.performance.getEntriesByType('navigation')[0]?.responseStatus;
  if (page.window && (!status || status < 400)) return;
  kept.drop(page);
  if (page.path !== pathOf(state.shown ?? '')) return;
  covering.hide();
  cover({ title: page.window ? `No page at ${page.path}` : 'The Studio does not answer', detail: page.window ? `The server answered HTTP ${status}.` : 'Is studio dev still running?', bad: true, again: 'Try again' });
}

const HEARD = {
  [ASKED](page, { href, title }) {
    page.title = title;
    kept.moved(page, new URL(href));
    settle(page);
  },
  opening(page) {
    Object.assign(page, { ready: false, step: null });
    settle(page);
  },
  step(page, step) {
    page.step = step;
    if (page === kept.shown) covering.show(page);
  },
  ready(page, { counted }) {
    page.ready = true;
    covering.learn(page.path, counted);
    settle(page);
    kept.tend();
  },
  stale(page) {
    page.stale = true;
    kept.tend();
  },
  go(page, { href }) {
    if (page === kept.shown) location.hash = addressOf(href);
  },
};

async function watchLab() {
  const name = state.lab;
  if (!name || state.starting || !wait.hidden) return;
  const answer = await labs('seen', name).catch(() => null);
  if (state.lab !== name || state.starting || !wait.hidden) return;
  if (answer?.state === RUNNING) return;
  const title = state.labs.find((lab) => lab.name === name)?.title ?? name;
  cover(answer ? { title: `${title} stopped`, detail: answer.error ?? 'It was stopped from the sidebar, or was not looked at for 15 minutes.', bad: true, again: 'Start again' } : { title: 'The Studio does not answer', detail: 'Is studio dev still running?', bad: true, again: 'Try again' });
  await readLabs();
}

const asked = () => location.hash.slice(1) || new URLSearchParams(location.search).get(ASKED) || START;

window.addEventListener('hashchange', () => {
  const at = asked();
  if (at !== state.shown && at !== `${LAB}${state.lab}`) show(at);
});
window.addEventListener('message', ({ source, origin, data }) => {
  if (origin !== location.origin) return;
  const page = kept.of(source);
  if (page) HEARD[data?.studio]?.(page, data);
});
nav.addEventListener('click', async (event) => {
  if (event.target.closest('button[data-fold]')) {
    localStorage.setItem(FOLDED, isFolded() ? '0' : '1');
    drawNav();
    return;
  }
  const stop = event.target.closest('button[data-stop]');
  if (!stop) return;
  event.preventDefault();
  await labs('stop', stop.dataset.stop).catch(() => null);
  if (state.lab === stop.dataset.stop) location.hash = START;
  await readLabs();
});
wait.addEventListener('click', (event) => {
  if (event.target.closest('button[data-again]')) show(asked());
});
setInterval(watchLab, SEEN_EVERY_MS);
setInterval(kept.tend, SEEN_EVERY_MS);
setInterval(() => {
  if (state.starting) coverStarting();
}, CLOCK_EVERY_MS);

drawNav();
await readLabs();
show(asked());
if (localStorage.getItem(WARMED) === '1') warmUp({ kept, addresses: groups().filter(({ labs }) => !labs).flatMap(({ items }) => items).map(({ at }) => pathOf(at)).filter((path) => path !== SCENE) });
