import { Color, NoToneMapping, Scene, Vector2 } from 'three';
import DRAWINGS from 'virtual:studio-lazy/{content}/kit/gallery/drawings.js';
import { gltfLoader } from '../../engine/shared/gltf.js';
import { keep, kept } from './keep.js';

const [book] = Object.values(DRAWINGS);
const ROUTE = '/api/inbox';
const PICTURE_SIDE = 1600;
const JPEG_QUALITY = 0.92;
const GAP = 12;
const COLOURS = { red: '#ff2a2a', blue: '#1583ff' };
const HALO = '#ffffff';
const PEN = { width: 3, halo: 1.9, saved: 4 };
const LINE_STEP = Math.PI / 4;
const MOST_ZOOM = 12;
const WHEEL = 0.0015;
const SIDES = ['drawing', 'model'];
const WORDLESS = 'Marked on the picture, no words.';
const ICONS = {
  pen: 'M4 20l1-5L16 4l4 4L9 19z', line: 'M5 19L19 5', cross: 'M12 3v18M3 12h18', undo: 'M9 14l-5-5 5-5M4 9h10a6 6 0 0 1 0 12h-3',
};

const MARKUP = `
<div class="kit">
  <div class="group poses" role="group" aria-label="Pose"></div>
  <span class="spring"></span>
  <div class="group" role="group" aria-label="Draw with">
    <button type="button" data-tool="pen" title="Pen (P)">${icon('pen')}Pen</button>
    <button type="button" data-tool="line" title="Straight line, Shift keeps it level, upright or at 45 degrees (L)">${icon('line')}Line</button>
  </div>
  <div class="group" role="group" aria-label="Colour">${Object.entries(COLOURS).map(([name, colour]) => `<button type="button" class="colour" data-colour="${name}" aria-label="${name}" title="${name[0].toUpperCase()}${name.slice(1)} (X swaps)"><i style="background:${colour}"></i></button>`).join('')}</div>
  <button type="button" class="undo" title="Undo the last mark (Ctrl+Z)">${icon('undo')}Undo</button>
  <button type="button" class="cross" title="The same point on both pictures (C). Right click pins it">${icon('cross')}Crosshair</button>
  <button type="button" class="whole" title="Wheel to zoom, middle drag to move, both pictures together">Whole picture</button>
</div>
<div class="board"><canvas></canvas><p class="say" role="status"></p></div>
<div class="send"><input type="text" placeholder="What should change? (optional)" aria-label="What should change" autocomplete="off"><span class="sent" role="status"></span><button type="button" class="save">Save to the inbox</button></div>`;

function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
}

const share = (value) => Math.round(value * 1000) / 1000;
const clamped = (value, low, high) => Math.min(high, Math.max(low, value));

async function pictureAt(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

function cornerOf(image) {
  const dot = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  dot.drawImage(image, 0, 0, 8, 8, 0, 0, 1, 1);
  return new Color(`rgb(${[...dot.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(',')})`);
}

export function against({ stage, app, button, renderer, onLeave, onAddress }) {
  const box = document.createElement('section');
  box.id = 'against';
  box.hidden = true;
  box.setAttribute('aria-label', 'Against the drawing');
  box.innerHTML = MARKUP;
  stage.append(box);
  const $ = (selector) => box.querySelector(selector);
  const canvas = $('canvas'), ctx = canvas.getContext('2d'), words = $('input'), save = $('.save');

  let on = false, wanted = null, item = null, drawings = [], shown = null, pictures = null, stood = null, asked = 0, ready = false, busy = false;
  let tool = kept('tool', 'pen'), colour = kept('colour', 'red'), crossed = kept('cross', true);
  let look = { x: 0.5, y: 0.5, zoom: 1 }, cross = null, pinned = false, drawing = null, moving = null;
  const marks = kept('marks', {});

  const place = () => `${item?.id}/${shown?.id}`;
  const strokes = () => (marks[place()] ??= []);

  function panes(width = canvas.width, height = canvas.height, gap = GAP * devicePixelRatio) {
    if (!pictures) return [];
    const aspect = pictures[0].width / pictures[0].height;
    const tall = Math.min(height, (width - gap) / 2 / aspect), wide = tall * aspect;
    const left = (width - wide * 2 - gap) / 2, top = (height - tall) / 2;
    return SIDES.map((side, k) => ({ side, x: left + k * (wide + gap), y: top, w: wide, h: tall }));
  }

  const onScreen = (pane, [u, v], { x, y, zoom }) => [pane.x + ((u - x) * zoom + 0.5) * pane.w, pane.y + ((v - y) * zoom + 0.5) * pane.h];

  function drawMarks(into, pane, view, k, thickness) {
    into.lineCap = into.lineJoin = 'round';
    for (const stroke of strokes()) {
      if (stroke.on !== SIDES[k]) continue;
      const width = thickness(stroke);
      for (const [ink, wide] of [[HALO, width * PEN.halo], [COLOURS[stroke.colour], width]]) {
        into.strokeStyle = ink;
        into.lineWidth = wide;
        into.beginPath();
        stroke.points.forEach((point, n) => into[n ? 'lineTo' : 'moveTo'](...onScreen(pane, point, view)));
        if (stroke.points.length === 1) into.lineTo(...onScreen(pane, stroke.points[0], view));
        into.stroke();
      }
    }
  }

  function drawCross(into, pane, view, scale) {
    if (!cross) return;
    const [x, y] = onScreen(pane, cross, view);
    for (const [ink, wide] of [['rgb(10 12 16 / .75)', 3], [pinned ? '#f2a33a' : '#4ff5ea', 1]]) {
      into.strokeStyle = ink;
      into.lineWidth = wide * scale;
      into.beginPath();
      into.moveTo(pane.x, y);
      into.lineTo(pane.x + pane.w, y);
      into.moveTo(x, pane.y);
      into.lineTo(x, pane.y + pane.h);
      into.stroke();
    }
  }

  function drawPane(into, pane, k, view, scale, thickness, withCross) {
    into.save();
    into.beginPath();
    into.rect(pane.x, pane.y, pane.w, pane.h);
    into.clip();
    const [x, y] = onScreen(pane, [0, 0], view);
    into.imageSmoothingQuality = 'high';
    into.drawImage(pictures[k], x, y, pane.w * view.zoom, pane.h * view.zoom);
    drawMarks(into, pane, view, k, thickness);
    if (withCross) drawCross(into, pane, view, scale);
    into.restore();
  }

  function paint() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const scale = devicePixelRatio;
    panes().forEach((pane, k) => drawPane(ctx, pane, k, look, scale, (stroke) => Math.max(1.5 * scale, stroke.width * pane.w * look.zoom), crossed));
    const some = Boolean(marks[place()]?.length);
    $('.undo').disabled = !some;
    save.disabled = busy || !pictures || !(some || words.value.trim());
    $('.whole').disabled = look.zoom === 1;
    for (const one of box.querySelectorAll('[data-drawing]')) one.classList.toggle('marked', Boolean(marks[`${item?.id}/${one.dataset.drawing}`]?.length));
  }

  function press() {
    for (const one of box.querySelectorAll('[data-tool]')) one.setAttribute('aria-pressed', String(one.dataset.tool === tool));
    for (const one of box.querySelectorAll('[data-colour]')) one.setAttribute('aria-pressed', String(one.dataset.colour === colour));
    for (const one of box.querySelectorAll('[data-drawing]')) one.setAttribute('aria-pressed', String(one.dataset.drawing === shown?.id));
    $('.cross').setAttribute('aria-pressed', String(crossed));
    keep('tool', tool);
    keep('colour', colour);
    keep('cross', crossed);
    paint();
  }

  function say(text) {
    $('.say').textContent = text;
    $('.say').hidden = !text;
  }

  function fit() {
    const { clientWidth, clientHeight } = $('.board');
    if (!clientWidth || !clientHeight) return;
    canvas.width = Math.round(clientWidth * devicePixelRatio);
    canvas.height = Math.round(clientHeight * devicePixelRatio);
    paint();
  }
  new ResizeObserver(fit).observe($('.board'));

  function modelPicture({ object, camera }, image) {
    const long = Math.max(image.width, image.height), scale = PICTURE_SIDE / long;
    const width = Math.round(image.width * scale), height = Math.round(image.height * scale);
    const size = renderer.getSize(new Vector2()), ratio = renderer.getPixelRatio(), tone = renderer.toneMapping;
    const scene = new Scene();
    scene.background = cornerOf(image);
    scene.add(object);
    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    const shadows = renderer.shadowMap.enabled;
    renderer.toneMapping = NoToneMapping;
    renderer.shadowMap.enabled = true;
    try {
      renderer.render(scene, camera);
      copy.getContext('2d').drawImage(renderer.domElement, 0, 0);
    } finally {
      scene.remove(object);
      renderer.toneMapping = tone;
      renderer.shadowMap.enabled = shadows;
      renderer.setPixelRatio(ratio);
      renderer.setSize(size.x, size.y, false);
    }
    return copy;
  }

  async function show(id) {
    const request = ++asked;
    shown = drawings.find((one) => one.id === id) ?? drawings[0];
    wanted = shown.id;
    ready = false;
    pictures = null;
    drawing = null;
    look = { x: 0.5, y: 0.5, zoom: 1 };
    $('.sent').textContent = '';
    say('Loading the drawing and the model…');
    press();
    onAddress(shown.id);
    try {
      const [image, figure] = await Promise.all([pictureAt(shown.picture), stood]);
      if (request !== asked) return;
      const view = await figure.show(shown, image.width / image.height);
      if (request !== asked) return;
      pictures = [image, modelPicture(view, image)];
      say('');
    } catch (error) {
      if (request !== asked) return;
      console.error(error);
      say(`Not shown: ${error.message}`);
    }
    ready = true;
    paint();
  }

  function drop() {
    asked += 1;
    stood?.then((figure) => figure.dispose()).catch(() => {});
    stood = shown = pictures = null;
    drawings = [];
  }

  async function follow(next, url) {
    button.hidden = !book;
    item = next;
    if (!on) return;
    drop();
    const request = asked;
    ready = false;
    cross = null;
    pinned = false;
    const { drawingsOf, stand } = await book();
    if (request !== asked) return;
    drawings = item && url ? drawingsOf(item.id) : [];
    $('.poses').replaceChildren(...drawings.map(({ id, title }) => Object.assign(document.createElement('button'), { type: 'button', textContent: title, onclick: () => show(id) })));
    drawings.forEach(({ id }, k) => { $('.poses').children[k].dataset.drawing = id; });
    if (!drawings.length) {
      say('No drawing to compare this one with. Pick a character in the list.');
      ready = true;
      return paint();
    }
    stood = gltfLoader().loadAsync(url).then((gltf) => stand(gltf.scene, item.id));
    stood.catch(() => {});
    show(wanted);
  }

  function open(next, url, first = wanted) {
    on = true;
    wanted = first;
    box.hidden = false;
    app.classList.add('comparing');
    button.setAttribute('aria-pressed', 'true');
    fit();
    follow(next, url);
  }

  function close() {
    on = false;
    box.hidden = true;
    app.classList.remove('comparing');
    button.setAttribute('aria-pressed', 'false');
    drop();
    onAddress(null);
    onLeave();
  }

  function under(event) {
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * (canvas.width / rect.width), y = (event.clientY - rect.top) * (canvas.height / rect.height);
    const all = panes(), k = drawing ? SIDES.indexOf(drawing.on) : all.findIndex((pane) => x >= pane.x && x <= pane.x + pane.w && y >= pane.y && y <= pane.y + pane.h);
    if (k < 0) return null;
    const pane = all[k];
    return { pane, side: SIDES[k], at: [((x - pane.x) / pane.w - 0.5) / look.zoom + look.x, ((y - pane.y) / pane.h - 0.5) / look.zoom + look.y].map((part) => clamped(part, 0, 1)) };
  }

  function levelled([u, v], [fromU, fromV], { w, h }) {
    const dx = (u - fromU) * w, dy = (v - fromV) * h;
    const angle = Math.round(Math.atan2(dy, dx) / LINE_STEP) * LINE_STEP, long = dx * Math.cos(angle) + dy * Math.sin(angle);
    return [fromU + (long * Math.cos(angle)) / w, fromV + (long * Math.sin(angle)) / h];
  }

  function hold(x, y) {
    const half = 0.5 / look.zoom;
    look.x = clamped(x, half, 1 - half);
    look.y = clamped(y, half, 1 - half);
  }

  canvas.addEventListener('pointerdown', (event) => {
    const found = pictures && !drawing && !moving && under(event);
    if (!found || event.button === 2) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    if (event.button === 1) moving = { from: [event.clientX, event.clientY], look: { ...look }, pane: found.pane };
    else {
      drawing = { on: found.side, colour, tool, width: (PEN.width * devicePixelRatio) / found.pane.w / look.zoom, points: [found.at] };
      strokes().push(drawing);
      $('.sent').textContent = '';
    }
    paint();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (moving) {
      const scale = devicePixelRatio / look.zoom;
      hold(moving.look.x - ((event.clientX - moving.from[0]) * scale) / moving.pane.w, moving.look.y - ((event.clientY - moving.from[1]) * scale) / moving.pane.h);
      return paint();
    }
    const found = pictures && under(event);
    if (!found) return;
    if (!pinned) cross = found.at;
    if (drawing?.tool === 'line') drawing.points[1] = event.shiftKey ? levelled(found.at, drawing.points[0], found.pane) : found.at;
    else drawing?.points.push(found.at);
    paint();
  });
  const release = () => {
    if (drawing) {
      drawing.points = drawing.points.map((point) => point.map((part) => Math.round(part * 1e5) / 1e5));
      keep('marks', marks);
    }
    drawing = moving = null;
    paint();
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    if (!crossed || !pictures) return;
    pinned = !pinned;
    cross = under(event)?.at ?? cross;
    paint();
  });
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    const found = pictures && !drawing && under(event);
    if (!found) return;
    const zoom = clamped(look.zoom * Math.exp(-event.deltaY * WHEEL), 1, MOST_ZOOM), kept = look.zoom / zoom;
    look.zoom = zoom;
    hold(found.at[0] + (look.x - found.at[0]) * kept, found.at[1] + (look.y - found.at[1]) * kept);
    paint();
  }, { passive: false });

  function undo() {
    if (drawing || !strokes().length) return;
    strokes().pop();
    keep('marks', marks);
    paint();
  }

  function sheet() {
    const [image] = pictures, tall = PICTURE_SIDE, wide = Math.round((tall * image.width) / image.height), gap = GAP * 2;
    const made = document.createElement('canvas'), into = made.getContext('2d');
    made.width = wide * 2 + gap;
    made.height = tall;
    into.fillStyle = '#0a0c0f';
    into.fillRect(0, 0, made.width, made.height);
    panes(made.width, made.height, gap).forEach((pane, k) => drawPane(into, pane, k, { x: 0.5, y: 0.5, zoom: 1 }, 2, (stroke) => Math.max(PEN.saved, stroke.width * pane.w), crossed && pinned));
    return made;
  }

  function told({ on: side, colour: ink, tool: with_, points }) {
    const across = points.map(([u]) => u), down = points.map(([, v]) => v);
    return { on: side, colour: ink, tool: with_, box: [Math.min(...across), Math.min(...down), Math.max(...across), Math.max(...down)].map(share) };
  }

  async function send() {
    if (save.disabled) return;
    busy = true;
    paint();
    const from = place(), sent = [...strokes()];
    try {
      const picture = sheet();
      const note = {
        text: words.value.trim() || WORDLESS, page: 'models', where: `${item.title}, ${shown.title}, against the drawing`, character: item.id, drawing: shown.id,
        url: location.href, size: [picture.width, picture.height], marks: sent.map(told), ...(crossed && pinned && { crosshair: cross.map(share) }),
        picture: picture.toDataURL('image/jpeg', JPEG_QUALITY),
      };
      const response = await fetch(ROUTE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(note) });
      const body = await response.json().catch(() => ({ error: `HTTP ${response.status}: the dev server (studio dev) takes the notes` }));
      if (!response.ok || body.error) throw new Error(body.error);
      marks[from] = (marks[from] ?? []).filter((stroke) => !sent.includes(stroke));
      keep('marks', marks);
      words.value = '';
      $('.sent').textContent = `Saved. ${body.waiting} waiting in the inbox.`;
      $('.sent').classList.remove('bad');
    } catch (error) {
      $('.sent').textContent = `Not saved: ${error.message}`;
      $('.sent').classList.add('bad');
    } finally {
      busy = false;
      paint();
    }
  }

  const pick = (next) => {
    tool = next;
    press();
  };
  const swap = () => {
    const names = Object.keys(COLOURS);
    colour = names[(names.indexOf(colour) + 1) % names.length];
    press();
  };
  const crosshair = () => {
    crossed = !crossed;
    pinned = false;
    press();
  };
  for (const one of box.querySelectorAll('[data-tool]')) one.addEventListener('click', () => pick(one.dataset.tool));
  for (const one of box.querySelectorAll('[data-colour]')) one.addEventListener('click', () => {
    colour = one.dataset.colour;
    press();
  });
  $('.undo').addEventListener('click', undo);
  $('.cross').addEventListener('click', crosshair);
  $('.whole').addEventListener('click', () => {
    look = { x: 0.5, y: 0.5, zoom: 1 };
    paint();
  });
  save.addEventListener('click', send);
  words.addEventListener('input', paint);
  words.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) send();
  });

  const KEYS = { KeyP: () => pick('pen'), KeyL: () => pick('line'), KeyC: crosshair, KeyX: swap };
  function key(event) {
    if (event.target.closest?.('input,select,textarea') || event.altKey) return;
    const undoing = (event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z';
    const act = undoing ? undo : event.ctrlKey || event.metaKey ? null : KEYS[event.code];
    if (!act) return;
    event.preventDefault();
    act();
  }

  press();
  return { open, close, follow, key, get on() { return on; }, get ready() { return ready; } };
}
