import { PLACES, outUrl } from '../../engine/shared/project.js';
import { countDrawnFrame, drawnAfter } from '../../engine/shared/shot.js';

const esc = (text) => String(text ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const facts = (take) => (take.facts ? `${take.facts.seconds} s, ${take.facts.fps} a second${take.facts.sound ? ', sound' : ''}` : 'not read yet');

export async function showList({ studies, live, api }) {
  const list = document.getElementById('list');
  list.hidden = false;
  document.title = 'Studies · Studio';
  const folder = PLACES.studies;
  const how = folder
    ? `A study is a folder of <code>${esc(folder)}/</code> holding <code>study.json</code> and its videos in <code>takes/</code>. To add one: <code>studio study new &lt;name&gt; --take &lt;video&gt;</code>, or make the folder by hand and open it here.`
    : 'This project names no study folder: add <code>study: { folder: \'&lt;folder&gt;\' }</code> to studio.config.mjs.';
  const shown = live ? '' : ' This server has no desk, so the studies are read only here: run <code>studio dev</code> to change them.';
  list.innerHTML = `<div class="top"><span class="title">Studies</span></div><div class="inside"><p>Each study is one recording to learn from: its takes, and a timeline of what happens in them, frame by frame. ${how}${shown}</p><div class="cards" id="cards"></div></div>`;
  const cards = list.querySelector('#cards');
  if (!studies.length) cards.outerHTML = '<p class="soft">No study yet. Make one with the command above, then come back here.</p>';
  const pictures = [];
  for (const study of studies) {
    const first = study.takes[0];
    const items = study.takes.reduce((sum, take) => sum + take.items, 0), found = study.takes.reduce((sum, take) => sum + take.proposals, 0);
    const card = document.createElement('a');
    card.href = `?study=${encodeURIComponent(study.name)}`;
    card.title = study.note || study.title;
    card.innerHTML = `<div class="picture"><span class="none">no picture yet</span></div><div class="text"><b>${esc(study.title)}</b><div class="note">${esc(study.note)}</div><div class="facts"><span>${study.takes.length} ${study.takes.length === 1 ? 'take' : 'takes'}</span><span>${items} items${found ? `, ${found} found` : ''}</span><span>${first ? esc(facts(first)) : 'no take yet'}</span></div></div>`;
    cards?.append(card);
    if (!first) continue;
    const picture = (async () => {
      if (live) await api(`/media?name=${encodeURIComponent(study.name)}&take=${encodeURIComponent(first.file)}`).catch(() => null);
      const image = new Image();
      image.alt = study.title;
      image.src = outUrl(`study/${study.name}/${first.file}/poster.jpg`);
      await image.decode().then(() => card.querySelector('.picture').replaceChildren(image), () => null);
    })();
    pictures.push(picture);
    drawnAfter(picture);
  }
  await Promise.allSettled(pictures);
  requestAnimationFrame(() => countDrawnFrame());
}
