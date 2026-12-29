import { Color, NoToneMapping, Scene, Vector2 } from 'three';
import DRAWINGS from 'virtual:studio-lazy/{content}/kit/gallery/drawings.js';
import { gltfLoader } from '../../engine/shared/gltf.js';
import { HEAD_FOOT, headMode } from './head.js';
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
const OVER = 0.5, BEYOND = 0.5;
const SIDES = ['drawing', 'model'];
const WORDLESS = 'Marked on the picture, no words.';
const ICONS = {
  pen: 'M4 20l1-5L16 4l4 4L9 19z', line: 'M5 19L19 5', cross: 'M12 3v18M3 12h18', undo: 'M9 14l-5-5 5-5M4 9h10a6 6 0 0 1 0 12h-3',
  head: 'M12 3a6 6 0 0 1 6 6c0 4-3 7-6 7s-6-3-6-7a6 6 0 0 1 6-6zM10 16v5M14 16v5',
};

const MARKUP = `
<div class="kit">
  <div class="group poses" role="group" aria-label="Pose"></div>
  <button type="button" class="heads" aria-pressed="false" hidden title="Switch between whole figure and head (H)">${icon('head')}Head</button>
  <button type="button" class="adjust" aria-pressed="false" title="Drag and resize the head. Pick Pen or Line to draw again.">Fit head</button>
  <span class="spring"></span>
  <div class="group marking" role="group" aria-label="Draw with">
    <button type="button" data-tool="pen" title="Pen (P)">${icon('pen')}Pen</button>
    <button type="button" data-tool="line" title="Straight line, Shift keeps it level, upright or at 45 degrees (L)">${icon('line')}Line</button>
  </div>
  <div class="group marking" role="group" aria-label="Colour">${Object.entries(COLOURS).map(([name, colour]) => `<button type="button" class="colour" data-colour="${name}" aria-label="${name}" title="${name[0].toUpperCase()}${name.slice(1)} (X swaps)"><i style="background:${colour}"></i></button>`).join('')}</div>
  <button type="button" class="undo" title="Undo (Ctrl+Z)">${icon('undo')}Undo</button>
  <button type="button" class="over" title="The drawing at half strength over the model (O)">Drawing on top</button>
  <button type="button" class="cross marking" title="The same point on both pictures (C). Right click pins it">${icon('cross')}Crosshair</button>
  <button type="button" class="whole" title="Wheel to zoom, middle drag to move, both pictures together">Whole picture</button>
</div>
<div class="board"><canvas></canvas><p class="say" role="status"></p></div>
<div class="send"><input type="text" placeholder="What should change? (optional)" aria-label="What should change" autocomplete="off"><span class="sent" role="status"></span><button type="button" class="save">Save to the inbox</button></div>${HEAD_FOOT}`;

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

const corners = new WeakMap();
function cornerOf(image) {
  if (corners.has(image)) return corners.get(image);
  const dot = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  dot.drawImage(image, 0, 0, 8, 8, 0, 0, 1, 1);
  const colour = new Color(`rgb(${[...dot.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(',')})`);
  corners.set(image, colour);
  return colour;
}

export function against({ stage, app, button, renderer, onLeave, onAddress, onRebuilt }) {
  const box = document.createElement('section');
  box.id = 'against';
  box.hidden = true;
  box.setAttribute('aria-label', 'Against the drawing');
  box.innerHTML = MARKUP;
  stage.append(box);
  const $ = (selector) => box.querySelector(selector);
  const canvas = $('canvas'), ctx = canvas.getContext('2d'), words = $('.send input'), save = $('.save');

  let on = false, wanted = null, item = null, drawings = [], shown = null, pictures = null, stood = null, asked = 0, ready = false, busy = false;
  let tool = kept('tool', 'pen'), colour = kept('colour', 'red'), crossed = kept('cross', true);
  let look = { x: 0.5, y: 0.5, zoom: 1 }, cross = null, pinned = false, drawing = null, moving = null;
  let heading = false, fitting = false, over = kept('over', true), seen = null, frame = 0, ratio = 1;
  let preview = null;
  const marks = kept('marks', {});
  const head = headMode({ box, button: $('.heads'), repaint: () => paint(), onRebuilt });

  // The head turnarounds have their own paper. Menu close-ups are zooms of
  // the same drawing, so their annotations stay put at either magnification.
  const place = (one = shown) => `${item?.id}/${one?.id}${heading && one?.portrait ? '/head' : ''}`;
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
    if (heading) drawHeading(into, pane, k, [x, y, pane.w * view.zoom, pane.h * view.zoom], view, scale);
    else into.drawImage(pictures[k], x, y, pane.w * view.zoom, pane.h * view.zoom);
    if (!fitting) drawMarks(into, pane, view, k, thickness);
    if (withCross) drawCross(into, pane, view, scale);
    into.restore();
  }

  function drawHeading(into, pane, k, whole, view, scale) {
    if (!k) {
      into.fillStyle = `#${cornerOf(pictures[0]).getHexString()}`;
      into.fillRect(pane.x, pane.y, pane.w, pane.h);
      into.drawImage(pictures[0], ...whole);
      return;
    }
    const [wide, tall] = [pane.w, pane.h].map(Math.round), [fullWide, fullTall] = [wide, tall].map((side) => side * view.zoom);
    // Pen movements only redraw the ink. A zoom, pan or new fitting needs
    // a fresh 3D render. The inbox always requests the full drawing.
    const key = [wide, tall, view.x, view.y, view.zoom].join('/');
    if (fitting || preview?.key !== key) {
      seen.camera.setViewOffset(fullWide, fullTall, view.x * fullWide - wide / 2, view.y * fullTall - tall / 2, wide, tall);
      try {
        preview = { key, image: modelPicture(seen, pictures[0], wide, tall) };
      } finally {
        seen.camera.clearViewOffset();
      }
    }
    into.drawImage(preview.image, pane.x, pane.y, pane.w, pane.h);
    if (!fitting) return;
    if (over) {
      into.globalAlpha = OVER;
      into.drawImage(pictures[0], ...whole);
      into.globalAlpha = 1;
    }
    head.draw(into, seen, (point) => onScreen(pane, point, look), scale);
  }

  function paint() {
    if (!heading) return draw();
    frame ||= requestAnimationFrame(draw);
  }

  function draw() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (heading && pictures) head.dress();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const scale = devicePixelRatio;
    panes().forEach((pane, k) => drawPane(ctx, pane, k, look, scale, (stroke) => Math.max(1.5 * scale, stroke.width * pane.w * look.zoom), crossed && !fitting));
    const some = Boolean(marks[place()]?.length);
    $('.undo').disabled = fitting ? !head.undoable : !some;
    save.disabled = fitting || busy || !pictures || !(some || words.value.trim());
    $('.whole').disabled = look.zoom === 1;
    for (const [k, one] of box.querySelectorAll('[data-drawing]').entries()) one.classList.toggle('marked', Boolean(marks[place(drawings[k])]?.length));
  }

  function press() {
    for (const one of box.querySelectorAll('[data-tool]')) one.setAttribute('aria-pressed', String(!fitting && one.dataset.tool === tool));
    for (const one of box.querySelectorAll('[data-colour]')) one.setAttribute('aria-pressed', String(one.dataset.colour === colour));
    for (const one of box.querySelectorAll('[data-drawing]')) one.setAttribute('aria-pressed', String(one.dataset.drawing === shown?.id));
    $('.cross').setAttribute('aria-pressed', String(!fitting && crossed));
    $('.over').setAttribute('aria-pressed', String(over));
    $('.heads').setAttribute('aria-pressed', String(heading));
    $('.adjust').setAttribute('aria-pressed', String(fitting));
    keep('tool', tool);
    keep('colour', colour);
    keep('cross', crossed);
    keep('over', over);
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

  function sizeOf(image) {
    const scale = PICTURE_SIDE / Math.max(image.width, image.height);
    return [Math.round(image.width * scale), Math.round(image.height * scale)];
  }

  function modelPicture({ object, camera }, image, width, height) {
    const size = renderer.getSize(new Vector2()), tone = renderer.toneMapping;
    const scene = new Scene();
    scene.background = cornerOf(image);
    scene.add(object);
    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    if (size.x !== width || size.y !== height) renderer.setSize(width, height, false);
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
    }
    return copy;
  }

  async function show(id) {
    const request = ++asked;
    preview = null;
    shown = drawings.find((one) => one.id === id) ?? drawings[0];
    wanted = shown.id;
    ready = false;
    pictures = null;
    seen = null;
    drawing = null;
    look = { x: 0.5, y: 0.5, zoom: 1 };
    $('.sent').textContent = '';
    say('Loading the drawing and the model…');
    press();
    onAddress(shown.id, heading, fitting);
    try {
      const portrait = heading && shown.portrait;
      const [image, figure] = await Promise.all([pictureAt(portrait || shown.picture), stood]);
      if (request !== asked) return;
      const view = await figure.show(shown, image.width / image.height, Boolean(portrait));
      if (request !== asked) return;
      const held = heading && (await figure.head());
      if (request !== asked) return;
      seen = view;
      if (held) {
        head.hold(held);
        if (!portrait) look = head.closeUp(view.camera);
      }
      pictures = [image, held ? null : modelPicture(view, image, ...sizeOf(image))];
      say('');
    } catch (error) {
      if (request !== asked) return;
      console.error(error);
      say(`Not shown: ${error.message}`);
    }
    ready = true;
    draw();
  }

  function drop() {
    asked += 1;
    stood?.then((figure) => figure.dispose()).catch(() => {});
    stood = shown = pictures = seen = preview = null;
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
    const movable = await head.follow(drawings.length ? item.id : null);
    if (request !== asked) return;
    if (!movable) turn(false);
    if (!drawings.length) {
      say('No drawing to compare this one with. Pick a character in the list.');
      ready = true;
      return paint();
    }
    stood = gltfLoader().loadAsync(url).then((gltf) => stand(gltf.scene, item.id));
    stood.catch(() => {});
    show(wanted);
  }

  function turn(next, adjust = false) {
    heading = next;
    fitting = heading && adjust;
    box.classList.toggle('heading', heading);
    box.classList.toggle('fitting', fitting);
    canvas.style.cursor = '';
    press();
  }

  function adjustHead(next) {
    if (!heading || next === fitting || drawing || moving || head.held) return;
    preview = null;
    turn(true, next);
    if (shown) onAddress(shown.id, true, fitting);
  }

  function moveHead() {
    if (!shown || $('.heads').hidden) return;
    if (heading) head.release();
    pictures = null;
    turn(!heading);
    show(shown.id);
  }

  function open(next, url, first = wanted, headFirst = heading, fitFirst = fitting) {
    on = true;
    ratio = renderer.getPixelRatio();
    renderer.setPixelRatio(1);
    turn(headFirst, fitFirst);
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
    renderer.setPixelRatio(ratio);
    onAddress(null);
    onLeave();
  }

  function under(event) {
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * (canvas.width / rect.width), y = (event.clientY - rect.top) * (canvas.height / rect.height);
    const all = panes(), k = drawing || head.held ? SIDES.indexOf(drawing?.on ?? 'model') : all.findIndex((pane) => x >= pane.x && x <= pane.x + pane.w && y >= pane.y && y <= pane.y + pane.h);
    if (k < 0) return null;
    const pane = all[k];
    const beyond = fitting ? Infinity : 0;
    return { pane, side: SIDES[k], pixel: [x, y], at: [((x - pane.x) / pane.w - 0.5) / look.zoom + look.x, ((y - pane.y) / pane.h - 0.5) / look.zoom + look.y].map((part) => clamped(part, -beyond, 1 + beyond)) };
  }

  function levelled([u, v], [fromU, fromV], { w, h }) {
    const dx = (u - fromU) * w, dy = (v - fromV) * h;
    const angle = Math.round(Math.atan2(dy, dx) / LINE_STEP) * LINE_STEP, long = dx * Math.cos(angle) + dy * Math.sin(angle);
    return [fromU + (long * Math.cos(angle)) / w, fromV + (long * Math.sin(angle)) / h];
  }

  function hold(x, y) {
    const half = heading ? 0.5 - BEYOND : 0.5 / look.zoom;
    look.x = clamped(x, half, 1 - half);
    look.y = clamped(y, half, 1 - half);
  }

  const headAt = ({ side, pane, pixel }) => (side === 'model' ? head.partAt(pixel, seen.camera, (point) => onScreen(pane, point, look), devicePixelRatio) : null);

  canvas.addEventListener('pointerdown', (event) => {
    const found = pictures && !drawing && !moving && !head.held && under(event);
    if (!found || event.button === 2) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    const part = fitting && event.button === 0 && headAt(found);
    if (part) head.grab(part, found.at, seen.camera, found.pane.w / found.pane.h);
    else if (fitting || event.button === 1) moving = { from: [event.clientX, event.clientY], look: { ...look }, pane: found.pane };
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
    if (fitting) {
      if (head.held) return head.drag(found.at);
      canvas.style.cursor = { head: 'move', left: 'nwse-resize', right: 'nesw-resize' }[headAt(found)] ?? 'grab';
      return;
    }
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
    head.drop();
    paint();
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    if (!crossed || !pictures || fitting) return;
    pinned = !pinned;
    cross = under(event)?.at ?? cross;
    paint();
  });
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    const found = pictures && !drawing && !head.held && under(event);
    if (!found) return;
    const zoom = clamped(look.zoom * Math.exp(-event.deltaY * WHEEL), 1, MOST_ZOOM), kept = look.zoom / zoom;
    look.zoom = zoom;
    hold(found.at[0] + (look.x - found.at[0]) * kept, found.at[1] + (look.y - found.at[1]) * kept);
    paint();
  }, { passive: false });

  function undo() {
    if (fitting) return head.undo();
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
    adjustHead(false);
    tool = next;
    press();
  };
  const swap = () => {
    adjustHead(false);
    const names = Object.keys(COLOURS);
    colour = names[(names.indexOf(colour) + 1) % names.length];
    press();
  };
  const crosshair = () => {
    crossed = fitting || !crossed;
    adjustHead(false);
    pinned = false;
    press();
  };
  const overlay = () => {
    over = !over;
    press();
  };
  for (const one of box.querySelectorAll('[data-tool]')) one.addEventListener('click', () => pick(one.dataset.tool));
  for (const one of box.querySelectorAll('[data-colour]')) one.addEventListener('click', () => {
    adjustHead(false);
    colour = one.dataset.colour;
    press();
  });
  $('.undo').addEventListener('click', undo);
  $('.cross').addEventListener('click', crosshair);
  $('.over').addEventListener('click', overlay);
  $('.heads').addEventListener('click', moveHead);
  $('.adjust').addEventListener('click', () => adjustHead(!fitting));
  $('.whole').addEventListener('click', () => {
    look = { x: 0.5, y: 0.5, zoom: 1 };
    paint();
  });
  save.addEventListener('click', send);
  words.addEventListener('input', paint);
  words.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) send();
  });

  const KEYS = { KeyP: () => pick('pen'), KeyL: () => pick('line'), KeyC: crosshair, KeyX: swap, KeyH: moveHead };
  const HEAD_KEYS = { ...KEYS, KeyO: overlay };
  function key(event) {
    if (event.target.closest?.('input:not([type=range]),select,textarea') || event.altKey) return;
    const undoing = (event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z';
    const sliding = event.target.matches?.('input[type=range]');
    if (fitting && seen && !sliding && !event.ctrlKey && !event.metaKey && head.key(event, seen.camera)) return event.preventDefault();
    const act = undoing ? undo : event.ctrlKey || event.metaKey ? null : (fitting ? HEAD_KEYS : KEYS)[event.code];
    if (!act) return;
    event.preventDefault();
    act();
  }

  press();
  return { open, close, follow, key, get on() { return on; }, get ready() { return ready; } };
}
