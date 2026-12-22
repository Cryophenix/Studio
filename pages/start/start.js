import board from 'virtual:studio-board';
import scenes from 'virtual:studio-files/{content}/scenes/*.json';
import views from 'virtual:studio-files/{content}/views/*.json';
import { countDrawnFrame } from '../../engine/shared/shot.js';
import { readPlan } from '../models/planned.js';
import { planGrid } from './plan.js';

const ICONS = {
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  pin: 'M12 21s-6-6.2-6-11a6 6 0 0 1 12 0c0 4.8-6 11-6 11zM10 10a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  camera: 'M3 8h11v9H3zM14 11l7-3v9l-7-3',
};
const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const idOf = (file) => file.split('/').pop().slice(0, -'.json'.length);
const count = (icon, n, title) => `<span class="count" title="${title}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[icon]}"/></svg>${n}</span>`;

function listCards(box, title, cards) {
  box.querySelector('h2').textContent = title;
  box.querySelector('header span').textContent = cards.length;
  box.insertAdjacentHTML('beforeend', cards.length ? cards.map((card) => `<div class="line"><span class="number">#${card.number}</span><span class="title">${esc(card.title ?? '')}</span>${card.track ? `<span class="pill">${esc(card.track)}</span>` : ''}</div>`).join('') : '<div class="line soft">nothing</div>');
}

const camerasOf = Object.fromEntries(Object.entries(views).map(([file, list]) => [idOf(file), Array.isArray(list) ? list.length : 0]));

if (board.first) listCards(document.getElementById('first'), board.first.title, board.first.cards);
else document.getElementById('first').hidden = true;
listCards(document.getElementById('doing'), 'Doing', board.doing);
document.getElementById('sceneCount').textContent = Object.keys(scenes).length;
document.getElementById('scenes').innerHTML = Object.entries(scenes).map(([file, scene]) => {
  const id = idOf(file), nodes = scene.nodes ?? [], root = nodes.find((node) => node.parent === undefined) ?? {};
  const props = nodes.filter((node) => node.kind === 'prop').length;
  return `<a href="../scenes/?place=${encodeURIComponent(id)}"><span class="head"><strong>${esc(root.name ?? id)}</strong>${count('cube', props, 'Props placed in this file')}${count('pin', nodes.length - props - 1, 'Places')}${count('camera', camerasOf[id] ?? 0, 'Named cameras')}</span><small>${esc(root.note ?? id)}</small></a>`;
}).join('');

const drawn = () => requestAnimationFrame(() => countDrawnFrame());
const planned = await readPlan();
const planBox = document.getElementById('plan');
planBox.hidden = !planned;
if (planned) planGrid(planBox, planned, drawn);
else drawn();
