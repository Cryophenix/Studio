import { deskUrl, readListing } from '../../engine/catalogue/listing.js';
import { REVIEWS, reviewWords } from '../../engine/catalogue/review.js';
import { ancestorsOf, familyTree } from '../props/tree.js';
import { collectionsOf } from '../../engine/shared/collections.js';
import { retractableList } from '../../engine/shared/sidebar.js';
import { choice, settingsMenu } from '../shell/settings.js';

retractableList();
const $ = (id) => document.getElementById(id);
const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const query = new URLSearchParams(location.search);
const state = { assets: [], pictures: {}, folder: query.get('family') ?? '', review: query.get('review') ?? '', search: query.get('q') ?? '', open: new Set(ancestorsOf(query.get('family') ?? '')) };

const inFolder = (asset) => !state.folder || ancestorsOf(asset.family).includes(state.folder);
const words = () => state.search.toLowerCase().split(/\s+/).filter(Boolean);
const collections = await collectionsOf('models', { every: 'Every collection' });
const matches = (asset) => collections.shows(asset.id) && (!state.review || asset.review === state.review) && words().every((word) => `${asset.label} ${asset.id} ${asset.family ?? ''} ${asset.status}`.toLowerCase().includes(word));

function folderHtml(folder, depth) {
  return folder.folders.map((inner) => {
    const open = state.open.has(inner.path), leaf = !inner.folders.length;
    return `<li><button type="button" class="${leaf ? 'leaf' : ''}" data-folder="${esc(inner.path)}" aria-expanded="${open}" aria-current="${inner.path === state.folder}" style="--depth:${depth}"><span class="caret"></span><span class="name">${esc(inner.name)}</span><em>${inner.count}</em></button>${open && !leaf ? `<ul>${folderHtml(inner, depth + 1)}</ul>` : ''}</li>`;
  }).join('');
}

function cardHtml(asset) {
  const picture = state.pictures[asset.id];
  const shown = picture ? `<img src="${esc(deskUrl(`picture/${encodeURIComponent(asset.id)}?k=${picture.key}`))}" alt="" loading="lazy"${picture.current ? '' : ' class="stale" title="Out of date: the asset changed since"'}>` : '<span class="none">no picture</span>';
  const triangles = asset.model.triangles ? `${asset.model.triangles.toLocaleString('en')} tris` : '';
  return `<a href="../props/?id=${encodeURIComponent(asset.id)}" title="${esc(asset.label)}"><span class="picture">${shown}</span><span class="text"><b>${esc(asset.id)}</b><span class="facts"><i class="${asset.review}" title="${esc(reviewWords(asset.review))}"></i><span>${esc(asset.status)}</span><span>${triangles}</span></span>${collections.buttonHtml(asset.id)}</span></a>`;
}

function writeUrl() {
  const p = new URLSearchParams();
  if (state.folder) p.set('family', state.folder);
  if (state.review) p.set('review', state.review);
  if (state.search) p.set('q', state.search);
  if (collections.picked) p.set('collection', collections.picked);
  history.replaceState(null, '', `${location.pathname}${p.size ? `?${p}` : ''}`);
}

function render() {
  const matching = state.assets.filter(matches), shown = matching.filter(inFolder);
  $('tree').innerHTML = `<ul><li><button type="button" class="leaf" data-folder="" aria-current="${!state.folder}" style="--depth:0"><span class="caret"></span><span class="name">all</span><em>${matching.length}</em></button></li>${folderHtml(familyTree(matching), 0)}</ul>`;
  $('path').textContent = state.folder || 'all';
  $('count').textContent = `${shown.length} of ${state.assets.length}`;
  $('cards').innerHTML = shown.sort((a, b) => a.id.localeCompare(b.id)).map(cardHtml).join('');
  $('empty').hidden = shown.length > 0;
  $('settingsButton').classList.toggle('changed', Boolean(collections.picked || state.review));
  writeUrl();
}

$('tree').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-folder]');
  if (!button) return;
  const path = button.dataset.folder;
  if (path && state.folder === path && state.open.has(path)) state.open.delete(path);
  else if (path) state.open.add(path);
  state.folder = path;
  render();
});
const collection = document.createElement('select');
collections.fill(collection);
collections.onChange(render);
const review = choice([['', 'Every review state'], ...REVIEWS.map((one) => [one, reviewWords(one)])], state.review, (value) => {
  state.review = value;
  render();
});
settingsMenu([{ title: 'Show only', rows: [
  { label: 'Collection', title: 'Show only the props of one collection: a named list you fill from the pages or with the collection verb', control: collection },
  { label: 'Review state', title: 'Show only the props in this review state of the props pass', control: review },
] }], { title: 'Which props the grid shows: one collection, one review state' });
$('search').value = state.search;
$('search').addEventListener('input', () => { state.search = $('search').value; render(); });

const listing = await readListing({ cuts: 'written' });
state.assets = [...listing.catalogue];
state.pictures = listing.pictures ?? {};
render();
