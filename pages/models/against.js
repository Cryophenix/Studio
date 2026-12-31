import { Color, NoToneMapping, Quaternion, Scene, Vector2, Vector3 } from 'three';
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
const MEASURE = { ink: '#00e08a', shade: 'rgb(8 14 12 / .7)', wide: 1.25, text: 11 };
const PEN = { width: 3, halo: 1.9, saved: 4 };
const LINE_STEP = Math.PI / 4;
const MOST_ZOOM = 12;
const WHEEL = 0.0015;
const OVER = 0.5, BEYOND = 0.5;
const TURN = 2 * Math.PI, STEEPEST = 1.45;
const IDLE_WAIT = 4000;
const CLIP = 'clip';
const SIDES = ['drawing', 'model'];
const WORDLESS = 'Marked on the picture, no words.';
const ICONS = {
  turn: 'M20 12a8 8 0 1 1-2.6-5.9M20 3v5h-5', pen: 'M4 20l1-5L16 4l4 4L9 19z', line: 'M5 19L19 5', cross: 'M12 3v18M3 12h18', undo: 'M9 14l-5-5 5-5M4 9h10a6 6 0 0 1 0 12h-3',
  over: 'M4 4h11v11H4zM9 9h11v11H9z', measures: 'M3 8h18v8H3zM7 8v4M11 8v3M15 8v4', whole: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
};

const MARKUP = `
<div class="kit">
  <div class="sources" role="group" aria-label="Compare with"></div>
  <span class="spring"></span>
  <button type="button" class="adjust" aria-pressed="false" hidden title="Drag and resize the head on the body">Fit head</button>
  <div class="group" role="group" aria-label="Mouse">
    <button type="button" data-tool="turn" aria-label="Turn" title="Drag the model to turn it (V)">${icon('turn')}</button>
    <button type="button" data-tool="pen" aria-label="Pen" title="Pen (P)">${icon('pen')}</button>
    <button type="button" data-tool="line" aria-label="Line" title="Straight line, Shift keeps it level, upright or at 45 degrees (L)">${icon('line')}</button>
  </div>
  <div class="group" role="group" aria-label="Colour">${Object.entries(COLOURS).map(([name, colour]) => `<button type="button" class="colour" data-colour="${name}" aria-label="${name}" title="${name[0].toUpperCase()}${name.slice(1)} (X swaps)"><i style="background:${colour}"></i></button>`).join('')}</div>
  <div class="group" role="group" aria-label="View">
    <button type="button" class="over" aria-label="Drawing over the model" title="The drawing at half strength over the model (O)">${icon('over')}</button>
    <button type="button" class="measures" aria-label="Measurements" title="The drawing's measurements, on both pictures (M)">${icon('measures')}</button>
    <button type="button" class="undo" aria-label="Undo" title="Undo (Ctrl+Z)">${icon('undo')}</button>
    <button type="button" class="cross" aria-label="Crosshair" title="The same point on both pictures (C). Right click pins it">${icon('cross')}</button>
    <button type="button" class="whole" aria-label="Back to the drawing's view" title="Back to the drawing's view (F). Wheel zooms both pictures, middle drag moves them">${icon('whole')}</button>
  </div>
</div>
<div class="board"><canvas></canvas><p class="undrawn" hidden></p><p class="say" role="status"></p></div>
<div class="send"><input type="text" placeholder="What should change? (optional)" aria-label="What should change" autocomplete="off"><span class="sent" role="status"></span><button type="button" class="save">Save to the inbox</button></div>${HEAD_FOOT}`;

function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
}

const share = (value) => Math.round(value * 1000) / 1000;
const clamped = (value, low, high) => Math.min(high, Math.max(low, value));

const pictures = new Map();
function pictureAt(url) {
  if (!pictures.has(url)) {
    const image = Object.assign(new Image(), { src: url }), decoded = image.decode().then(() => image);
    pictures.set(url, decoded);
    decoded.catch(() => pictures.delete(url));
  }
  return pictures.get(url);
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

const idle = () => new Promise((done) => requestIdleCallback(done, { timeout: IDLE_WAIT }));

export function against({ stage, app, button, renderer, boxed, onLeave, onChange, onRebuilt }) {
  const box = document.createElement('section');
  box.id = 'against';
  box.hidden = true;
  box.setAttribute('aria-label', 'Compared to the drawing');
  box.innerHTML = MARKUP;
  stage.append(box);
  const $ = (selector) => box.querySelector(selector);
  const canvas = $('canvas'), ctx = canvas.getContext('2d'), words = $('.send input'), save = $('.save');

  let wanted = false, on = false, source = CLIP, clip = { name: '', motion: null };
  let item = null, drawings = [], shown = null, picture = null, stood = null, asked = 0, ready = true, busy = false;
  let tool = 'turn', colour = kept('colour', 'red'), crossed = kept('cross', true), measured = kept('measured', true), over = false;
  let look = { x: 0.5, y: 0.5, zoom: 1 }, cross = null, pinned = false, drawing = null, moving = null;
  let fitting = false, movable = false, holding = false, seen = null, live = null, turned = false, ratio = 1;
  let model = null, stale = false, dirty = false, played = -1;
  const marks = kept('marks', {}), set = new Scene();
  const paint = () => { dirty = true; };
  const repose = () => { stale = dirty = true; };
  const head = headMode({ box, button: $('.adjust'), repaint: repose, onRebuilt });

  const place = () => `${item?.id}/${shown?.id}`;
  const strokes = () => (marks[place()] ??= []);

  function panes(width = canvas.width, height = canvas.height, gap = GAP * devicePixelRatio) {
    if (!picture) return [];
    const aspect = picture.width / picture.height;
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

  function drawMeasures(into, pane, view, scale) {
    into.font = `500 ${MEASURE.text * scale}px system-ui, sans-serif`;
    into.textBaseline = 'bottom';
    into.lineCap = 'butt';
    into.lineJoin = 'round';
    for (const { name, points } of shown.measures) {
      const [start, ...rest] = points.map((point) => onScreen(pane, point, view));
      for (const [ink, wide] of [[MEASURE.shade, MEASURE.wide * 2.4], [MEASURE.ink, MEASURE.wide]]) {
        into.strokeStyle = ink;
        into.lineWidth = wide * scale;
        into.beginPath();
        into.moveTo(...start);
        for (const point of rest) into.lineTo(...point);
        into.stroke();
      }
      if (!name) continue;
      const at = [Math.max(start[0], pane.x) + 4 * scale, start[1] - 2 * scale];
      into.lineWidth = 2 * scale;
      into.strokeStyle = MEASURE.shade;
      into.strokeText(name, ...at);
      into.fillStyle = MEASURE.ink;
      into.fillText(name, ...at);
    }
  }

  function drawPane(into, pane, k, view, scale, thickness, { image, withCross, facing }) {
    into.save();
    into.beginPath();
    into.rect(pane.x, pane.y, pane.w, pane.h);
    into.clip();
    const [x, y] = onScreen(pane, [0, 0], view), whole = [x, y, pane.w * view.zoom, pane.h * view.zoom];
    into.imageSmoothingQuality = 'high';
    if (k) into.drawImage(image, pane.x, pane.y, pane.w, pane.h);
    else {
      into.fillStyle = `#${cornerOf(picture).getHexString()}`;
      into.fillRect(pane.x, pane.y, pane.w, pane.h);
      into.drawImage(picture, ...whole);
    }
    if (!k || facing) {
      if (k && over) {
        into.globalAlpha = OVER;
        into.drawImage(picture, ...whole);
        into.globalAlpha = 1;
      }
      if (measured && shown.measures?.length) drawMeasures(into, pane, view, scale);
      if (!fitting) drawMarks(into, pane, view, k, thickness);
      if (withCross) drawCross(into, pane, view, scale);
    }
    if (k && fitting) head.draw(into, { camera: live }, (point) => onScreen(pane, point, view), scale);
    into.restore();
  }

  function modelImage(camera, view, width, height) {
    const size = renderer.getSize(new Vector2()), tone = renderer.toneMapping, shadows = renderer.shadowMap.enabled;
    const full = [width * view.zoom, height * view.zoom], boxes = boxed() && seen.boxes?.();
    set.background = cornerOf(picture);
    if (!boxes && seen.object.parent !== set) {
      set.clear();
      set.add(seen.object);
    }
    if (size.x !== width || size.y !== height) renderer.setSize(width, height, false);
    renderer.toneMapping = NoToneMapping;
    renderer.shadowMap.enabled = true;
    camera.setViewOffset(...full, view.x * full[0] - width / 2, view.y * full[1] - height / 2, width, height);
    const copy = document.createElement('canvas');
    Object.assign(copy, { width, height });
    try {
      if (!boxes) seen.before?.(renderer);
      renderer.render(boxes || set, camera);
      copy.getContext('2d').drawImage(renderer.domElement, 0, 0);
    } finally {
      camera.clearViewOffset();
      renderer.toneMapping = tone;
      renderer.shadowMap.enabled = shadows;
    }
    return copy;
  }

  function draw() {
    dirty = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const scale = devicePixelRatio, all = panes();
    if (all.length) {
      const [wide, tall] = [all[1].w, all[1].h].map(Math.round);
      if (stale || model?.width !== wide || model.height !== tall) {
        if (holding) head.dress();
        model = modelImage(live, look, wide, tall);
        stale = false;
      }
    }
    all.forEach((pane, k) => drawPane(ctx, pane, k, look, scale, (stroke) => Math.max(1.5 * scale, stroke.width * pane.w * look.zoom), { image: model, withCross: crossed && !fitting, facing: !turned }));
    const some = Boolean(marks[place()]?.length);
    $('.undo').disabled = fitting ? !head.undoable : !some;
    save.disabled = fitting || busy || !picture || !(some || words.value.trim());
    $('.whole').disabled = look.zoom === 1 && !turned;
    for (const one of box.querySelectorAll('[data-drawing]')) one.classList.toggle('marked', Boolean(marks[`${item?.id}/${one.dataset.drawing === CLIP ? clip.name.toLowerCase() : one.dataset.drawing}`]?.length));
  }

  function tick(seconds) {
    if (picture && seen.play && seconds !== played) {
      played = seconds;
      if (seen.play(seconds) !== false) repose();
      if (seen.films && !turned) live.copy(seen.camera);
    }
    if (dirty) draw();
  }

  function press() {
    for (const one of box.querySelectorAll('[data-tool]')) one.setAttribute('aria-pressed', String(!fitting && one.dataset.tool === tool));
    for (const one of box.querySelectorAll('[data-colour]')) one.setAttribute('aria-pressed', String(one.dataset.colour === colour));
    for (const one of box.querySelectorAll('[data-drawing]')) one.setAttribute('aria-pressed', String(one.dataset.drawing === source));
    $('.cross').setAttribute('aria-pressed', String(!fitting && crossed));
    $('.over').setAttribute('aria-pressed', String(over));
    $('.measures').setAttribute('aria-pressed', String(measured));
    $('.measures').hidden = !shown?.measures?.length;
    $('.adjust').setAttribute('aria-pressed', String(fitting));
    box.classList.toggle('fitting', fitting);
    canvas.style.cursor = tool === 'turn' && !fitting ? 'grab' : '';
    keep('colour', colour);
    keep('cross', crossed);
    keep('measured', measured);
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
    if (on) draw();
  }
  new ResizeObserver(fit).observe($('.board'));

  function drawingNow() {
    if (source !== CLIP) return drawings.find((one) => one.id === source) ?? null;
    const id = clip.name.toLowerCase(), own = drawings.find((one) => one.pose && one.id === id);
    if (own) return own;
    const front = drawings.find((one) => one.side);
    return front && clip.motion ? { ...front, id, title: clip.name, clip: clip.motion, undrawn: true } : null;
  }

  function face() {
    if (!seen) return;
    look = { x: 0.5, y: 0.5, zoom: 1 };
    live = seen.camera.clone();
    turned = false;
    if (fitting && !shown.face) look = head.closeUp(live);
    repose();
  }

  function dropFigure() {
    if (holding) head.release();
    holding = false;
    picture = seen = live = model = drawing = moving = null;
  }

  async function show() {
    const request = ++asked, next = drawingNow();
    dropFigure();
    shown = next;
    ready = false;
    $('.sent').textContent = '';
    $('.undrawn').hidden = !next?.undrawn;
    $('.undrawn').textContent = next?.undrawn ? 'This clip has no drawing: the front view stands beside it.' : '';
    $('.adjust').hidden = !movable || !next || Boolean(next.clip || next.moves);
    if (fitting && $('.adjust').hidden) fitting = over = false;
    app.classList.toggle('still', !next?.clip && !next?.pose);
    say('Loading the drawing and the model…');
    press();
    onChange();
    if (!next) return;
    try {
      const image = await pictureAt(next.picture), figure = await stood;
      if (request !== asked) return;
      const view = await figure.show(next, image.width / image.height);
      if (request !== asked) return;
      const held = movable && (next.face || fitting) && (await figure.head());
      if (request !== asked) return;
      seen = view;
      picture = image;
      played = -1;
      if (held) {
        head.hold(held);
        holding = true;
      }
      face();
      say('');
    } catch (error) {
      if (request !== asked) return;
      console.error(error);
      say(`Not shown: ${error.message}`);
    }
    ready = true;
  }

  function drop() {
    asked += 1;
    dropFigure();
    stood?.then((figure) => figure.dispose()).catch(() => {});
    stood = shown = null;
    set.clear();
  }

  function sources() {
    const made = (tag, props, ...children) => {
      const one = Object.assign(document.createElement(tag), props);
      one.append(...children);
      return one;
    };
    const pick = (id, title, tip) => {
      const one = made('button', { type: 'button', textContent: title, title: tip, onclick: () => compareWith(id) });
      one.dataset.drawing = id;
      return one;
    };
    const groups = [...new Set(drawings.map(({ group }) => group).filter(Boolean))];
    $('.sources').replaceChildren(
      made('div', { className: 'group' }, pick(CLIP, clip.name || 'Clip', 'The drawing of the clip picked in the list')),
      ...groups.flatMap((group) => [made('span', { textContent: group }), made('div', { className: 'group' }, ...drawings.filter((one) => one.group === group).map(({ id, title }) => pick(id, title, `${group}, ${title.toLowerCase()} (H switches body and face)`)))]),
    );
  }

  let following = 0, url = '';
  async function follow(next, address) {
    const mine = ++following;
    drop();
    item = next;
    url = address;
    drawings = [];
    cross = null;
    pinned = false;
    clip = { name: clip.name, motion: null };
    ready = !wanted;
    if (wanted) say('Loading the drawing and the model…');
    else button.hidden = true;
    if (book && item && url) {
      if (!wanted) await idle();
      const found = (await book()).drawingsOf(item.id);
      if (mine !== following) return;
      drawings = found;
    }
    button.hidden = !drawings.length;
    sources();
    await settle(mine);
  }

  async function settle(mine = following) {
    const active = wanted && drawings.length > 0;
    if (active !== on) {
      on = active;
      box.hidden = !on;
      app.classList.toggle('comparing', on);
      if (on) {
        ratio = renderer.getPixelRatio();
        renderer.setPixelRatio(1);
        fit();
      } else {
        drop();
        app.classList.remove('still');
        renderer.setPixelRatio(ratio);
        onLeave();
      }
    }
    button.setAttribute('aria-pressed', String(wanted));
    if (!on) {
      ready = true;
      return onChange();
    }
    const { stand } = await book();
    if (mine !== following || !on) return;
    if (!stood) {
      stood = gltfLoader().loadAsync(url).then((gltf) => stand(gltf.scene, item.id, renderer));
      stood.catch(() => {});
    }
    movable = await head.follow(item.id);
    if (mine === following && on) show();
  }

  function compareWith(id) {
    source = id;
    if (on) show();
  }

  function follows(name, motion) {
    const same = name === clip.name && motion === clip.motion, before = drawingNow(), own = box.querySelector(`[data-drawing=${CLIP}]`);
    clip = { name, motion };
    if (own) own.textContent = name;
    if (!on || !stood || source !== CLIP || same) return;
    const next = drawingNow();
    if (!next || next !== before || !shown) show();
  }

  function adjustHead(next) {
    if (next === fitting || $('.adjust').hidden || drawing || moving || head.held) return;
    fitting = over = next;
    show();
  }

  function swapFace() {
    const side = shown?.side && !shown.undrawn ? shown.side : null;
    const next = side && shown.face ? side : `face-${side ?? 'front'}`;
    if (drawings.some(({ id }) => id === next)) compareWith(next);
  }

  function turnOn(next, first = source, fitFirst = false) {
    wanted = next;
    source = first;
    fitting = over = next && fitFirst;
    return settle();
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
    const half = fitting ? 0.5 - BEYOND : 0.5 / look.zoom;
    look.x = clamped(x, half, 1 - half);
    look.y = clamped(y, half, 1 - half);
    repose();
  }

  function turnBy(across, down) {
    const away = live.position.clone().sub(seen.target), level = Math.asin(clamped(away.y / away.length(), -1, 1));
    const tilt = clamped(level + down, -STEEPEST, STEEPEST) - level;
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -across);
    const side = new Vector3(0, 1, 0).cross(away).normalize();
    turn.multiply(new Quaternion().setFromAxisAngle(side, -tilt));
    live.position.copy(away.applyQuaternion(turn).add(seen.target));
    live.quaternion.premultiply(turn);
    live.updateMatrixWorld(true);
    turned = true;
    repose();
  }

  const headAt = ({ side, pane, pixel }) => (side === 'model' ? head.partAt(pixel, live, (point) => onScreen(pane, point, look), devicePixelRatio) : null);

  canvas.addEventListener('pointerdown', (event) => {
    const found = picture && !drawing && !moving && !head.held && under(event);
    if (!found || event.button === 2) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    const part = fitting && event.button === 0 && headAt(found);
    if (part) head.grab(part, found.at, live, found.pane.w / found.pane.h);
    else if (tool === 'turn' && !fitting && event.button === 0 && found.side === 'model') moving = { turns: true, from: [event.clientX, event.clientY], pane: found.pane };
    else if (tool === 'turn' || fitting || event.button === 1) moving = { from: [event.clientX, event.clientY], look: { ...look }, pane: found.pane };
    else {
      drawing = { on: found.side, colour, tool, width: (PEN.width * devicePixelRatio) / found.pane.w / look.zoom, points: [found.at] };
      strokes().push(drawing);
      $('.sent').textContent = '';
    }
    paint();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (moving?.turns) {
      const by = [event.clientX, event.clientY].map((at, k) => ((at - moving.from[k]) * devicePixelRatio * TURN) / moving.pane.h);
      moving.from = [event.clientX, event.clientY];
      return turnBy(...by);
    }
    if (moving) {
      const scale = devicePixelRatio / look.zoom;
      return hold(moving.look.x - ((event.clientX - moving.from[0]) * scale) / moving.pane.w, moving.look.y - ((event.clientY - moving.from[1]) * scale) / moving.pane.h);
    }
    const found = picture && under(event);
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
    if (!crossed || !picture || fitting || turned) return;
    pinned = !pinned;
    cross = under(event)?.at ?? cross;
    paint();
  });
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    const found = picture && !drawing && !head.held && under(event);
    if (!found) return;
    const zoom = clamped(look.zoom * Math.exp(-event.deltaY * WHEEL), 1, MOST_ZOOM), kept = look.zoom / zoom;
    look.zoom = zoom;
    hold(found.at[0] + (look.x - found.at[0]) * kept, found.at[1] + (look.y - found.at[1]) * kept);
  }, { passive: false });

  function undo() {
    if (fitting) return head.undo();
    if (drawing || !strokes().length) return;
    strokes().pop();
    keep('marks', marks);
    paint();
  }

  function sheet() {
    const tall = PICTURE_SIDE, wide = Math.round((tall * picture.width) / picture.height), gap = GAP * 2, whole = { x: 0.5, y: 0.5, zoom: 1 };
    const made = document.createElement('canvas'), into = made.getContext('2d');
    made.width = wide * 2 + gap;
    made.height = tall;
    into.fillStyle = '#0a0c0f';
    into.fillRect(0, 0, made.width, made.height);
    const image = modelImage(seen.camera, whole, wide, tall), drawnOver = over;
    over = false;
    panes(made.width, made.height, gap).forEach((pane, k) => drawPane(into, pane, k, whole, 2, (stroke) => Math.max(PEN.saved, stroke.width * pane.w), { image, withCross: crossed && pinned, facing: true }));
    over = drawnOver;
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
        text: words.value.trim() || WORDLESS, page: 'models', where: `${item.title}, ${shown.group ? `${shown.group.toLowerCase()} ` : ''}${shown.title}, against the drawing`, character: item.id, drawing: shown.id,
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
    if (tool !== 'turn' && turned) face();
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
  const overlay = () => {
    over = !over;
    if (over && turned) face();
    press();
  };
  const measure = () => {
    if ($('.measures').hidden) return;
    measured = !measured;
    press();
  };
  for (const one of box.querySelectorAll('[data-tool]')) one.addEventListener('click', () => pick(one.dataset.tool));
  for (const one of box.querySelectorAll('[data-colour]')) one.addEventListener('click', () => {
    colour = one.dataset.colour;
    press();
  });
  $('.undo').addEventListener('click', undo);
  $('.cross').addEventListener('click', crosshair);
  $('.over').addEventListener('click', overlay);
  $('.measures').addEventListener('click', measure);
  $('.adjust').addEventListener('click', () => adjustHead(!fitting));
  $('.whole').addEventListener('click', face);
  save.addEventListener('click', send);
  words.addEventListener('input', paint);
  words.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) send();
  });

  const KEYS = { KeyV: () => pick('turn'), KeyP: () => pick('pen'), KeyL: () => pick('line'), KeyC: crosshair, KeyX: swap, KeyH: swapFace, KeyO: overlay, KeyM: measure, KeyF: face };
  function key(event) {
    if (event.target.closest?.('input:not([type=range]),select,textarea') || event.altKey) return false;
    const control = event.ctrlKey || event.metaKey, undoing = control && !event.shiftKey && event.key.toLowerCase() === 'z';
    if (fitting && seen && !control && !event.target.matches?.('input[type=range]') && head.key(event, live)) return true;
    const act = undoing ? undo : control ? null : KEYS[event.code];
    act?.();
    return Boolean(act);
  }

  press();
  return {
    follow, follows, turnOn, tick, key, repaint: repose,
    toClip() {
      source = CLIP;
    },
    get wanted() { return wanted; },
    get on() { return on; },
    get ready() { return ready && !dirty; },
    get still() { return on && !shown?.clip && !shown?.pose; },
    get source() { return source; },
    get fitting() { return fitting; },
  };
}
