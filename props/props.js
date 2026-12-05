import * as THREE from 'three';
import { buildCatalogue, scaleFigures } from '../catalogue/index.js';
import { PROP, cleanPath, everything, openScene, readAsync } from '../scene/nodes.js';
import { familyTree, ancestorsOf, assetTags } from './tree.js';
import { deskUrl, readListing } from '../catalogue/listing.js';
import { Catalogue } from '../catalogue/asset.js';
import { createStudio, VIEWS } from './studio.js';
import { retractablePanel } from '../shared/panel.js';
import { loadModel } from '../models/load.js';
import { switches } from '../render/switches.js';
import { featuresReady } from '../render/registry.js';
import { WORDS, drawnColour, hexOf } from '../models/regionWords.js';
import { REVIEWS, reviewWords } from '../catalogue/review.js';
import { standingFrom } from '../live/onfoot.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const query = new URLSearchParams(location.search);
const NODE = 'node';
const SHOT = query.get('shot') === '1';
const PICTURE = SHOT && query.get('picture') === '1';
const FULL_PROFILE = 'full';
const FULL_LOOK = query.get('profile') === FULL_PROFILE;
const LEVEL = typeof switches.lod === 'number' ? switches.lod : null;
const SIZE_TOLERANCE = 0.1;
const FOOT_TOLERANCE = { metres: 0.05, share: 0.05 };
const GAP = { least: 1, share: 0.35 };
const FIGURE_GAP = 1;
const GRID = { count: 9, columns: 3 };
const LABEL_LIFT = 0.35;
const CLICK_PIXELS = 5;
const DIMENSIONS = ['length', 'depth', 'height'];
const FILL_ORDER = ['height', 'length', 'depth'];
const SIDES = [
  { name: 'front', axis: 'x', sign: 1 }, { name: 'back', axis: 'x', sign: -1 },
  { name: 'right', axis: 'z', sign: 1 }, { name: 'left', axis: 'z', sign: -1 },
  { name: 'top', axis: 'y', sign: 1 }, { name: 'bottom', axis: 'y', sign: -1 },
];
const FRAME_FIGURES_ABOVE = 1.2;
const PICTURE_REACH = 0.8;
const ADDRESS_SETTLES_MS = 400;

const api = deskUrl;
async function getJson(path) {
  const response = await fetch(api(path));
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

const state = {
  assets: [], byId: new Map(), asBuilt: new Map(), catalogue: new Catalogue(), models: {}, pictures: {}, search: query.get('q') ?? '', review: query.get('review') ?? '', batch: query.get('batch') ?? '', batches: [], open: new Set(),
  asset: null, variant: null, content: null, framed: null, grid: !PICTURE && query.get('grid') === '1', compare: !PICTURE && query.get('compare') !== '0', alone: !PICTURE && query.get('model') === '1', hits: [],
};

if (SHOT) document.body.classList.add('shot');
else retractablePanel();
let addressTimer = 0;
const studio = createStudio($('view'), {
  walkButton: SHOT ? null : $('walk'),
  onWalk(on) {
    $('fly').hidden = !on;
    if (on) $('turntable').setAttribute('aria-pressed', 'false');
    writeUrl();
  },
  onMoved() {
    $('fly').setAttribute('aria-pressed', String(studio.flying()));
    clearTimeout(addressTimer);
    addressTimer = setTimeout(writeUrl, ADDRESS_SETTLES_MS);
  },
});
const frontTurn = (id = state.asset?.id) => (state.catalogue.get(id)?.model.front === '+Z' ? 90 : 0);
const viewAt = (name, box) => studio.viewOf(name, box, frontTurn());
let drawnCount = 0;
window.propsReady = PICTURE ? drawnCount : false;

const metres = (v) => (Math.abs(v) < 10 ? v.toFixed(2) : v.toFixed(1));
const sizeText = (s) => `${metres(s.length)} × ${metres(s.depth)} × ${metres(s.height)} m`;
const count = (n) => n.toLocaleString('en-GB');

function measure(object) {
  object.updateMatrixWorld(true);
  const box = object.userData.broken ? new THREE.Box3() : new THREE.Box3().setFromObject(object);
  let triangles = 0, drawCalls = 0;
  object.traverse((node) => {
    if (!node.isMesh || !node.geometry) return;
    const g = node.geometry, corners = g.index ? g.index.count : g.attributes.position.count;
    drawCalls += Array.isArray(node.material) ? Math.max(1, g.groups.length) : 1;
    triangles += (corners / 3) * (node.isInstancedMesh ? node.count : 1);
  });
  const valid = !object.userData.broken && !box.isEmpty() && [box.min, box.max].every((v) => Number.isFinite(v.x + v.y + v.z));
  const size = valid ? box.getSize(new THREE.Vector3()) : new THREE.Vector3();
  const centre = valid ? box.getCenter(new THREE.Vector3()) : new THREE.Vector3();
  return {
    box, valid, triangles: Math.round(triangles), drawCalls,
    size: { length: size.x, depth: size.z, height: size.y },
    foot: { x: centre.x, y: valid ? box.min.y : 0, z: centre.z },
  };
}

const rounded = (m) => ({ length: +m.size.length.toFixed(3), depth: +m.size.depth.toFixed(3), height: +m.size.height.toFixed(3) });
const footText = (f) => `x ${metres(f.x)}, y ${metres(f.y)}, z ${metres(f.z)}`;

function modelFit(stand, model) {
  const warnings = [];
  const out = SIDES.flatMap(({ name, axis, sign }) => {
    const over = sign > 0 ? model.box.max[axis] - stand.box.max[axis] : stand.box.min[axis] - model.box.min[axis];
    const extent = Math.max(stand.box.max[axis] - stand.box.min[axis], 0.01);
    return over > SIZE_TOLERANCE * extent ? [`${name} ${metres(over)} m`] : [];
  });
  if (out.length) warnings.push(`Sticks out of the stand-in's box by more than 10%: ${out.join(', ')}.`);
  const fills = FILL_ORDER.filter((k) => model.size[k] < (1 - SIZE_TOLERANCE) * stand.size[k]).map((k) => `${Math.round((100 * model.size[k]) / Math.max(stand.size[k], 1e-6))}% of the stand-in's ${k}`);
  const facts = fills.length ? [`Fills ${fills.join(', ')}.`] : [];
  const tolerance = Math.max(FOOT_TOLERANCE.metres, FOOT_TOLERANCE.share * Math.max(...DIMENSIONS.map((k) => stand.size[k])));
  const f = model.foot, s = stand.foot;
  if (Math.hypot(f.x - s.x, f.z - s.z) > tolerance || Math.abs(f.y - s.y) > tolerance) {
    warnings.push(`Origin is not at the centre of its foot: the model's foot centre is at ${footText(f)} m from its origin, the stand-in's at ${footText(s)} m.`);
  }
  return { warnings, facts };
}

function defaultVariant(asset) {
  if (!asset.defaultKey) {
    const valid = asset.variants.find((v) => measure(asset.build(v.params)).valid) || asset.variants[0];
    asset.defaultKey = valid.key;
  }
  return asset.variants.find((v) => v.key === asset.defaultKey);
}

function buildVariant(asset, variant) {
  const object = asset.build(variant.params);
  object.traverse((node) => { node.userData.variant = variant.key; });
  return object;
}

async function shownModel(id) {
  const info = state.models[id];
  if (!info) return null;
  const asset = state.catalogue.get(id);
  const model = await loadModel(id, LEVEL === null && !info.baked ? { from: 'delivered', asset, version: info.modified } : { from: 'levels', asset });
  const object = model?.object(LEVEL ?? 0) ?? null;
  if (object && info.made) object.position.y = -new THREE.Box3().setFromObject(object).min.y;
  return object;
}

function cameraFromQuery() {
  const target = (query.get('target') || '').split(',').map(Number);
  const camera = { yaw: Number(query.get('yaw')), pitch: Number(query.get('pitch')), distance: Number(query.get('dist')), target };
  return target.length === 3 && [camera.yaw, camera.pitch, camera.distance, ...target].every(Number.isFinite) ? camera : 'fit';
}

function placeFigures(figures, content) {
  const turn = (180 - VIEWS.front.yaw - frontTurn()) * (Math.PI / 180);
  const away = new THREE.Vector3(Math.sin(turn), 0, Math.cos(turn));
  const half = content.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const reach = Math.abs(away.x) * half.x + Math.abs(away.z) * half.z + FIGURE_GAP;
  const centre = content.getCenter(new THREE.Vector3());
  figures.rotation.y = turn;
  figures.position.set(centre.x + away.x * reach, 0, centre.z + away.z * reach);
  return figures;
}

let showing = 0;
async function show({ camera = 'fit' } = {}) {
  const ticket = ++showing;
  if (!PICTURE) window.propsReady = false;
  const { asset, variant } = state;
  const objects = [], labels = [];
  const standIn = buildVariant(asset, variant), stand = measure(standIn);
  let content = stand.box.clone(), model = null, modelFacts = null, mode = 'single';
  const hasModel = Boolean(state.models[asset.id]);

  const factsOfModel = (m) => {
    const info = state.models[asset.id];
    const fit = stand.valid && m.valid ? modelFit(stand, m) : { warnings: ['The model or the stand-in has no measurable size.'], facts: [] };
    return { file: info.file, bytes: info.bytes, size: rounded(m), triangles: m.triangles, drawCalls: m.drawCalls, foot: m.foot, ...fit };
  };
  if ((PICTURE || state.alone) && hasModel) {
    model = await shownModel(asset.id).catch((error) => { $('status').textContent = `The model did not load: ${error.message}`; return null; });
    if (ticket !== showing) return;
    if (model) {
      mode = PICTURE ? 'picture' : 'model';
      const m = measure(model);
      modelFacts = factsOfModel(m);
      objects.push(model);
      if (m.valid) content = m.box.clone();
    }
  } else if (state.grid && asset.variants.length > 1) {
    mode = 'grid';
    const picks = asset.variants.slice(0, GRID.count).map((v) => {
      const object = v === variant ? standIn : buildVariant(asset, v);
      return { v, object, m: v === variant ? stand : measure(object) };
    });
    const widest = Math.max(1, ...picks.filter((p) => p.m.valid).map((p) => Math.max(p.m.size.length, p.m.size.depth)));
    const cell = widest + Math.max(GAP.least, widest * GAP.share), rows = Math.ceil(picks.length / GRID.columns);
    content = new THREE.Box3();
    picks.forEach(({ v, object, m }, i) => {
      const x = (Math.floor(i / GRID.columns) - (rows - 1) / 2) * cell, z = -((i % GRID.columns) - (GRID.columns - 1) / 2) * cell;
      object.position.set(x - (m.valid ? m.foot.x : 0), 0, z - (m.valid ? m.foot.z : 0));
      objects.push(object);
      const tag = studio.label(`${i + 1} · ${count(v.count)}`, `label cell${v === variant ? ' on' : ''}`, [x + cell * 0.42, 0, z]);
      tag.element.title = v.label;
      labels.push(tag);
      if (m.valid) content.union(m.box.clone().translate(object.position));
    });
    if (content.isEmpty()) content = stand.box.clone();
  } else if (state.compare && hasModel) {
    try {
      model = await shownModel(asset.id);
    } catch (error) {
      $('status').textContent = `The model did not load: ${error.message}`;
    }
    if (ticket !== showing) return;
    if (model) {
      mode = 'compare';
      const m = measure(model);
      modelFacts = factsOfModel(m);
      const across = frontTurn() ? 'x' : 'z', extent = across === 'x' ? 'length' : 'depth';
      const gap = Math.max(GAP.least, Math.max(stand.size[extent], m.size[extent]) * GAP.share);
      const shown = LEVEL === null ? [[standIn, stand, 'Stand-in'], [model, m, 'Model']] : [[model, m, `Level ${LEVEL}`]];
      if (LEVEL === null) {
        const right = across === 'x' ? 1 : -1;
        standIn.position[across] = -right * gap / 2 - (stand.valid ? (right > 0 ? stand.box.max : stand.box.min)[across] : 0);
        model.position[across] = right * gap / 2 - (m.valid ? (right > 0 ? m.box.min : m.box.max)[across] : 0);
      } else mode = `level ${LEVEL}`;
      objects.push(...shown.map(([object]) => object));
      content = new THREE.Box3();
      for (const [object, mm, text] of shown) {
        if (!mm.valid) continue;
        const box = mm.box.clone().translate(object.position);
        content.union(box);
        labels.push(studio.label(text, 'label', [box.getCenter(new THREE.Vector3()).x, box.max.y + LABEL_LIFT, box.getCenter(new THREE.Vector3()).z]));
      }
      if (content.isEmpty()) content = stand.box.clone();
    }
  }
  if (!objects.length) objects.push(standIn);
  if (content.isEmpty() || (!stand.valid && mode === 'single')) content = new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));

  state.content = content;
  state.subject = (mode === 'compare' || mode === 'model') && model ? new THREE.Box3().setFromObject(model) : content;
  const figures = PICTURE ? [] : [placeFigures(scaleFigures(), content)];
  const everything = figures.reduce((box, f) => box.union(new THREE.Box3().setFromObject(f)), content.clone());
  state.framed = mode !== 'model' && content.getSize(new THREE.Vector3()).y > FRAME_FIGURES_ABOVE ? everything : content;
  studio.stage([...objects, ...figures, ...labels], everything);

  if (PICTURE) {
    const fitted = viewAt('front', state.framed);
    studio.setCamera({ ...fitted, distance: fitted.distance * PICTURE_REACH });
  } else if (!camera?.walk && !studio.walking()) {
    if (camera === 'fit') studio.setCamera(viewAt('front', state.framed));
    else if (camera?.view) studio.setCamera(viewAt(camera.view, camera.view === 'close' ? state.subject : state.framed));
    else if (camera && camera !== 'keep') studio.setCamera(camera);
  }

  const listed = state.catalogue.get(asset.id);
  const facts = {
    id: asset.id, label: asset.label, family: asset.family, source: asset.source, file: asset.file,
    variant: { key: variant.key, label: variant.label, count: variant.count }, variants: asset.variants.length,
    size: stand.valid ? rounded(stand) : null, triangles: stand.triangles, drawCalls: stand.drawCalls, foot: stand.valid ? stand.foot : null,
    nominal: asset.nominal, uses: asset.uses, total: asset.total,
    status: listed?.status ?? 'stand-in', notes: listed?.notes ?? '', concept: listed?.concept ?? null,
    review: listed?.review ?? null, batches: state.batches.filter((b) => b.props.includes(asset.id)).map((b) => b.number),
    hasModel, model: modelFacts, mode, warnings: modelFacts ? modelFacts.warnings : [],
  };
  state.standInBroken = Boolean(standIn.userData.broken);
  renderFacts(facts, stand);
  await Promise.all(objects.map((object) => object.userData.ready));
  await featuresReady();
  if (ticket !== showing) return;
  if (!PICTURE && (camera?.walk || studio.walking())) await studio.walkFrom(camera?.walk ? standingFrom(camera.walk) : null);
  if (ticket !== showing) return;
  await studio.nextFrame();
  if (ticket !== showing) return;
  window.propsFacts = { ...facts, camera: studio.walking() ? { walk: studio.standing() } : studio.getCamera() };
  window.propsReady = PICTURE ? ++drawnCount : true;
  writeUrl();
}

let factsOpen = true;
function renderFacts(f, stand) {
  const row = (term, value) => `<dt>${term}</dt><dd>${value}</dd>`;
  const uses = f.total ? `${count(f.total)}: ${f.uses.map((u) => `${esc(u.where)} ${count(u.count)}`).join(', ')}` : 'not placed by any export or plan';
  const nominal = f.nominal ? `${metres(f.nominal.length)} × ${metres(f.nominal.depth)} × ${metres(f.nominal.height)} m <small>length, depth, height</small>` : '';
  const broken = !stand.valid ? `<p class="warn">${stand.box.isEmpty() && !state.standInBroken ? 'This piece draws nothing on its own (a blank wall: the lot body makes it).' : 'The builder returns broken geometry for these parameters: the plan probably leaves out a value the builder needs.'}</p>` : '';
  let html = `<h3>Stand-in</h3><dl>${[
    f.size ? row('Size', `${sizeText(f.size)} <small>length, depth, height</small>`) : '',
    row('Triangles', count(f.triangles)), row('Draw calls', f.drawCalls),
    nominal ? row('Kit size', nominal) : '',
    f.variants > 1 ? row('Variant', `${esc(f.variant.label)} <small>${count(f.variant.count)} placed, ${f.variants} variants</small>`) : '',
    row('Family', esc(f.family)), row('Used', uses), row('Source', `${esc(f.source)}, <small>${esc(f.file)}</small>`), row('Status', esc(f.status)),
    f.review ? row('Review', `${esc(reviewWords(f.review))}${f.batches.length ? ` <small>batch ${f.batches.join(', ')}</small>` : ''}`) : '',
  ].join('')}</dl>${broken}`;
  const notes = [...new Set([f.notes, state.asset.notes].filter(Boolean))];
  if (notes.length) html += `<p class="ok">${notes.map(esc).join(' ')}</p>`;
  if (f.model) {
    html += `<h3>Model</h3><dl>${[row('Size', `${sizeText(f.model.size)}`), row('Triangles', count(f.model.triangles)), row('Draw calls', f.model.drawCalls), row('File', `${esc(f.model.file)} <small>${(f.model.bytes / 1024).toFixed(0)} KB</small>`)].join('')}</dl>`;
    html += f.model.warnings.map((w) => `<p class="warn">${esc(w)}</p>`).join('') + f.model.facts.map((fact) => `<p class="ok">${esc(fact)}</p>`).join('');
    if (!f.model.warnings.length && !f.model.facts.length) html += '<p class="ok">Size and origin match the stand-in.</p>';
  } else if (f.hasModel && f.mode !== 'grid') html += '<p class="ok">A model exists: turn on Compare or Model.</p>';
  $('facts').innerHTML = `<details${factsOpen ? ' open' : ''}><summary>Facts</summary>${html}</details>`;
  $('facts').querySelector('details').addEventListener('toggle', (e) => { factsOpen = e.target.open; });
}

let conceptTicket = 0;
async function showConcept(asset) {
  const ticket = ++conceptTicket, box = $('concept'), concept = asset?.concept;
  if (!concept) { box.hidden = true; return; }
  const image = new Image();
  image.src = api(`file/${concept.image}`);
  try {
    await image.decode();
  } catch {
    if (ticket === conceptTicket) { box.hidden = true; $('status').textContent = `Concept image not found: ${concept.image}`; }
    return;
  }
  if (ticket !== conceptTicket) return;
  const [x, y, w, h] = concept.crop || [0, 0, image.naturalWidth, image.naturalHeight];
  const canvas = box.querySelector('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(image, x, y, w, h, 0, 0, w, h);
  box.querySelector('figcaption').textContent = `Concept: ${concept.image}`;
  box.hidden = false;
}

function writeUrl() {
  if (SHOT || !state.asset) return;
  const url = new URL(location.href), p = url.searchParams, c = studio.getCamera();
  p.set('id', state.asset.id);
  if (state.search.trim()) p.set('q', state.search.trim()); else p.delete('q');
  if (state.review) p.set('review', state.review); else p.delete('review');
  if (state.batch) p.set('batch', state.batch); else p.delete('batch');
  if (state.variant !== defaultVariant(state.asset)) p.set('v', state.variant.key); else p.delete('v');
  if (state.grid) p.set('grid', '1'); else p.delete('grid');
  if (!state.compare && state.models[state.asset.id]) p.set('compare', '0'); else p.delete('compare');
  if (state.alone && state.models[state.asset.id]) p.set('model', '1'); else p.delete('model');
  const orbit = { yaw: c.yaw, pitch: c.pitch, dist: c.distance, target: c.target.join(',') };
  for (const [key, value] of Object.entries(orbit)) if (studio.walking()) p.delete(key); else p.set(key, value);
  if (studio.walking()) p.set('walk', studio.standing()); else p.delete('walk');
  p.delete('view');
  history.replaceState(null, '', url);
}

const searchWords = () => state.search.toLowerCase().split(/\s+/).filter(Boolean);
const tagsOf = (a) => assetTags(a, state.catalogue.get(a.id), Boolean(state.models[a.id]));

function pictureOf(a) {
  const picture = state.pictures[a.id];
  return picture ? `<img src="${esc(api(`picture/${encodeURIComponent(a.id)}?k=${picture.key}`))}" alt="" loading="lazy"${picture.current ? '' : ' class="stale" title="Out of date: the asset changed since"'}>` : '<span class="nopicture" title="No picture yet"></span>';
}

function assetRow(a, depth) {
  const tags = tagsOf(a).map((t) => `<i class="tag ${t}">${t}</i>`).join('');
  return `<li><button type="button" class="asset" data-id="${esc(a.id)}" aria-selected="${a === state.asset}" style="--depth:${depth}">${pictureOf(a)}<b>${esc(a.label)}</b><em title="Placed in the exports and plans">${count(a.total)}</em><small>${esc(a.id)}${tags}</small></button></li>`;
}

function renderFolder(folder, depth, searching, visible) {
  return folder.folders.map((f) => {
    const open = searching || state.open.has(f.path);
    const inside = open ? `<ul>${renderFolder(f, depth + 1, searching, visible)}</ul>` : '';
    return `<li><button type="button" class="folder" data-folder="${esc(f.path)}" aria-expanded="${open}" style="--depth:${depth}"><span class="caret"></span>${esc(f.name)}<em>${f.count}</em></button>${inside}</li>`;
  }).join('') + folder.assets.map((a) => { visible.push(a); return assetRow(a, depth); }).join('');
}

const batchOf = (number) => state.batches.find((b) => String(b.number) === number) ?? null;

function inFilters(a) {
  const batch = state.batch ? batchOf(state.batch) : null;
  if (batch && !batch.props.includes(a.id)) return false;
  if (state.nodeAssets && !state.nodeAssets.has(a.id)) return false;
  return !state.review || state.catalogue.get(a.id)?.review === state.review;
}

function renderFilters() {
  $('review').innerHTML = `<option value="">Every review state</option>${REVIEWS.map((r) => `<option value="${r}"${r === state.review ? ' selected' : ''}>${esc(reviewWords(r))}</option>`).join('')}`;
  $('batch').innerHTML = `<option value="">Every batch</option>${state.batches.map((b) => `<option value="${b.number}"${String(b.number) === state.batch ? ' selected' : ''}>Batch ${b.number} · ${b.props.length} props · ${b.closed ? `closed ${esc(b.closed)}` : `open since ${esc(b.opened)}`}</option>`).join('')}`;
  $('batch').disabled = !state.batches.length;
}

function renderList() {
  const words = searchWords();
  renderFilters();
  const matching = state.assets.filter((a) => inFilters(a) && words.every((w) => `${a.label} ${a.id} ${a.family} ${tagsOf(a).join(' ')}`.toLowerCase().includes(w)));
  const visible = [];
  $('list').innerHTML = renderFolder(familyTree(matching), 0, words.length > 0 || Boolean(state.review || state.batch), visible);
  state.hits = visible;
  const missing = state.assets.filter((a) => !state.pictures[a.id]?.current).length;
  $('count').textContent = `${matching.length} of ${state.assets.length}`;
  $('pictures').hidden = !missing && !picturesBusy;
  $('pictures').textContent = picturesBusy ? 'Making the pictures…' : `Make ${missing} missing picture${missing === 1 ? '' : 's'}`;
  $('pictures').disabled = picturesBusy;
  $('list').querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
}

let picturesBusy = false;
async function makePictures() {
  picturesBusy = true;
  renderList();
  try {
    const response = await fetch(api('pictures/make'), { method: 'POST' });
    const body = await response.json();
    $('status').textContent = response.ok ? body.started : `The pictures were not started: ${body.error}`;
    if (!response.ok) picturesBusy = false;
  } catch (error) {
    picturesBusy = false;
    $('status').textContent = `The pictures were not started: ${error.message}`;
  }
  renderList();
}

function updateControls() {
  const { asset } = state, many = asset.variants.length > 1, hasModel = Boolean(state.models[asset.id]);
  $('name').textContent = asset.label;
  document.title = `${asset.label} · Props · Studio`;
  $('variantField').hidden = !many;
  $('variant').innerHTML = asset.variants.map((v, i) => `<option value="${esc(v.key)}"${v === state.variant ? ' selected' : ''}>${i + 1}. ${esc(v.label)} (${count(v.count)})</option>`).join('');
  $('grid').hidden = !many;
  $('grid').setAttribute('aria-pressed', String(state.grid && many));
  $('compare').hidden = !hasModel;
  $('compare').setAttribute('aria-pressed', String(state.compare && hasModel && !state.grid && !state.alone));
  $('alone').hidden = !hasModel;
  $('alone').setAttribute('aria-pressed', String(state.alone && hasModel));
  $('fullLook').setAttribute('aria-pressed', String(FULL_LOOK));
}

function select(id, { variant = null, camera = 'fit' } = {}) {
  const asset = state.byId.get(id) || state.assets[0];
  const changed = asset !== state.asset;
  state.asset = asset;
  state.variant = asset.variants.find((v) => v.key === variant) || defaultVariant(asset);
  if (changed) for (const path of ancestorsOf(asset.family)) state.open.add(path);
  updateControls();
  renderList();
  show({ camera });
  if (changed) {
    showConcept(state.catalogue.get(asset.id));
    regionPicked = null;
    $('regionMenu').hidden = true;
    loadRegions();
  }
}

async function refreshDesk() {
  const listing = await readListing({ cuts: 'written' });
  const madeInCode = [...listing.catalogue].filter((asset) => asset.status === 'made').map((asset) => [asset.id, { file: 'studio/bake/made', baked: true, made: true }]);
  const composed = [...listing.catalogue].filter((asset) => asset.note.model?.parts).map((asset) => [asset.id, { file: asset.note.model.parts, baked: true }]);
  state.models = { ...listing.models, ...Object.fromEntries([...madeInCode, ...composed]) };
  state.pictures = listing.pictures ?? {};
  state.batches = listing.batches ?? [];
  picturesBusy = Boolean(listing.picturesBusy);
  state.catalogue = listing.catalogue;
  const { unreadable } = listing.catalogue;
  $('status').textContent = unreadable.length ? `Left out, does not read: ${unreadable.map((u) => `${u.file} (${u.error})`).join('; ')}` : '';
  return listing;
}

async function readData(listing) {
  const files = {};
  const read = (file) => getJson(`file/scenes/${file}`).catch(() => null);
  const node = query.get(NODE) && cleanPath(query.get(NODE));
  const under = new Set();
  await Promise.all(listing.scenes.map(async (name) => {
    const scene = await readAsync(openScene(name.replace(/\.json$/, '')), read);
    const entries = await readAsync(everything(scene), read);
    files[scene.id] = entries.map((entry) => entry.written);
    for (const entry of entries) if (node && entry.kind === PROP && entry.path.startsWith(`${node}/`)) under.add(entry.written.asset);
  }));
  state.nodeAssets = node ? under : null;
  return files;
}

function catalogueFrom(files) {
  state.files = files;
  state.assets = buildCatalogue(files, state.catalogue);
  state.byId = new Map(state.assets.map((a) => [a.id, a]));
  state.asBuilt = new Map(state.assets.map((a) => [a.id, JSON.stringify(a)]));
  window.propsIds = state.assets.map((a) => a.id);
}

const shownOf = (id) => JSON.stringify([state.catalogue.get(id)?.note ?? null, state.models[id] ?? null, state.catalogue.get(id)?.regions ?? null, state.asBuilt.get(id) ?? null]);

const regionHighlight = new THREE.MeshStandardMaterial({ color: 0xffd65c, emissive: 0x8a5a00, roughness: 0.5 });
let regionFile = null, regionPicked = null;

async function loadRegions() {
  const listed = state.catalogue.get(state.asset.id), id = state.asset.id;
  regionFile = null;
  if (listed?.regions) {
    try {
      regionFile = await getJson(`file/regions/${encodeURIComponent(id)}.json?v=${listed.regions}`);
    } catch (error) {
      $('status').textContent = `The regions did not load: ${error.message}`;
    }
  }
  if (id !== state.asset.id) return;
  renderRegions();
}

function renderRegions() {
  $('regions').hidden = !regionFile;
  if (!regionFile) return;
  $('regionList').innerHTML = regionFile.regions.map((r, k) => `<li data-k="${k}" class="${k === regionPicked ? 'on' : ''}"><span class="swatch" style="background:${hexOf(drawnColour(r))}" title="${r.colour ? `seen in the concept as ${r.colour}` : 'not seen in the concept'}"></span><small>${k}</small><select data-k="${k}">${WORDS.map((w) => `<option${w === r.material ? ' selected' : ''}>${w}</option>`).join('')}</select><small title="Share of the surface${r.guess !== r.material ? `; first guess ${esc(r.guess)}` : ''}">${(r.share * 100).toFixed(1)}%${r.guess !== r.material ? ' *' : ''}</small></li>`).join('');
}

function regionAt(hit) {
  const groups = hit?.object.geometry?.groups;
  if (!regionFile || !Array.isArray(hit?.object.userData.regionMaterials ?? hit?.object.material) || !groups?.length) return null;
  const corner = hit.faceIndex * 3;
  return groups.find((g) => corner >= g.start && corner < g.start + g.count)?.materialIndex ?? null;
}

function noteContext() {
  writeUrl();
  const eye = studio.camera.clone(), { asset } = state;
  const pointAt = (u, v) => {
    const part = regionAt(studio.hitAt(u, v, eye));
    return part === null ? null : { object: asset.id, part, material: regionFile.regions[part].material };
  };
  return { where: `${asset.label} (${asset.id})`, facts: { asset: asset.id, variant: state.variant.key, mode: window.propsFacts?.mode || 'single', eye: studio.walking() ? studio.eye() : { ...studio.getCamera(), lens: studio.camera.fov } }, pointAt };
}

function pickRegion(k, at = null) {
  regionPicked = k;
  studio.content.traverse((node) => {
    if (!node.isMesh || !Array.isArray(node.userData.regionMaterials ?? node.material)) return;
    node.userData.regionMaterials ??= node.material;
    node.material = node.userData.regionMaterials.map((m, i) => (i === k ? regionHighlight : m));
  });
  studio.invalidate();
  renderRegions();
  $('regionList').querySelector('li.on')?.scrollIntoView({ block: 'nearest' });
  const menu = $('regionMenu');
  if (k === null || !at) { menu.hidden = true; return; }
  const region = regionFile.regions[k], rect = $('view').getBoundingClientRect();
  menu.innerHTML = `<b>Part ${k}, ${(region.share * 100).toFixed(1)}%: drawn as</b>${WORDS.map((w) => `<button type="button" data-word="${w}" class="${w === region.material ? 'on' : ''}">${w}</button>`).join('')}`;
  menu.style.left = `${Math.min(at[0] - rect.left + 8, rect.width - 260)}px`;
  menu.style.top = `${Math.min(at[1] - rect.top + 8, rect.height - 200)}px`;
  menu.hidden = false;
}

async function nameRegion(k, material) {
  $('regionMenu').hidden = true;
  try {
    const response = await fetch(api(`regions?id=${encodeURIComponent(state.asset.id)}`), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ region: k, material }) });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error);
    $('saved').textContent = `Part ${k} is ${material}: saved to ${body.saved}`;
    await refreshDesk();
    const listed = state.catalogue.get(state.asset.id);
    if (listed) listed.regions = `${listed.regions}.${Date.now()}`;
    regionPicked = null;
    await loadRegions();
    await show({ camera: 'keep' });
  } catch (error) {
    $('saved').textContent = `Not saved: ${error.message}`;
  }
}

async function refreshInPlace({ data }) {
  if (!state.asset) return;
  const id = state.asset.id, before = shownOf(id);
  const listing = await refreshDesk();
  catalogueFrom(data ? await readData(listing) : state.files);
  const asset = state.byId.get(id);
  if (!asset) return select(id);
  state.asset = asset;
  state.variant = asset.variants.find((v) => v.key === state.variant.key) || defaultVariant(asset);
  updateControls();
  renderList();
  if (shownOf(id) === before) return;
  await show({ camera: 'keep' });
  showConcept(state.catalogue.get(id));
}

let refreshQueued = null, refreshing = false;
async function refreshSoon(data) {
  refreshQueued = { data: Boolean(refreshQueued?.data || data) };
  if (refreshing) return;
  refreshing = true;
  while (refreshQueued) {
    const job = refreshQueued;
    refreshQueued = null;
    try {
      await refreshInPlace(job);
    } catch (error) {
      $('status').textContent = `The catalogue did not refresh: ${error.message}`;
    }
  }
  refreshing = false;
}

function wire() {
  $('search').value = state.search;
  $('search').addEventListener('input', () => { state.search = $('search').value; renderList(); writeUrl(); });
  $('review').addEventListener('change', () => { state.review = $('review').value; renderList(); writeUrl(); });
  $('batch').addEventListener('change', () => { state.batch = $('batch').value; renderList(); writeUrl(); });
  $('list').addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button.dataset.id) return select(button.dataset.id);
    const path = button.dataset.folder;
    if (searchWords().length || state.review || state.batch) return;
    if (state.open.has(path)) state.open.delete(path); else state.open.add(path);
    renderList();
  });
  $('pictures').addEventListener('click', makePictures);
  $('variant').addEventListener('change', () => select(state.asset.id, { variant: $('variant').value, camera: 'keep' }));
  $('views').addEventListener('click', (e) => {
    const view = e.target.closest('button')?.dataset.view;
    if (view) { studio.setCamera(viewAt(view, view === 'close' ? state.subject : state.framed)); writeUrl(); }
  });
  $('turntable').addEventListener('click', () => {
    const on = $('turntable').getAttribute('aria-pressed') !== 'true';
    $('turntable').setAttribute('aria-pressed', String(on));
    studio.turntable(on);
    if (!on) writeUrl();
  });
  $('grid').addEventListener('click', () => {
    state.grid = !state.grid;
    state.alone = false;
    updateControls();
    show();
  });
  $('compare').addEventListener('click', () => {
    state.compare = !(state.compare && !state.grid && !state.alone);
    state.grid = false;
    state.alone = false;
    updateControls();
    show();
  });
  $('alone').addEventListener('click', () => {
    state.alone = !state.alone;
    state.grid = false;
    updateControls();
    show();
  });
  $('fullLook').addEventListener('click', () => {
    const url = new URL(location.href);
    if (FULL_LOOK) url.searchParams.delete('profile'); else url.searchParams.set('profile', FULL_PROFILE);
    location.assign(url);
  });
  window.studioNote = { page: 'props', snapshot: studio.snapshot, seen: noteContext, letGo: studio.letGo };
  $('fly').addEventListener('click', studio.toggleFlight);
  $('regionMenu').addEventListener('click', (e) => {
    const word = e.target.closest('button')?.dataset.word;
    if (word && regionPicked !== null) nameRegion(regionPicked, word);
  });
  $('regionList').addEventListener('change', (e) => {
    const k = Number(e.target.dataset.k);
    if (Number.isInteger(k)) nameRegion(k, e.target.value);
  });
  $('regionList').addEventListener('click', (e) => {
    const row = e.target.closest('li');
    if (row && e.target.tagName !== 'SELECT') pickRegion(Number(row.dataset.k));
  });
  $('concept').addEventListener('click', () => $('concept').classList.toggle('big'));
  studio.controls.addEventListener('end', writeUrl);
  let pressed = null;
  const canvas = studio.renderer.domElement;
  canvas.addEventListener('pointerdown', (e) => { pressed = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    const still = pressed && Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) <= CLICK_PIXELS;
    pressed = null;
    if (studio.walking()) return;
    if (still && !state.grid) {
      const k = regionAt(studio.hit(e));
      return pickRegion(k, k === null ? null : [e.clientX, e.clientY]);
    }
    if (!still || !state.grid) return;
    const key = studio.pick(e)?.userData.variant;
    if (key !== undefined && key !== state.variant.key) select(state.asset.id, { variant: key, camera: 'keep' });
  });
  addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select')) return;
    if (e.key === '/') { e.preventDefault(); $('search').focus(); return; }
    if (studio.walking()) return;
    const at = state.hits.indexOf(state.asset);
    if (e.key === 'ArrowDown' && at < state.hits.length - 1) { e.preventDefault(); select(state.hits[at + 1].id); }
    if (e.key === 'ArrowUp' && at > 0) { e.preventDefault(); select(state.hits[at - 1].id); }
  });
  import.meta.hot?.on('studio:props', () => refreshSoon(false));
  import.meta.hot?.on('studio:pictures', () => refreshDesk().then(renderList, () => {}));
  import.meta.hot?.on('studio:baked', () => refreshSoon(true));
}

async function main() {
  catalogueFrom(await readData(await refreshDesk()));
  if (!SHOT) wire();
  if (PICTURE) {
    addEventListener('hashchange', () => select(decodeURIComponent(location.hash.slice(1))));
    return select(decodeURIComponent(location.hash.slice(1)) || query.get('id'));
  }
  const view = query.get('view');
  const camera = view && VIEWS[view] ? { view } : query.has('walk') ? { walk: query.get('walk') } : query.has('yaw') ? cameraFromQuery() : 'fit';
  select(query.get('id'), { variant: query.get('v'), camera });
}

main().catch((error) => {
  console.error(error);
  $('status').textContent = `The catalogue did not load: ${error.message}`;
});
