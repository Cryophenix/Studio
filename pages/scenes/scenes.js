import { deskUrl } from '../../engine/catalogue/listing.js';
import { collectionsOf } from '../../engine/shared/collections.js';
import { retractableList } from '../../engine/shared/sidebar.js';
import { settingsMenu } from '../shell/settings.js';

retractableList();
const PLACE = 'place';
const $ = (id) => document.getElementById(id);
const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ancestorsOf = (path) => path.split('/').filter(Boolean).map((_, i, parts) => parts.slice(0, i + 1).join('/'));
const asked = () => new URLSearchParams(location.search).get(PLACE) ?? '';
const state = { tree: null, pictures: {}, busy: false, at: asked(), open: new Set(ancestorsOf(asked())) };

const placeAt = (path, from = state.tree) => (from.path === path ? from : from.children.map((child) => placeAt(path, child)).find(Boolean) ?? null);
const below = (found) => found.children.flatMap((child) => [child, ...below(child)]);
const sceneOf = (path) => path.split('/')[0];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const cameraHref = (camera) => `../scene/?node=${encodeURIComponent(sceneOf(camera.path))}&camera=${encodeURIComponent(camera.path)}`;
const placeHref = (found) => (found.cameras.length ? cameraHref(found.cameras[0]) : `../scene/?node=${encodeURIComponent(found.path)}`);
const collections = await collectionsOf('scenes', { every: 'Every collection' });
const kept = (found) => !collections.picked || ancestorsOf(found.path).some(collections.shows) || below(found).some((each) => collections.shows(each.path));
const browseHref = (path) => `${location.pathname}${[path && `${PLACE}=${encodeURIComponent(path)}`, collections.word()].filter(Boolean).map((word, n) => `${n ? '&' : '?'}${word}`).join('')}`;

function pictureHtml(path) {
  const picture = path && state.pictures[path];
  return picture ? `<img src="${esc(deskUrl(`place-picture/${path.split('/').map(encodeURIComponent).join('/')}?k=${picture.key}`))}" alt="" loading="lazy"${picture.current ? '' : ' class="stale" title="Out of date: the scene changed since"'}>` : '<span class="none">no picture</span>';
}

const factsOf = (found) => [found.kind, found.props && plural(found.props, 'prop'), found.children.length && plural(found.children.length, 'place'), found.cameras.length && plural(found.cameras.length, 'camera')].filter(Boolean).join(' · ');

function treeHtml(found, depth) {
  return found.children.filter(kept).map((child) => {
    const open = state.open.has(child.path), leaf = !child.children.length, cameras = [child, ...below(child)].reduce((sum, each) => sum + each.cameras.length, 0);
    return `<li><button type="button" class="${leaf ? 'leaf' : ''}" data-place="${esc(child.path)}" aria-expanded="${open}" aria-current="${child.path === state.at}" style="--depth:${depth}"><span class="caret"></span><span class="name">${esc(child.name)}</span><em>${cameras || ''}</em></button>${open && !leaf ? `<ul>${treeHtml(child, depth + 1)}</ul>` : ''}</li>`;
  }).join('');
}

const placeCard = (found) => `<article><a class="picture" href="${esc(browseHref(found.path))}" data-place="${esc(found.path)}" title="Look inside ${esc(found.name)}">${pictureHtml(found.picture)}</a><span class="text"><b>${esc(found.name)}</b><span class="facts"><span>${esc(factsOf(found))}</span><a href="${esc(placeHref(found))}">Open</a></span></span>${collections.buttonHtml(found.path)}</article>`;
const cameraCard = (camera) => `<a href="${esc(cameraHref(camera))}" title="Open the scene from this camera"><span class="picture">${pictureHtml(camera.path)}</span><span class="text"><b>${esc(camera.name)}</b>${camera.note ? `<small>${esc(camera.note)}</small>` : ''}</span></a>`;

function render() {
  const found = placeAt(state.at) ?? state.tree;
  state.at = found.path;
  const wanted = [found, ...below(found)].flatMap((each) => [each.picture, ...each.cameras.map((camera) => camera.path)]).filter(Boolean);
  const missing = new Set(wanted.filter((path) => !state.pictures[path]?.current)).size;
  $('tree').innerHTML = `<ul><li><button type="button" class="leaf" data-place="" aria-current="${!state.at}" style="--depth:0"><span class="caret"></span><span class="name">${esc(state.tree.name)}</span><em></em></button></li>${treeHtml(state.tree, 0)}</ul>`;
  $('path').textContent = found.path || state.tree.name;
  $('said').textContent = state.busy ? 'Making pictures…' : missing ? `${plural(missing, 'picture')} to make` : '';
  $('pictures').hidden = state.busy || !missing;
  $('here').hidden = !found.path;
  $('here').innerHTML = found.path ? `<span class="picture">${pictureHtml(found.picture)}</span><div><h1>${esc(found.name)}</h1><p>${esc(factsOf(found))}</p><a class="go" href="${esc(placeHref(found))}">Open in the scene page</a></div>` : '';
  $('placesTitle').hidden = !found.children.length;
  $('placesTitle').textContent = found.path ? 'Places inside' : 'Scenes';
  $('places').innerHTML = found.children.filter(kept).map(placeCard).join('');
  $('camerasTitle').hidden = !found.cameras.length;
  $('cameras').innerHTML = found.cameras.map(cameraCard).join('');
}

function go(path, { toggle = false } = {}) {
  if (toggle && path && state.at === path && state.open.has(path)) state.open.delete(path);
  else for (const each of ancestorsOf(path)) state.open.add(each);
  if (path !== state.at) history.pushState(null, '', browseHref(path));
  state.at = path;
  render();
}

async function read() {
  const reply = await fetch(deskUrl('places'));
  if (!reply.ok) throw new Error((await reply.json().catch(() => ({}))).error ?? `places: HTTP ${reply.status}`);
  const listing = await reply.json();
  state.tree = listing.tree;
  state.pictures = listing.pictures;
  state.busy = Boolean(listing.picturesBusy);
  render();
}

$('tree').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-place]');
  if (button) go(button.dataset.place, { toggle: true });
});
$('places').addEventListener('click', (event) => {
  const card = event.target.closest('a[data-place]');
  if (!card || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  go(card.dataset.place);
});
$('pictures').addEventListener('click', async () => {
  state.busy = true;
  render();
  const reply = await fetch(deskUrl('place-pictures/make'), { method: 'POST' });
  if (!reply.ok) $('said').textContent = (await reply.json().catch(() => ({}))).error ?? `HTTP ${reply.status}`;
});
const collection = document.createElement('select');
collections.fill(collection);
settingsMenu([{ title: 'Show only', rows: [
  { label: 'Collection', title: 'Show only the scenes and places of one collection: a named list you fill from the pages or with the collection verb', control: collection },
] }], { title: 'Which scenes and places the page shows: one collection' });
const markFiltered = () => $('settingsButton').classList.toggle('changed', Boolean(collections.picked));
markFiltered();
collections.onChange(() => {
  history.replaceState(null, '', browseHref(state.at));
  markFiltered();
  render();
});
window.addEventListener('popstate', () => {
  state.at = asked();
  for (const each of ancestorsOf(state.at)) state.open.add(each);
  render();
});
import.meta.hot?.on('studio:pictures', () => read().catch(() => {}));

try {
  await read();
} catch (error) {
  $('said').textContent = error.message;
}
window.scenesReady = true;
